// Resources search: runs on the phone, so results update on every keystroke and work offline.
// How an entry is found:
//   1. Words: each search word is compared with the words in every entry, allowing word endings
//      (forms/form, excused/excuse), unfinished words while typing (reimb…) and small typos (reimbursment).
//   2. Ideas: CONCEPTS (synonyms.js) link different wording for the same thing, so "give me my money back"
//      and "refund" both reach an entry about reimbursement.
//   3. Weighting: a hit in the title counts most, then search words and people, then section, then details.
import { CONCEPTS } from './synonyms.js';

const STOP = new Set(('a an the i im ive id me my mine we us our you your to of for on in at is are was were be been it its this that these those ' +
  'do does did doing how what whats where wheres when which can could would should will shall may might get got getting give gimme ' +
  'want wanna need needs please find looking look some any about with from and or so just like thing things stuff help know there here ' +
  'am have has had let lets go going ur u yo hey hi pls plz').split(' '));

export function stem(w) {
  if (w.length <= 3) return w;
  let s = w;
  if (s.endsWith('ies') && s.length > 4) s = s.slice(0, -3) + 'y';
  else if (s.endsWith('sses')) s = s.slice(0, -2);
  else if (s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us') && !s.endsWith('is')) s = s.slice(0, -1);
  for (const suf of ['ment', 'ing', 'ed', 'ly']) {
    if (s.endsWith(suf) && s.length - suf.length >= 4) {
      s = s.slice(0, -suf.length);
      // clogged -> clogg -> clog
      if ((suf === 'ing' || suf === 'ed') && s[s.length - 1] === s[s.length - 2] && !'lsz'.includes(s[s.length - 1])) s = s.slice(0, -1);
      break;
    }
  }
  if (s.endsWith('e') && s.length > 4) s = s.slice(0, -1);
  return s;
}

const words = (text) => String(text || '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

// Search words with the small words dropped. Falls back to every word if nothing is left (e.g. a search for "A").
export function tokenize(text, keepAll = false) {
  const all = words(text);
  const kept = all.filter((w) => !STOP.has(w));
  return (kept.length || !keepAll ? kept : all).map(stem);
}

// Concept phrases as stemmed word lists, grouped by first word for quick lookup.
const PHRASES = new Map();
const SINGLE = []; // [stem, concept] for one-word phrases, used for typo and unfinished-word matches
for (const [concept, list] of Object.entries(CONCEPTS)) {
  for (const p of list) {
    const t = tokenize(p, true);
    if (!t.length) continue;
    if (!PHRASES.has(t[0])) PHRASES.set(t[0], []);
    PHRASES.get(t[0]).push({ t, concept });
    if (t.length === 1) SINGLE.push([t[0], concept]);
  }
}
for (const list of PHRASES.values()) list.sort((a, b) => b.t.length - a.t.length);

// Finds concept phrases in a token list (longest first). Returns [{ concept, from, to }].
function findConcepts(tokens, fuzzyLast = false) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const cands = PHRASES.get(tokens[i]) || [];
    let hit = null;
    for (const c of cands) {
      if (c.t.every((w, j) => tokens[i + j] === w)) { hit = c; break; }
    }
    if (hit) {
      // One phrase can belong to several groups (rare); add each.
      for (const c of cands) if (c.t.length === hit.t.length && c.t.every((w, j) => tokens[i + j] === w)) out.push({ concept: c.concept, from: i, to: i + c.t.length });
      i += hit.t.length - 1;
      continue;
    }
    if (!fuzzyLast) continue;
    // Search side only: tolerate a typo or an unfinished last word in single-word phrases.
    const w = tokens[i], partial = i === tokens.length - 1;
    for (const [s, concept] of SINGLE) {
      if ((partial && w.length >= 4 && s.startsWith(w)) || close(w, s)) out.push({ concept, from: i, to: i + 1, soft: true });
    }
  }
  return out;
}

// Damerau-Levenshtein within a small limit (1 typo for 4+ letters, 2 for 8+).
function close(a, b) {
  const max = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return false;
    prev2 = prev; prev = cur;
  }
  return prev[b.length] <= max;
}

const KIND_WORDS = { people: 'people person who contact', form: 'form', info: 'info information' };

// Build once per list of entries.
export function buildIndex(items) {
  const vocab = new Map();    // word -> Map(itemIndex -> best field weight)
  const concepts = new Map(); // concept -> Map(itemIndex -> best field weight)
  const put = (map, key, i, w) => {
    if (!map.has(key)) map.set(key, new Map());
    const m = map.get(key);
    if ((m.get(i) || 0) < w) m.set(i, w);
  };
  items.forEach((it, i) => {
    const fields = [
      [it.title, 6],
      [it.keywords, 4],
      [(it.members || []).map((m) => `${m.name} ${m.account_name || ''} ${m.label}`).join(' , '), 4],
      [it.section, 2.5],
      [KIND_WORDS[it.kind] || '', 1.5],
      [it.body, 1.2],
    ];
    for (const [text, w] of fields) {
      // Keywords: each line or comma-separated phrase is its own phrase.
      for (const part of String(text || '').split(/[\n,;]+/)) {
        const t = tokenize(part, true);
        for (const tok of t) put(vocab, tok, i, w);
        for (const c of findConcepts(t)) put(concepts, c.concept, i, w);
      }
    }
  });
  return {
    items, vocab, concepts,
    titles: items.map((it) => words(it.title).join(' ')),
    keys: items.map((it) => words(it.keywords).join(' ')),
  };
}

// item index -> score for one search word.
function wordHits(index, w, partial) {
  const out = new Map();
  for (const [v, hits] of index.vocab) {
    let q = 0;
    if (v === w) q = 1;
    else if (v.startsWith(w) && (w.length >= 3 || (partial && w.length >= 2))) q = 0.75;
    else if (close(w, v)) q = 0.6;
    if (!q) continue;
    for (const [i, weight] of hits) out.set(i, Math.max(out.get(i) || 0, q * weight));
  }
  return out;
}

// Returns [{ item, score }] best first.
export function search(index, query) {
  const raw = String(query || '');
  const tokens = tokenize(raw, true);
  if (!tokens.length) return [];
  const partial = !/\s$/.test(raw);
  const found = findConcepts(tokens, true);

  // Units: each idea found (with the words it covered) plus each word not part of an idea.
  const units = [];
  const covered = new Set();
  const byRange = new Map();
  for (const c of found) {
    const key = `${c.from}-${c.to}`;
    if (!byRange.has(key)) { byRange.set(key, { concepts: [], soft: [], words: tokens.slice(c.from, c.to), last: c.to === tokens.length }); units.push(byRange.get(key)); }
    byRange.get(key)[c.soft ? 'soft' : 'concepts'].push(c.concept);
    for (let i = c.from; i < c.to; i++) covered.add(i);
  }
  tokens.forEach((w, i) => { if (!covered.has(i)) units.push({ concepts: [], soft: [], words: [w], last: i === tokens.length - 1 }); });

  const cache = new Map();
  const hitsFor = (w, last) => {
    const k = `${w}|${last && partial}`;
    if (!cache.has(k)) cache.set(k, wordHits(index, w, last && partial));
    return cache.get(k);
  };

  const n = index.items.length;
  const total = new Float64Array(n), matched = new Uint16Array(n);
  for (const u of units) {
    const score = new Float64Array(n);
    for (const c of u.concepts) for (const [i, w] of index.concepts.get(c) || []) score[i] = Math.max(score[i], w * 0.9);
    for (const c of u.soft) for (const [i, w] of index.concepts.get(c) || []) score[i] = Math.max(score[i], w * 0.6);
    const per = u.words.map((w, j) => hitsFor(w, u.last && j === u.words.length - 1));
    for (let i = 0; i < n; i++) {
      const avg = per.reduce((s, m) => s + (m.get(i) || 0), 0) / per.length;
      const s = Math.max(score[i], avg);
      if (s > 0) { total[i] += s; matched[i]++; }
    }
  }

  const phrase = words(raw).join(' ');
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!matched[i]) continue;
    let s = total[i] * (matched[i] / units.length);
    if (phrase.length >= 3) {
      if (index.titles[i].includes(phrase)) s += index.titles[i].startsWith(phrase) ? 6 : 4;
      else if (index.keys[i].includes(phrase)) s += 3;
    }
    if (s >= 1) out.push({ item: index.items[i], score: s });
  }
  out.sort((a, b) => b.score - a.score || (a.item.sort_order || 0) - (b.item.sort_order || 0) || a.item.title.localeCompare(b.item.title));
  const top = out.length ? out[0].score : 0;
  // Keep strong matches only: weak one-word hits in long bylaw text would bury the useful ones.
  return out.filter((r) => r.score >= top * 0.2).slice(0, 15);
}

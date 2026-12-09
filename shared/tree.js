// Family tree helpers used by the app and the Worker (spring update phase 10; round 2).
// People are keyed 'u:<user id>' (an account), 'p:<tree_people id>' (a typed name) or 'n:<n>' (a new typed name in a draft).
// A draft is a list of items:
//   { op: 'new', ref: 'n:1', name, pc }     add a typed name (pc = pledge class, may be empty)
//   { op: 'big', who, big }                 set his big (big null = no big). Giving him a big clears his own
//                                           frat family: only the top of a line carries one.
//   { op: 'family', who, family }           put the line he tops in a frat family (family id, or null = none)
//   { op: 'edit', who: 'p:3', name, pc }    fix a typed name or its pledge class
//   { op: 'delete', who: 'p:3' }            take a typed name off the tree (his littles keep no big)
export const REF = /^(u|p|n):\d{1,9}$/;

// bigOf: { key: bigKey or null } for everyone on the tree; famOf: { key: family id } (only tops matter).
// Returns both maps with the items applied.
export function applyItems(bigOf, items, famOf = {}) {
  const m = { ...bigOf };
  const f = { ...famOf };
  const names = {};
  const gone = new Set();
  for (const it of items) {
    if (it.op === 'new') { names[it.ref] = { name: it.name, pc: it.pc || '' }; if (!(it.ref in m)) m[it.ref] = null; }
    else if (it.op === 'big') { m[it.who] = it.big || null; if (it.big) f[it.who] = null; }
    else if (it.op === 'family') f[it.who] = it.family || null;
    else if (it.op === 'edit') names[it.who] = { name: it.name, pc: it.pc || '' };
    else if (it.op === 'delete') {
      gone.add(it.who);
      delete m[it.who];
      delete f[it.who];
      for (const k of Object.keys(m)) if (m[k] === it.who) m[k] = null;
    }
  }
  return { bigOf: m, famOf: f, names, gone };
}

// The top of his line (follows bigs up; stops on a loop).
export function rootOf(bigOf, k) {
  const seen = new Set();
  let x = k;
  while (bigOf[x] && !seen.has(x)) { seen.add(x); x = bigOf[x]; }
  return x;
}

// A key that leads round in a circle (someone would be his own big's big), or null.
export function findLoop(bigOf) {
  for (const start of Object.keys(bigOf)) {
    const seen = new Set([start]);
    let k = bigOf[start];
    while (k) {
      if (seen.has(k)) return start;
      seen.add(k);
      k = bigOf[k];
    }
  }
  return null;
}

// Plain-English lines for a list of items. nameOf(key) gives a current name; bigNow(key) his big's key today;
// famName(id) a frat family's name.
export function describe(items, nameOf, bigNow = () => undefined, famName = () => 'a frat family') {
  const added = {};
  for (const it of items) if (it.op === 'new') added[it.ref] = it.name;
  const name = (k) => (k && added[k]) || nameOf(k) || 'someone';
  const lines = [];
  for (const it of items) {
    if (it.op === 'new') lines.push(`Add ${it.name}${it.pc ? ` (${it.pc})` : ''} to the tree`);
    else if (it.op === 'big') {
      const was = bigNow(it.who);
      const wasText = was === undefined ? '' : was ? ` (was ${name(was)})` : ' (had none)';
      lines.push(it.big ? `${name(it.who)}'s big: ${name(it.big)}${wasText}` : `${name(it.who)} has no big${wasText}`);
    } else if (it.op === 'family') lines.push(it.family ? `${name(it.who)}'s whole line goes in ${famName(it.family)}` : `${name(it.who)}'s line leaves its frat family`);
    else if (it.op === 'edit') lines.push(`Change ${name(it.who)} to ${it.name}${it.pc ? ` (${it.pc})` : ''}`);
    else if (it.op === 'delete') lines.push(`Take ${name(it.who)} off the tree`);
  }
  return lines;
}

// Turns "set his big" into a draft: replaces an earlier big item for the same brother.
export function withBig(items, who, big) {
  return [...items.filter((it) => !(it.op === 'big' && it.who === who)), { op: 'big', who, big: big || null }];
}

// Same for "put his line in a frat family".
export function withFamily(items, who, family) {
  return [...items.filter((it) => !(it.op === 'family' && it.who === who)), { op: 'family', who, family: family || null }];
}

// The next free 'n:' number in a draft.
export function nextNew(items) {
  let n = 0;
  for (const it of items) if (it.op === 'new') n = Math.max(n, +it.ref.slice(2));
  return `n:${n + 1}`;
}

// Every pledge class the tree offers, newest first. The chapter's classes are always two words: Alpha Alpha, Alpha Beta …
// Alpha Omega, then Beta Alpha and so on,
// up to the newest class on the official list (Admin › Pledge classes), plus any official name outside that pattern.
// Profiles still pick only from the official list; this longer one is for older brothers typed onto the tree.
const LETTERS = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi',
  'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega'];
export function treeClasses(official) {
  const seq = LETTERS.flatMap((a) => LETTERS.map((b) => `${a} ${b}`));
  const low = seq.map((n) => n.toLowerCase());
  const off = [...official].reverse(); // oldest first
  const last = Math.max(-1, ...off.map((n) => low.indexOf(n.trim().toLowerCase())));
  const out = seq.slice(0, last + 1);
  const have = new Set(out.map((n) => n.toLowerCase()));
  for (const n of off) if (!have.has(n.trim().toLowerCase())) out.push(n);
  return out.reverse();
}

// Family tree round 2: his draft drawn on his own tree as a preview (only he sees it).
// people: the approved list from /api/tree. Returns the same shape with his items applied, plus
//   pending: true on anyone his draft touches, pendingLine: true when the line up to his big is new,
//   draft: true on a typed name that only exists in his draft (key 'n:<n>'). fam = the frat family stored
//   on him (only the top of a line carries one).
import { applyItems } from '../../../../shared/tree.js';

export function preview(people, items) {
  if (!items.length) return people;
  const base = Object.fromEntries(people.map((p) => [p.key, p.big || null]));
  const baseFam = Object.fromEntries(people.filter((p) => p.fam).map((p) => [p.key, p.fam]));
  const { bigOf, famOf, names, gone } = applyItems(base, items, baseFam);
  const out = new Map(people.filter((p) => !gone.has(p.key)).map((p) => [p.key, { ...p }]));
  for (const [k, n] of Object.entries(names)) {
    if (k.startsWith('n:')) out.set(k, { key: k, name: n.name, pc: n.pc, draft: true, pending: true });
    else if (out.has(k)) Object.assign(out.get(k), { name: n.name, pc: n.pc, pending: true });
  }
  for (const [k, p] of out) {
    p.big = bigOf[k] && out.has(bigOf[k]) ? bigOf[k] : null;
    p.fam = famOf[k] || null;
    if (p.big !== (base[k] || null) || (p.draft && p.big)) { p.pending = true; p.pendingLine = !!p.big; }
    if (!p.big && p.fam !== (baseFam[k] || null)) p.pending = true;
  }
  return [...out.values()];
}

// The lines the draft page lists (a new name another line already uses isn't listed on its own).
export function shownItems(items) {
  const used = new Set(items.flatMap((it) => (it.op === 'big' ? [it.who, it.big] : it.op === 'family' ? [it.who] : [])));
  return items.map((it, i) => ({ it, i })).filter(({ it }) => !(it.op === 'new' && used.has(it.ref)));
}

// Drops a typed name that only lives in his draft, with every line that uses it.
export function dropNew(items, ref) {
  return items.filter((it) => !(it.op === 'new' && it.ref === ref) && !(it.op === 'big' && (it.who === ref || it.big === ref)) && !(it.op === 'family' && it.who === ref));
}

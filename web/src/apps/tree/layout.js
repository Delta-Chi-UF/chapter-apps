// Where everyone sits on a drawn tree. Each pledge class is one row, oldest at the top, so a big who took littles in
// different years has them on different rows, each joined to him by one line. Brothers with no pledge class sit one
// row over their highest little, or one row under their big. Sideways: each big centered over his littles, lines
// side by side. A, B, C and D's hand tuning from GET /api/tree `layout` ({ [key]: { dx, gap, ord } }):
//   dx   moves him and everyone under him sideways
//   gap  adds space between his littles
//   ord  his place among his big's littles, left to right
// (`down`, the old line length, is ignored: rows come from pledge classes now.)
export const W = 128, H = 54, GX = 12, GY = 40, GAP = 0.35;
export const ROW = H + GY;     // one pledge class
const TOP = GY / 2 + 6;        // room above the first row for its band
const LBL = 30;                // the class letters down the left side
const R = 10;                  // rounded corners on the lines

// His big's littles in drawing order.
export function orderedKids(t, adj, k) {
  const a = (c) => (adj && adj[c]) || {};
  return (t.kids.get(k) || []).map((c, i) => [c, a(c).ord ?? i, i]).sort((p, q) => p[1] - q[1] || p[2] - q[2]).map((p) => p[0]);
}

// "Alpha Lambda" → "ΑΛ" for the row labels.
const GREEK = { alpha: 'Α', beta: 'Β', gamma: 'Γ', delta: 'Δ', epsilon: 'Ε', zeta: 'Ζ', eta: 'Η', theta: 'Θ', iota: 'Ι', kappa: 'Κ',
  lambda: 'Λ', mu: 'Μ', nu: 'Ν', xi: 'Ξ', omicron: 'Ο', pi: 'Π', rho: 'Ρ', sigma: 'Σ', tau: 'Τ', upsilon: 'Υ', phi: 'Φ', chi: 'Χ', psi: 'Ψ', omega: 'Ω' };
export const greek = (name) => name.split(/\s+/).filter(Boolean).map((w) => GREEK[w.toLowerCase()] || w[0].toUpperCase()).join('');

// Row for everyone in these lines: his pledge class's place in the list (oldest = 0), before shifting so the top row is 0.
function rowsOf(roots, t) {
  const rank = t.rank || new Map();
  const own = (k) => { const pc = ((t.byKey.get(k) || {}).pc || '').trim().toLowerCase(); return pc && rank.has(pc) ? rank.get(pc) : null; };
  const kids = (k) => t.kids.get(k) || [];
  const raw = new Map();
  const up = (k, seen) => {  // no class: one row over his highest little
    if (seen.has(k)) return raw.get(k) ?? null;
    seen.add(k);
    const below = kids(k).map((c) => up(c, seen)).filter((v) => v != null);
    let v = own(k);
    if (v == null && below.length) v = Math.min(...below) - 1;
    raw.set(k, v);
    return v;
  };
  const s1 = new Set();
  roots.forEach((r) => up(r, s1));
  const known = [...raw.values()].filter((v) => v != null);
  const start = known.length ? Math.min(...known) : 0;
  const down = (k, min, seen) => {  // and never on or above his big's row
    if (seen.has(k)) return;
    seen.add(k);
    let v = raw.get(k) ?? min ?? start;
    if (min != null && v < min) v = min;
    raw.set(k, v);
    kids(k).forEach((c) => down(c, v + 1, seen));
  };
  const s2 = new Set();
  roots.forEach((r) => down(r, null, s2));
  return { raw, labeled: known.length > 0 };
}

// One line from a big down to a little: down from the big, along a rail just under his row, then straight down to
// the little however many rows below. Rounded corners.
function linePath(x1, y1, x2, y2) {
  const yb = y1 + GY / 2;
  if (Math.abs(x2 - x1) < 1) return `M${x1} ${y1}V${y2}`;
  const s = x2 > x1 ? 1 : -1, r = Math.min(R, Math.abs(x2 - x1) / 2);
  return `M${x1} ${y1}V${yb - r}Q${x1} ${yb} ${x1 + s * r} ${yb}H${x2 - s * r}Q${x2} ${yb} ${x2} ${yb + r}V${y2}`;
}

export function layoutTree(roots, t, adj = {}) {
  const a = (k) => adj[k] || {};
  const { raw, labeled } = rowsOf(roots, t);
  const base = raw.size ? Math.min(...raw.values()) : 0;
  const rowOf = (k) => (raw.get(k) ?? base) - base;
  const pos = new Map(), parent = new Map();
  let cur = 0;
  const walk = (k, seen) => {
    if (seen.has(k)) return;
    seen.add(k);
    const y = rowOf(k) * ROW;
    const kids = orderedKids(t, adj, k).filter((c) => !seen.has(c));
    if (!kids.length) { pos.set(k, { x: cur, y }); cur += W + GX; return; }
    const gap = Math.max(2 - GX, a(k).gap || 0);
    kids.forEach((c, i) => { if (i) cur += gap; parent.set(c, k); walk(c, seen); });
    const xs = kids.map((c) => pos.get(c)).filter(Boolean);
    pos.set(k, { x: (xs[0].x + xs[xs.length - 1].x) / 2, y });
  };
  const seen = new Set();
  roots.forEach((r, i) => { if (i) cur += GAP * (W + GX); walk(r, seen); });
  // A sideways move carries everyone under him.
  const shift = (k, off) => {
    off += a(k).dx || 0;
    const p = pos.get(k);
    if (p) p.x += off;
    for (const c of t.kids.get(k) || []) if (parent.get(c) === k) shift(c, off);
  };
  roots.forEach((r) => shift(r, 0));
  let minX = Infinity, maxX = -Infinity, maxY = 0;
  for (const p of pos.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  if (!pos.size) minX = maxX = 0;
  const left = (labeled ? LBL : 0) + GX;
  for (const p of pos.values()) { p.x += left - minX; p.y += TOP; }
  const lines = [];
  for (const [c, k] of parent) {
    const p = pos.get(k), q = pos.get(c);
    if (!p || !q) continue;
    lines.push({ key: `${k}-${c}`, pending: !!t.byKey.get(c).pendingLine, d: linePath(p.x + W / 2, p.y + H, q.x + W / 2, q.y) });
  }
  // One band per row, labeled with its pledge class when anyone in these lines has one.
  const order = t.classOrder || [];
  const rows = [];
  for (let r = 0; r * ROW <= maxY; r++) {
    const name = labeled ? order[base + r] || '' : '';
    rows.push({ y: TOP + r * ROW - GY / 2, h: ROW, name, short: name ? greek(name) : '' });
  }
  return { pos, parent, lines, rows, labeled, width: maxX - minX + W + GX + left, height: maxY + H + TOP + GY / 2 };
}

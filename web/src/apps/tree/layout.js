// Where everyone sits on a drawn tree: the automatic layout (each big centered over his littles, lines side by side)
// plus A, B and C's hand tuning from GET /api/tree `layout` ({ [key]: { dx, gap, down, ord } }):
//   dx   moves him and everyone under him sideways
//   gap  adds space between his littles
//   down makes the lines down to his littles longer (or a bit shorter)
//   ord  his place among his big's littles, left to right
export const W = 128, H = 54, GX = 12, GY = 40, GAP = 0.35;

// His big's littles in drawing order.
export function orderedKids(t, adj, k) {
  const a = (c) => (adj && adj[c]) || {};
  return (t.kids.get(k) || []).map((c, i) => [c, a(c).ord ?? i, i]).sort((p, q) => p[1] - q[1] || p[2] - q[2]).map((p) => p[0]);
}

export function layoutTree(roots, t, adj = {}) {
  const a = (k) => adj[k] || {};
  const pos = new Map(), parent = new Map();
  let cur = 0;
  const walk = (k, y, seen) => {
    if (seen.has(k)) return;
    seen.add(k);
    const kids = orderedKids(t, adj, k).filter((c) => !seen.has(c));
    if (!kids.length) { pos.set(k, { x: cur, y }); cur += W + GX; return; }
    const gap = Math.max(2 - GX, a(k).gap || 0);
    const ny = y + H + GY + Math.max(-GY / 2, a(k).down || 0);
    kids.forEach((c, i) => { if (i) cur += gap; parent.set(c, k); walk(c, ny, seen); });
    const xs = kids.map((c) => pos.get(c)).filter(Boolean);
    pos.set(k, { x: (xs[0].x + xs[xs.length - 1].x) / 2, y });
  };
  const seen = new Set();
  roots.forEach((r, i) => { if (i) cur += GAP * (W + GX); walk(r, 0, seen); });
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
  for (const p of pos.values()) { p.x += GX - minX; p.y += GX; }
  const lines = [];
  for (const [c, k] of parent) {
    const p = pos.get(k), q = pos.get(c);
    if (!p || !q) continue;
    const x1 = p.x + W / 2, y1 = p.y + H, x2 = q.x + W / 2, y2 = q.y, ym = (y1 + y2) / 2;
    lines.push({ key: `${k}-${c}`, pending: !!t.byKey.get(c).pendingLine, d: `M${x1} ${y1}V${ym}H${x2}V${y2}` });
  }
  return { pos, parent, lines, width: maxX - minX + W + 2 * GX, height: maxY + H + 2 * GX };
}

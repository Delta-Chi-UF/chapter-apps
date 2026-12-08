import React, { useEffect, useMemo, useRef } from 'react';

// Lines drawn top-down: each big above his littles, lines between them. Several lines (a frat family) sit side
// by side. Scrolls sideways when wide. Dashed = in his draft, not on the tree yet.
const W = 128, H = 54, GX = 12, GY = 40, GAP = 0.35;

export default function TreeCanvas({ roots, t, focus, me, onPick, frat }) {
  const box = useRef();
  const lay = useMemo(() => {
    const pos = new Map();
    let leaf = 0, depth = 0;
    const walk = (k, y, seen) => {
      if (seen.has(k)) return;
      seen.add(k);
      depth = Math.max(depth, y);
      const kids = (t.kids.get(k) || []).filter((c) => !seen.has(c));
      if (!kids.length) { pos.set(k, { x: leaf++, y }); return; }
      kids.forEach((c) => walk(c, y + 1, seen));
      const xs = kids.map((c) => pos.get(c)).filter(Boolean);
      pos.set(k, { x: (xs[0].x + xs[xs.length - 1].x) / 2, y });
    };
    const seen = new Set();
    roots.forEach((r, i) => { if (i) leaf += GAP; walk(r, 0, seen); });
    return { pos, width: Math.max(leaf, 1) * (W + GX) + GX, height: (depth + 1) * (H + GY) + GX };
  }, [roots, t]);
  const px = (p) => GX + p.x * (W + GX);
  const py = (p) => GX + p.y * (H + GY);
  useEffect(() => {
    const p = lay.pos.get(focus), el = box.current;
    if (p && el) el.scrollLeft = Math.max(0, px(p) + W / 2 - el.clientWidth / 2);
  }, [focus, lay]);
  const lines = [];
  for (const [k, p] of lay.pos) for (const c of t.kids.get(k) || []) {
    const q = lay.pos.get(c);
    if (!q) continue;
    const x1 = px(p) + W / 2, y1 = py(p) + H, x2 = px(q) + W / 2, y2 = py(q), ym = y1 + GY / 2;
    lines.push(<path key={`${k}-${c}`} className={t.byKey.get(c).pendingLine ? 'pending' : undefined} d={`M${x1} ${y1}V${ym}H${x2}V${y2}`} />);
  }
  return (
    <div className={`ft-canvas${frat ? ' frat' : ''}`} ref={box}>
      <div className="ft-draw" style={{ width: lay.width, height: lay.height }}>
        <svg width={lay.width} height={lay.height} className="ft-lines">{lines}</svg>
        {[...lay.pos].map(([k, p]) => {
          const per = t.byKey.get(k);
          return (
            <button key={k} className={`ft-node${k === focus ? ' focus' : ''}${k === me ? ' me' : ''}${per.user_id ? '' : ' typed'}${per.pending ? ' pending' : ''}`}
              style={{ left: px(p), top: py(p), width: W, height: H }} onClick={() => onPick(k)}>
              {per.pending && <i className="ft-node-tag">Pending</i>}
              <b>{per.name}</b><span>{per.pc || ' '}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const lineSize = (t, k) => 1 + (t.kids.get(k) || []).reduce((s, c) => s + lineSize(t, c), 0);

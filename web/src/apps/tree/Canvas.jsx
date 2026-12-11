import React, { useEffect, useMemo, useRef } from 'react';
import { layoutTree, W, H } from './layout.js';

// Lines drawn top-down, one row per pledge class (labeled ΑΛ, ΑΜ… down the left): each big above his littles, lines between them. Several lines (a frat family) sit side
// by side. Scrolls sideways when wide. Dashed = in his draft, not on the tree yet. A, B, C and D's hand tuning
// (t.layout) moves people; see layout.js.
export default function TreeCanvas({ roots, t, focus, me, onPick, frat }) {
  const box = useRef();
  const lay = useMemo(() => layoutTree(roots, t, t.layout), [roots, t]);
  useEffect(() => {
    const p = lay.pos.get(focus), el = box.current;
    if (p && el) el.scrollLeft = Math.max(0, p.x + W / 2 - el.clientWidth / 2);
  }, [focus, lay]);
  return (
    <div className={`ft-canvas${frat ? ' frat' : ''}`} ref={box}>
      <TreeDraw lay={lay} t={t} focus={focus} me={me} onPick={onPick} />
    </div>
  );
}

// The drawing itself (also used full screen, where taps are handled by the zoom layer through data-k).
export function TreeDraw({ lay, t, focus, me, sel, onPick }) {
  return (
    <div className="ft-draw" style={{ width: lay.width, height: lay.height }}>
      {lay.labeled && lay.rows.map((r, i) => (
        <div key={i} className={`ft-row${i % 2 ? " alt" : ""}`} style={{ top: r.y, height: r.h }}>{r.short && <i title={r.name}>{r.short}</i>}</div>
      ))}
      <svg width={lay.width} height={lay.height} className="ft-lines">
        {lay.lines.map((l) => <path key={l.key} className={l.pending ? 'pending' : undefined} d={l.d} />)}
      </svg>
      {[...lay.pos].map(([k, p]) => {
        const per = t.byKey.get(k);
        return (
          <button key={k} data-k={k} className={`ft-node${k === focus ? ' focus' : ''}${k === me ? ' me' : ''}${per.user_id ? '' : ' typed'}${per.pending ? ' pending' : ''}${k === sel ? ' sel' : ''}`}
            style={{ left: p.x, top: p.y, width: W, height: H }} onClick={onPick ? () => onPick(k) : undefined}>
            {per.pending && <i className="ft-node-tag">Pending</i>}
            <b>{per.name}</b><span>{per.pc || ' '}</span>
          </button>
        );
      })}
    </div>
  );
}

export const lineSize = (t, k) => 1 + (t.kids.get(k) || []).reduce((s, c) => s + lineSize(t, c), 0);

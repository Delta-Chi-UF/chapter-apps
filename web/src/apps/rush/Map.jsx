import React, { useRef, useState } from 'react';
import { cls } from '../../lib.js';
import { MAP_W, MAP_H, DEFAULT_LAYOUT } from '../../../../shared/rush.js';
import './rush.css';

const pct = (r) => ({ left: `${(r.x / MAP_W) * 100}%`, top: `${(r.y / MAP_H) * 100}%`, width: `${(r.w / MAP_W) * 100}%`, height: `${(r.h / MAP_H) * 100}%` });

// The house, drawn from the saved layout. `children(room)` fills a room; `onDrop(room, pnmId)` makes rooms drop targets.
export function HouseMap({ layout, children, onDrop, onPick, selected, canDrop, edit }) {
  const [over, setOver] = useState(null);
  const box = useRef(null);
  return (
    <div className="rmap" ref={box}>
      {layout.map((r) => {
        const target = onDrop && (!canDrop || canDrop(r));
        const drop = target ? {
          onDragOver: (e) => { e.preventDefault(); setOver(r.id); },
          onDragLeave: () => setOver((o) => (o === r.id ? null : o)),
          onDrop: (e) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData('text/plain')); if (id) onDrop(r, id); },
        } : {};
        return (
          <div key={r.id} className={cls('rroom', r.kind, r.use && `use-${r.use}`, over === r.id && 'over', selected === r.id && 'sel', onPick && 'tap')}
            style={pct(r)} {...drop} {...(edit ? edit.handlers(r, box) : {})} onClick={onPick ? () => onPick(r) : undefined}>
            <span className="rroom-label">{r.label}</span>
            {r.title && <span className="rroom-title">{r.title}</span>}
            {children && children(r)}
            {edit && selected === r.id && <span className="rroom-grip" {...edit.grip(r, box)} />}
          </div>
        );
      })}
    </div>
  );
}

const KINDS = [['room', 'Room'], ['common', 'Common room'], ['hall', 'Hall'], ['deck', 'Deck'], ['yard', 'Yard']];
const USES = [['', 'Nothing special'], ['screening', 'Screening interview room'], ['tiebreak', 'Tiebreak room'], ['waiting', 'Waiting room (accepted, until the bell)'], ['bid', 'Bid room']];
const snap = (n) => Math.round(n / 2) * 2;

// Drag rooms to move them, drag the corner dot to resize, tap one to rename it or give it a job.
export function MapEditor({ initial, onSave, saving }) {
  const [layout, setLayout] = useState(initial);
  const [sel, setSel] = useState(null);
  const [dirty, setDirty] = useState(false);
  const drag = useRef(null);
  const patch = (id, p) => { setLayout((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r))); setDirty(true); };
  const room = layout.find((r) => r.id === sel);

  const begin = (mode) => (r, box) => ({
    onPointerDown: (e) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setSel(r.id);
      drag.current = { mode, id: r.id, sx: e.clientX, sy: e.clientY, r: { ...r }, scale: MAP_W / box.current.getBoundingClientRect().width };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== r.id || d.mode !== mode) return;
      const dx = (e.clientX - d.sx) * d.scale, dy = (e.clientY - d.sy) * d.scale;
      if (mode === 'move') patch(r.id, { x: snap(d.r.x + dx), y: snap(d.r.y + dy) });
      else patch(r.id, { w: Math.max(20, snap(d.r.w + dx)), h: Math.max(20, snap(d.r.h + dy)) });
    },
    onPointerUp: () => { drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
  });

  const add = () => {
    const id = `x${Date.now().toString(36)}`;
    setLayout((l) => [...l, { id, label: 'New room', title: '', x: 300, y: 440, w: 80, h: 60, kind: 'room', use: '' }]);
    setSel(id); setDirty(true);
  };
  const remove = () => { setLayout((l) => l.filter((r) => r.id !== sel)); setSel(null); setDirty(true); };
  // Later rooms draw on top, so "bring to front" is moving it to the end.
  const front = () => { setLayout((l) => [...l.filter((r) => r.id !== sel), l.find((r) => r.id === sel)]); setDirty(true); };

  return (
    <div className="rmaped">
      <div className="rmaped-map">
        <HouseMap layout={layout} selected={sel} edit={{ handlers: begin('move'), grip: begin('size') }} />
      </div>
      <div className="rmaped-side">
        <div className="btn-row">
          <button className="btn sm secondary" onClick={add}>Add a room</button>
          <button className="btn sm" disabled={!dirty || saving} onClick={() => onSave(layout).then((ok) => ok && setDirty(false))}>{saving ? 'Saving…' : dirty ? 'Save map' : 'Saved'}</button>
        </div>
        {!room ? <div className="list-foot" style={{ margin: '14px 4px' }}>Drag a room to move it. Tap one to rename it, resize it from the corner dot, or give it a job for rush night.</div> : (
          <>
            <div className="list-title">{room.label || 'Room'}</div>
            <div className="list">
              <label className="row"><span className="label">Name</span><input value={room.label} maxLength={40} onChange={(e) => patch(room.id, { label: e.target.value })} /></label>
              <label className="row"><span className="label">Looks like</span>
                <select value={room.kind} onChange={(e) => patch(room.id, { kind: e.target.value })}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label className="row"><span className="label">Rush job</span>
                <select value={room.use} onChange={(e) => patch(room.id, { use: e.target.value })}>{USES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              {room.use && <label className="row"><span className="label">Job name</span><input value={room.title} maxLength={40} placeholder="Screening 1" onChange={(e) => patch(room.id, { title: e.target.value })} /></label>}
            </div>
            <div className="btn-row">
              <button className="btn sm secondary" onClick={front}>Bring to front</button>
              <button className="btn sm danger" onClick={remove}>Delete room</button>
            </div>
          </>
        )}
        <button className="btn sm secondary" style={{ marginTop: 18 }} onClick={() => { setLayout(DEFAULT_LAYOUT); setSel(null); setDirty(true); }}>Reset to the original map</button>
      </div>
    </div>
  );
}

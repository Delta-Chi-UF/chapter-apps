import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { TreeDraw } from './Canvas.jsx';
import { famBg } from './Frat.jsx';
import { layoutTree, orderedKids } from './layout.js';

// A frat family full screen: pinch to zoom, drag to move, Fit shows the whole family. Sideways turns the drawing
// so he can turn the phone and take a landscape screenshot (the app itself stays portrait). Tapping the background
// hides the buttons for a clean screenshot. A, B and C get Arrange: tap a brother, move him and his line, spread his
// littles, lengthen the lines down to them, change their order; Save writes one undoable history row.
const STEP = { dx: 20, gap: 16, down: 16 };
const MAX_S = 3;
const LIMIT = { dx: [-5000, 5000], gap: [-10, 1000], down: [-20, 800] }; // same limits as the server

export default function FullTree({ fam, roots, t, d, startArrange, onClose, onSaved }) {
  const { toast } = useApp();
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [side, setSide] = useState(false);
  const [ui, setUi] = useState(true);
  const [arr, setArr] = useState(!!startArrange && d.can_review);
  const [adj, setAdj] = useState(() => ({ ...(t.layout || {}) }));
  const [local, setLocal] = useState(false); // keep showing what he saved until the reload brings it back
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({ s: 1, x: 0, y: 0 });
  const vRef = useRef(v); vRef.current = v;
  const box = useRef();

  useEffect(() => { if (!arr) { setAdj({ ...(t.layout || {}) }); setLocal(false); } }, [t.layout]); // eslint-disable-line
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    const stop = (e) => e.preventDefault(); // iPhone's own page pinch
    document.addEventListener('gesturestart', stop);
    return () => { window.removeEventListener('resize', on); document.removeEventListener('gesturestart', stop); };
  }, []);

  const portrait = vp.h > vp.w;
  const turned = side && portrait;
  const bw = turned ? vp.h : vp.w, bh = turned ? vp.w : vp.h;
  const lay = useMemo(() => layoutTree(roots, t, arr || local ? adj : t.layout), [roots, t, adj, arr, local]);

  const fitS = () => Math.min(bw / lay.width, (bh - 40) / lay.height, 1.5) * 0.94;
  const fit = () => {
    const s = fitS();
    setV({ s, x: (bw - lay.width * s) / 2, y: Math.max(20, (bh - lay.height * s) / 2) });
  };
  useLayoutEffect(fit, [turned, bw, bh]); // eslint-disable-line

  // Screen point -> point inside the (maybe turned) box.
  const local2 = (cx, cy) => (turned ? { x: cy, y: vp.w - cx } : { x: cx, y: cy });
  const g = useRef({ pts: new Map(), base: null, moved: 0 });
  const rebase = () => {
    const pts = [...g.current.pts.values()];
    const cur = vRef.current;
    if (pts.length >= 2) {
      const [a, b] = pts;
      g.current.base = { v: cur, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    } else if (pts.length === 1) g.current.base = { v: cur, p: pts[0] };
    else g.current.base = null;
  };
  const clampS = (s) => Math.max(Math.min(fitS(), 1) * 0.6, Math.min(MAX_S, s));
  const down = (e) => {
    try { box.current.setPointerCapture(e.pointerId); } catch { /* a finger the browser no longer tracks */ }
    g.current.pts.set(e.pointerId, local2(e.clientX, e.clientY));
    if (g.current.pts.size === 1) { g.current.moved = 0; g.current.target = e.target; } // capture makes the release land on the layer
    g.current.drag = null;
    // Arrange: a finger down on a brother drags him (and his line) sideways instead of moving the view.
    const node = arr && g.current.pts.size === 1 && e.target.closest && e.target.closest('[data-k]');
    if (node && /^[up]:\d+$/.test(node.dataset.k)) {
      const k = node.dataset.k, start = a(k).dx || 0, p = lay.pos.get(k), bg = lay.pos.get(lay.parent.get(k));
      g.current.drag = { k, start, x0: g.current.pts.get(e.pointerId).x, snap: p && bg ? start + (bg.x - p.x) : null };
    }
    rebase();
  };
  const move = (e) => {
    if (!g.current.pts.has(e.pointerId)) return;
    g.current.pts.set(e.pointerId, local2(e.clientX, e.clientY));
    const pts = [...g.current.pts.values()], b = g.current.base;
    if (!b) return;
    if (pts.length >= 2 && b.mid) {
      const [p, q] = pts;
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const s = clampS(b.v.s * (Math.hypot(p.x - q.x, p.y - q.y) / b.dist));
      const sx = (b.mid.x - b.v.x) / b.v.s, sy = (b.mid.y - b.v.y) / b.v.s;
      g.current.moved = 99;
      setV({ s, x: mid.x - sx * s, y: mid.y - sy * s });
    } else if (pts.length === 1 && g.current.drag) {
      const dr = g.current.drag, s = vRef.current.s;
      g.current.moved = Math.max(g.current.moved, Math.abs(pts[0].x - dr.x0));
      if (g.current.moved <= 6) return;
      let dx = Math.round(dr.start + (pts[0].x - dr.x0) / s);
      if (dr.snap != null && Math.abs(dx - dr.snap) * s < 14) dx = dr.snap; // snaps right under his big
      dx = Math.max(LIMIT.dx[0], Math.min(LIMIT.dx[1], dx));
      if (sel !== dr.k) setSel(dr.k);
      setAdj((m) => ({ ...m, [dr.k]: { ...(m[dr.k] || {}), dx } }));
    } else if (pts.length === 1 && b.p) {
      const dx = pts[0].x - b.p.x, dy = pts[0].y - b.p.y;
      g.current.moved = Math.max(g.current.moved, Math.hypot(dx, dy));
      setV({ ...b.v, x: b.v.x + dx, y: b.v.y + dy });
    }
  };
  const up = (e) => {
    if (!g.current.pts.has(e.pointerId)) return;
    const single = g.current.pts.size === 1;
    g.current.pts.delete(e.pointerId);
    if (g.current.pts.size !== 1) g.current.drag = null;
    rebase();
    if (!single || g.current.moved > 8 || e.type === 'pointercancel') return;
    const el = g.current.target, node = el && el.closest && el.closest('[data-k]');
    if (arr) setSel(node ? node.dataset.k : null);
    else setUi((u) => !u);
  };
  useEffect(() => {
    const el = box.current;
    const wheel = (e) => {
      e.preventDefault();
      const p = local2(e.clientX, e.clientY), cur = vRef.current;
      const s = clampS(cur.s * Math.exp(-e.deltaY / 300));
      setV({ s, x: p.x - ((p.x - cur.x) / cur.s) * s, y: p.y - ((p.y - cur.y) / cur.s) * s });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ----- Arrange -----
  const a = (k) => adj[k] || {};
  const bump = (k, field, by) => setAdj((m) => {
    const [lo, hi] = LIMIT[field], n = Math.max(lo, Math.min(hi, ((m[k] || {})[field] || 0) + by));
    return { ...m, [k]: { ...(m[k] || {}), [field]: n } };
  });
  const big = sel && lay.parent.get(sel);
  const sibs = big ? orderedKids(t, adj, big) : [];
  const reorder = (by) => {
    const i = sibs.indexOf(sel), j = i + by;
    if (i < 0 || j < 0 || j >= sibs.length) return;
    const list = [...sibs];
    [list[i], list[j]] = [list[j], list[i]];
    setAdj((m) => { const n = { ...m }; list.forEach((c, o) => { n[c] = { ...(n[c] || {}), ord: o }; }); return n; });
  };
  // Line him up exactly: under his big (his whole line moves), or over one of his littles (only he moves).
  const xOf = (k) => (lay.pos.get(k) || {}).x;
  const underBig = () => {
    const delta = Math.round(xOf(big) - xOf(sel));
    setAdj((m) => ({ ...m, [sel]: { ...(m[sel] || {}), dx: ((m[sel] || {}).dx || 0) + delta } }));
  };
  const overLittle = (c) => {
    const delta = Math.round(xOf(c) - xOf(sel));
    setAdj((m) => {
      const n = { ...m, [sel]: { ...(m[sel] || {}), dx: ((m[sel] || {}).dx || 0) + delta } };
      for (const k of t.kids.get(sel) || []) if (lay.parent.get(k) === sel) n[k] = { ...(n[k] || {}), dx: ((n[k] || {}).dx || 0) - delta };
      return n;
    });
  };
  const littles = sel ? orderedKids(t, adj, sel).filter((c) => lay.parent.get(c) === sel) : [];
  const first = (k) => ((t.byKey.get(k) || {}).name || '').split(' ')[0];
  const resetHim = (k) => setAdj((m) => { const n = { ...m }; delete n[k]; return n; });
  const resetAll = () => setAdj((m) => { const n = { ...m }; for (const k of lay.pos.keys()) delete n[k]; return n; });
  const norm = (r) => ({ dx: (r && r.dx) || 0, gap: (r && r.gap) || 0, down: (r && r.down) || 0, ord: r && r.ord != null ? r.ord : null });
  const changes = useMemo(() => {
    const was = t.layout || {};
    return [...new Set([...Object.keys(adj), ...Object.keys(was)])].filter((k) => /^[up]:\d+$/.test(k))
      .map((k) => ({ key: k, ...norm(adj[k]) })).filter((r) => JSON.stringify(norm(r)) !== JSON.stringify(norm(was[r.key])));
  }, [adj, t.layout]);
  const cancel = () => { setAdj({ ...(t.layout || {}) }); setArr(false); setSel(null); };
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/tree/layout', { method: 'PUT', body: { rows: changes, family_id: fam.id } });
      toast('Saved. Everyone sees it now.');
      setLocal(true); setArr(false); setSel(null);
      onSaved();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const selP = sel && t.byKey.get(sel);
  const hasKids = sel && (t.kids.get(sel) || []).length > 0;

  const boxStyle = {
    ...famBg(fam),
    ...(turned ? { position: 'fixed', top: 0, left: vp.w, width: vp.h, height: vp.w, transform: 'rotate(90deg)', transformOrigin: 'top left' }
      : { position: 'fixed', inset: 0 }),
  };
  return createPortal(
    <div className="ft ft-full" style={boxStyle}>
      <div className="ft-full-touch" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="ft-canvas frat ft-full-stage" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }}>
          <TreeDraw lay={lay} t={t} me={d.me} sel={arr ? sel : null} />
        </div>
      </div>
      {(ui || arr) && (
        <div className={`ft-full-ui${turned ? ' turned' : ''}`}>
          <div className="ft-full-top">
            {arr ? (
              <>
                <button className="ft-fbtn" onClick={cancel}>Cancel</button>
                <span className="ft-chip big">Arrange {fam.name}</span>
                <button className="ft-fbtn strong" disabled={busy || !changes.length} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              </>
            ) : (
              <>
                <button className="ft-fbtn strong" onClick={onClose}>Done</button>
                <span className="grow" />
                <button className="ft-fbtn" onClick={fit}>Fit</button>
                {(portrait || side) && <button className="ft-fbtn" onClick={() => setSide((s) => !s)}>{side ? 'Upright' : 'Sideways'}</button>}
                {d.can_review && <button className="ft-fbtn" onClick={() => { setArr(true); setUi(true); }}>Arrange</button>}
              </>
            )}
          </div>
          {!arr && (
            <div className="ft-full-hint">
              <span className="ft-chip">{turned ? 'Turn your phone sideways. ' : ''}Pinch to zoom · tap the background to hide the buttons for a screenshot</span>
            </div>
          )}
          {arr && (
            <div className="ft-arrange">
              {!selP ? (
                <>
                  <p>Drag a brother left or right to move him and his line (he snaps right under his big). Tap him for more: line him up, spread his littles, longer lines. Drag the background or pinch to look around.</p>
                  <button className="ft-abtn wide" onClick={resetAll}>Put this family back the way the app draws it</button>
                </>
              ) : (
                <>
                  <div className="ft-arrange-name"><b>{selP.name}</b><button className="ft-abtn" onClick={() => setSel(null)}>Done with him</button></div>
                  {(big || littles.length > 0) && (
                    <div className="ft-lineup">
                      <span>Line him up</span>
                      {big && <button className="ft-abtn" onClick={underBig}>Under his big, {first(big)}</button>}
                      {littles.slice(0, 6).map((c) => <button key={c} className="ft-abtn" onClick={() => overLittle(c)}>Over {first(c)}</button>)}
                    </div>
                  )}
                  <Row label="Move him and his line" a={['◀ Left', () => bump(sel, 'dx', -STEP.dx)]} b={['Right ▶', () => bump(sel, 'dx', STEP.dx)]} />
                  {hasKids && <Row label="Space between his littles" a={['Closer', () => bump(sel, 'gap', -STEP.gap)]} b={['Wider', () => bump(sel, 'gap', STEP.gap)]}
                    aOff={(a(sel).gap || 0) <= -10} />}
                  {hasKids && <Row label="Lines down to his littles" a={['Shorter', () => bump(sel, 'down', -STEP.down)]} b={['Longer', () => bump(sel, 'down', STEP.down)]}
                    aOff={(a(sel).down || 0) <= -20} />}
                  {sibs.length > 1 && <Row label="His spot among his big's littles" a={['◀ Earlier', () => reorder(-1)]} b={['Later ▶', () => reorder(1)]}
                    aOff={sibs.indexOf(sel) === 0} bOff={sibs.indexOf(sel) === sibs.length - 1} />}
                  <button className="ft-abtn wide" onClick={() => resetHim(sel)}>Put him back the way the app draws him</button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}

function Row({ label, a, b, aOff, bOff }) {
  return (
    <div className="ft-arow">
      <span>{label}</span>
      <button className="ft-abtn" disabled={aOff} onClick={a[1]}>{a[0]}</button>
      <button className="ft-abtn" disabled={bOff} onClick={b[1]}>{b[0]}</button>
    </div>
  );
}

import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { cls, haptic, hapticSwitch, isIOS } from './lib.js';
import { bindSwipe, setStyle, rubber as rubberTo, commits, after, reduced, MS, NO_DRAG } from './gesture.js';
import { spring, project, rubber, atEdge, attachDrag, reduceMotion, SMOOTH, QUICK } from './motion.js';
import { fmtMinutes } from '../../shared/time.js';

const P = {
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  bell: 'M18 16v-5a6 6 0 10-12 0v5l-2 2h16zM10 20a2 2 0 004 0',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  cal: 'M4 7a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 10h16M8 3v4M16 3v4',
  poll: 'M5 20V10M12 20V4M19 20v-7',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  megaphone: 'M4 10v4a1 1 0 001 1h3l8 5V4L8 9H5a1 1 0 00-1 1zM8 15l1.5 5h2.5l-1-5M19 9a4 4 0 010 6',
  tack: 'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7',
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  history: 'M3 12a9 9 0 103-6.7M3 4v5h5M12 7v5l3 2',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 018 0v3',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M18 14a7 7 0 014 7',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
  money: 'M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  key: 'M14 10a4 4 0 11-8 0 4 4 0 018 0zM13 12l8 8M18 17l2-2M16 15l2-2',
  school: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  share: 'M12 3v12M8 7l4-4 4 4M5 12v8h14v-8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7.5h.01',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4v1a4 4 0 003 3.9M17 6h3v1a4 4 0 01-3 3.9',
  beer: 'M5 9h10v10a2 2 0 01-2 2H7a2 2 0 01-2-2zM15 11h2.5a2 2 0 012 2v3a2 2 0 01-2 2H15M5 9a3 3 0 012.4-4.9A3.5 3.5 0 0114 4.5 2.5 2.5 0 0115 9M9 13v4M12 13v4',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  wrench: 'M14.7 6.3a4 4 0 015.2 5.2l-2.6-2.6-2.1.5-.5 2.1 2.6 2.6a4 4 0 01-5.2-5.2L4 16.5 7.5 20l7.6-7.6',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  car: 'M5 17v-6l2.2-5h9.6l2.2 5v6M3 17h18v3H3zM7 20v1.5M17 20v1.5M3 11h18M7.5 14h.01M16.5 14h.01',
  plate: 'M12 20a8 8 0 100-16 8 8 0 000 16zM12 16a4 4 0 100-8 4 4 0 000 8z',
  broom: 'M14 4l-5 9M6 13h6l2 7H4zM7 17v3M10 17v3',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
};

export function Icon({ name, className, size }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className={className} width={size} height={size} aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}

// Each tab provides a layer outside its scroll area. Pages and sheets render there: on iPhone, a fixed
// overlay nested inside a scrolling list moves with that list and can hide its own back button.
export const LayerContext = createContext(null);
function useLayer(node) {
  const layer = useContext(LayerContext);
  return layer ? createPortal(node, layer) : node;
}

// Modal sheet from the bottom (create/edit tasks). It rises on a spring, follows the finger when dragged
// down (from the header, or from the content once it's scrolled to the top), rubber-bands when pulled
// up, and closes on a flick or a long drag. It can be caught again while it's closing.
export function Sheet({ title, onClose, children, full, left = 'Cancel', onLeft, right, onRight, rightDisabled }) {
  const overlay = useRef(), sheet = useRef(), head = useRef(), body = useRef();
  const [close, ctl] = useSheetMotion(overlay, sheet, onClose, 0.35);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  useEffect(() => attachDrag(sheet.current, {
    axis: 'y',
    claim: (e, dx, dy, target) => Math.abs(dy) > Math.abs(dx) &&
      (head.current.contains(target) || (dy > 0 && atEdge(target, sheet.current, 'y'))),
    start: ctl.grab,
    move: ctl.drag,
    end: ctl.release,
  }), [ctl]);
  return useLayer(
    <div ref={overlay} className="overlay" onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={sheet} className={cls('sheet', full && 'full')} role="dialog" aria-label={title}>
        <div className="sheet-head" ref={head}>
          <div className="grabber" />
          <button className="left" onClick={onLeft || (() => close())}>{left}</button>
          <h2>{title}</h2>
          {right && <button className="right" onClick={onRight} disabled={rightDisabled}>{right}</button>}
        </div>
        <div className="sheet-body" ref={body}>{children}</div>
      </div>
    </div>
  );
}

// Shared spring + drag logic for sheets: returns [close(velocity?), controls for attachDrag].
function useSheetMotion(overlay, sheet, onClose, dim) {
  const done = useRef(onClose);
  done.current = onClose;
  const st = useRef({ y: 0, base: 0, anim: null, closing: false });
  const h = () => (sheet.current ? sheet.current.offsetHeight : window.innerHeight) + 24;
  const set = useCallback((y) => {
    st.current.y = y;
    if (!sheet.current) return;
    sheet.current.style.transform = `translate3d(0, ${y}px, 0)`;
    overlay.current.style.setProperty('--dim', (dim * Math.max(0, Math.min(1, 1 - y / h()))).toFixed(3));
  }, [dim]);
  const stop = () => { if (st.current.anim) { st.current.anim.stop(); st.current.anim = null; } };
  const to = useCallback((target, velocity, preset, then) => {
    stop();
    st.current.anim = spring(st.current.y, target, { ...preset, velocity, onUpdate: set, onDone: () => { st.current.anim = null; then && then(); } });
  }, [set]);
  const close = useCallback((velocity = 0) => {
    if (st.current.closing && st.current.anim) return;
    st.current.closing = true;
    to(h(), typeof velocity === 'number' ? velocity : 0, QUICK, () => done.current());
  }, [to]);
  useLayoutEffect(() => {
    set(h());
    to(0, 0, SMOOTH);
    return stop;
  }, [set, to]);
  const ctl = useMemo(() => ({
    grab: () => { stop(); st.current.closing = false; st.current.base = st.current.y; },
    drag: (d) => { const y = st.current.base + d; set(y < 0 ? rubber(y, h()) : y); },
    release: (d, v) => {
      const y = st.current.y;
      if (y > 0 && y + project(v) > h() * 0.45 && v > -100) close(Math.max(v, 0));
      else { st.current.closing = false; to(0, v, SMOOTH); }
    },
  }), [set, to, close]);
  return [close, ctl];
}

// Pushed page (drill-down). Slides in on a spring while the screen underneath moves a third of the
// way left and dims. Swipe right anywhere on the page to go back (like iOS 26): it follows the finger,
// a flick is enough, and a swipe can catch the page while it's still moving.
export function Page({ title, back = 'Back', onBack, right, children }) {
  const el = useRef(), shade = useRef();
  const done = useRef(onBack);
  done.current = onBack;
  const st = useRef({ x: 0, base: 0, anim: null, under: [] });
  const w = () => window.innerWidth;
  const set = useCallback((x) => {
    st.current.x = x;
    if (!el.current) return;
    const p = Math.max(0, Math.min(1, 1 - x / w()));
    el.current.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
    shade.current.style.opacity = (0.12 * p).toFixed(3);
    const off = -0.3 * w() * p;
    for (const u of st.current.under) u.style.transform = off ? `translate3d(${off}px, 0, 0)` : '';
  }, []);
  const stop = () => { if (st.current.anim) { st.current.anim.stop(); st.current.anim = null; } };
  const to = useCallback((target, velocity, preset, then) => {
    stop();
    st.current.anim = spring(st.current.x, target, { ...preset, velocity, onUpdate: set, onDone: () => { st.current.anim = null; then && then(); } });
  }, [set]);
  const close = useCallback((velocity = 0) => {
    to(w(), typeof velocity === 'number' ? velocity : 0, QUICK, () => { clearUnder(st.current.under); done.current(); });
  }, [to]);
  useLayoutEffect(() => {
    st.current.under = underlay(el.current);
    if (reduceMotion()) { set(0); return () => clearUnder(st.current.under); }
    set(w());
    to(0, 0, SMOOTH);
    return () => { stop(); clearUnder(st.current.under); };
  }, [set, to]);
  useEffect(() => attachDrag(el.current, {
    axis: 'x',
    claim: (e, dx, dy, target) => dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.2 && atEdge(target, el.current, 'x'),
    start: () => { stop(); st.current.base = st.current.x; },
    move: (d) => { const x = st.current.base + d; set(x < 0 ? rubber(x, w(), 0.3) : x); },
    end: (d, v) => {
      const x = st.current.x;
      if (x + project(v) > w() * 0.5 && v > -100) close(Math.max(v, 0));
      else to(0, v, SMOOTH);
    },
  }), [set, to, close]);
  return useLayer(
    <>
      <div className="push-shade" ref={shade} />
      <div className="push-page" ref={el}>
        <div className="navbar">
          <button className="nav-back" onClick={() => close()}><Icon name="left" />{back}</button>
          <div className="nav-title">{title}</div>
          <div className="nav-right">{right}</div>
        </div>
        <div className="scroll page"><div className="page-pad scroll-inner">{children}</div></div>
      </div>
    </>
  );
}

// A list row with swipe actions, like Mail. right = what swiping right does, left = swiping left:
// { label, icon, tone: 'good' | 'bad' | 'accent', run, keep }. Past the line the action's icon grows; let go
// (or flick) and it runs. keep: the row springs back first (for actions that open a sheet), else it slides away.
export function SwipeRow({ children, right, left, className }) {
  const wrap = useRef(null), front = useRef(null), ra = useRef(null), la = useRef(null);
  const acts = useRef({ right, left });
  acts.current = { right, left };
  useEffect(() => {
    const w = wrap.current;
    let armed = false;
    const show = (d) => {
      const a = d > 0 ? ra.current : la.current, other = d > 0 ? la.current : ra.current;
      if (other) other.style.opacity = '0';
      if (!a) return;
      a.style.opacity = '1';
      const on = Math.abs(d) > w.offsetWidth * 0.35;
      if (on !== armed) { armed = on; a.classList.toggle('armed', on); if (on) haptic(); }
    };
    const reset = (ms) => {
      setStyle(front.current, { transform: '' }, ms);
      armed = false;
      for (const a of [ra.current, la.current]) if (a) { a.classList.remove('armed'); setStyle(a, { opacity: '0' }, ms); }
    };
    return bindSwipe(w, {
      axis: 'x',
      start: (t, e) => !e.target.closest(NO_DRAG),
      move: (d) => {
        const act = d > 0 ? acts.current.right : acts.current.left;
        setStyle(front.current, { transform: `translateX(${act ? d : rubberTo(d, 28)}px)` });
        if (act) show(d);
      },
      end: (d, v) => {
        const act = d > 0 ? acts.current.right : acts.current.left;
        if (!act || !commits(d, v, w.offsetWidth || 1)) { reset(MS); return; }
        if (act.keep) { reset(MS); after(120, act.run); return; }
        setStyle(front.current, { transform: `translateX(${d > 0 ? 105 : -105}%)` }, 220);
        after(220, () => Promise.resolve(act.run()).catch(() => {}).finally(() => reset(MS)));
      },
    });
  }, []);
  return (
    <div ref={wrap} className={cls('swipe', className)} data-swipe>
      {right && <div ref={ra} className={`swipe-act r ${right.tone || 'good'}`}><Icon name={right.icon} /><span>{right.label}</span></div>}
      {left && <div ref={la} className={`swipe-act l ${left.tone || 'bad'}`}><span>{left.label}</span><Icon name={left.icon} /></div>}
      <div ref={front} className="swipe-front">{children}</div>
    </div>
  );
}

// Pull down at the top of a screen to refresh. The content follows the finger with resistance; past the line it
// holds while onRefresh() runs, then springs back.
export function PullRefresh({ onRefresh, children }) {
  const wrap = useRef(null), spin = useRef(null), run = useRef(onRefresh);
  run.current = onRefresh;
  useEffect(() => {
    const scroller = wrap.current && wrap.current.closest('.scroll');
    if (!scroller) return undefined;
    let busy = false;
    const pull = (y) => rubberTo(Math.max(0, y), 150);
    return bindSwipe(scroller, {
      axis: 'y',
      start: (t, e) => !busy && scroller.scrollTop <= 0 && !e.target.closest(`${NO_DRAG}, .layer`),
      allow: (dx, dy) => dy > 0 && scroller.scrollTop <= 0,
      move: (d) => {
        const y = pull(d);
        setStyle(wrap.current, { transform: `translateY(${y}px)` });
        setStyle(spin.current, { opacity: String(Math.min(1, y / 60)), transform: `rotate(${y * 4}deg)` });
      },
      end: (d) => {
        if (pull(d) < 64) {
          setStyle(wrap.current, { transform: '' }, MS);
          setStyle(spin.current, { opacity: '0' }, MS);
          return;
        }
        busy = true;
        haptic();
        setStyle(wrap.current, { transform: 'translateY(52px)' }, MS);
        spin.current.classList.add('on');
        Promise.resolve(run.current()).catch(() => {}).finally(() => {
          busy = false;
          spin.current && spin.current.classList.remove('on');
          setStyle(wrap.current, { transform: '' }, MS);
          setStyle(spin.current, { opacity: '0' }, MS);
        });
      },
    });
  }, []);
  return (
    <div ref={wrap} className="pull">
      <div ref={spin} className="pull-spin" aria-hidden="true" />
      {children}
    </div>
  );
}

// A number that counts up to its value (eased), for the one big figure on a screen. Skipped under reduced motion.
export function useCountUp(value, ms = 700) {
  const [v, setV] = useState(() => (reduced() ? value : 0));
  const from = useRef(reduced() ? value : 0);
  useEffect(() => {
    if (reduced()) { setV(value); from.current = value; return undefined; }
    const a = from.current, t0 = performance.now();
    let id = 0;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(a + (value - a) * e));
      if (k < 1) id = requestAnimationFrame(step); else from.current = value;
    };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(id); };
  }, [value, ms]);
  return v;
}

// What sits under a pushed page: the page before it in the same layer, or the tab's own screen.
function underlay(page) {
  const layer = page && page.parentElement;
  if (!layer || !layer.classList.contains('layer')) return [];
  for (let n = page.previousElementSibling; n; n = n.previousElementSibling) {
    if (n.classList.contains('push-page')) return [n];
  }
  const screen = layer.parentElement;
  return screen ? [...screen.children].filter((c) => c !== layer) : [];
}
function clearUnder(list) { for (const u of list) u.style.transform = ''; }

// Top-level tab screen with an iOS large title that shrinks into the bar on scroll and stretches a
// little when the list is pulled down past the top.
export function Screen({ title, right, children }) {
  const [small, setSmall] = useState(false);
  const big = useRef();
  const onScroll = (e) => {
    const top = e.currentTarget.scrollTop;
    setSmall(top > 30);
    if (big.current) big.current.style.transform = top < 0 ? `scale(${1 + Math.min(0.12, -top / 700)})` : '';
  };
  return (
    <>
      <div className={cls('navbar tabnav', small && 'scrolled')}>
        <div className="nav-back" />
        <div className="nav-title">{title}</div>
        <div className="nav-right">{right}</div>
      </div>
      <div className="scroll page" onScroll={onScroll}>
        <div className="scroll-inner">
          <h1 className="large-title" ref={big}>{title}</h1>
          <div className="page-pad">{children}</div>
        </div>
      </div>
    </>
  );
}

export function ActionSheet({ title, options, onClose }) {
  const overlay = useRef(), sheet = useRef();
  const [close] = useSheetMotion(overlay, sheet, onClose, 0.35);
  const pick = (o) => { close(); setTimeout(o.onClick, 0); };
  return useLayer(
    <div ref={overlay} className="overlay" onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={sheet} className="action-sheet">
        <div className="action-group">
          {title && <div className="title">{title}</div>}
          {options.map((o) => (
            <button key={o.label} className={o.destructive ? 'destructive' : ''} onClick={() => pick(o)}>{o.label}</button>
          ))}
        </div>
        <div className="action-group"><button className="cancel" onClick={() => close()}>Cancel</button></div>
      </div>
    </div>
  );
}

// A control that gives a haptic tick when tapped. On iPhone it's a <label> for the app's hidden native
// switch: since iOS 26.5 only a real finger tap on a switch makes the Taptic Engine fire, so script
// haptics are silent. Elsewhere it's a plain button that vibrates.
export function Tap({ onClick, className, children, disabled, ...rest }) {
  if (!isIOS) {
    return <button type="button" className={className} disabled={disabled} onClick={(e) => { haptic(); onClick && onClick(e); }} {...rest}>{children}</button>;
  }
  return (
    <label htmlFor={disabled ? undefined : hapticSwitch()} role={rest.role || 'button'} tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined} className={cls(className, 'tap-label')} {...rest}
      onClick={(e) => { if (!disabled && onClick) onClick(e); }}
      onKeyDown={(e) => { if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(e); } }}>
      {children}
    </label>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  return <Tap role="switch" aria-checked={!!checked} aria-label={label} className={cls('toggle', checked && 'on')} disabled={disabled}
    onClick={() => onChange(!checked)} />;
}

export function Segmented({ options, value, onChange }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value));
  return (
    <div className="seg" role="tablist" style={{ '--n': options.length, '--i': i }}>
      <span className="seg-thumb" />
      {options.map(([v, label]) => (
        <Tap key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''}
          onClick={() => { if (v !== value) onChange(v); }}>{label}</Tap>
      ))}
    </div>
  );
}

export function Avatar({ user, size = 40 }) {
  const initials = (user && user.name ? user.name : '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {user && user.photo_url ? <img src={user.photo_url} alt="" /> : initials}
    </span>
  );
}

// Press and hold to confirm risky actions.
export function HoldButton({ label, onConfirm, ms = 1500, className = 'btn' }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef();
  const start = (e) => {
    e.preventDefault();
    setHolding(true);
    timer.current = setTimeout(() => { setHolding(false); onConfirm(); }, ms);
  };
  const stop = () => { clearTimeout(timer.current); setHolding(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button className={cls(className, 'hold', holding && 'holding')} style={{ '--ms': `${ms}ms` }}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>
      <span className="prog" />
      <span>{holding ? 'Keep holding…' : label}</span>
    </button>
  );
}

export function Spinner() {
  return <div className="spinner" />;
}

export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: undefined, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState((s) => ({ data: s.data, error, loading: false })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload };
}

export function Row({ label, children, onClick, sub, chevron, className, icon }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={cls('row', className)} onClick={onClick} type={onClick ? 'button' : undefined}>
      {icon && <Icon name={icon} className="ico" />}
      <div className="grow">
        <div>{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
      {chevron && <Icon name="right" className="chev" />}
    </Tag>
  );
}

export function timeOptions(from = 0, to = 1440, step = 30) {
  const out = [];
  for (let m = from; m <= to; m += step) out.push([m, m === 1440 ? 'Midnight' : fmtMinutes(m)]);
  return out;
}

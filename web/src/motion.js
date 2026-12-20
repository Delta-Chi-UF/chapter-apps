// Motion helpers that make gestures feel like iOS: springs that keep the finger's speed, flick
// detection by projected landing spot (WWDC18 "Designing Fluid Interfaces"), rubber-banding,
// and an iPhone-style "swipe to dismiss" for sheets and pushed pages. No library.

export const reduceMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Spring presets: duration in seconds, bounce 0–1. Kept short and with no bounce on purpose (Dec 20):
// motion should show where things went and get out of the way (Apple HIG: "brevity and precision").
export const SMOOTH = { duration: 0.34, bounce: 0 };
export const SNAPPY = { duration: 0.3, bounce: 0 };
export const QUICK = { duration: 0.24, bounce: 0 };

// Run a spring from `from` to `to`. `velocity` is in units per second (keep the finger's speed).
// Returns a handle: stop() halts it and returns { value, velocity } so a new gesture can take over.
export function spring(from, to, { duration = 0.5, bounce = 0, velocity = 0, onUpdate, onDone } = {}) {
  if (reduceMotion()) duration = Math.min(duration, 0.2);
  const k = (2 * Math.PI / duration) ** 2; // stiffness for mass 1
  const c = (4 * Math.PI * (1 - Math.max(-1, Math.min(0.9, bounce)))) / duration; // damping
  let x = from - to, v = velocity, last = null, raf = 0, done = false;
  const step = (t) => {
    if (last === null) last = t;
    let dt = Math.min(0.064, (t - last) / 1000);
    last = t;
    // Small fixed sub-steps keep the integration stable on slow frames.
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      v += (-k * x - c * v) * h;
      x += v * h;
      dt -= h;
    }
    const range = Math.max(1, Math.abs(from - to));
    if (Math.abs(x) < range * 0.001 + 0.05 && Math.abs(v) < range * 0.01 + 1) {
      done = true;
      onUpdate && onUpdate(to);
      onDone && onDone();
      return;
    }
    onUpdate && onUpdate(to + x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return {
    stop() {
      cancelAnimationFrame(raf);
      return { value: to + x, velocity: v, done };
    },
  };
}

// Where a flick would coast to, like UIScrollView (normal deceleration 0.998 per ms). v in px/s.
export function project(v, rate = 0.998) {
  return (v / 1000) * rate / (1 - rate);
}

// iOS rubber band: resistance grows the further you pull past the edge.
export function rubber(x, dim, c = 0.55) {
  const s = Math.sign(x), a = Math.abs(x);
  return s * (1 - 1 / ((a * c) / dim + 1)) * dim;
}

// Finger speed from the last ~80 ms of moves, in px/s.
export function tracker() {
  let pts = [];
  return {
    add(p, t = performance.now()) {
      pts.push([p, t]);
      while (pts.length > 2 && t - pts[0][1] > 80) pts.shift();
    },
    velocity() {
      if (pts.length < 2) return 0;
      const [p0, t0] = pts[0], [p1, t1] = pts[pts.length - 1];
      const dt = t1 - t0;
      return dt > 0 ? ((p1 - p0) / dt) * 1000 : 0;
    },
    reset() { pts = []; },
  };
}

// True when every scroll area between the finger and `root` is scrolled to its edge, so a drag
// toward that edge belongs to the sheet or page instead of the list. axis 'y' = top, 'x' = left.
export function atEdge(target, root, axis) {
  for (let el = target; el && el !== root.parentElement; el = el.parentElement) {
    if (el.nodeType !== 1) continue;
    if (el.dataset && el.dataset.nodrag !== undefined) return false;
    const st = getComputedStyle(el);
    if (st.touchAction === 'none' || (axis === 'x' && st.touchAction === 'pan-x')) return false;
    if (axis === 'y') {
      if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(st.overflowY) && el.scrollTop > 0) return false;
    } else if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(st.overflowX) && el.scrollLeft > 0) return false;
    if (el === root) break;
  }
  return true;
}

const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;

// A drag that follows the finger 1:1 along one axis, wired with native listeners so it can stop the
// page from scrolling once it owns the gesture (React's touch listeners are passive).
//   axis: 'x' (positive = right) or 'y' (positive = down)
//   claim(e, dx, dy): return true to take the gesture once the finger has moved ~8px
//   move(d): the finger's distance along the axis (can be negative)
//   end(d, v): released with distance d and velocity v (px/s)
export function attachDrag(el, { axis, claim, move, end, start }) {
  let s = null; // { x, y, owned, t }
  const tr = tracker();
  const pos = (t) => (axis === 'x' ? t.clientX : t.clientY);
  const onStart = (e) => {
    if (e.touches.length !== 1) { s = null; return; }
    const t = e.touches[0];
    s = { x: t.clientX, y: t.clientY, owned: false, dead: false, target: e.target };
    tr.reset();
    tr.add(pos(t));
  };
  const onMove = (e) => {
    if (!s || s.dead) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.owned) {
      if (Math.hypot(dx, dy) < 8) return;
      if (FIELD.test(s.target.tagName) && document.activeElement === s.target && axis === 'x') { s.dead = true; return; }
      if (!claim(e, dx, dy, s.target)) { s.dead = true; return; }
      s.owned = true;
      s.origin = axis === 'x' ? dx : dy;
      start && start();
    }
    if (e.cancelable) e.preventDefault();
    tr.add(pos(t));
    move((axis === 'x' ? dx : dy));
  };
  const onEnd = (e) => {
    if (!s) return;
    const owned = s.owned;
    const t = e.changedTouches[0];
    const d = t ? (axis === 'x' ? t.clientX - s.x : t.clientY - s.y) : 0;
    s = null;
    if (owned) end(d, tr.velocity());
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);
  return () => {
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', onEnd);
  };
}

// Run a DOM change inside a View Transition when the browser has one (Safari 18+, Chrome),
// otherwise just make the change.
export function viewTransition(change, types) {
  if (reduceMotion() || !document.startViewTransition) { change(); return null; }
  try {
    return document.startViewTransition(types ? { update: change, types } : change);
  } catch {
    // Older engines take only a callback.
    return document.startViewTransition(change);
  }
}

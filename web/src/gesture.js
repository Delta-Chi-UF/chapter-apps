// Finger-driven motion for the whole app (Dec 2026, Money app round).
// Rules: the thing under the finger moves 1:1 (styles are written straight to the element inside requestAnimationFrame,
// never through React state), the axis locks after LOCK px, and a release commits on distance OR speed, so a quick
// flick always works. Past an edge the element rubber-bands. Only transform and opacity animate.

export const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'; // the iOS sheet curve (also --spring in native.css)
export const MS = 380;
export const LOCK = 8;
export const FLICK = 0.5; // px per ms

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// iOS-style resistance: the further past the edge, the less it follows. limit = the most it can ever stretch.
export function rubber(x, limit = 120) {
  const s = Math.sign(x), a = Math.abs(x);
  return s * (1 - 1 / ((a * 0.55) / limit + 1)) * limit;
}

// Set styles on one element; `ms` adds a transition for this change only.
export function setStyle(el, styles, ms = 0) {
  if (!el) return;
  const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  el.style.transition = ms && !reduced() ? Object.keys(styles).map((k) => `${kebab(k)} ${ms}ms ${EASE}`).join(', ') : 'none';
  Object.assign(el.style, styles);
}

// Wait for a transition (or the time it should take) before calling fn.
export const after = (ms, fn) => setTimeout(fn, reduced() ? 0 : ms);

// useSwipe-style binding without React: attach to an element, get move/end callbacks.
//   axis: 'x' | 'y'
//   start(touch, event) → false to ignore this touch (e.g. not from the left edge)
//   allow(dx, dy, event) → false to let the browser have it once the axis locks (e.g. list not scrolled to the top)
//   move(d, dx, dy) every frame while dragging; end(d, v) on release (v = px/ms along the axis, signed)
// Returns a function that detaches the listeners.
export function bindSwipe(el, opts) {
  let s = null, raf = 0, last = null;
  const pt = (e) => e.touches[0] || e.changedTouches[0];
  const onStart = (e) => {
    if (e.touches.length > 1) { s = null; return; }
    const t = pt(e);
    if (opts.start && opts.start(t, e) === false) { s = null; return; }
    s = { x: t.clientX, y: t.clientY, axis: null, d: 0, samples: [[performance.now(), 0]] };
  };
  const onMove = (e) => {
    if (!s) return;
    const t = pt(e), dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (s.axis !== opts.axis || (opts.allow && opts.allow(dx, dy, e) === false)) { s = null; return; }
      if (opts.begin) opts.begin();
    }
    if (e.cancelable) e.preventDefault();
    s.d = opts.axis === 'x' ? dx : dy;
    const now = performance.now();
    s.samples.push([now, s.d]);
    while (s.samples.length > 2 && now - s.samples[0][0] > 100) s.samples.shift();
    last = [s.d, dx, dy];
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (last) opts.move(...last); });
  };
  const onEnd = () => {
    if (!s || !s.axis) { s = null; return; }
    cancelAnimationFrame(raf); raf = 0;
    if (last) opts.move(...last);
    const [t0, d0] = s.samples[0], dt = performance.now() - t0;
    const v = dt > 0 ? (s.d - d0) / dt : 0;
    const d = s.d;
    s = null; last = null;
    opts.end(d, v);
  };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd);
  el.addEventListener('touchcancel', onEnd);
  return () => {
    cancelAnimationFrame(raf);
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', onEnd);
  };
}

// Commit rule shared by every gesture: far enough, or flicked hard enough the right way.
export const commits = (d, v, size, frac = 0.35) => Math.abs(d) > size * frac || (Math.abs(v) > FLICK && Math.sign(v) === Math.sign(d) && Math.abs(d) > 12);

// Things a drag should never start from (text being edited, sliders, rows with their own swipe).
export const NO_DRAG = 'textarea, input[type=range], select, [data-no-drag]';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api, store } from '../../lib.js';

// The rush state for this brother's role, refreshed every few seconds while the tab is showing.
// Pushes are only a nudge; this polling is what keeps queues and lists right.
const live = new Set();
export const refreshRush = () => live.forEach((f) => f());

export function useRush(active, ms = 12000) {
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(() => api('/api/rush/state').then((d) => { d.skew = Date.parse(d.now) - Date.now(); setS(d); setError(null); flush(); }).catch(setError), []);
  useEffect(() => {
    if (!active) return undefined;
    reload();
    live.add(reload);
    const tick = () => document.visibilityState === 'visible' && reload();
    const id = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => { live.delete(reload); clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [active, ms, reload]);
  return { s, error, reload };
}

// Ratings outbox. A rating is saved on the phone first and re-sent until the server confirms it,
// so bad house wifi never loses one. `pending` survives closing the app; `sent` covers the gap until the next refresh.
let ob = { pending: store('rush_outbox') || {}, sent: {} };
const subs = new Set();
function emit() {
  store('rush_outbox', ob.pending);
  ob = { pending: { ...ob.pending }, sent: { ...ob.sent } };
  subs.forEach((f) => f());
}
let busy = false;
export async function flush() {
  if (busy || !Object.keys(ob.pending).length) return;
  busy = true;
  try {
    for (const [id, value] of Object.entries(ob.pending)) {
      try {
        await api(`/api/rush/pnms/${id}/rating`, { method: 'PUT', body: { value } });
        ob.sent[id] = value;
        if (ob.pending[id] === value) delete ob.pending[id];
      } catch (e) {
        if (e.status === 404 || e.status === 400) delete ob.pending[id]; // the PNM was removed
      }
    }
  } finally {
    busy = false;
    emit();
  }
}
export function rateLocal(id, value) {
  ob.pending[id] = value;
  emit();
  flush();
}
export function useOutbox() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => ob);
}
export const myRating = (p, box) => box.pending[p.id] || box.sent[p.id] || p.mine || 0;
export const unsent = (p, box) => box.pending[p.id] != null;

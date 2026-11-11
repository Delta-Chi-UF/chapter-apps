import { useEffect, useMemo, useRef } from 'react';
import { api } from '../../lib.js';
import { useLoad } from '../../ui.jsx';
import { compute } from '../../../../shared/dodgebeer.js';

// Both Dodgebeer tabs load the same data. After any change, changed() tells every open copy to refetch.
const subs = new Set();
export const changed = () => subs.forEach((f) => f());

export function useDodge(active) {
  const { data, error, reload } = useLoad(() => api('/api/dodgebeer'), []);
  const first = useRef(true);
  useEffect(() => { subs.add(reload); return () => { subs.delete(reload); }; }, [reload]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (active) reload();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => (data ? compute(data.players, data.games, data.feats) : null), [data]);
  return { data, error, stats };
}

export const TEAM = { a: 'Team Red', b: 'Team Buff' };
export const boardLabel = (k) => (k === 'all' ? 'Overall' : k);
export const canEditGame = (me, g) => me.perms.admin || g.created_by === me.user.id;
export const signed = (n) => { const r = Math.round(n); return `${r >= 0 ? '+' : ''}${r}`; };
export const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
export const pct = (a, b) => (b > 0 ? `${Math.round((100 * a) / b)}%` : '–');
export const streakText = (p) => (p.streak >= 2 ? `🔥 ${p.streak} wins in a row` : p.streak <= -2 ? `${-p.streak} losses in a row` : '');

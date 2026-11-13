import { useEffect, useMemo, useRef } from 'react';
import { api } from '../../lib.js';
import { useLoad } from '../../ui.jsx';
import { toLeague, computeStandings, decided, gameTime } from '../../../../shared/deltadie.js';
import { addDays, dateKey, fmtDate, fmtTime, startOfWeek, todayKey } from '../../../../shared/time.js';

// Both Delta Die tabs load the same data. After any change, changed() tells every open copy to refetch.
const subs = new Set();
export const changed = () => subs.forEach((f) => f());

export function useDie(active) {
  const { data, error, reload } = useLoad(() => api('/api/deltadie'), []);
  const first = useRef(true);
  useEffect(() => { subs.add(reload); return () => { subs.delete(reload); }; }, [reload]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (active) reload();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const L = useMemo(() => {
    if (!data) return null;
    const l = toLeague(data);
    l.me = data.me ? l.players.find((p) => p.id === data.me) || null : null;
    l.commish = !!data.commish;
    l.standings = computeStandings(l);
    return l;
  }, [data]);
  return { L, error };
}

export const whenText = (iso) => (iso ? `${fmtDate(dateKey(iso))} · ${fmtTime(iso)}` : 'Time not set');
export const dayText = (key) => (key ? fmtDate(key) : '');
export const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
export const sgn = (n) => (n > 0 ? `+${n}` : String(n));
export const pctText = (r) => (r.gp ? `${Math.round(r.winPct * 100)}%` : '–');
export const sosText = (x) => (x == null ? '–' : x.toFixed(3).replace(/^0/, ''));
export const thisMonday = () => startOfWeek(todayKey());
export const weekLabel = (monday) => `${fmtDate(monday, { dow: false })} – ${fmtDate(addDays(monday, 6), { dow: false })}`;

export function statusText(g) {
  if (g.status === 'forfeit') return 'Forfeit';
  if (decided(g)) return 'Final';
  if (g.status === 'cancelled') return 'Cancelled';
  if (g.status === 'scheduled') return 'Confirmed';
  if (g.status === 'disputed') return 'Disputed';
  return gameTime(g) ? 'Waiting on answers' : 'Needs a time';
}

// Upcoming first by time; results newest first.
export const byTime = (a, b) => String(gameTime(a) || '9999').localeCompare(String(gameTime(b) || '9999')) || (a.week || 0) - (b.week || 0);
export const byTimeDesc = (a, b) => String(gameTime(b) || b.enteredAt || '').localeCompare(String(gameTime(a) || a.enteredAt || ''));

export const myGames = (L) => (L.me && L.me.teamId ? L.games.filter((g) => g.homeId === L.me.teamId || g.awayId === L.me.teamId) : []);
export function needsMyAnswer(L, g) {
  if (!L.me || decided(g) || g.status === 'cancelled' || !gameTime(g)) return false;
  if (g.homeId !== L.me.teamId && g.awayId !== L.me.teamId) return false;
  const r = (L.approvals[g.id] || {})[L.me.id];
  return !r || r.approved == null;
}
export const noteFor = (L, pid, monday) => L.notes.find((n) => n.player_id === pid && n.week_start === monday) || null;
export const canCaptain = (L, g) => !!L.me && L.teams.some((t) => t.captainId === L.me.id && (t.id === g.homeId || t.id === g.awayId));

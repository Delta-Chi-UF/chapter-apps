// Dodgebeer ratings, used by the app (to show them) and the Worker (for notifications).
// Nothing is stored: ratings are replayed from the full game history, oldest game first,
// so editing or deleting an old game fixes everyone's numbers after it.

export const MODES = ['1v1', '2v2', '3v3'];
export const BOARDS = ['all', ...MODES];
export const START = 1000;               // every brother starts here
export const K = 32;                     // most a game can move a team's rating (before bonuses)
export const FINISH_SHARE = 0.25;        // finished your beer in a loss: gain 25% of what the winners gained
export const KNOCK_BONUS = 5, KNOCK_CAP = 4;         // +5 per beer you knock, counted up to 4 a game
export const KNOCKED_PENALTY = 4, KNOCKED_CAP = 4;   // -4 each time your beer gets knocked, up to 4 a game

const blank = () => ({ knocks: 0, knocked: 0, finished: 0 });
const byTime = (a, b) => (a.played_at < b.played_at ? -1 : a.played_at > b.played_at ? 1 : a.id - b.id);

// players: [{ id, name, ... }]
// games:   [{ id, mode, winner: 'a'|'b', played_at, players: [{ player_id, team, knocks, knocked, finished, shoeys, miles }] }]
// feats:   [{ player_id, type: 'shoey'|'mile' }]  (old counts added from profiles before shoeys and miles moved into games)
// Returns { P: Map(id -> stats), deltas: Map(gameId -> Map(playerId -> overall change)), games: oldest first }.
export function compute(players, games, feats = []) {
  const P = new Map();
  for (const p of players) {
    const o = { ...p, shoeys: 0, miles: 0, r: {}, w: {}, l: {}, s: {}, trend: [START], streak: 0 };
    for (const k of BOARDS) { o.r[k] = START; o.w[k] = 0; o.l[k] = 0; o.s[k] = blank(); }
    P.set(p.id, o);
  }
  for (const f of feats) {
    const p = P.get(f.player_id);
    if (!p) continue;
    if (f.type === 'shoey') p.shoeys++;
    else if (f.type === 'mile') p.miles++;
  }

  const deltas = new Map();
  const list = games.filter((g) => MODES.includes(g.mode)).sort(byTime);
  for (const g of list) {
    const A = g.players.filter((x) => x.team === 'a' && P.has(x.player_id));
    const B = g.players.filter((x) => x.team === 'b' && P.has(x.player_id));
    if (!A.length || !B.length) continue;
    const d = new Map();
    deltas.set(g.id, d);
    const winA = g.winner === 'a';
    for (const key of ['all', g.mode]) {
      // Team rating = the players' average. An upset earns (and costs) more.
      const avg = (side) => side.reduce((s, x) => s + P.get(x.player_id).r[key], 0) / side.length;
      const ea = 1 / (1 + 10 ** ((avg(B) - avg(A)) / 400));
      const gain = K * (winA ? 1 - ea : ea);
      const change = (x, won) =>
        (won ? gain : (x.finished ? FINISH_SHARE * gain : -gain))
        + Math.min(+x.knocks || 0, KNOCK_CAP) * KNOCK_BONUS
        - Math.min(+x.knocked || 0, KNOCKED_CAP) * KNOCKED_PENALTY;
      for (const [side, won] of [[A, winA], [B, !winA]]) {
        for (const x of side) {
          const c = change(x, won);
          P.get(x.player_id).r[key] += c;
          if (key === 'all') d.set(x.player_id, c);
        }
      }
    }
    for (const [side, won] of [[A, winA], [B, !winA]]) {
      for (const x of side) {
        const p = P.get(x.player_id);
        p.shoeys += +x.shoeys || 0;
        p.miles += +x.miles || 0;
        for (const key of ['all', g.mode]) {
          if (won) p.w[key]++; else p.l[key]++;
          p.s[key].knocks += +x.knocks || 0;
          p.s[key].knocked += +x.knocked || 0;
          p.s[key].finished += x.finished ? 1 : 0;
        }
        p.trend.push(p.r.all);
        p.streak = won ? Math.max(0, p.streak) + 1 : Math.min(0, p.streak) - 1;
      }
    }
  }
  return { P, deltas, games: list };
}

export const played = (p, key = 'all') => p.w[key] + p.l[key];

// Brothers with at least one game on that board, best first.
export function ranked(P, key = 'all') {
  return [...P.values()].filter((p) => played(p, key) > 0)
    .sort((a, b) => b.r[key] - a.r[key] || b.w[key] - a.w[key] || a.name.localeCompare(b.name));
}

export function rankOf(P, id, key = 'all') {
  const i = ranked(P, key).findIndex((p) => p.id === id);
  return i < 0 ? null : i + 1;
}

export function tier(p) {
  if (!played(p)) return { id: 'none', name: 'Unranked' };
  const r = p.r.all;
  if (r >= 1080) return { id: 'legend', name: 'Chapter Legend' };
  if (r >= 1030) return { id: 'exec', name: 'Exec Board' };
  if (r >= 970) return { id: 'brother', name: 'Brother' };
  return { id: 'associate', name: 'Associate' };
}

// Delta Die league math: standings, team Elo, strength of schedule, player totals and the playoff bracket.
// Ported formula-for-formula from the old deltadie.netlify.app so every number reads the same after the move.
// Nothing here is stored: it is all recomputed from the games.
//
// L = { config, teams, players, games, stats } with camelCase fields:
//   config  { seasonName, startsOn, weeks, currentWeek, playoffTeams, divisions, locations, bracketLocked, bracketSeeds }
//   teams   [{ id, name, division, color, color2, captainId }]
//   players [{ id, name, teamId, active, role, userId }]
//   games   [{ id, week, homeId, awayId, status, proposedTime, confirmedTime, homeScore, awayScore, isPlayoff, round, slot, enteredAt, ... }]
//   stats   { [gameId]: { [playerId]: { points, assists, errors, fifas } } }

export const GAME_TO = 21;
export const WIN_BY = 2;
export const FORFEIT_MIN = 10;
export const SERIES_BEST_OF = 3;
export const SERIES_NEED = 2;
export const STAT_COLS = [
  { k: 'points', ab: 'PTS', full: 'Points' },
  { k: 'assists', ab: 'AST', full: 'Assists' },
  { k: 'errors', ab: 'ERR', full: 'Errors' },
  { k: 'fifas', ab: 'FIFA', full: 'FIFAs kicked' },
];
export const BRK_CUSTOM = '00000000-0000-0000-0000-000000000000';
export const OPEN = ['assigned', 'scheduled', 'disputed'];

const parse = (s, fb) => { if (s == null || s === '') return fb; try { return JSON.parse(s); } catch { return fb; } };

/** Database rows (as /api/deltadie returns them) → the league shape every function here takes. */
export function toLeague(d) {
  const c = d.config || {};
  const stats = {};
  for (const s of d.stats || []) (stats[s.game_id] = stats[s.game_id] || {})[s.player_id] = { points: s.points, assists: s.assists, errors: s.errors, fifas: s.fifas };
  const approvals = {};
  for (const a of d.approvals || []) {
    (approvals[a.game_id] = approvals[a.game_id] || {})[a.player_id] = { approved: a.approved == null ? null : !!a.approved, at: a.responded_at, counterTime: a.counter_time };
  }
  return {
    config: {
      seasonName: c.season_name || '', startsOn: c.starts_on || null, weeks: c.weeks || 8, currentWeek: c.current_week || 1,
      playoffTeams: c.playoff_teams || 8, divisions: parse(c.divisions, []), locations: parse(c.locations, []),
      bracketLocked: !!c.bracket_locked, bracketSeeds: parse(c.bracket_seeds, null), commishContacts: c.commish_contacts || '',
    },
    teams: (d.teams || []).map((t) => ({ id: t.id, name: t.name, division: t.division, color: t.color, color2: t.color2, captainId: t.captain_id, hasPhoto: !!t.has_photo })),
    players: (d.players || []).map((p) => ({
      id: p.id, name: p.name, email: p.email, role: p.role, active: !!p.active, teamId: p.team_id, userId: p.user_id,
      hasPhoto: !!p.has_photo, photo_url: p.photo_url || null,
    })),
    games: (d.games || []).map((g) => ({
      id: g.id, week: g.week, homeId: g.home_id, awayId: g.away_id, status: g.status, proposedTime: g.proposed_time, confirmedTime: g.confirmed_time,
      location: g.location, playBy: g.play_by, homeScore: g.home_score, awayScore: g.away_score, isPlayoff: !!g.is_playoff, round: g.round, slot: g.slot,
      proposedHome: g.proposed_home, proposedAway: g.proposed_away, proposedBy: g.proposed_by, proposedAt: g.proposed_at,
      enteredBy: g.entered_by, enteredAt: g.entered_at, notes: g.notes,
    })),
    stats, approvals,
    notes: d.notes || [],
    history: (d.history || []).map((h) => ({ id: h.id, archivedAt: h.archived_at, ...parse(h.data, {}) })),
  };
}

const byDesc = (...fns) => (a, b) => { for (const f of fns) { const d = f(b) - f(a); if (d) return d; } return 0; };

export const decided = (g) => (g.status === 'played' || g.status === 'forfeit') && g.homeScore != null && g.awayScore != null;
export const winnerOf = (g) => (decided(g) ? (g.homeScore > g.awayScore ? g.homeId : g.awayId) : null);
export const gameTime = (g) => g.confirmedTime || g.proposedTime || null;

export const teamById = (L, id) => L.teams.find((t) => t.id === id) || null;
export const playerById = (L, id) => L.players.find((p) => p.id === id) || null;
export const teamName = (L, id) => { const t = teamById(L, id); return t ? t.name : 'TBD'; };
export const rosterOf = (L, tid) => L.players.filter((p) => p.teamId === tid && p.active !== false);
export const lineOf = (L, gid, pid) => (L.stats[gid] && L.stats[gid][pid]) || null;

/** Why a final score isn't allowed, or null. */
export function scoreProblem(h, a) {
  if (!Number.isInteger(h) || !Number.isInteger(a)) return 'Both scores, please.';
  if (h === a) return "Die doesn't end in a tie.";
  if (Math.max(h, a) < GAME_TO) return `Winning side needs at least ${GAME_TO}.`;
  if (Math.abs(h - a) < WIN_BY) return `You have to win by ${WIN_BY}. Play it out.`;
  return null;
}

/** Regular-season table: record, points, Elo, streak, last results and strength of schedule. */
export function computeStandings(L) {
  const rows = L.teams.map((t) => ({ team: t, w: 0, l: 0, pf: 0, pa: 0, streak: 0, streakType: '', form: [], elo: 1500 }));
  const byId = Object.fromEntries(rows.map((r) => [r.team.id, r]));
  const done = L.games.filter((g) => decided(g) && !g.isPlayoff)
    .sort((a, b) => (a.week - b.week) || String(a.confirmedTime || '').localeCompare(String(b.confirmedTime || '')));
  for (const g of done) {
    const h = byId[g.homeId], a = byId[g.awayId];
    if (!h || !a) continue;
    h.pf += g.homeScore; h.pa += g.awayScore;
    a.pf += g.awayScore; a.pa += g.homeScore;
    const hw = g.homeScore > g.awayScore;
    (hw ? h : a).w++; (hw ? a : h).l++;
    h.form.push(hw ? 'W' : 'L'); a.form.push(hw ? 'L' : 'W');
    const eh = 1 / (1 + Math.pow(10, (a.elo - h.elo) / 400));
    const margin = Math.abs(g.homeScore - g.awayScore);
    const mult = Math.log(margin + 1) * (2.2 / (Math.abs(h.elo - a.elo) * 0.001 + 2.2));
    const delta = 26 * mult * ((hw ? 1 : 0) - eh);
    h.elo += delta; a.elo -= delta;
  }
  for (const r of rows) {
    r.gp = r.w + r.l;
    r.diff = r.pf - r.pa;
    r.winPct = r.gp ? r.w / r.gp : 0;
    r.ppg = r.gp ? r.pf / r.gp : 0;
    r.elo = Math.round(r.elo);
    let s = 0, ty = '';
    for (let i = r.form.length - 1; i >= 0; i--) { if (!ty) ty = r.form[i]; if (r.form[i] === ty) s++; else break; }
    r.streak = s; r.streakType = ty;
  }
  // strength of schedule: each opponent's win % with its games against this team taken out, averaged over this team's games
  for (const r of rows) {
    const id = r.team.id; let sum = 0, n = 0;
    for (const g of done) {
      if (g.homeId !== id && g.awayId !== id) continue;
      const opp = g.homeId === id ? g.awayId : g.homeId, o = byId[opp];
      if (!o) continue;
      let w = o.w, gp = o.gp;
      for (const x of done) {
        if ((x.homeId === opp && x.awayId === id) || (x.awayId === opp && x.homeId === id)) { gp--; if (winnerOf(x) === opp) w--; }
      }
      sum += gp > 0 ? w / gp : 0; n++;
    }
    r.sos = n ? sum / n : null;
  }
  rows.sort(byDesc((r) => r.winPct, (r) => r.diff, (r) => r.pf, (r) => r.elo));
  rows.forEach((r, i) => { r.overall = i + 1; });
  return rows;
}

// ---------- the bracket ----------

function nextPow2(n) { let s = 2; while (s < n) s *= 2; return s; }
export { nextPow2 };
/** Standard draw order: 1 v 8, 4 v 5, 2 v 7, 3 v 6, so top seeds only meet late. */
function seedOrder(n) {
  let o = [1];
  while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap((x) => [x, m - x]); }
  return o;
}
function slotsFromSeedIds(ids) {
  const size = nextPow2(Math.max(2, ids.length));
  return seedOrder(size).map((k) => ids[k - 1] || null);
}
export function isCustomBracket(cfg) {
  return !!cfg.bracketLocked && Array.isArray(cfg.bracketSeeds) && cfg.bracketSeeds[0] === BRK_CUSTOM;
}
export function projectedSeeds(L, st = computeStandings(L)) {
  const spots = L.config.playoffTeams || 8;
  return st.slice(0, spots).map((r, i) => ({ seed: i + 1, row: r }));
}
function bracketSlotIds(L, st, editSeeds) {
  const cfg = L.config;
  if (editSeeds) return slotsFromSeedIds(editSeeds.filter(Boolean));
  if (isCustomBracket(cfg)) return cfg.bracketSeeds.slice(1).map((x) => x || null);
  if (cfg.bracketLocked && Array.isArray(cfg.bracketSeeds) && cfg.bracketSeeds.length) return slotsFromSeedIds(cfg.bracketSeeds);
  return slotsFromSeedIds(projectedSeeds(L, st).map((s) => s.row.team.id));
}
function bracketPairs(L, st, editSeeds) {
  const cfg = L.config;
  const rank = (id) => { const i = st.findIndex((r) => r.team.id === id); return i < 0 ? 999 : i; };
  const slotIds = bracketSlotIds(L, st, editSeeds);
  const field = [...new Set(slotIds.filter(Boolean))];
  const seedNo = {};
  const ordered = editSeeds ? editSeeds.filter(Boolean)
    : (cfg.bracketLocked && Array.isArray(cfg.bracketSeeds) && cfg.bracketSeeds.length && !isCustomBracket(cfg)) ? cfg.bracketSeeds
      : field.slice().sort((a, b) => rank(a) - rank(b));
  ordered.forEach((id, i) => { seedNo[id] = i + 1; });
  const entry = (id) => (id ? { seed: seedNo[id], row: st.find((r) => r.team.id === id) || { team: teamById(L, id) || { id, name: '?' } } } : null);
  const slots = slotIds.map(entry);
  const r1 = [];
  for (let i = 0; i < slots.length; i += 2) r1.push([slots[i], slots[i + 1] || null]);
  const seeds = field.map(entry).sort((a, b) => a.seed - b.seed);
  return { seeds, r1, locked: !!editSeeds || !!cfg.bracketLocked, custom: !!editSeeds || isCustomBracket(cfg) };
}

const sideId = (s) => (s && s.row && s.row.team && s.row.team.id) || null;

/** Every game of one playoff series, oldest first. */
export function playoffSeriesGames(L, round, slot, a, b) {
  const ida = sideId(a), idb = sideId(b);
  const pair = (g) => ida && idb && [g.homeId, g.awayId].includes(ida) && [g.homeId, g.awayId].includes(idb);
  const hits = L.games.filter((g) => g.isPlayoff && g.status !== 'cancelled'
    && ((g.round === round && g.slot === slot && (!ida || !idb || pair(g))) || pair(g)));
  const when = (g) => String(g.confirmedTime || g.proposedTime || g.enteredAt || '');
  return [...new Set(hits)].sort((x, y) => when(x).localeCompare(when(y)));
}

function roundTitle(matchCount) {
  return matchCount === 1 ? 'Final' : matchCount === 2 ? 'Semifinals' : matchCount === 4 ? 'Quarterfinals' : `Round of ${matchCount * 2}`;
}

/** The bracket, advanced by played playoff games. Each matchup is a best-of-3 series; a lone team in round one has a bye. */
export function bracketRounds(L, editSeeds = null) {
  const st = computeStandings(L);
  const { r1, locked, custom, seeds } = bracketPairs(L, st, editSeeds);
  const rounds = [];
  let cur = r1.map((pair, i) => ({ slot: i, a: pair[0], b: pair[1] }));
  let roundNo = 1;
  while (cur.length >= 1) {
    const withGames = cur.map((m) => {
      const bye = roundNo === 1 && (!!m.a !== !!m.b);
      const games = bye ? [] : playoffSeriesGames(L, roundNo, m.slot, m.a, m.b);
      const ida = sideId(m.a), idb = sideId(m.b);
      let wa = 0, wb = 0, win = null;
      for (const g of games) { if (!decided(g)) continue; const wid = winnerOf(g); if (wid === ida) wa++; else if (wid === idb) wb++; }
      if (bye) win = m.a || m.b;
      else if (wa >= SERIES_NEED) win = m.a;
      else if (wb >= SERIES_NEED) win = m.b;
      const pending = games.find((g) => !decided(g)) || null;
      return { ...m, games, wa, wb, pending, win, bye, round: roundNo };
    });
    rounds.push({ round: roundNo, title: roundTitle(cur.length), matches: withGames });
    if (cur.length === 1) break;
    const next = [];
    for (let i = 0; i < withGames.length; i += 2) next.push({ slot: i / 2, a: withGames[i].win, b: withGames[i + 1] ? withGames[i + 1].win : null });
    cur = next; roundNo++;
    if (roundNo > 6) break;
  }
  if (rounds.length > 1 && rounds[0].matches.every((m) => m.bye || (!m.a && !m.b))) rounds.shift();
  return { rounds, locked, custom, seeds };
}

/** The bracket shows from the second-to-last week on, or once it's locked. */
export function bracketOpen(L) {
  const c = L.config;
  return !!c.bracketLocked || (c.currentWeek || 1) >= Math.max(1, (c.weeks || 8) - 1) || L.games.some((g) => g.isPlayoff);
}

// ---------- players ----------

export function playerTotals(L, pid) {
  const t = { games: 0, points: 0, assists: 0, errors: 0, fifas: 0, wins: 0, losses: 0 };
  const p = playerById(L, pid);
  for (const g of L.games) {
    if (!decided(g)) continue;
    const ln = lineOf(L, g.id, pid);
    if (!ln) continue;
    t.games++;
    for (const c of STAT_COLS) t[c.k] += ln[c.k] || 0;
    if (p) (winnerOf(g) === p.teamId ? t.wins++ : t.losses++);
  }
  t.ppg = t.games ? t.points / t.games : 0;
  t.apg = t.games ? t.assists / t.games : 0;
  t.epg = t.games ? t.errors / t.games : 0;
  return t;
}
export function allPlayerTotals(L) {
  return L.players.filter((p) => p.active !== false)
    .map((p) => ({ p, ...playerTotals(L, p.id) }))
    .filter((r) => r.games > 0 || L.players.length <= 60);
}

// ---------- confirming a time ----------

export const participantsOf = (L, g) => [...rosterOf(L, g.homeId), ...rosterOf(L, g.awayId)];
export function approvalState(L, approvals, g) {
  const ap = approvals[g.id] || {};
  let yes = 0, no = 0, pending = 0;
  for (const p of participantsOf(L, g)) {
    const r = ap[p.id];
    if (!r || r.approved == null) pending++; else if (r.approved) yes++; else no++;
  }
  return { yes, no, pending, total: yes + no + pending };
}

// ---------- history ----------

/** A frozen copy of the season for History: standings, bracket, champion and every decided game. */
export function seasonSnapshot(L) {
  const st = computeStandings(L);
  const nm = (id) => teamName(L, id);
  const games = L.games.filter(decided).map((g) => ({
    when: g.confirmedTime || g.proposedTime || g.enteredAt || null,
    week: g.week ?? null, home: nm(g.homeId), away: nm(g.awayId),
    homeScore: g.homeScore, awayScore: g.awayScore, winner: nm(winnerOf(g)),
    playoff: !!g.isPlayoff, forfeit: g.status === 'forfeit',
  })).sort((a, b) => String(a.when || '').localeCompare(String(b.when || '')));
  const { rounds } = bracketRounds(L);
  const side = (x) => (x && x.row && x.row.team ? { name: x.row.team.name, seed: x.seed || null } : null);
  const br = rounds.map((rd) => ({
    title: rd.title,
    matches: rd.matches.map((m) => {
      const ida = sideId(m.a);
      return {
        a: side(m.a), b: side(m.b), bye: !!m.bye, wa: m.wa || 0, wb: m.wb || 0, winner: m.win ? side(m.win).name : null,
        games: (m.games || []).filter(decided).map((g) => ({ a: g.homeId === ida ? g.homeScore : g.awayScore, b: g.homeId === ida ? g.awayScore : g.homeScore })),
      };
    }),
  }));
  const fin = br.length ? br[br.length - 1].matches[0] : null;
  const champName = fin && fin.winner;
  const champTeam = champName && L.teams.find((t) => t.name === champName);
  return {
    seasonName: L.config.seasonName || 'Season', archivedAt: new Date().toISOString(),
    champion: champName ? { name: champName, roster: champTeam ? rosterOf(L, champTeam.id).map((p) => p.name) : [] } : null,
    runnerUp: fin && fin.winner ? [fin.a, fin.b].filter(Boolean).map((x) => x.name).find((n) => n !== fin.winner) || null : null,
    standings: st.map((r) => ({ team: r.team.name, w: r.w, l: r.l, pf: r.pf, pa: r.pa, diff: r.diff, elo: r.elo, roster: rosterOf(L, r.team.id).map((p) => p.name) })),
    bracket: br, games,
  };
}

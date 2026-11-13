// Delta Die app: the chapter die league. Teams of three, games to 21 win by 2, best-of-3 playoff series.
// Everyone signed in sees the league. A brother answers "can you make this time?" for his own games, writes his own
// availability and sets his own and his team's photo. A captain can report a score for the commissioner to accept.
// Commissioners (roster role 'admin', plus A, B and C) run the season: teams, roster, schedule, results, bracket, history.
// Moved in from deltadie.netlify.app; ids are the old site's uuids. League math lives in shared/deltadie.js.
import { HttpError, now, str, int, dateStr, auditStmt, firstName } from '../../lib.js';
import { photoUrl } from '../../auth.js';
import { adminUserIds, sendSystemNotification } from '../../notify.js';
import { toLeague, decided, scoreProblem, seasonSnapshot } from '../../../shared/deltadie.js';
import { fmtDate, fmtTime, dateKey } from '../../../shared/time.js';

const ID_RE = /^[0-9a-zA-Z-]{8,40}$/;
const idOf = (v, what) => { if (typeof v !== 'string' || !ID_RE.test(v)) throw new HttpError(404, `${what} not found`); return v; };
const NUDGE_MS = 20 * 60000; // moving a game 20 minutes or less isn't a new time: answers stand

function isoTime(v, field, optional = false) {
  if (v == null || v === '') { if (optional) return null; throw new HttpError(400, `${field} is required`); }
  const d = new Date(v);
  if (typeof v !== 'string' || Number.isNaN(d.getTime())) throw new HttpError(400, `${field} is invalid`);
  return d.toISOString();
}
const whenText = (iso) => (iso ? `${fmtDate(dateKey(iso))} at ${fmtTime(iso)}` : 'time not set');

// ---------- who am I ----------

// Links the signed-in brother to his roster name: same email first, then exactly one unlinked name like his.
// A link removed by hand (autolink = 0) is never redone.
async function autoLink(db, user) {
  if (await db.prepare('SELECT 1 FROM deltadie_players WHERE user_id = ?').bind(user.id).first()) return;
  const byEmail = await db.prepare(
    `UPDATE deltadie_players SET user_id = ?1
     WHERE id = (SELECT id FROM deltadie_players WHERE user_id IS NULL AND autolink = 1 AND email = ?2 COLLATE NOCASE LIMIT 1)`
  ).bind(user.id, user.email || '').run();
  if (byEmail.meta.changes) return;
  const match = 'user_id IS NULL AND autolink = 1 AND lower(trim(name)) = lower(trim(?2))';
  await db.prepare(
    `UPDATE deltadie_players SET user_id = ?1
     WHERE id = (SELECT id FROM deltadie_players WHERE ${match}) AND (SELECT count(*) FROM deltadie_players WHERE ${match}) = 1`
  ).bind(user.id, user.name || '').run();
}

async function who(ctx) {
  const db = ctx.env.DB;
  await autoLink(db, ctx.user);
  const me = await db.prepare('SELECT * FROM deltadie_players WHERE user_id = ?').bind(ctx.user.id).first();
  const commish = !!ctx.perms.admin || !!(me && me.role === 'admin' && me.active);
  return { me, commish };
}

async function requireCommish(ctx) {
  const w = await who(ctx);
  if (!w.commish) throw new HttpError(403, 'Only the commissioner, or A, B and C, can do that');
  return w;
}

// ---------- reading ----------

async function loadRows(db, withEmails) {
  const [config, teams, players, games, stats, approvals, notes, history] = await db.batch([
    db.prepare('SELECT * FROM deltadie_config WHERE id = 1'),
    db.prepare(`SELECT t.*, (SELECT 1 FROM deltadie_photos ph WHERE ph.id = t.id) AS has_photo FROM deltadie_teams t ORDER BY t.name COLLATE NOCASE`),
    db.prepare(
      `SELECT p.id, p.name, p.email, p.role, p.active, p.team_id, p.user_id,
              (SELECT 1 FROM deltadie_photos ph WHERE ph.id = p.id) AS has_photo, u.photo_version, (u.photo IS NOT NULL) AS user_photo
       FROM deltadie_players p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.name COLLATE NOCASE`
    ),
    db.prepare('SELECT * FROM deltadie_games ORDER BY week, coalesce(confirmed_time, proposed_time), id'),
    db.prepare('SELECT game_id, player_id, points, assists, errors, fifas FROM deltadie_game_stats'),
    db.prepare('SELECT * FROM deltadie_approvals'),
    db.prepare('SELECT * FROM deltadie_notes'),
    db.prepare('SELECT * FROM deltadie_history ORDER BY archived_at DESC'),
  ]);
  return {
    config: config.results[0] || null,
    teams: teams.results,
    players: players.results.map((p) => ({
      id: p.id, name: p.name, email: withEmails ? p.email : undefined, role: p.role, active: p.active, team_id: p.team_id, user_id: p.user_id,
      has_photo: p.has_photo,
      photo_url: p.has_photo ? `/api/deltadie/photos/${p.id}` : p.user_id ? photoUrl({ id: p.user_id, has_photo: p.user_photo, photo_version: p.photo_version }) : null,
    })),
    games: games.results, stats: stats.results, approvals: approvals.results, notes: notes.results, history: history.results,
  };
}

async function data(ctx) {
  const { me, commish } = await who(ctx);
  const rows = await loadRows(ctx.env.DB, commish);
  return { ...rows, me: me ? me.id : null, commish };
}

async function photo(ctx) {
  const row = await ctx.env.DB.prepare('SELECT data, updated_at FROM deltadie_photos WHERE id = ?').bind(idOf(ctx.params.pid, 'Photo')).first();
  if (!row) throw new HttpError(404, 'No photo');
  const m = /^data:([^;]+);base64,(.*)$/.exec(row.data);
  if (!m) throw new HttpError(404, 'No photo');
  return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), {
    headers: { 'content-type': m[1], 'cache-control': 'private, max-age=60' },
  });
}

// ---------- notifications ----------

async function userIdsOf(db, playerIds, exceptUserId) {
  if (!playerIds.length) return [];
  const { results } = await db.prepare(
    `SELECT DISTINCT user_id FROM deltadie_players WHERE user_id IS NOT NULL AND active = 1 AND id IN (${playerIds.map(() => '?').join(',')})`
  ).bind(...playerIds).all();
  return results.map((r) => r.user_id).filter((id) => id !== exceptUserId);
}
async function commishUserIds(db) {
  const { results } = await db.prepare("SELECT user_id FROM deltadie_players WHERE role = 'admin' AND active = 1 AND user_id IS NOT NULL").all();
  return results.length ? results.map((r) => r.user_id) : adminUserIds(db);
}
function tell(ctx, userIds, msg, label) {
  if (!userIds.length) return;
  ctx.waitUntil(sendSystemNotification(ctx.env, { ...msg, userIds, label }).catch((e) => console.error('deltadie notify', e)));
}
const gameLink = (id) => `/deltadie?diegame=${id}`;

// ---------- games: shared pieces ----------

async function league(db) {
  return toLeague(await loadRows(db, false));
}

async function gameSnapshot(db, id) {
  const [g, s, a] = await db.batch([
    db.prepare('SELECT * FROM deltadie_games WHERE id = ?').bind(id),
    db.prepare('SELECT * FROM deltadie_game_stats WHERE game_id = ? ORDER BY player_id').bind(id),
    db.prepare('SELECT * FROM deltadie_approvals WHERE game_id = ? ORDER BY player_id').bind(id),
  ]);
  return { game: g.results[0] || null, stats: s.results, approvals: a.results };
}

// Lines up before/after rows by key so undo knows what to restore or remove.
function gameChanges(id, before, after) {
  const b = [{ t: 'deltadie_games', k: { id }, r: before.game }];
  const a = [{ t: 'deltadie_games', k: { id }, r: after.game }];
  for (const [t, list] of [['deltadie_game_stats', 'stats'], ['deltadie_approvals', 'approvals']]) {
    const pids = new Set([...before[list].map((x) => x.player_id), ...after[list].map((x) => x.player_id)]);
    for (const pid of pids) {
      b.push({ t, k: { game_id: id, player_id: pid }, r: before[list].find((x) => x.player_id === pid) || null });
      a.push({ t, k: { game_id: id, player_id: pid }, r: after[list].find((x) => x.player_id === pid) || null });
    }
  }
  return { before: b, after: a };
}

async function gameOr404(db, id) {
  const g = await db.prepare('SELECT * FROM deltadie_games WHERE id = ?').bind(idOf(id, 'Game')).first();
  if (!g) throw new HttpError(404, 'That game was deleted');
  return g;
}
async function teamNames(db, ids) {
  const { results } = await db.prepare(`SELECT id, name FROM deltadie_teams WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  const m = new Map(results.map((t) => [t.id, t.name]));
  return (id) => m.get(id) || 'TBD';
}
async function rosterIds(db, teamIds) {
  const { results } = await db.prepare(
    `SELECT id FROM deltadie_players WHERE active = 1 AND team_id IN (${teamIds.map(() => '?').join(',')})`
  ).bind(...teamIds).all();
  return results.map((r) => r.id);
}

// ---------- a brother's own answers ----------

// "Can you make this time?" All yeses confirm the game; a no sends a confirmed game back to the commissioner.
async function answer(ctx) {
  const db = ctx.env.DB;
  const { me } = await who(ctx);
  const g = await gameOr404(db, ctx.params.gid);
  if (!me || !me.active) throw new HttpError(403, 'Link your name first (League tab, "Which player are you?")');
  if (me.team_id !== g.home_id && me.team_id !== g.away_id) throw new HttpError(403, 'Only the players in this game can answer');
  if (decided({ status: g.status, homeScore: g.home_score, awayScore: g.away_score }) || g.status === 'cancelled') throw new HttpError(400, 'This game is already over');
  const yes = ctx.body.approved === true;
  const counter = yes ? null : isoTime(ctx.body.counter_time, 'Suggested time', true);
  const before = await gameSnapshot(db, g.id);
  await db.prepare(
    `INSERT INTO deltadie_approvals (game_id, player_id, approved, responded_at, counter_time) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (game_id, player_id) DO UPDATE SET approved = excluded.approved, responded_at = excluded.responded_at, counter_time = excluded.counter_time`
  ).bind(g.id, me.id, yes ? 1 : 0, now(), counter).run();
  const people = await rosterIds(db, [g.home_id, g.away_id]);
  const { results: ans } = await db.prepare('SELECT player_id, approved FROM deltadie_approvals WHERE game_id = ?').bind(g.id).all();
  const said = new Map(ans.map((a) => [a.player_id, a.approved]));
  const allYes = people.length > 0 && people.every((p) => said.get(p) === 1);
  const anyNo = people.some((p) => said.get(p) === 0);
  let flip = null;
  if (allYes && g.status !== 'scheduled') flip = ['scheduled', g.proposed_time];
  else if (anyNo && g.status === 'scheduled') flip = ['assigned', null];
  if (flip) await db.prepare('UPDATE deltadie_games SET status = ?, confirmed_time = ? WHERE id = ?').bind(flip[0], flip[1], g.id).run();
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const vs = `${name(g.home_id)} vs ${name(g.away_id)}`;
  const ch = gameChanges(g.id, before, await gameSnapshot(db, g.id));
  await auditStmt(ctx, {
    action: 'deltadie.answer', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} said ${yes ? "he's in" : counter ? `he can't make it and suggested ${whenText(counter)}` : "he can't make it"} for Delta Die ${vs}`,
  }).run();
  if (allYes && g.status !== 'scheduled') {
    tell(ctx, await userIdsOf(db, people), { title: 'Delta Die: game on 🎲', body: `${vs} is confirmed for ${whenText(g.proposed_time)}.`, link: gameLink(g.id) }, 'Players in the game');
  } else if (!yes) {
    tell(ctx, await commishUserIds(db), {
      title: "Delta Die: someone can't make it",
      body: `${me.name} can't make ${vs} (${whenText(g.proposed_time)})${counter ? `. Suggests ${whenText(counter)}.` : '.'}`, link: gameLink(g.id),
    }, 'Delta Die commissioners');
  }
  return { ok: true };
}

// A captain reports the final; the commissioner makes it official.
async function propose(ctx) {
  const db = ctx.env.DB;
  const { me } = await who(ctx);
  const g = await gameOr404(db, ctx.params.gid);
  const cap = me && await db.prepare('SELECT 1 FROM deltadie_teams WHERE captain_id = ? AND id IN (?, ?)').bind(me.id, g.home_id, g.away_id).first();
  if (!cap) throw new HttpError(403, 'Only a captain of one of these teams can report the score');
  if (g.status === 'played' || g.status === 'forfeit') throw new HttpError(400, 'This game already has a final score');
  const h = int(ctx.body.home, 'Home score', { min: 0, max: 99 }), a = int(ctx.body.away, 'Away score', { min: 0, max: 99 });
  const bad = scoreProblem(h, a);
  if (bad) throw new HttpError(400, bad);
  const before = await gameSnapshot(db, g.id);
  await db.prepare('UPDATE deltadie_games SET proposed_home = ?, proposed_away = ?, proposed_by = ?, proposed_at = ? WHERE id = ?')
    .bind(h, a, me.id, now(), g.id).run();
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const ch = gameChanges(g.id, before, await gameSnapshot(db, g.id));
  const text = `${name(g.home_id)} ${h}–${a} ${name(g.away_id)}`;
  await auditStmt(ctx, { action: 'deltadie.propose', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} reported a Delta Die score: ${text}` }).run();
  tell(ctx, await commishUserIds(db), { title: 'Delta Die: score to approve', body: `${me.name} says ${text}.`, link: gameLink(g.id) }, 'Delta Die commissioners');
  return { ok: true };
}

// A brother's availability note for one week. A commissioner can write anyone's.
async function saveNote(ctx) {
  const db = ctx.env.DB;
  const { me, commish } = await who(ctx);
  const pid = idOf(ctx.body.player_id, 'Player');
  if (!(me && me.id === pid) && !commish) throw new HttpError(403, 'You can only write your own availability');
  const p = await db.prepare('SELECT id, name FROM deltadie_players WHERE id = ?').bind(pid).first();
  if (!p) throw new HttpError(404, 'Player not found');
  const week = dateStr(ctx.body.week_start, 'Week');
  const body = str(ctx.body.body, 'Availability', { max: 2000 });
  const byAdmin = me && me.id === pid ? 0 : 1;
  const k = { player_id: pid, week_start: week };
  const before = await db.prepare('SELECT * FROM deltadie_notes WHERE player_id = ? AND week_start = ?').bind(pid, week).first();
  const after = body ? { ...k, body, by_admin: byAdmin, updated_at: now() } : null;
  await db.batch([
    body
      ? db.prepare(`INSERT INTO deltadie_notes (player_id, week_start, body, by_admin, updated_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (player_id, week_start) DO UPDATE SET body = excluded.body, by_admin = excluded.by_admin, updated_at = excluded.updated_at`)
        .bind(pid, week, body, byAdmin, after.updated_at)
      : db.prepare('DELETE FROM deltadie_notes WHERE player_id = ? AND week_start = ?').bind(pid, week),
    auditStmt(ctx, { action: 'deltadie.note', entity_type: 'deltadie_note', entity_id: pid, undoable: true,
      before: [{ t: 'deltadie_notes', k, r: before || null }], after: [{ t: 'deltadie_notes', k, r: after }],
      summary: `${firstName(ctx.user.name)} ${body ? 'wrote' : 'cleared'} ${byAdmin ? `${p.name}'s` : 'his'} Delta Die availability for the week of ${fmtDate(week)}` }),
  ]);
  return { ok: true };
}

// A brother's own photo or his team's. Commissioners can set any.
async function setPhoto(ctx) {
  const db = ctx.env.DB;
  const { me, commish } = await who(ctx);
  const id = idOf(ctx.params.pid, 'Photo');
  const team = await db.prepare('SELECT id, name FROM deltadie_teams WHERE id = ?').bind(id).first();
  const player = !team && await db.prepare('SELECT id, name FROM deltadie_players WHERE id = ?').bind(id).first();
  if (!team && !player) throw new HttpError(404, 'Not found');
  const mine = me && (me.id === id || (team && me.team_id === id));
  if (!mine && !commish) throw new HttpError(403, team ? 'Only players on this team can change its photo' : 'You can only change your own photo');
  const before = await db.prepare('SELECT * FROM deltadie_photos WHERE id = ?').bind(id).first();
  let after = null;
  if (ctx.req.method === 'PUT') {
    const data = ctx.body.data;
    if (typeof data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 300000) throw new HttpError(400, 'That photo could not be used');
    after = { id, kind: team ? 'team' : 'brother', data, updated_at: now() };
  }
  await db.batch([
    after
      ? db.prepare('INSERT INTO deltadie_photos (id, kind, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        .bind(id, after.kind, after.data, after.updated_at)
      : db.prepare('DELETE FROM deltadie_photos WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'deltadie.photo', entity_type: 'deltadie_photo', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_photos', k: { id }, r: before || null }], after: [{ t: 'deltadie_photos', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} ${after ? 'changed' : 'removed'} the Delta Die photo for ${(team || player).name}` }),
  ]);
  return { ok: true };
}

// "This is me": link your account to a roster name nobody has linked.
async function claim(ctx) {
  const db = ctx.env.DB;
  const id = idOf(ctx.params.pid, 'Player');
  const p = await db.prepare('SELECT * FROM deltadie_players WHERE id = ?').bind(id).first();
  if (!p) throw new HttpError(404, 'Player not found');
  if (p.user_id === ctx.user.id) return { ok: true };
  if (p.user_id) throw new HttpError(400, 'Another brother already linked this name. Ask the commissioner to fix it.');
  if (await db.prepare('SELECT 1 FROM deltadie_players WHERE user_id = ?').bind(ctx.user.id).first()) throw new HttpError(400, 'You are already linked to a name. Unlink it first.');
  await db.batch([
    db.prepare('UPDATE deltadie_players SET user_id = ? WHERE id = ? AND user_id IS NULL').bind(ctx.user.id, id),
    auditStmt(ctx, { action: 'deltadie.player.link', entity_type: 'deltadie_player', entity_id: id, summary: `${firstName(ctx.user.name)} claimed ${p.name} on the Delta Die roster as himself` }),
  ]);
  return { ok: true };
}

async function unlink(ctx) {
  const db = ctx.env.DB;
  const { commish } = await who(ctx);
  const id = idOf(ctx.params.pid, 'Player');
  const p = await db.prepare('SELECT * FROM deltadie_players WHERE id = ?').bind(id).first();
  if (!p) throw new HttpError(404, 'Player not found');
  if (!p.user_id) return { ok: true };
  if (p.user_id !== ctx.user.id && !commish) throw new HttpError(403, 'Only that brother, or the commissioner, can unlink this name');
  await db.batch([
    db.prepare('UPDATE deltadie_players SET user_id = NULL, autolink = 0 WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'deltadie.player.unlink', entity_type: 'deltadie_player', entity_id: id, summary: `${firstName(ctx.user.name)} unlinked ${p.name} from an account in Delta Die` }),
  ]);
  return { ok: true };
}

// ---------- commissioner: season ----------

const strList = (v, field) => {
  if (!Array.isArray(v)) throw new HttpError(400, `${field} must be a list`);
  return [...new Set(v.map((x) => str(x, field, { max: 80 })).filter(Boolean))].slice(0, 20);
};

async function saveConfig(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const b = ctx.body;
  const before = await db.prepare('SELECT * FROM deltadie_config WHERE id = 1').first();
  const next = {
    ...(before || { id: 1, bracket_locked: 0, bracket_seeds: null }),
    season_name: str(b.season_name, 'Season name', { min: 1, max: 60 }),
    starts_on: dateStr(b.starts_on, 'Start date', true),
    weeks: int(b.weeks, 'Weeks', { min: 1, max: 30 }),
    current_week: int(b.current_week, 'Current week', { min: 1, max: 30 }),
    playoff_teams: int(b.playoff_teams, 'Playoff teams', { min: 2, max: 16 }),
    divisions: JSON.stringify(strList(b.divisions || [], 'Division')),
    locations: JSON.stringify(strList(b.locations || [], 'Location')),
    commish_contacts: str(b.commish_contacts, 'Commissioner contacts', { max: 300, optional: true }),
    updated_at: now(),
  };
  const cols = Object.keys(next);
  await db.batch([
    db.prepare(`INSERT OR REPLACE INTO deltadie_config (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => next[c] ?? null)),
    auditStmt(ctx, { action: 'deltadie.season', entity_type: 'deltadie_config', entity_id: 1, undoable: true,
      before: [{ t: 'deltadie_config', k: { id: 1 }, r: before || null }], after: [{ t: 'deltadie_config', k: { id: 1 }, r: next }],
      summary: `${firstName(ctx.user.name)} changed the Delta Die season settings (${next.season_name}, week ${next.current_week} of ${next.weeks})` }),
  ]);
  return { ok: true };
}

// Locks the playoff seeds (team ids, seed 1 first) or goes back to seeding from the standings.
async function saveBracket(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const before = await db.prepare('SELECT * FROM deltadie_config WHERE id = 1').first();
  if (!before) throw new HttpError(400, 'Set up the season first');
  let seeds = null, locked = 0, size = before.playoff_teams;
  if (ctx.body.locked) {
    seeds = (Array.isArray(ctx.body.seeds) ? ctx.body.seeds : []).map((x) => idOf(x, 'Team'));
    if (seeds.length < 2 || seeds.length > 16) throw new HttpError(400, 'Seed between 2 and 16 teams');
    if (new Set(seeds).size !== seeds.length) throw new HttpError(400, 'A team is at two seeds. Fix that first.');
    const { results } = await db.prepare(`SELECT id FROM deltadie_teams WHERE id IN (${seeds.map(() => '?').join(',')})`).bind(...seeds).all();
    if (results.length !== seeds.length) throw new HttpError(400, 'One of those teams was deleted');
    locked = 1; size = seeds.length;
  }
  const after = { ...before, bracket_locked: locked, bracket_seeds: seeds ? JSON.stringify(seeds) : null, playoff_teams: size, updated_at: now() };
  await db.batch([
    db.prepare('UPDATE deltadie_config SET bracket_locked = ?, bracket_seeds = ?, playoff_teams = ?, updated_at = ? WHERE id = 1')
      .bind(after.bracket_locked, after.bracket_seeds, after.playoff_teams, after.updated_at),
    auditStmt(ctx, { action: 'deltadie.bracket', entity_type: 'deltadie_config', entity_id: 1, undoable: true,
      before: [{ t: 'deltadie_config', k: { id: 1 }, r: before }], after: [{ t: 'deltadie_config', k: { id: 1 }, r: after }],
      summary: locked ? `${firstName(ctx.user.name)} locked the Delta Die bracket (${size} teams)` : `${firstName(ctx.user.name)} set the Delta Die bracket back to the standings` }),
  ]);
  return { ok: true };
}

// ---------- commissioner: teams ----------

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const color = (v, field) => { const c = str(v, field, { max: 7, optional: true }); if (c && !COLOR_RE.test(c)) throw new HttpError(400, `${field} must be a color`); return c; };

async function readTeam(ctx) {
  const b = ctx.body;
  return {
    name: str(b.name, 'Team name', { min: 1, max: 60 }),
    division: str(b.division, 'Division', { max: 40, optional: true }),
    color: color(b.color, 'Color'), color2: color(b.color2, 'Second color'),
    captain_id: b.captain_id ? idOf(b.captain_id, 'Captain') : null,
  };
}

async function addTeam(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const t = { id: crypto.randomUUID(), ...(await readTeam(ctx)), extra: null, created_at: now() };
  const cols = Object.keys(t);
  await db.batch([
    db.prepare(`INSERT INTO deltadie_teams (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => t[c])),
    auditStmt(ctx, { action: 'deltadie.team.add', entity_type: 'deltadie_team', entity_id: t.id, undoable: true,
      before: [{ t: 'deltadie_teams', k: { id: t.id }, r: null }], after: [{ t: 'deltadie_teams', k: { id: t.id }, r: t }],
      summary: `${firstName(ctx.user.name)} added the Delta Die team ${t.name}` }),
  ]);
  return { id: t.id };
}

async function editTeam(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const id = idOf(ctx.params.tid, 'Team');
  const before = await db.prepare('SELECT * FROM deltadie_teams WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Team not found');
  const after = { ...before, ...(await readTeam(ctx)) };
  await db.batch([
    db.prepare('UPDATE deltadie_teams SET name = ?, division = ?, color = ?, color2 = ?, captain_id = ? WHERE id = ?')
      .bind(after.name, after.division, after.color, after.color2, after.captain_id, id),
    auditStmt(ctx, { action: 'deltadie.team.edit', entity_type: 'deltadie_team', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_teams', k: { id }, r: before }], after: [{ t: 'deltadie_teams', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} edited the Delta Die team ${after.name}` }),
  ]);
  return { ok: true };
}

async function deleteTeam(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const id = idOf(ctx.params.tid, 'Team');
  const before = await db.prepare('SELECT * FROM deltadie_teams WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Team not found');
  if (await db.prepare('SELECT 1 FROM deltadie_games WHERE home_id = ? OR away_id = ?').bind(id, id).first()) {
    throw new HttpError(400, 'This team has games. Delete those games first.');
  }
  const { results: roster } = await db.prepare('SELECT * FROM deltadie_players WHERE team_id = ?').bind(id).all();
  await db.batch([
    db.prepare('UPDATE deltadie_players SET team_id = NULL WHERE team_id = ?').bind(id),
    db.prepare('DELETE FROM deltadie_teams WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'deltadie.team.delete', entity_type: 'deltadie_team', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_teams', k: { id }, r: before }, ...roster.map((p) => ({ t: 'deltadie_players', k: { id: p.id }, r: p }))],
      after: [{ t: 'deltadie_teams', k: { id }, r: null }, ...roster.map((p) => ({ t: 'deltadie_players', k: { id: p.id }, r: { ...p, team_id: null } }))],
      summary: `${firstName(ctx.user.name)} deleted the Delta Die team ${before.name}` }),
  ]);
  return { ok: true };
}

// ---------- commissioner: roster ----------

async function readPlayer(ctx, db) {
  const b = ctx.body;
  const team = b.team_id ? idOf(b.team_id, 'Team') : null;
  if (team && !(await db.prepare('SELECT 1 FROM deltadie_teams WHERE id = ?').bind(team).first())) throw new HttpError(400, 'That team was deleted');
  const email = str(b.email, 'Email', { max: 254, optional: true });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email');
  return {
    name: str(b.name, 'Name', { min: 1, max: 60 }), email: email ? email.toLowerCase() : null,
    role: b.role === 'admin' ? 'admin' : 'member', active: b.active === false ? 0 : 1, team_id: team,
  };
}

async function addPlayer(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const p = { id: crypto.randomUUID(), ...(await readPlayer(ctx, db)), user_id: null, autolink: 1, old_auth_id: null, extra: null, created_at: now() };
  if (await db.prepare('SELECT 1 FROM deltadie_players WHERE lower(trim(name)) = lower(?)').bind(p.name).first()) throw new HttpError(400, 'That name is already on the roster');
  const cols = Object.keys(p);
  await db.batch([
    db.prepare(`INSERT INTO deltadie_players (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => p[c])),
    auditStmt(ctx, { action: 'deltadie.player.add', entity_type: 'deltadie_player', entity_id: p.id, undoable: true,
      before: [{ t: 'deltadie_players', k: { id: p.id }, r: null }], after: [{ t: 'deltadie_players', k: { id: p.id }, r: p }],
      summary: `${firstName(ctx.user.name)} added ${p.name} to the Delta Die roster` }),
  ]);
  return { id: p.id };
}

async function editPlayer(ctx) {
  const w = await requireCommish(ctx);
  const db = ctx.env.DB;
  const id = idOf(ctx.params.pid, 'Player');
  const before = await db.prepare('SELECT * FROM deltadie_players WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Player not found');
  const after = { ...before, ...(await readPlayer(ctx, db)) };
  if (w.me && w.me.id === id && before.role === 'admin' && after.role !== 'admin' && !ctx.perms.admin) throw new HttpError(400, "You can't take away your own commissioner role");
  await db.batch([
    db.prepare('UPDATE deltadie_players SET name = ?, email = ?, role = ?, active = ?, team_id = ? WHERE id = ?')
      .bind(after.name, after.email, after.role, after.active, after.team_id, id),
    auditStmt(ctx, { action: 'deltadie.player.edit', entity_type: 'deltadie_player', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_players', k: { id }, r: before }], after: [{ t: 'deltadie_players', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} edited ${after.name} on the Delta Die roster` }),
  ]);
  return { ok: true };
}

async function deletePlayer(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const id = idOf(ctx.params.pid, 'Player');
  const before = await db.prepare('SELECT * FROM deltadie_players WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Player not found');
  const used = await db.prepare(`SELECT
      (SELECT count(*) FROM deltadie_game_stats WHERE player_id = ?1) + (SELECT count(*) FROM deltadie_approvals WHERE player_id = ?1)
      + (SELECT count(*) FROM deltadie_notes WHERE player_id = ?1) AS n`).bind(id).first();
  if (used.n) throw new HttpError(400, 'This player has stats, answers or availability on record. Mark him inactive instead.');
  await db.batch([
    db.prepare('DELETE FROM deltadie_players WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'deltadie.player.delete', entity_type: 'deltadie_player', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_players', k: { id }, r: before }], after: [{ t: 'deltadie_players', k: { id }, r: null }],
      summary: `${firstName(ctx.user.name)} removed ${before.name} from the Delta Die roster` }),
  ]);
  return { ok: true };
}

// ---------- commissioner: schedule and results ----------

async function readGame(ctx, db) {
  const b = ctx.body;
  const home = idOf(b.home_id, 'Home team'), away = idOf(b.away_id, 'Away team');
  if (home === away) throw new HttpError(400, 'Pick two different teams');
  const { results } = await db.prepare('SELECT id FROM deltadie_teams WHERE id IN (?, ?)').bind(home, away).all();
  if (results.length !== 2) throw new HttpError(400, 'One of those teams was deleted');
  const playoff = !!b.is_playoff;
  return {
    home_id: home, away_id: away,
    week: playoff ? int(b.week, 'Week', { min: 1, max: 30, optional: true }) : int(b.week, 'Week', { min: 1, max: 30 }),
    proposed_time: isoTime(b.proposed_time, 'Time', true),
    location: str(b.location, 'Location', { max: 80, optional: true }),
    play_by: dateStr(b.play_by, 'Play by', true),
    is_playoff: playoff ? 1 : 0,
    round: playoff ? int(b.round, 'Round', { min: 1, max: 6, optional: true }) : null,
    slot: playoff ? int(b.slot, 'Slot', { min: 0, max: 15, optional: true }) : null,
  };
}

async function addGame(ctx) {
  const { me } = await requireCommish(ctx);
  const db = ctx.env.DB;
  const g = {
    id: crypto.randomUUID(), ...(await readGame(ctx, db)), status: 'assigned', confirmed_time: null, home_score: null, away_score: null,
    winner_team_id: null, proposed_home: null, proposed_away: null, proposed_by: null, proposed_at: null,
    entered_by: me ? me.id : null, entered_at: null, notes: null, extra: null, created_at: now(),
  };
  const cols = Object.keys(g);
  await db.prepare(`INSERT INTO deltadie_games (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => g[c])).run();
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const vs = `${name(g.home_id)} vs ${name(g.away_id)}`;
  const ch = gameChanges(g.id, { game: null, stats: [], approvals: [] }, await gameSnapshot(db, g.id));
  await auditStmt(ctx, { action: 'deltadie.game.add', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} scheduled Delta Die ${vs}${g.proposed_time ? ` for ${whenText(g.proposed_time)}` : ''}` }).run();
  if (g.proposed_time) {
    tell(ctx, await userIdsOf(db, await rosterIds(db, [g.home_id, g.away_id]), ctx.user.id),
      { title: 'Delta Die: new game', body: `${vs}, ${whenText(g.proposed_time)}. Can you make it?`, link: gameLink(g.id) }, 'Players in the game');
  }
  return { id: g.id };
}

// Changing teams, or moving the time by more than 20 minutes, asks everyone again.
async function editGame(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const g = await gameOr404(db, ctx.params.gid);
  const f = await readGame(ctx, db);
  const cancel = ctx.body.status === 'cancelled';
  const reopen = ctx.body.status && ctx.body.status !== 'cancelled' && g.status === 'cancelled';
  const moved = (f.proposed_time || '') !== (g.proposed_time || '');
  const bigMove = f.home_id !== g.home_id || f.away_id !== g.away_id
    || (moved && !(f.proposed_time && g.proposed_time && Math.abs(Date.parse(f.proposed_time) - Date.parse(g.proposed_time)) <= NUDGE_MS));
  const done = g.status === 'played' || g.status === 'forfeit';
  let status = g.status, confirmed = g.confirmed_time;
  if (cancel) status = 'cancelled';
  else if (reopen) { status = 'assigned'; confirmed = null; }
  if (!done && !cancel && bigMove) { status = 'assigned'; confirmed = null; }
  else if (!done && !cancel && moved && status === 'scheduled') confirmed = f.proposed_time;
  const before = await gameSnapshot(db, g.id);
  await db.batch([
    db.prepare(`UPDATE deltadie_games SET home_id = ?, away_id = ?, week = ?, proposed_time = ?, location = ?, play_by = ?, is_playoff = ?, round = ?, slot = ?,
      status = ?, confirmed_time = ? WHERE id = ?`)
      .bind(f.home_id, f.away_id, f.week, f.proposed_time, f.location, f.play_by, f.is_playoff, f.round, f.slot, status, confirmed, g.id),
    ...(!done && bigMove ? [db.prepare('DELETE FROM deltadie_approvals WHERE game_id = ?').bind(g.id)] : []),
  ]);
  const name = await teamNames(db, [f.home_id, f.away_id]);
  const vs = `${name(f.home_id)} vs ${name(f.away_id)}`;
  const ch = gameChanges(g.id, before, await gameSnapshot(db, g.id));
  await auditStmt(ctx, { action: 'deltadie.game.edit', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} ${cancel ? 'cancelled' : 'changed'} Delta Die ${vs}${!cancel && moved && f.proposed_time ? ` (now ${whenText(f.proposed_time)})` : ''}` }).run();
  if (!done && (cancel || (bigMove && f.proposed_time))) {
    tell(ctx, await userIdsOf(db, await rosterIds(db, [f.home_id, f.away_id]), ctx.user.id), cancel
      ? { title: 'Delta Die: game cancelled', body: `${vs} is off.`, link: gameLink(g.id) }
      : { title: 'Delta Die: new time', body: `${vs} moved to ${whenText(f.proposed_time)}. Can you make it?`, link: gameLink(g.id) }, 'Players in the game');
  }
  return { ok: true };
}

async function deleteGame(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const g = await gameOr404(db, ctx.params.gid);
  const before = await gameSnapshot(db, g.id);
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const ch = gameChanges(g.id, before, { game: null, stats: [], approvals: [] });
  await db.batch([
    db.prepare('DELETE FROM deltadie_game_stats WHERE game_id = ?').bind(g.id),
    db.prepare('DELETE FROM deltadie_approvals WHERE game_id = ?').bind(g.id),
    db.prepare('DELETE FROM deltadie_games WHERE id = ?').bind(g.id),
    auditStmt(ctx, { action: 'deltadie.game.delete', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
      summary: `${firstName(ctx.user.name)} deleted Delta Die ${name(g.home_id)} vs ${name(g.away_id)}${g.home_score != null ? ` (${g.home_score}–${g.away_score})` : ''}` }),
  ]);
  return { ok: true };
}

// The final score and each player's stat line. A forfeit needs no stats and no 21.
async function saveResult(ctx) {
  const { me } = await requireCommish(ctx);
  const db = ctx.env.DB;
  const g = await gameOr404(db, ctx.params.gid);
  const b = ctx.body;
  const forfeit = !!b.forfeit;
  const h = int(b.home_score, 'Home score', { min: 0, max: 99 }), a = int(b.away_score, 'Away score', { min: 0, max: 99 });
  if (forfeit ? h === a : scoreProblem(h, a)) throw new HttpError(400, forfeit ? 'A forfeit needs a winner' : scoreProblem(h, a));
  const lines = b.lines && typeof b.lines === 'object' ? Object.entries(b.lines) : [];
  if (lines.length > 12) throw new HttpError(400, 'Too many stat lines');
  const stat = (v, f) => int(v ?? 0, f, { min: 0, max: 99 });
  const rows = lines.map(([pid, L]) => ({
    game_id: g.id, player_id: idOf(pid, 'Player'), points: stat(L.points, 'Points'), assists: stat(L.assists, 'Assists'),
    errors: stat(L.errors, 'Errors'), fifas: stat(L.fifas, 'FIFAs'),
  }));
  if (rows.length) {
    const { results } = await db.prepare(`SELECT id FROM deltadie_players WHERE id IN (${rows.map(() => '?').join(',')})`).bind(...rows.map((r) => r.player_id)).all();
    if (results.length !== rows.length) throw new HttpError(400, 'One of those players was removed from the roster');
  }
  const notes = str(b.notes, 'Notes', { max: 300, optional: true });
  const before = await gameSnapshot(db, g.id);
  const oldLegacy = new Map(before.stats.map((s) => [s.player_id, s.legacy]));
  await db.batch([
    db.prepare(`UPDATE deltadie_games SET home_score = ?, away_score = ?, winner_team_id = ?, status = ?, notes = ?, entered_by = ?, entered_at = ?,
      proposed_home = NULL, proposed_away = NULL, proposed_by = NULL, proposed_at = NULL WHERE id = ?`)
      .bind(h, a, h > a ? g.home_id : g.away_id, forfeit ? 'forfeit' : 'played', notes, me ? me.id : g.entered_by, now(), g.id),
    db.prepare('DELETE FROM deltadie_game_stats WHERE game_id = ?').bind(g.id),
    ...rows.map((r) => db.prepare('INSERT INTO deltadie_game_stats (game_id, player_id, points, assists, errors, fifas, legacy) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(r.game_id, r.player_id, r.points, r.assists, r.errors, r.fifas, oldLegacy.get(r.player_id) ?? null)),
  ]);
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const text = `${name(g.home_id)} ${h}–${a} ${name(g.away_id)}`;
  const ch = gameChanges(g.id, before, await gameSnapshot(db, g.id));
  const wasDone = before.game.status === 'played' || before.game.status === 'forfeit';
  await auditStmt(ctx, { action: 'deltadie.result', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} ${wasDone ? 'fixed' : 'entered'} a Delta Die ${forfeit ? 'forfeit' : 'result'}: ${text}` }).run();
  if (!wasDone) {
    tell(ctx, await userIdsOf(db, await rosterIds(db, [g.home_id, g.away_id]), ctx.user.id),
      { title: forfeit ? 'Delta Die: forfeit' : 'Delta Die: final', body: text, link: gameLink(g.id) }, 'Players in the game');
  }
  return { ok: true };
}

// Takes a result back off the board (back to unplayed), keeping nothing of the score or stat lines.
async function clearResult(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const g = await gameOr404(db, ctx.params.gid);
  const before = await gameSnapshot(db, g.id);
  await db.batch([
    db.prepare("UPDATE deltadie_games SET home_score = NULL, away_score = NULL, winner_team_id = NULL, status = 'assigned', confirmed_time = NULL, entered_at = NULL WHERE id = ?").bind(g.id),
    db.prepare('DELETE FROM deltadie_game_stats WHERE game_id = ?').bind(g.id),
  ]);
  const name = await teamNames(db, [g.home_id, g.away_id]);
  const ch = gameChanges(g.id, before, await gameSnapshot(db, g.id));
  await auditStmt(ctx, { action: 'deltadie.result.clear', entity_type: 'deltadie_game', entity_id: g.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} took the Delta Die result off ${name(g.home_id)} vs ${name(g.away_id)}` }).run();
  return { ok: true };
}

// ---------- commissioner: history ----------

async function archiveSeason(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const L = await league(db);
  const snap = seasonSnapshot(L);
  if (!snap.games.length) throw new HttpError(400, 'No games yet. Nothing to archive.');
  const prev = await db.prepare('SELECT * FROM deltadie_history WHERE season_name = ?').bind(snap.seasonName).first();
  const row = { id: prev ? prev.id : crypto.randomUUID(), season_name: snap.seasonName, data: JSON.stringify(snap), archived_at: snap.archivedAt };
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO deltadie_history (id, season_name, data, archived_at) VALUES (?, ?, ?, ?)').bind(row.id, row.season_name, row.data, row.archived_at),
    auditStmt(ctx, { action: 'deltadie.history.save', entity_type: 'deltadie_history', entity_id: row.id, undoable: true,
      before: [{ t: 'deltadie_history', k: { id: row.id }, r: prev || null }], after: [{ t: 'deltadie_history', k: { id: row.id }, r: row }],
      summary: `${firstName(ctx.user.name)} saved ${snap.seasonName} to Delta Die history${snap.champion ? ` (champion: ${snap.champion.name})` : ''}` }),
  ]);
  return { id: row.id };
}

async function deleteHistory(ctx) {
  await requireCommish(ctx);
  const db = ctx.env.DB;
  const id = idOf(ctx.params.hid, 'Season');
  const before = await db.prepare('SELECT * FROM deltadie_history WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Season not found');
  await db.batch([
    db.prepare('DELETE FROM deltadie_history WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'deltadie.history.delete', entity_type: 'deltadie_history', entity_id: id, undoable: true,
      before: [{ t: 'deltadie_history', k: { id }, r: before }], after: [{ t: 'deltadie_history', k: { id }, r: null }],
      summary: `${firstName(ctx.user.name)} deleted ${before.season_name || 'a season'} from Delta Die history` }),
  ]);
  return { ok: true };
}

// Home tile badge: this brother's upcoming games he hasn't answered yet. Kept to one cheap query for /api/me.
export async function deltadieBadge(db, userId) {
  const row = await db.prepare(
    `SELECT count(*) AS n FROM deltadie_games g JOIN deltadie_players p ON p.user_id = ?1 AND p.active = 1 AND p.team_id IN (g.home_id, g.away_id)
     WHERE g.status IN ('assigned', 'disputed') AND g.proposed_time IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM deltadie_approvals a WHERE a.game_id = g.id AND a.player_id = p.id AND a.approved IS NOT NULL)`
  ).bind(userId).first();
  return row ? row.n : 0;
}


export const deltadieRoutes = [
  ['GET', '/api/deltadie', data],
  ['GET', '/api/deltadie/photos/:pid', photo],
  ['PUT', '/api/deltadie/photos/:pid', setPhoto],
  ['DELETE', '/api/deltadie/photos/:pid', setPhoto],
  ['POST', '/api/deltadie/players/:pid/claim', claim],
  ['POST', '/api/deltadie/players/:pid/unlink', unlink],
  ['PUT', '/api/deltadie/notes', saveNote],
  ['POST', '/api/deltadie/games/:gid/answer', answer],
  ['POST', '/api/deltadie/games/:gid/propose', propose],
  ['PUT', '/api/deltadie/config', saveConfig],
  ['PUT', '/api/deltadie/bracket', saveBracket],
  ['POST', '/api/deltadie/teams', addTeam],
  ['PUT', '/api/deltadie/teams/:tid', editTeam],
  ['DELETE', '/api/deltadie/teams/:tid', deleteTeam],
  ['POST', '/api/deltadie/players', addPlayer],
  ['PUT', '/api/deltadie/players/:pid', editPlayer],
  ['DELETE', '/api/deltadie/players/:pid', deletePlayer],
  ['POST', '/api/deltadie/games', addGame],
  ['PUT', '/api/deltadie/games/:gid', editGame],
  ['DELETE', '/api/deltadie/games/:gid', deleteGame],
  ['PUT', '/api/deltadie/games/:gid/result', saveResult],
  ['DELETE', '/api/deltadie/games/:gid/result', clearResult],
  ['POST', '/api/deltadie/history', archiveSeason],
  ['DELETE', '/api/deltadie/history/:hid', deleteHistory],
];

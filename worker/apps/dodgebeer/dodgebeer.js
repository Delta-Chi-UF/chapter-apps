// Dodgebeer app: chapter Elo rankings, the game log, shoeys and naked miles.
// Any brother logs games and +1s feats. The brother who logged a game (or A, B, C) can fix or delete it.
// Only A, B and C rename or remove roster names. Ratings are computed from the games (shared/dodgebeer.js).
import { HttpError, now, str, int, bool, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { photoUrl } from '../../auth.js';
import { sendSystemNotification } from '../../notify.js';
import { compute, rankOf } from '../../../shared/dodgebeer.js';

const MODES = ['1v1', '2v2', '3v3'];
const FEATS = { shoey: 'a shoey', mile: 'a naked mile' };

// ---------- reading ----------

// A brother whose account name matches exactly one unlinked roster name gets linked to it,
// so his games show as his without him doing anything. A link removed by hand is never redone.
function autoLink(db, user) {
  const match = "user_id IS NULL AND autolink = 1 AND lower(trim(name)) = lower(trim(?2))";
  return db.prepare(
    `UPDATE dodgebeer_players SET user_id = ?1
     WHERE id = (SELECT id FROM dodgebeer_players WHERE ${match})
       AND (SELECT count(*) FROM dodgebeer_players WHERE ${match}) = 1
       AND NOT EXISTS (SELECT 1 FROM dodgebeer_players WHERE user_id = ?1)`
  ).bind(user.id, user.name || '').run();
}

async function loadAll(db) {
  const [players, games, gps, feats] = await db.batch([
    db.prepare(
      `SELECT p.id, p.name, p.user_id, u.photo_version, (u.photo IS NOT NULL) AS has_photo
       FROM dodgebeer_players p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.name COLLATE NOCASE`
    ),
    db.prepare(
      `SELECT g.id, g.mode, g.winner, g.played_at, g.created_by, u.name AS created_by_name, g.updated_at
       FROM dodgebeer_games g LEFT JOIN users u ON u.id = g.created_by ORDER BY g.played_at, g.id`
    ),
    db.prepare('SELECT game_id, player_id, team, slot, knocks, knocked, finished FROM dodgebeer_game_players ORDER BY game_id, team, slot, id'),
    db.prepare('SELECT id, player_id, type, created_by, created_at FROM dodgebeer_feats ORDER BY id'),
  ]);
  const byGame = new Map();
  for (const x of gps.results) {
    if (!byGame.has(x.game_id)) byGame.set(x.game_id, []);
    byGame.get(x.game_id).push({ player_id: x.player_id, team: x.team, slot: x.slot, knocks: x.knocks, knocked: x.knocked, finished: !!x.finished });
  }
  return {
    players: players.results.map((p) => ({
      id: p.id, name: p.name, user_id: p.user_id,
      photo_url: p.user_id ? photoUrl({ id: p.user_id, has_photo: p.has_photo, photo_version: p.photo_version }) : null,
    })),
    games: games.results.map((g) => ({ ...g, players: byGame.get(g.id) || [] })),
    feats: feats.results,
  };
}

async function data(ctx) {
  const db = ctx.env.DB;
  await autoLink(db, ctx.user);
  const all = await loadAll(db);
  const mine = all.players.find((p) => p.user_id === ctx.user.id);
  return { ...all, me: mine ? mine.id : null };
}

// ---------- games ----------

async function getPlayers(db, ids) {
  if (!ids.length) return new Map();
  const { results } = await db.prepare(
    `SELECT id, name, user_id FROM dodgebeer_players WHERE id IN (${ids.map(() => '?').join(',')})`
  ).bind(...ids).all();
  return new Map(results.map((p) => [p.id, p]));
}

async function readGame(ctx) {
  const b = ctx.body;
  if (!MODES.includes(b.mode)) throw new HttpError(400, 'Pick 1v1, 2v2 or 3v3');
  if (b.winner !== 'a' && b.winner !== 'b') throw new HttpError(400, 'Pick which team won');
  const n = Number(b.mode[0]);
  const raw = Array.isArray(b.players) ? b.players : [];
  const slots = { a: 0, b: 0 };
  const players = raw.map((x) => {
    if (x.team !== 'a' && x.team !== 'b') throw new HttpError(400, 'Each player needs a team');
    return {
      player_id: int(x.player_id, 'Brother', { min: 1 }), team: x.team, slot: slots[x.team]++,
      knocks: int(x.knocks ?? 0, 'Beers knocked', { min: 0, max: 20 }),
      knocked: int(x.knocked ?? 0, 'Got knocked', { min: 0, max: 20 }),
      finished: bool(x.finished),
    };
  });
  if (slots.a !== n || slots.b !== n) throw new HttpError(400, `Pick ${n} ${n === 1 ? 'brother' : 'brothers'} for each team`);
  const ids = [...new Set(players.map((x) => x.player_id))];
  if (ids.length !== players.length) throw new HttpError(400, 'A brother can only be in one spot');
  const found = await getPlayers(ctx.env.DB, ids);
  if (found.size !== ids.length) throw new HttpError(400, 'One of those brothers was removed from the roster');
  return { game: { mode: b.mode, winner: b.winner }, players, names: found };
}

async function snapshot(db, id) {
  const game = await db.prepare('SELECT * FROM dodgebeer_games WHERE id = ?').bind(id).first();
  const { results } = await db.prepare('SELECT * FROM dodgebeer_game_players WHERE game_id = ? ORDER BY id').bind(id).all();
  return { game, players: results };
}

// Lines up before/after rows by key so undo knows what to restore or remove.
function changes(id, before, after) {
  const b = [{ t: 'dodgebeer_games', k: { id }, r: before.game }];
  const a = [{ t: 'dodgebeer_games', k: { id }, r: after.game }];
  const ids = new Set([...before.players.map((x) => x.id), ...after.players.map((x) => x.id)]);
  for (const pid of ids) {
    b.push({ t: 'dodgebeer_game_players', k: { id: pid }, r: before.players.find((x) => x.id === pid) || null });
    a.push({ t: 'dodgebeer_game_players', k: { id: pid }, r: after.players.find((x) => x.id === pid) || null });
  }
  return { before: b, after: a };
}

const playerStmts = (db, id, players) => players.map((x) => db.prepare(
  'INSERT INTO dodgebeer_game_players (game_id, player_id, team, slot, knocks, knocked, finished) VALUES (?, ?, ?, ?, ?, ?, ?)'
).bind(id, x.player_id, x.team, x.slot, x.knocks, x.knocked, x.finished));

// "Zack F. & Mike R." style names for summaries and notifications.
const short = (name) => { const [f, ...rest] = (name || 'Brother').split(' '); return rest.length ? `${f} ${rest[rest.length - 1][0]}.` : f; };
const team = (players, names, t, except) => players.filter((x) => x.team === t && x.player_id !== except)
  .map((x) => short(names.get(x.player_id).name)).join(' & ');
const describe = (game, players, names) =>
  `${game.mode}: ${team(players, names, 'a')} vs ${team(players, names, 'b')}, ${game.winner === 'a' ? team(players, names, 'a') : team(players, names, 'b')} won`;

function canChange(ctx, row) {
  if (!row) throw new HttpError(404, 'That game was deleted');
  if (row.created_by !== ctx.user.id && !ctx.perms.admin) throw new HttpError(403, 'Only the brother who logged this game, or A, B and C, can change it');
}

// Tells each brother in a new game (who has an account and didn't log it) how it went for him.
async function notifyPlayers(ctx, gameId, game, players, names) {
  const all = await loadAll(ctx.env.DB);
  const { P, deltas } = compute(all.players, all.games, all.feats);
  const d = deltas.get(gameId) || new Map();
  const by = firstName(ctx.user.name);
  for (const x of players) {
    const p = names.get(x.player_id);
    if (!p.user_id || p.user_id === ctx.user.id) continue;
    const won = x.team === game.winner;
    const mates = team(players, names, x.team, x.player_id);
    const opp = team(players, names, x.team === 'a' ? 'b' : 'a');
    const change = Math.round(d.get(x.player_id) || 0);
    const rank = rankOf(P, x.player_id);
    await sendSystemNotification(ctx.env, {
      title: won ? 'Dodgebeer: you won 🍺' : 'Dodgebeer: you lost',
      body: `${game.mode}${mates ? ` with ${mates}` : ''} vs ${opp} · ${change >= 0 ? '+' : ''}${change} Elo${rank ? `, now #${rank}` : ''}. Logged by ${by}.`,
      link: `/dodgebeer?dodgegame=${gameId}`,
      userIds: [p.user_id],
      label: 'Players in the game',
    });
  }
}

async function createGame(ctx) {
  const db = ctx.env.DB;
  const { game, players, names } = await readGame(ctx);
  const t = now();
  const row = await db.prepare(
    'INSERT INTO dodgebeer_games (mode, winner, played_at, created_by, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id'
  ).bind(game.mode, game.winner, t, ctx.user.id, t).first();
  await db.batch(playerStmts(db, row.id, players));
  const ch = changes(row.id, { game: null, players: [] }, await snapshot(db, row.id));
  await auditStmt(ctx, {
    action: 'dodgebeer.game', entity_type: 'dodgebeer_game', entity_id: row.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} logged a dodgebeer game (${describe(game, players, names)})`,
  }).run();
  ctx.waitUntil(notifyPlayers(ctx, row.id, game, players, names).catch((e) => console.error('dodgebeer notify', e)));
  return { id: row.id };
}

async function updateGame(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await snapshot(db, id);
  canChange(ctx, before.game);
  const { game, players, names } = await readGame(ctx);
  await db.batch([
    db.prepare('UPDATE dodgebeer_games SET mode = ?, winner = ?, updated_by = ?, updated_at = ? WHERE id = ?')
      .bind(game.mode, game.winner, ctx.user.id, now(), id),
    db.prepare('DELETE FROM dodgebeer_game_players WHERE game_id = ?').bind(id),
    ...playerStmts(db, id, players),
  ]);
  const ch = changes(id, before, await snapshot(db, id));
  await auditStmt(ctx, {
    action: 'dodgebeer.game.edit', entity_type: 'dodgebeer_game', entity_id: id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} fixed a dodgebeer game (${describe(game, players, names)})`,
  }).run();
  return { id };
}

async function deleteGame(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await snapshot(db, id);
  canChange(ctx, before.game);
  const names = await getPlayers(db, before.players.map((x) => x.player_id));
  const known = before.players.filter((x) => names.has(x.player_id));
  const ch = changes(id, before, { game: null, players: [] });
  await db.batch([
    db.prepare('DELETE FROM dodgebeer_game_players WHERE game_id = ?').bind(id),
    db.prepare('DELETE FROM dodgebeer_games WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'dodgebeer.game.delete', entity_type: 'dodgebeer_game', entity_id: id, before: ch.before, after: ch.after, undoable: true,
      summary: `${firstName(ctx.user.name)} deleted a dodgebeer game (${describe(before.game, known, names)})`,
    }),
  ]);
  return { ok: true };
}

// ---------- roster ----------

async function playerRow(db, id) {
  const p = await db.prepare('SELECT * FROM dodgebeer_players WHERE id = ?').bind(id).first();
  if (!p) throw new HttpError(404, 'That brother was removed from the roster');
  return p;
}

async function nameFree(db, name, exceptId = 0) {
  const taken = await db.prepare('SELECT 1 FROM dodgebeer_players WHERE lower(trim(name)) = lower(?) AND id != ?').bind(name, exceptId).first();
  if (taken) throw new HttpError(400, 'That name is already on the roster');
}

async function addPlayer(ctx) {
  const db = ctx.env.DB;
  const name = str(ctx.body.name, 'Name', { min: 1, max: 60 });
  await nameFree(db, name);
  const row = await db.prepare('INSERT INTO dodgebeer_players (name, created_by, created_at) VALUES (?, ?, ?) RETURNING *')
    .bind(name, ctx.user.id, now()).first();
  await auditStmt(ctx, {
    action: 'dodgebeer.player.add', entity_type: 'dodgebeer_player', entity_id: row.id, undoable: true,
    before: [{ t: 'dodgebeer_players', k: { id: row.id }, r: null }], after: [{ t: 'dodgebeer_players', k: { id: row.id }, r: row }],
    summary: `${firstName(ctx.user.name)} added ${name} to the dodgebeer roster`,
  }).run();
  return { id: row.id };
}

async function renamePlayer(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await playerRow(db, id);
  const name = str(ctx.body.name, 'Name', { min: 1, max: 60 });
  await nameFree(db, name, id);
  const after = { ...before, name };
  await db.batch([
    db.prepare('UPDATE dodgebeer_players SET name = ? WHERE id = ?').bind(name, id),
    auditStmt(ctx, {
      action: 'dodgebeer.player.rename', entity_type: 'dodgebeer_player', entity_id: id, undoable: true,
      before: [{ t: 'dodgebeer_players', k: { id }, r: before }], after: [{ t: 'dodgebeer_players', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} renamed ${before.name} to ${name} in Dodgebeer`,
    }),
  ]);
  return { ok: true };
}

async function removePlayer(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await playerRow(db, id);
  if (await db.prepare('SELECT 1 FROM dodgebeer_game_players WHERE player_id = ?').bind(id).first()) {
    throw new HttpError(400, 'This brother has games. Delete those games first.');
  }
  const { results: feats } = await db.prepare('SELECT * FROM dodgebeer_feats WHERE player_id = ?').bind(id).all();
  await db.batch([
    db.prepare('DELETE FROM dodgebeer_feats WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM dodgebeer_players WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'dodgebeer.player.remove', entity_type: 'dodgebeer_player', entity_id: id, undoable: true,
      before: [{ t: 'dodgebeer_players', k: { id }, r: before }, ...feats.map((f) => ({ t: 'dodgebeer_feats', k: { id: f.id }, r: f }))],
      after: [{ t: 'dodgebeer_players', k: { id }, r: null }, ...feats.map((f) => ({ t: 'dodgebeer_feats', k: { id: f.id }, r: null }))],
      summary: `${firstName(ctx.user.name)} removed ${before.name} from the dodgebeer roster`,
    }),
  ]);
  return { ok: true };
}

// "This is me": link your account to a roster name nobody has claimed.
async function claim(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const p = await playerRow(db, id);
  if (p.user_id === ctx.user.id) return { ok: true };
  if (p.user_id) throw new HttpError(400, 'Another brother already linked this name. Ask A, B or C to fix it.');
  if (await db.prepare('SELECT 1 FROM dodgebeer_players WHERE user_id = ?').bind(ctx.user.id).first()) {
    throw new HttpError(400, 'You are already linked to a name. Unlink it first.');
  }
  await db.batch([
    db.prepare('UPDATE dodgebeer_players SET user_id = ? WHERE id = ? AND user_id IS NULL').bind(ctx.user.id, id),
    auditStmt(ctx, { action: 'dodgebeer.player.link', entity_type: 'dodgebeer_player', entity_id: id, summary: `${firstName(ctx.user.name)} claimed ${p.name} on the dodgebeer roster as himself` }),
  ]);
  return { ok: true };
}

async function unlink(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const p = await playerRow(db, id);
  if (!p.user_id) return { ok: true };
  if (p.user_id !== ctx.user.id && !ctx.perms.admin) throw new HttpError(403, 'Only that brother, or A, B and C, can unlink this name');
  await db.batch([
    db.prepare('UPDATE dodgebeer_players SET user_id = NULL, autolink = 0 WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'dodgebeer.player.unlink', entity_type: 'dodgebeer_player', entity_id: id, summary: `${firstName(ctx.user.name)} unlinked ${p.name} from an account in Dodgebeer` }),
  ]);
  return { ok: true };
}

// ---------- shoeys and naked miles ----------

async function addFeat(ctx) {
  const db = ctx.env.DB;
  const type = ctx.body.type;
  if (!FEATS[type]) throw new HttpError(400, 'Pick shoey or naked mile');
  const p = await playerRow(db, int(ctx.body.player_id, 'Brother', { min: 1 }));
  const key = `dodgefeat:${ctx.user.id}`;
  if (await isLimited(db, key, 40, 3600)) throw new HttpError(429, 'That is a lot of shoeys. Try again in a bit.');
  const row = await db.prepare('INSERT INTO dodgebeer_feats (player_id, type, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING *')
    .bind(p.id, type, ctx.user.id, now()).first();
  await Promise.all([
    bump(db, key, 3600),
    auditStmt(ctx, {
      action: 'dodgebeer.feat', entity_type: 'dodgebeer_feat', entity_id: row.id, undoable: true,
      before: [{ t: 'dodgebeer_feats', k: { id: row.id }, r: null }], after: [{ t: 'dodgebeer_feats', k: { id: row.id }, r: row }],
      summary: `${firstName(ctx.user.name)} logged ${FEATS[type]} for ${p.name}`,
    }).run(),
  ]);
  return { id: row.id };
}

async function removeFeat(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const f = await db.prepare('SELECT f.*, p.name, p.user_id FROM dodgebeer_feats f LEFT JOIN dodgebeer_players p ON p.id = f.player_id WHERE f.id = ?').bind(id).first();
  if (!f) throw new HttpError(404, 'Already taken off');
  if (f.created_by !== ctx.user.id && f.user_id !== ctx.user.id && !ctx.perms.admin) {
    throw new HttpError(403, 'Only the brother who logged it, the brother it was for, or A, B and C can take it off');
  }
  const { name, user_id, ...row } = f; // eslint-disable-line no-unused-vars
  await db.batch([
    db.prepare('DELETE FROM dodgebeer_feats WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'dodgebeer.feat.delete', entity_type: 'dodgebeer_feat', entity_id: id, undoable: true,
      before: [{ t: 'dodgebeer_feats', k: { id }, r: row }], after: [{ t: 'dodgebeer_feats', k: { id }, r: null }],
      summary: `${firstName(ctx.user.name)} took ${FEATS[f.type]} off ${name || 'a brother'}`,
    }),
  ]);
  return { ok: true };
}

export const dodgebeerRoutes = [
  ['GET', '/api/dodgebeer', data],
  ['POST', '/api/dodgebeer/games', createGame],
  ['PUT', '/api/dodgebeer/games/:id', updateGame],
  ['DELETE', '/api/dodgebeer/games/:id', deleteGame],
  ['POST', '/api/dodgebeer/players', addPlayer],
  ['PUT', '/api/dodgebeer/players/:id', renamePlayer, { admin: true }],
  ['DELETE', '/api/dodgebeer/players/:id', removePlayer, { admin: true }],
  ['POST', '/api/dodgebeer/players/:id/claim', claim],
  ['POST', '/api/dodgebeer/players/:id/unlink', unlink],
  ['POST', '/api/dodgebeer/feats', addFeat],
  ['DELETE', '/api/dodgebeer/feats/:id', removeFeat],
];

// Pool app: Erik Sandler's single-file pool ladder (pool.html, kept as-is) served at /pool, plus its two API routes.
// The page keeps its own look and logic; this file gives it the logged-in brother, shared storage and permission checks.
// Moderators (edit/delete matches, rename/remove players, seasons, import) = whoever holds chapter role A, B, C or D.
// The Admin › Roles switch is ignored here on purpose: D's switch is off in production to keep D view-only in Calendar,
// and Zack wants D to moderate pool.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump, b64url, SECURITY_HEADERS } from '../../lib.js';
import { loadSession } from '../../auth.js';
import POOL_HTML from './pool.html';

const MOD_ROLES = ['A', 'B', 'C', 'D'];
export const isPoolMod = (perms) => !!perms && perms.roles.some((r) => MOD_ROLES.includes(r.key));
const playerIdFor = (user) => `user-${user.id}`;

// The page answers every refusal with one of 400/403/409/422 so it drops the change instead of retrying it forever.
const refuse = (msg) => new HttpError(409, msg);

// ---------- the page ----------

export async function servePool(req, env) {
  const ctx = { req, env };
  await loadSession(ctx);
  if (!ctx.user) return Response.redirect(new URL('/', req.url).toString(), 302);
  const u = ctx.user;
  const mod = isPoolMod(ctx.perms);
  const role = (ctx.perms.roles.find((r) => MOD_ROLES.includes(r.key)) || {}).key || '';
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const cfg = { user: { id: String(u.id), name: u.name || 'Brother', role, playerId: playerIdFor(u) }, isModerator: mod };
  // JSON inside <script>: escape < and the two line separators so a name can't close the tag.
  const cfgJs = JSON.stringify(cfg).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const boot = `<script nonce="${nonce}">
window.DC_POOL = ${cfgJs};
window.DC_POOL.exitUrl = '/';
window.DC_POOL.allowAddPlayers = true;
(function () {
  var get = function () { return fetch('/api/pool', { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); };
  window.DC_POOL.storage = {
    load: get,
    onChange: function (change) {
      return fetch('/api/pool/changes', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-dc-csrf': '1' }, body: JSON.stringify(change) });
    },
    subscribe: function (cb) {
      var t = setInterval(function () { if (document.visibilityState === 'visible') get().then(cb, function () {}); }, 15000);
      return function () { clearInterval(t); };
    }
  };
})();
</script>
`;
  const at = POOL_HTML.lastIndexOf('<script>');
  const html = POOL_HTML.slice(0, at) + boot + `<script nonce="${nonce}">` + POOL_HTML.slice(at + '<script>'.length);
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  // Its own policy: the page's two inline scripts run only with this response's nonce, and its fonts are embedded (data:).
  // Every other page keeps the main app's policy.
  headers.set('Content-Security-Policy',
    `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; ` +
    "connect-src 'self'; font-src data:; manifest-src 'self'; worker-src 'self'; object-src 'none'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  if (ctx.setCookie) headers.append('set-cookie', ctx.setCookie);
  return new Response(html, { headers });
}

// ---------- reading ----------

async function readMeta(db) {
  const m = await db.prepare('SELECT season, si, past_seasons FROM pool_meta WHERE id = 1').first();
  return { season: m.season, si: m.si, pastSeasons: JSON.parse(m.past_seasons || '[]') };
}

// Every brother with an active, named account is on the ladder as 'user-<id>' (named from his profile, so new
// brothers and name changes show up by themselves). pool_players holds the rest: names typed in search, and a saved
// copy of each brother who has played, so his matches still have a name if his account is deactivated.
const ACCOUNTS = "SELECT id, name, created_at FROM users WHERE status = 'active' AND name IS NOT NULL AND trim(name) != ''";
const accountId = (id) => (/^user-\d+$/.test(id) ? Number(id.slice(5)) : null);

async function getAll(ctx) {
  const db = ctx.env.DB;
  const [meta, accounts, stored, matches] = await Promise.all([
    readMeta(db),
    db.prepare(ACCOUNTS).all(),
    db.prepare('SELECT id, name, created FROM pool_players ORDER BY created, id').all(),
    db.prepare('SELECT id, ts, season, side_a, side_b, winner, balls_left FROM pool_matches ORDER BY ts, id').all(),
  ]);
  const live = accounts.results.map((u) => ({ id: `user-${u.id}`, name: u.name.replace(/\s+/g, ' ').trim(), created: Date.parse(u.created_at) || 0 }));
  const liveIds = new Set(live.map((p) => p.id));
  return {
    ...meta,
    players: [...live, ...stored.results.filter((p) => !liveIds.has(p.id))],
    matches: matches.results.map((m) => {
      const out = { id: m.id, ts: m.ts, s: m.season, a: JSON.parse(m.side_a), b: JSON.parse(m.side_b), winner: m.winner };
      if (m.balls_left != null) out.left = m.balls_left;
      return out;
    }),
  };
}

// ---------- validation ----------

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
function pid(v, field = 'Player') {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new HttpError(400, `${field} id is not valid`);
  return v;
}
// Times are ms since epoch. Imported demo data can have fractions, so round.
const ms = (v, field) => int(typeof v === 'number' ? Math.round(v) : v, field, { min: 1e12, max: Date.now() + 86400000 });
const cleanName = (v, field = 'Name') => str(typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v, field, { min: 1, max: 40 });

function readPlayer(p) {
  if (!p || typeof p !== 'object') throw new HttpError(400, 'Player missing');
  return { id: pid(p.id), name: cleanName(p.name), created: p.created == null ? Date.now() : ms(p.created, 'Player date') };
}

function readMatch(m, si) {
  if (!m || typeof m !== 'object') throw new HttpError(400, 'Match missing');
  const side = (v) => {
    if (!Array.isArray(v) || v.length < 1 || v.length > 2) throw new HttpError(400, 'Each side needs one or two players');
    return v.map((x) => pid(x));
  };
  const a = side(m.a), b = side(m.b);
  if (a.length !== b.length) throw new HttpError(400, 'Play 1v1 or 2v2');
  if (new Set([...a, ...b]).size !== a.length + b.length) throw new HttpError(400, 'A player can only be on one side');
  if (m.winner !== 'a' && m.winner !== 'b') throw new HttpError(400, 'Pick the winner');
  return {
    id: pid(m.id, 'Match'),
    ts: ms(m.ts, 'Match time'),
    s: m.s == null ? 0 : int(m.s, 'Season', { min: 0, max: si }),
    a, b,
    winner: m.winner,
    left: m.left == null ? null : int(m.left, 'Balls left', { min: 0, max: 7 }),
  };
}

const sameMatch = (row, m) => row.ts === m.ts && row.season === m.s && row.side_a === JSON.stringify(m.a)
  && row.side_b === JSON.stringify(m.b) && row.winner === m.winner && (row.balls_left ?? null) === m.left;

// Names for these player ids: active accounts first, then saved rows. A missing id means that player doesn't exist.
async function playerNames(db, ids) {
  const q = ids.map(() => '?').join(',');
  const { results } = await db.prepare(`SELECT id, name FROM pool_players WHERE id IN (${q})`).bind(...ids).all();
  const names = new Map(results.map((r) => [r.id, r.name]));
  const uids = ids.map(accountId).filter((n) => n);
  if (uids.length) {
    const acc = await db.prepare(`${ACCOUNTS} AND id IN (${uids.map(() => '?').join(',')})`).bind(...uids).all();
    for (const u of acc.results) names.set(`user-${u.id}`, u.name.replace(/\s+/g, ' ').trim());
  }
  return names;
}

const sideName = (names, ids) => ids.map((id) => names.get(id) || 'someone').join(' & ');

// A typed name can't match a brother's account name or another player's name.
async function nameTaken(db, name, exceptId) {
  return !!(await db.prepare('SELECT 1 FROM pool_players WHERE lower(name) = lower(?) AND id != ?').bind(name, exceptId).first())
    || !!(await db.prepare(`${ACCOUNTS} AND lower(name) = lower(?)`).bind(name).first());
}

// ---------- changes ----------

async function change(ctx) {
  const db = ctx.env.DB;
  const c = ctx.body || {};
  const mod = isPoolMod(ctx.perms);
  const me = firstName(ctx.user.name);
  const t = now();
  const needMod = () => { if (!mod) throw new HttpError(403, 'Only A, B, C and D can do that'); };

  const limitKey = `pool:${ctx.user.id}`;
  if (!mod && await isLimited(db, limitKey, 300, 3600)) throw new HttpError(429, 'Too many changes. Try again later.');
  await bump(db, limitKey, 3600);

  const meta = await readMeta(db);

  switch (c.type) {
    case 'match.add':
    case 'match.update': {
      const m = readMatch(c.match, meta.si);
      const row = await db.prepare('SELECT * FROM pool_matches WHERE id = ?').bind(m.id).first();
      if (c.type === 'match.update') {
        needMod();
        if (!row) throw refuse('That match was deleted');
      } else if (row) {
        // Retries of the same match are fine; changing a saved match is a moderator's job (Undo re-sends a deleted match as match.add).
        if (sameMatch(row, m)) return { ok: true };
        needMod();
      }
      const names = await playerNames(db, [...m.a, ...m.b]);
      if (names.size !== m.a.length + m.b.length) throw refuse('A player in that match was removed');
      const win = m.winner === 'a' ? m.a : m.b, lose = m.winner === 'a' ? m.b : m.a;
      const what = `${sideName(names, win)} beat ${sideName(names, lose)}${m.left != null ? ` (${m.left} left)` : ''}`;
      const stmts = [];
      if (row) {
        stmts.push(db.prepare('UPDATE pool_matches SET ts = ?, season = ?, side_a = ?, side_b = ?, winner = ?, balls_left = ?, updated_by = ?, updated_at = ? WHERE id = ?')
          .bind(m.ts, m.s, JSON.stringify(m.a), JSON.stringify(m.b), m.winner, m.left, ctx.user.id, t, m.id));
      } else {
        stmts.push(db.prepare('INSERT INTO pool_matches (id, ts, season, side_a, side_b, winner, balls_left, logged_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(m.id, m.ts, m.s, JSON.stringify(m.a), JSON.stringify(m.b), m.winner, m.left, ctx.user.id, t));
      }
      // Save a copy of each brother's name, so his matches keep a name if his account is ever deactivated.
      for (const id of [...m.a, ...m.b]) {
        if (!accountId(id)) continue;
        stmts.push(db.prepare('INSERT INTO pool_players (id, name, created, user_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name')
          .bind(id, names.get(id), Date.now(), accountId(id), ctx.user.id, t));
      }
      stmts.push(auditStmt(ctx, {
        action: row ? 'pool.match.update' : 'pool.match.add', entity_type: 'pool_match', entity_id: m.id,
        summary: row ? `${me} changed a pool match: ${what}` : `${me} logged a pool match: ${what}`,
      }));
      await db.batch(stmts);
      return { ok: true };
    }

    case 'match.delete': {
      needMod();
      const id = pid(c.id, 'Match');
      const row = await db.prepare('SELECT * FROM pool_matches WHERE id = ?').bind(id).first();
      if (!row) return { ok: true };
      const a = JSON.parse(row.side_a), b = JSON.parse(row.side_b);
      const names = await playerNames(db, [...a, ...b]);
      await db.batch([
        db.prepare('DELETE FROM pool_matches WHERE id = ?').bind(id),
        auditStmt(ctx, { action: 'pool.match.delete', entity_type: 'pool_match', entity_id: id, before: [{ t: 'pool_matches', k: { id }, r: row }],
          summary: `${me} deleted a pool match: ${sideName(names, a)} vs ${sideName(names, b)}` }),
      ]);
      return { ok: true };
    }

    case 'player.add':
    case 'player.update': {
      const p = readPlayer(c.player);
      // Brothers are on the ladder through their accounts: adding one is a no-op, and his name comes from his profile.
      if (p.id.startsWith('user-')) {
        if (c.type === 'player.update') { needMod(); throw refuse("A brother's name comes from his profile"); }
        if (accountId(p.id) && (await playerNames(db, [p.id])).has(p.id)) return { ok: true };
        throw new HttpError(400, 'Player id is not valid');
      }
      const row = await db.prepare('SELECT * FROM pool_players WHERE id = ?').bind(p.id).first();
      if (c.type === 'player.update') {
        needMod();
        if (!row) throw refuse('That player was removed');
      } else if (row) {
        if (row.name === p.name) return { ok: true };
        needMod();
      }
      const userId = null;
      if (await nameTaken(db, p.name, p.id)) throw refuse(`${p.name} is already on the ladder`);
      if (row) {
        await db.batch([
          db.prepare('UPDATE pool_players SET name = ? WHERE id = ?').bind(p.name, p.id),
          auditStmt(ctx, { action: 'pool.player.rename', entity_type: 'pool_player', entity_id: p.id, summary: `${me} renamed pool player ${row.name} to ${p.name}` }),
        ]);
      } else {
        await db.batch([
          db.prepare('INSERT INTO pool_players (id, name, created, user_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .bind(p.id, p.name, p.created, userId, ctx.user.id, t),
          auditStmt(ctx, { action: 'pool.player.add', entity_type: 'pool_player', entity_id: p.id,
            summary: `${me} added ${p.name} to the pool ladder` }),
        ]);
      }
      return { ok: true };
    }

    case 'player.delete': {
      needMod();
      // For a brother this clears his matches; he stays on the ladder because his account is still active.
      const id = pid(c.id);
      let row = await db.prepare('SELECT * FROM pool_players WHERE id = ?').bind(id).first();
      if (!row && accountId(id)) { const name = (await playerNames(db, [id])).get(id); if (name) row = { name }; }
      if (!row) return { ok: true };
      const inMatch = 'EXISTS (SELECT 1 FROM json_each(side_a) WHERE value = ?1) OR EXISTS (SELECT 1 FROM json_each(side_b) WHERE value = ?1)';
      const n = await db.prepare(`SELECT COUNT(*) AS n FROM pool_matches WHERE ${inMatch}`).bind(id).first();
      await db.batch([
        db.prepare(`DELETE FROM pool_matches WHERE ${inMatch}`).bind(id),
        db.prepare('DELETE FROM pool_players WHERE id = ?').bind(id),
        auditStmt(ctx, { action: 'pool.player.delete', entity_type: 'pool_player', entity_id: id,
          summary: `${me} removed ${row.name} from the pool ladder (${n.n} match${n.n === 1 ? '' : 'es'})` }),
      ]);
      return { ok: true };
    }

    case 'season.rename': {
      needMod();
      const name = cleanName(c.season, 'Season name');
      if (name === meta.season) return { ok: true };
      await db.batch([
        db.prepare('UPDATE pool_meta SET season = ? WHERE id = 1').bind(name),
        auditStmt(ctx, { action: 'pool.season.rename', entity_type: 'pool_meta', entity_id: 1, summary: `${me} renamed the pool season ${meta.season} to ${name}` }),
      ]);
      return { ok: true };
    }

    case 'season.reset': {
      needMod();
      const index = int(c.index, 'Season', { min: 1, max: 1000 });
      const name = cleanName(c.season, 'Season name');
      const ps = c.pastSeason || {};
      const past = { i: int(ps.i, 'Season', { min: 0, max: 1000 }), name: cleanName(ps.name, 'Season name'), ended: ms(ps.ended, 'Season end') };
      if (meta.si === index && meta.pastSeasons.some((p) => p.i === past.i)) return { ok: true };   // already done (retry)
      if (index !== meta.si + 1 || past.i !== meta.si) throw refuse('Someone else changed the season first');
      const list = [...meta.pastSeasons.filter((p) => p.i !== past.i), past];
      await db.batch([
        db.prepare('UPDATE pool_meta SET si = ?, season = ?, past_seasons = ? WHERE id = 1').bind(index, name, JSON.stringify(list)),
        auditStmt(ctx, { action: 'pool.season.reset', entity_type: 'pool_meta', entity_id: 1, summary: `${me} ended pool season ${past.name} and started ${name}` }),
      ]);
      return { ok: true };
    }

    case 'season.undo': {
      // Undo of a new season: only when the season is still the one right after `index` (otherwise it already happened).
      needMod();
      const index = int(c.index, 'Season', { min: 0, max: 1000 });
      const name = cleanName(c.season, 'Season name');
      if (meta.si !== index + 1) return { ok: true };
      const list = meta.pastSeasons.filter((p) => p.i !== index);
      await db.batch([
        db.prepare('UPDATE pool_meta SET si = ?, season = ?, past_seasons = ? WHERE id = 1').bind(index, name, JSON.stringify(list)),
        db.prepare('UPDATE pool_matches SET season = ? WHERE season > ?').bind(index, index),
        auditStmt(ctx, { action: 'pool.season.undo', entity_type: 'pool_meta', entity_id: 1, summary: `${me} undid the new pool season (back to ${name})` }),
      ]);
      return { ok: true };
    }

    case 'replace': {
      needMod();
      return replaceAll(ctx, c.db, me, t);
    }

    default:
      throw new HttpError(400, 'Unknown change');
  }
}

// Import a backup: overwrite everything in one batch (D1 runs a batch as one transaction).
async function replaceAll(ctx, d, me, t) {
  const db = ctx.env.DB;
  if (!d || !Array.isArray(d.players) || !Array.isArray(d.matches)) throw new HttpError(400, 'Not a valid backup');
  if (d.players.length > 2000 || d.matches.length > 5000) throw new HttpError(400, 'That backup is too big');
  const si = d.si == null ? 0 : int(d.si, 'Season', { min: 0, max: 1000 });
  const season = cleanName(d.season || 'Season', 'Season name');
  const past = (Array.isArray(d.pastSeasons) ? d.pastSeasons : []).slice(0, 1000)
    .map((p) => ({ i: int(p.i, 'Season', { min: 0, max: 1000 }), name: cleanName(p.name, 'Season name'), ended: ms(p.ended, 'Season end') }));
  const players = d.players.map(readPlayer);
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length) throw new HttpError(400, 'A player is in the backup twice');
  const lower = new Set(players.map((p) => p.name.toLowerCase()));
  if (lower.size !== players.length) throw new HttpError(400, 'Two players in the backup have the same name');
  const matches = d.matches.map((m) => readMatch(m, si));
  if (new Set(matches.map((m) => m.id)).size !== matches.length) throw new HttpError(400, 'A match is in the backup twice');
  if (matches.some((m) => [...m.a, ...m.b].some((id) => !ids.has(id)))) throw new HttpError(400, 'A match in the backup has a player who is not in it');
  const userIdOf = (id) => (id.startsWith('user-') && Number.isInteger(Number(id.slice(5))) ? Number(id.slice(5)) : null);

  const stmts = [
    db.prepare('DELETE FROM pool_matches'),
    db.prepare('DELETE FROM pool_players'),
    db.prepare('UPDATE pool_meta SET season = ?, si = ?, past_seasons = ? WHERE id = 1').bind(season, si, JSON.stringify(past)),
  ];
  const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
  for (const part of chunk(players, 15)) {
    stmts.push(db.prepare(`INSERT INTO pool_players (id, name, created, user_id, created_by, created_at) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`)
      .bind(...part.flatMap((p) => [p.id, p.name, p.created, userIdOf(p.id), ctx.user.id, t])));
  }
  for (const part of chunk(matches, 10)) {
    stmts.push(db.prepare(`INSERT INTO pool_matches (id, ts, season, side_a, side_b, winner, balls_left, logged_by, created_at) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`)
      .bind(...part.flatMap((m) => [m.id, m.ts, m.s, JSON.stringify(m.a), JSON.stringify(m.b), m.winner, m.left, ctx.user.id, t])));
  }
  stmts.push(auditStmt(ctx, { action: 'pool.import', entity_type: 'pool_meta', entity_id: 1,
    summary: `${me} imported a pool backup (${players.length} players, ${matches.length} matches)` }));
  await db.batch(stmts);
  return { ok: true };
}

export const poolRoutes = [
  ['GET', '/api/pool', getAll],
  ['POST', '/api/pool/changes', change],
];

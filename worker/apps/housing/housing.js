// Housing app: who can do what (the housing team) and the H's screen to appoint it. Repairs live in repairs.js.
// Access levels are explained in shared/housing.js. Every check happens here, never only in the app.
import { HttpError, now, int, auditStmt, firstName } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { APPOINTED, ONE_ONLY, levelName, hasFull, onTeam, canAppoint } from '../../../shared/housing.js';

const photoUrl = (u) => (u.has_photo ? `/api/users/${u.id}/photo?v=${u.photo_version}` : null);

// The H (full access) and the A (committee access) get their level from their chapter position, and only
// while that role's switch is on in Admin › Roles (same rule as every other right in the app).
function positionLevel(perms) {
  const has = (key) => perms.roles.some((r) => r.key === key && r.enabled);
  if (has('H')) return 'h';
  if (has('A')) return 'a';
  return null;
}

// Used by /api/me and by every housing route.
export async function housingLevel(db, user, perms) {
  const pos = positionLevel(perms);
  if (pos) return pos;
  const row = await db.prepare('SELECT role FROM housing_roles WHERE user_id = ?').bind(user.id).first();
  return row ? row.role : 'brother';
}

export async function level(ctx) {
  if (!ctx.housing) ctx.housing = await housingLevel(ctx.env.DB, ctx.user, ctx.perms);
  return ctx.housing;
}

// Guards for routes: needFull for the H, Internal H and External H; needTeam adds the committee and the A.
export async function needFull(ctx) {
  if (!hasFull(await level(ctx))) throw new HttpError(403, 'Only the H, Internal H and External H can do that');
}
export async function needTeam(ctx) {
  if (!onTeam(await level(ctx))) throw new HttpError(403, 'Only the housing team can do that');
}
async function needAppoint(ctx) {
  if (!canAppoint(await level(ctx))) throw new HttpError(403, 'Only the H can pick the housing team');
}

// Brothers holding the H or A position (enabled), so they can't also be given an appointed role.
export async function positionHolders(db) {
  const { results } = await db.prepare(
    `SELECT ur.user_id, r.key FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     JOIN users u ON u.id = ur.user_id WHERE r.key IN ('H', 'A') AND r.enabled = 1 AND u.status = 'active'`
  ).all();
  const m = new Map();
  for (const x of results) if (!m.has(x.user_id) || x.key === 'H') m.set(x.user_id, x.key === 'H' ? 'h' : 'a');
  return m;
}

// Everyone can see who's on the housing team, so they know who to ask.
async function team(ctx) {
  const db = ctx.env.DB;
  const [{ results: hs }, { results: rows }] = await db.batch([
    db.prepare(
      `SELECT u.id, u.name, (u.photo IS NOT NULL) AS has_photo, u.photo_version, r.key FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
       WHERE r.key IN ('H', 'A') AND r.enabled = 1 AND u.status = 'active' ORDER BY u.name COLLATE NOCASE`
    ),
    db.prepare(
      `SELECT u.id, u.name, (u.photo IS NOT NULL) AS has_photo, u.photo_version, h.role FROM housing_roles h
       JOIN users u ON u.id = h.user_id WHERE u.status = 'active' ORDER BY u.name COLLATE NOCASE`
    ),
  ]);
  const order = { h: 0, internal_h: 1, external_h: 2, a: 3, committee: 4 };
  // Someone holding both H and A shows once, as the H.
  const pos = new Map();
  for (const u of hs) if (!pos.has(u.id) || u.key === 'H') pos.set(u.id, { ...u, level: u.key === 'H' ? 'h' : 'a' });
  const list = [
    ...[...pos.values()].map((u) => ({ id: u.id, name: u.name, photo_url: photoUrl(u), level: u.level })),
    ...rows.filter((u) => !pos.has(u.id)).map((u) => ({ id: u.id, name: u.name, photo_url: photoUrl(u), level: u.role })),
  ].sort((a, b) => order[a.level] - order[b.level] || a.name.localeCompare(b.name));
  const me = await level(ctx);
  return { me: { id: ctx.user.id, level: me, full: hasFull(me), team: onTeam(me), appoint: canAppoint(me) }, team: list };
}

// The H's picker: every active brother with his housing level.
async function brothers(ctx) {
  await needAppoint(ctx);
  const db = ctx.env.DB;
  const [{ results }, pos] = await Promise.all([
    db.prepare(
      `SELECT u.id, u.name, (u.photo IS NOT NULL) AS has_photo, u.photo_version, h.role
       FROM users u LEFT JOIN housing_roles h ON h.user_id = u.id
       WHERE u.status = 'active' AND u.name != '' ORDER BY u.name COLLATE NOCASE`
    ).all(),
    positionHolders(db),
  ]);
  return results.map((u) => ({
    id: u.id, name: u.name, photo_url: photoUrl(u),
    level: pos.get(u.id) || u.role || 'brother',
    position: pos.has(u.id), // H or A: the level comes from the position and can't be changed here
  }));
}

async function setRole(ctx) {
  await needAppoint(ctx);
  const db = ctx.env.DB;
  const userId = int(ctx.body.user_id, 'Brother', { min: 1 });
  const role = ctx.body.role;
  if (role !== 'brother' && !APPOINTED.some(([k]) => k === role)) throw new HttpError(400, 'Pick a role');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const pos = (await positionHolders(db)).get(userId);
  if (pos) throw new HttpError(400, `${u.name} gets his housing access from being the ${levelName(pos)}`);

  const cur = await db.prepare('SELECT role FROM housing_roles WHERE user_id = ?').bind(userId).first();
  const from = cur ? cur.role : 'brother';
  if (from === role) return { ok: true, replaced: null };

  const stmts = [];
  // One Internal H and one External H: giving the spot to someone new takes it from whoever had it.
  let replaced = null;
  if (ONE_ONLY.includes(role)) {
    replaced = await db.prepare(
      'SELECT u.id, u.name FROM housing_roles h JOIN users u ON u.id = h.user_id WHERE h.role = ? AND h.user_id != ?'
    ).bind(role, userId).first();
    if (replaced) {
      stmts.push(db.prepare('DELETE FROM housing_roles WHERE user_id = ?').bind(replaced.id));
      stmts.push(auditStmt(ctx, { action: 'housing.role', entity_type: 'user', entity_id: replaced.id,
        summary: `${firstName(ctx.user.name)} took ${levelName(role)} from ${replaced.name} (now a brother in Housing)` }));
    }
  }
  stmts.push(role === 'brother'
    ? db.prepare('DELETE FROM housing_roles WHERE user_id = ?').bind(userId)
    : db.prepare('INSERT OR REPLACE INTO housing_roles (user_id, role, assigned_by, assigned_at) VALUES (?, ?, ?, ?)')
      .bind(userId, role, ctx.user.id, now()));
  stmts.push(auditStmt(ctx, { action: 'housing.role', entity_type: 'user', entity_id: userId,
    summary: role === 'brother'
      ? `${firstName(ctx.user.name)} removed ${u.name} from the housing team (was ${levelName(from)})`
      : `${firstName(ctx.user.name)} made ${u.name} ${levelName(role)}` }));
  await db.batch(stmts);

  if (role !== 'brother' && userId !== ctx.user.id) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: 'Housing', body: `${firstName(ctx.user.name)} made you ${levelName(role)}.`, link: '/housing',
      userIds: [userId], label: 'Housing',
    }).catch((e) => console.error('housing push', e)));
  }
  return { ok: true, replaced: replaced ? replaced.name : null };
}

// The H, Internal H and External H: they get the new-repair pushes.
export async function fullUserIds(db) {
  const { results } = await db.prepare(
    `SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
     WHERE r.key = 'H' AND r.enabled = 1 AND u.status = 'active'
     UNION SELECT h.user_id FROM housing_roles h JOIN users u ON u.id = h.user_id
     WHERE h.role IN ('internal_h', 'external_h') AND u.status = 'active'`
  ).all();
  return results.map((r) => r.id);
}

// A brother's housing level without loading his session (for assigning repairs to him).
export async function levelOf(db, userId) {
  const pos = (await positionHolders(db)).get(userId);
  if (pos) return pos;
  const row = await db.prepare('SELECT role FROM housing_roles WHERE user_id = ?').bind(userId).first();
  return row ? row.role : 'brother';
}

export const housingRoutes = [
  ['GET', '/api/housing/team', team],
  ['GET', '/api/housing/brothers', brothers],
  ['PUT', '/api/housing/roles', setRole],
];

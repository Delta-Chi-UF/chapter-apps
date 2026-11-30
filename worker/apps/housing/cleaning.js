// Housing app › Cleaning.
// Everyone sees the live posting (every pledge class and its rooms) for 24 hours after it's posted.
// The H, Internal H and External H (needFull) keep the pledge class and room lists, assign rooms and post.
import { HttpError, now, str, int, auditStmt, firstName } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { POSTING_HOURS, hasFull } from '../../../shared/housing.js';
import { level, needFull } from './housing.js';

const MAX = { classes: 40, rooms: 100 };
const TABLE = { classes: 'housing_classes', rooms: 'housing_rooms' };
const NOUN = { classes: 'pledge class', rooms: 'room' };

async function current(ctx) {
  const db = ctx.env.DB, me = await level(ctx);
  const p = await db.prepare(
    `SELECT p.classes_json, p.posted_at, p.expires_at, u.name AS posted_name FROM housing_postings p
     JOIN users u ON u.id = p.posted_by WHERE p.expires_at > ? ORDER BY p.id DESC LIMIT 1`
  ).bind(now()).first();
  return {
    me: { level: me, full: hasFull(me) },
    posting: p ? { classes: JSON.parse(p.classes_json), posted_at: p.posted_at, expires_at: p.expires_at, posted_name: p.posted_name } : null,
  };
}

// The Edit screen: both lists plus the current assignments.
async function editor(ctx) {
  await needFull(ctx);
  const db = ctx.env.DB;
  const [classes, rooms, assign] = await db.batch([
    db.prepare('SELECT id, name FROM housing_classes ORDER BY sort, id'),
    db.prepare('SELECT id, name FROM housing_rooms ORDER BY sort, id'),
    db.prepare('SELECT class_id, room_id FROM housing_assignments'),
  ]);
  return { classes: classes.results, rooms: rooms.results, assign: assign.results };
}

function addTo(kind) {
  return async (ctx) => {
    await needFull(ctx);
    const db = ctx.env.DB, t = TABLE[kind];
    const name = str(ctx.body.name, kind === 'classes' ? 'Pledge class' : 'Room', { min: 1, max: 40 }).replace(/\s+/g, ' ');
    const n = await db.prepare(`SELECT count(*) AS n, COALESCE(max(sort), 0) AS s FROM ${t}`).first();
    if (n.n >= MAX[kind]) throw new HttpError(400, `That's the most ${kind === 'classes' ? 'pledge classes' : 'rooms'} the list can hold`);
    const dup = await db.prepare(`SELECT name FROM ${t} WHERE name = ?`).bind(name).first();
    if (dup) throw new HttpError(400, `${dup.name} is already on the list`);
    const row = await db.prepare(`INSERT INTO ${t} (name, sort, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING id, name`)
      .bind(name, n.s + 1, ctx.user.id, now()).first();
    await auditStmt(ctx, { action: `housing.${kind}.add`, entity_type: t, entity_id: row.id, summary: `${firstName(ctx.user.name)} added ${NOUN[kind]} ${name}` }).run();
    return row;
  };
}

// Removing takes it out of the saved assignments too. A posting that's already up keeps it.
function removeFrom(kind) {
  return async (ctx) => {
    await needFull(ctx);
    const db = ctx.env.DB, t = TABLE[kind], id = int(ctx.params.id, 'Id');
    const row = await db.prepare(`SELECT id, name FROM ${t} WHERE id = ?`).bind(id).first();
    if (!row) throw new HttpError(404, 'Already removed');
    await db.batch([
      db.prepare(`DELETE FROM housing_assignments WHERE ${kind === 'classes' ? 'class_id' : 'room_id'} = ?`).bind(id),
      db.prepare(`DELETE FROM ${t} WHERE id = ?`).bind(id),
      auditStmt(ctx, { action: `housing.${kind}.remove`, entity_type: t, entity_id: id, summary: `${firstName(ctx.user.name)} removed ${NOUN[kind]} ${row.name}` }),
    ]);
    return { ok: true };
  };
}

// Save = post. Replaces the saved assignments, posts them for 24 hours and tells everyone.
// Body: { assign: [{ class_id, room_ids: [...] }, ...] }. Classes left out get nothing this time.
async function post(ctx) {
  await needFull(ctx);
  const db = ctx.env.DB;
  const [classes, rooms] = await db.batch([
    db.prepare('SELECT id, name FROM housing_classes ORDER BY sort, id'),
    db.prepare('SELECT id, name FROM housing_rooms ORDER BY sort, id'),
  ]);
  if (!classes.results.length) throw new HttpError(400, 'Add a pledge class first');
  const classIds = new Set(classes.results.map((c) => c.id));
  const roomName = new Map(rooms.results.map((r) => [r.id, r.name]));
  const roomOrder = new Map(rooms.results.map((r, i) => [r.id, i]));
  const raw = Array.isArray(ctx.body.assign) ? ctx.body.assign : [];
  if (raw.length > MAX.classes) throw new HttpError(400, 'Too many pledge classes');
  const pairs = new Map(); // class id -> Set of room ids
  for (const a of raw) {
    const cid = int(a && a.class_id, 'Pledge class', { min: 1 });
    if (!classIds.has(cid)) throw new HttpError(400, 'A pledge class was removed. Pull to refresh and try again.');
    const ids = Array.isArray(a.room_ids) ? a.room_ids : [];
    if (ids.length > MAX.rooms) throw new HttpError(400, 'Too many rooms');
    const set = pairs.get(cid) || new Set();
    for (const r of ids) {
      const rid = int(r, 'Room', { min: 1 });
      if (!roomName.has(rid)) throw new HttpError(400, 'A room was removed. Pull to refresh and try again.');
      set.add(rid);
    }
    pairs.set(cid, set);
  }
  const snapshot = classes.results.map((c) => ({
    name: c.name,
    rooms: [...(pairs.get(c.id) || [])].sort((a, b) => roomOrder.get(a) - roomOrder.get(b)).map((id) => roomName.get(id)),
  }));
  const t = now(), expires = new Date(Date.now() + POSTING_HOURS * 3600000).toISOString();
  const stmts = [db.prepare('DELETE FROM housing_assignments')];
  for (const [cid, set] of pairs) for (const rid of set) stmts.push(db.prepare('INSERT INTO housing_assignments (class_id, room_id) VALUES (?, ?)').bind(cid, rid));
  stmts.push(db.prepare('INSERT INTO housing_postings (classes_json, posted_by, posted_at, expires_at) VALUES (?, ?, ?, ?)').bind(JSON.stringify(snapshot), ctx.user.id, t, expires));
  const count = snapshot.reduce((n, c) => n + c.rooms.length, 0);
  stmts.push(auditStmt(ctx, { action: 'housing.cleaning.post', entity_type: 'housing_postings',
    summary: `${firstName(ctx.user.name)} posted cleaning assignments (${count} room${count === 1 ? '' : 's'}, ${snapshot.length} pledge class${snapshot.length === 1 ? '' : 'es'})` }));
  await db.batch(stmts);

  const { results } = await db.prepare("SELECT id FROM users WHERE status = 'active' AND id != ?").bind(ctx.user.id).all();
  if (results.length) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: 'Cleaning', body: 'Cleaning assignments are up. Open Housing to see your rooms.', link: '/housing',
      userIds: results.map((r) => r.id), label: 'Everyone',
    }).catch((e) => console.error('cleaning push', e)));
  }
  return { ok: true, expires_at: expires };
}

export const cleaningRoutes = [
  ['GET', '/api/housing/cleaning', current],
  ['GET', '/api/housing/cleaning/edit', editor],
  ['PUT', '/api/housing/cleaning', post],
  ['POST', '/api/housing/classes', addTo('classes')],
  ['DELETE', '/api/housing/classes/:id', removeFrom('classes')],
  ['POST', '/api/housing/rooms', addTo('rooms')],
  ['DELETE', '/api/housing/rooms/:id', removeFrom('rooms')],
];

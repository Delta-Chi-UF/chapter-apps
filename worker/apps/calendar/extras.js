// Spring update phase 4: everything added around an event.
// Event types (templates), Checklist & notes, sober monitors, "Can you make it?", photos, My events,
// and the cron that sends reminders, event-day banner pushes, sober monitor reminders and checklist due dates.
import { HttpError, now, str, int, bool, dateStr, auditStmt, firstName, getSetting, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { visFilter } from './events.js';
import { localToIso, dateKey, addDays, dayOfWeek, todayKey, fmtTime, fmtDate, timeOf } from '../../../shared/time.js';

const ACTIVE = "u.status = 'active' AND u.member = 'active'";
export const REMINDERS = [15, 30, 60, 120, 180, 360, 1440, 2880];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SOBER_CATS = /brotherhood|social|recruit|rush/i;

// ---------- shared helpers ----------

async function loadEvent(ctx, id) {
  const v = visFilter(ctx.perms.isExec, ctx.user.id);
  const e = await ctx.env.DB.prepare(`SELECT e.*, c.name AS category FROM events e JOIN categories c ON c.id = e.category_id WHERE e.id = ? AND e.deleted_at IS NULL${v.sql}`)
    .bind(int(id, 'id'), ...v.args).first();
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}

// The event's owner (who made it), anyone who can edit its category (A, B, C and F have every category) edit
// the checklist and notes. Exec and owners see them.
export const canEditExtras = (ctx, e) => ctx.perms.editCats.has(e.category_id) || e.created_by === ctx.user.id;
export const canSeeExtras = (ctx, e) => ctx.perms.isExec || canEditExtras(ctx, e);
const canSober = (ctx) => holds(ctx, 'A', 'B', 'F');
export const soberCategory = (name) => SOBER_CATS.test(name || '');

// Who an event is for: the picked people, exec for exec-only events, otherwise every active member.
export async function audienceIds(db, e) {
  let sql = `SELECT u.id FROM users u WHERE ${ACTIVE}`;
  const args = [];
  if (e.people) { sql += ' AND u.id IN (SELECT value FROM json_each(?))'; args.push(e.people); }
  if (e.visibility === 'exec') sql += ' AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.is_exec = 1)';
  const { results } = await db.prepare(sql).bind(...args).all();
  return results.map((r) => r.id);
}

// N days before a date; business days skip Saturdays and Sundays.
export function dueBefore(dateKeyStr, days, business) {
  if (!business) return addDays(dateKeyStr, -days);
  let d = dateKeyStr, left = days;
  while (left > 0) { d = addDays(d, -1); const w = dayOfWeek(d); if (w !== 0 && w !== 6) left--; }
  return d;
}

export function cleanChecklist(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'Checklist is invalid');
  if (raw.length > 30) throw new HttpError(400, 'A checklist can have at most 30 items');
  return raw.map((i) => ({
    text: str(i && i.text, 'Checklist item', { min: 1, max: 140 }),
    days: i.days == null || i.days === '' ? null : int(i.days, 'Days before', { min: 0, max: 120 }),
    business: !!i.business,
  }));
}

// Inserts checklist items for an event, turning "days before" into due dates.
export function checklistStmts(ctx, eventId, startAt, items, sortFrom = 0) {
  const t = now();
  const start = dateKey(startAt);
  return items.map((i, n) => ctx.env.DB.prepare(
    'INSERT INTO event_checklist (event_id, text, due_date, sort, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(eventId, i.text, i.due_date || (i.days == null ? null : dueBefore(start, i.days, i.business)), sortFrom + n, ctx.user.id, t));
}

const userName = (r) => r.name || (r.email || '').split('@')[0] || 'Someone';

// Extra detail for one event (added to GET /api/events/:id).
export async function eventExtras(ctx, e) {
  const db = ctx.env.DB, me = ctx.user.id;
  const see = canSeeExtras(ctx, e);
  const editor = ctx.perms.editCats.has(e.category_id);
  const [sober, rsvps, photos, checklist] = await Promise.all([
    db.prepare('SELECT s.user_id, u.name, u.email FROM event_sober s JOIN users u ON u.id = s.user_id WHERE s.event_id = ? ORDER BY u.name COLLATE NOCASE').bind(e.id).all(),
    e.rsvp ? db.prepare('SELECT r.user_id, r.answer, u.name, u.email FROM event_rsvps r JOIN users u ON u.id = r.user_id WHERE r.event_id = ? ORDER BY u.name COLLATE NOCASE').bind(e.id).all() : { results: [] },
    db.prepare('SELECT COUNT(*) AS n FROM event_photos WHERE event_id = ?').bind(e.id).first(),
    see ? db.prepare('SELECT c.*, u.name AS done_by_name FROM event_checklist c LEFT JOIN users u ON u.id = c.done_by WHERE c.event_id = ? ORDER BY c.sort, c.id').bind(e.id).all() : null,
  ]);
  const monitors = sober.results.map((r) => ({ id: r.user_id, name: userName(r) }));
  const iAmMonitor = monitors.some((m) => m.id === me);
  const mine = rsvps.results.find((r) => r.user_id === me);
  const out = {
    photo_count: photos.n,
    sober_me: iAmMonitor,
    // Exec see who's monitoring; a monitor sees his own shift (and who he's with).
    sober: ctx.perms.isExec || iAmMonitor ? monitors : null,
    can_sober: canSober(ctx) && soberCategory(e.category),
    my_rsvp: mine ? mine.answer : null,
    can_extras: canEditExtras(ctx, e),
  };
  if (see) {
    out.notes = e.notes || '';
    out.checklist = checklist.results.map((c) => ({ id: c.id, text: c.text, due_date: c.due_date, done: !!c.done_at, done_by: c.done_by_name ? firstName(c.done_by_name) : null }));
  }
  // The owner sees counts and who hasn't answered.
  if (e.rsvp && (editor || e.created_by === me)) {
    const ids = await audienceIds(db, e);
    const answered = new Set(rsvps.results.map((r) => r.user_id));
    const waitingIds = ids.filter((id) => !answered.has(id));
    const { results: names } = waitingIds.length
      ? await db.prepare('SELECT id, name, email FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name COLLATE NOCASE').bind(JSON.stringify(waitingIds)).all()
      : { results: [] };
    out.rsvp_stats = {
      yes: rsvps.results.filter((r) => r.answer === 'yes').map(userName),
      no: rsvps.results.filter((r) => r.answer === 'no').map(userName),
      waiting: names.map(userName),
    };
  }
  return out;
}

// ---------- event types ----------

function cleanType(b) {
  const f = b.fields || {};
  const fields = {
    title: str(f.title, 'Title', { max: 120, optional: true }) || '',
    location: str(f.location, 'Location', { max: 200, optional: true }) || '',
    description: str(f.description, 'Notes', { max: 4000, optional: true }) || '',
    mandatory: !!f.mandatory,
    fine_amount: f.fine_amount == null || f.fine_amount === '' ? null : int(f.fine_amount, 'Fine', { min: 0, max: 10000 }),
    start_time: f.start_time && HHMM.test(f.start_time) ? f.start_time : null,
    duration_min: f.duration_min == null ? null : int(f.duration_min, 'Length', { min: 0, max: 14 * 1440 }),
    all_day: !!f.all_day,
    visibility: ['everyone', 'exec'].includes(f.visibility) ? f.visibility : null,
    reminder_min: REMINDERS.includes(Number(f.reminder_min)) ? Number(f.reminder_min) : null,
    banner_at: f.banner_at && HHMM.test(f.banner_at) ? f.banner_at : null,
    rsvp: !!f.rsvp,
    checkin: !!f.checkin,
    sober_needed: f.sober_needed == null || f.sober_needed === '' ? null : int(f.sober_needed, 'Sober monitors', { min: 0, max: 20 }),
    checklist: cleanChecklist(f.checklist),
  };
  return { name: str(b.name, 'Type name', { min: 1, max: 60 }), fields };
}

const typeOut = (t) => ({ id: t.id, category_id: t.category_id, name: t.name, fields: JSON.parse(t.fields_json) });

async function listTypes(ctx) {
  const cats = [...ctx.perms.editCats];
  if (!cats.length) return [];
  const { results } = await ctx.env.DB.prepare(`SELECT * FROM event_types WHERE category_id IN (SELECT value FROM json_each(?)) ORDER BY name COLLATE NOCASE`)
    .bind(JSON.stringify(cats)).all();
  return results.map(typeOut);
}

async function createType(ctx) {
  const db = ctx.env.DB;
  const category_id = int(ctx.body.category_id, 'Category');
  if (!ctx.perms.editCats.has(category_id)) throw new HttpError(403, "You can't manage that category's types");
  const { name, fields } = cleanType(ctx.body);
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM event_types WHERE category_id = ?').bind(category_id).first();
  if (n >= 40) throw new HttpError(400, 'A category can have at most 40 types');
  const t = now();
  const row = await db.prepare('INSERT INTO event_types (category_id, name, fields_json, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *')
    .bind(category_id, name, JSON.stringify(fields), ctx.user.id, t, ctx.user.id, t).first();
  await auditStmt(ctx, {
    action: 'event_type.create', entity_type: 'event_type', entity_id: row.id, category_id,
    before: [{ t: 'event_types', k: { id: row.id }, r: null }], after: [{ t: 'event_types', k: { id: row.id }, r: row }],
    summary: `${firstName(ctx.user.name)} saved the event type "${name}"`, undoable: true,
  }).run();
  return typeOut(row);
}

async function loadType(ctx) {
  const row = await ctx.env.DB.prepare('SELECT * FROM event_types WHERE id = ?').bind(int(ctx.params.id, 'id')).first();
  if (!row) throw new HttpError(404, 'Type not found');
  if (!ctx.perms.editCats.has(row.category_id)) throw new HttpError(403, "You can't manage that category's types");
  return row;
}

async function updateType(ctx) {
  const db = ctx.env.DB;
  const before = await loadType(ctx);
  const { name, fields } = cleanType(ctx.body);
  const after = await db.prepare('UPDATE event_types SET name = ?, fields_json = ?, updated_by = ?, updated_at = ? WHERE id = ? RETURNING *')
    .bind(name, JSON.stringify(fields), ctx.user.id, now(), before.id).first();
  await auditStmt(ctx, {
    action: 'event_type.update', entity_type: 'event_type', entity_id: before.id, category_id: before.category_id,
    before: [{ t: 'event_types', k: { id: before.id }, r: before }], after: [{ t: 'event_types', k: { id: before.id }, r: after }],
    summary: `${firstName(ctx.user.name)} updated the event type "${name}"`, undoable: true,
  }).run();
  return typeOut(after);
}

async function deleteType(ctx) {
  const db = ctx.env.DB;
  const row = await loadType(ctx);
  await db.batch([
    db.prepare('DELETE FROM event_types WHERE id = ?').bind(row.id),
    auditStmt(ctx, {
      action: 'event_type.delete', entity_type: 'event_type', entity_id: row.id, category_id: row.category_id,
      before: [{ t: 'event_types', k: { id: row.id }, r: row }], after: [{ t: 'event_types', k: { id: row.id }, r: null }],
      summary: `${firstName(ctx.user.name)} deleted the event type "${row.name}"`, undoable: true,
    }),
  ]);
  return { ok: true };
}

// ---------- master checklist ----------

async function getMaster(ctx) {
  if (!ctx.perms.isExec && !ctx.perms.editCats.size) throw new HttpError(403, 'Only exec and event owners see this');
  return { items: JSON.parse(await getSetting(ctx.env.DB, 'event_checklist_master', '[]')), can_edit: canSober(ctx) };
}

async function putMaster(ctx) {
  if (!canSober(ctx)) throw new HttpError(403, 'Only A, B and F edit the master checklist');
  const items = cleanChecklist(ctx.body.items);
  const db = ctx.env.DB;
  const old = await getSetting(db, 'event_checklist_master', '[]');
  await db.batch([
    db.prepare("INSERT INTO settings (key, value) VALUES ('event_checklist_master', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(items)),
    auditStmt(ctx, {
      action: 'checklist.master', entity_type: 'setting', entity_id: 'event_checklist_master',
      before: [{ t: 'settings', k: { key: 'event_checklist_master' }, r: { key: 'event_checklist_master', value: old } }],
      after: [{ t: 'settings', k: { key: 'event_checklist_master' }, r: { key: 'event_checklist_master', value: JSON.stringify(items) } }],
      summary: `${firstName(ctx.user.name)} edited the master event checklist (${items.length} items)`, undoable: true,
    }),
  ]);
  return { items };
}

// ---------- checklist & notes on an event ----------

async function needExtras(ctx) {
  const e = await loadEvent(ctx, ctx.params.id);
  if (!canEditExtras(ctx, e)) throw new HttpError(403, "Only the event's owner, A, B and F can change its checklist");
  return e;
}

async function addChecklist(ctx) {
  const db = ctx.env.DB;
  const e = await needExtras(ctx);
  const b = ctx.body;
  let items;
  if (Array.isArray(b.items)) items = cleanChecklist(b.items);
  else items = [{ text: str(b.text, 'Item', { min: 1, max: 140 }), due_date: dateStr(b.due_date, 'Due date', true) || null }];
  const { n, mx } = await db.prepare('SELECT COUNT(*) AS n, MAX(sort) AS mx FROM event_checklist WHERE event_id = ?').bind(e.id).first();
  if (n + items.length > 60) throw new HttpError(400, 'A checklist can have at most 60 items');
  await db.batch([
    ...checklistStmts(ctx, e.id, e.start_at, items, (mx || 0) + 1),
    auditStmt(ctx, {
      action: 'checklist.add', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      summary: items.length === 1 ? `${firstName(ctx.user.name)} added "${items[0].text}" to the ${e.title} checklist`
        : `${firstName(ctx.user.name)} added ${items.length} items to the ${e.title} checklist`,
    }),
  ]);
  return { ok: true };
}

async function loadItem(ctx, e) {
  const item = await ctx.env.DB.prepare('SELECT * FROM event_checklist WHERE id = ? AND event_id = ?').bind(int(ctx.params.item, 'item'), e.id).first();
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
}

async function updateChecklist(ctx) {
  const db = ctx.env.DB;
  const e = await needExtras(ctx);
  const item = await loadItem(ctx, e);
  const b = ctx.body;
  const text = b.text === undefined ? item.text : str(b.text, 'Item', { min: 1, max: 140 });
  const due = b.due_date === undefined ? item.due_date : dateStr(b.due_date, 'Due date', true) || null;
  const done = b.done === undefined ? !!item.done_at : !!b.done;
  const doneAt = done ? item.done_at || now() : null;
  const what = b.done === undefined ? 'edited' : done ? 'checked off' : 'unchecked';
  await db.batch([
    db.prepare('UPDATE event_checklist SET text = ?, due_date = ?, done_at = ?, done_by = ?, reminded_at = CASE WHEN ? != COALESCE(due_date, \'\') THEN NULL ELSE reminded_at END WHERE id = ?')
      .bind(text, due, doneAt, done ? item.done_by || ctx.user.id : null, due || '', item.id),
    auditStmt(ctx, {
      action: 'checklist.update', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      summary: `${firstName(ctx.user.name)} ${what} "${text}" on the ${e.title} checklist`,
    }),
  ]);
  return { ok: true };
}

async function deleteChecklist(ctx) {
  const db = ctx.env.DB;
  const e = await needExtras(ctx);
  const item = await loadItem(ctx, e);
  await db.batch([
    db.prepare('DELETE FROM event_checklist WHERE id = ?').bind(item.id),
    auditStmt(ctx, {
      action: 'checklist.delete', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      summary: `${firstName(ctx.user.name)} removed "${item.text}" from the ${e.title} checklist`,
    }),
  ]);
  return { ok: true };
}

async function putNotes(ctx) {
  const db = ctx.env.DB;
  const e = await needExtras(ctx);
  const notes = str(ctx.body.notes, 'Notes', { max: 4000, optional: true }) || null;
  await db.batch([
    db.prepare('UPDATE events SET notes = ? WHERE id = ?').bind(notes, e.id),
    auditStmt(ctx, {
      action: 'event.notes', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      summary: `${firstName(ctx.user.name)} edited the checklist notes on ${e.title}`,
    }),
  ]);
  return { ok: true };
}

// ---------- sober monitors ----------

async function putSober(ctx) {
  const db = ctx.env.DB;
  if (!canSober(ctx)) throw new HttpError(403, 'Only the F, A and B assign sober monitors');
  const e = await loadEvent(ctx, ctx.params.id);
  if (!soberCategory(e.category)) throw new HttpError(400, 'Sober monitors are for Brotherhood, Social and Recruitment events');
  const raw = Array.isArray(ctx.body.user_ids) ? ctx.body.user_ids : [];
  if (raw.length > 20) throw new HttpError(400, 'At most 20 sober monitors');
  const ids = [...new Set(raw.map((v) => int(v, 'Person')))];
  const { results: valid } = ids.length
    ? await db.prepare(`SELECT u.id, u.name FROM users u WHERE u.id IN (SELECT value FROM json_each(?)) AND ${ACTIVE}`).bind(JSON.stringify(ids)).all()
    : { results: [] };
  if (valid.length !== ids.length) throw new HttpError(400, 'Sober monitors must be active members');
  const { results: old } = await db.prepare('SELECT * FROM event_sober WHERE event_id = ?').bind(e.id).all();
  const oldIds = new Set(old.map((r) => r.user_id));
  const added = valid.filter((u) => !oldIds.has(u.id));
  const removed = old.filter((r) => !ids.includes(r.user_id));
  const t = now();
  const names = (list) => list.map((u) => firstName(u.name)).join(', ');
  const { results: removedUsers } = removed.length
    ? await db.prepare('SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(removed.map((r) => r.user_id))).all()
    : { results: [] };
  const parts = [added.length && `added ${names(added)}`, removed.length && `removed ${names(removedUsers)}`].filter(Boolean);
  if (!parts.length) return { ok: true };
  await db.batch([
    ...removed.map((r) => db.prepare('DELETE FROM event_sober WHERE event_id = ? AND user_id = ?').bind(e.id, r.user_id)),
    ...added.map((u) => db.prepare('INSERT INTO event_sober (event_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?)').bind(e.id, u.id, ctx.user.id, t)),
    auditStmt(ctx, {
      action: 'event.sober', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      before: old.map((r) => ({ t: 'event_sober', k: { event_id: e.id, user_id: r.user_id }, r })),
      after: [...old.filter((r) => ids.includes(r.user_id)).map((r) => ({ t: 'event_sober', k: { event_id: e.id, user_id: r.user_id }, r })),
        ...added.map((u) => ({ t: 'event_sober', k: { event_id: e.id, user_id: u.id }, r: { event_id: e.id, user_id: u.id, added_by: ctx.user.id, added_at: t, reminded_at: null } })),
        ...removed.map((r) => ({ t: 'event_sober', k: { event_id: e.id, user_id: r.user_id }, r: null }))],
      summary: `${firstName(ctx.user.name)} ${parts.join(' and ')} as sober monitor${valid.length + removed.length === 1 ? '' : 's'} for ${e.title}`,
      undoable: true,
    }),
  ]);
  if (added.length && e.end_at > t) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: "You're a sober monitor", body: `${e.title} · ${whenText(e)}`, link: `/?event=${e.id}`,
      userIds: added.map((u) => u.id), label: `Sober monitors · ${firstName(ctx.user.name)}`,
    }).catch((err) => console.error('sober push', err)));
  }
  return { ok: true };
}

// ---------- Can you make it? ----------

async function rsvp(ctx) {
  const e = await loadEvent(ctx, ctx.params.id);
  if (!e.rsvp) throw new HttpError(400, "This event isn't asking");
  const answer = ctx.body.answer === 'yes' || ctx.body.answer === 'no' ? ctx.body.answer : null;
  if (!answer) throw new HttpError(400, 'Answer yes or no');
  await ctx.env.DB.prepare(
    `INSERT INTO event_rsvps (event_id, user_id, answer, answered_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(event_id, user_id) DO UPDATE SET answer = excluded.answer, answered_at = excluded.answered_at`
  ).bind(e.id, ctx.user.id, answer, now()).run();
  return { ok: true, answer };
}

// ---------- photos ----------

const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

async function listPhotos(ctx) {
  const e = await loadEvent(ctx, ctx.params.id);
  const { results } = await ctx.env.DB.prepare(
    'SELECT p.id, p.thumb, p.created_by, p.created_at, u.name FROM event_photos p LEFT JOIN users u ON u.id = p.created_by WHERE p.event_id = ? ORDER BY p.id'
  ).bind(e.id).all();
  return results.map((p) => ({
    id: p.id, thumb: p.thumb, url: `/api/events/${e.id}/photos/${p.id}`, by: p.name ? firstName(p.name) : null, created_at: p.created_at,
    can_delete: ctx.perms.isExec || p.created_by === ctx.user.id,
  }));
}

async function getPhoto(ctx) {
  const e = await loadEvent(ctx, ctx.params.id);
  const row = await ctx.env.DB.prepare('SELECT data FROM event_photos WHERE id = ? AND event_id = ?').bind(int(ctx.params.photo, 'photo'), e.id).first();
  if (!row) throw new HttpError(404, 'Photo not found');
  const bytes = Uint8Array.from(atob(row.data.slice(row.data.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' } });
}

async function addPhoto(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  const { data, thumb } = ctx.body;
  if (typeof data !== 'string' || data.length > 900000 || !PHOTO_RE.test(data)) throw new HttpError(400, 'Photo must be a JPEG under about 650 KB');
  if (typeof thumb !== 'string' || thumb.length > 80000 || !PHOTO_RE.test(thumb)) throw new HttpError(400, 'Thumbnail is invalid');
  const key = `photo:${ctx.user.id}`;
  if (await isLimited(db, key, 60, 3600)) throw new HttpError(429, 'Too many photos. Try again in a bit.');
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM event_photos WHERE event_id = ?').bind(e.id).first();
  if (n >= 300) throw new HttpError(400, 'This event has the most photos it can hold (300)');
  const row = await db.prepare('INSERT INTO event_photos (event_id, data, thumb, created_by, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(e.id, data, thumb, ctx.user.id, now()).first();
  await bump(db, key, 3600);
  await auditStmt(ctx, { action: 'photo.add', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} added a photo to ${e.title}` }).run();
  return { id: row.id };
}

async function deletePhoto(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  const p = await db.prepare('SELECT p.id, p.created_by, u.name FROM event_photos p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ? AND p.event_id = ?')
    .bind(int(ctx.params.photo, 'photo'), e.id).first();
  if (!p) throw new HttpError(404, 'Photo not found');
  if (!ctx.perms.isExec && p.created_by !== ctx.user.id) throw new HttpError(403, 'Only exec and the brother who added it can delete a photo');
  const whose = p.created_by === ctx.user.id ? 'his' : `${firstName(p.name)}'s`;
  await db.batch([
    db.prepare('DELETE FROM event_photos WHERE id = ?').bind(p.id),
    auditStmt(ctx, { action: 'photo.delete', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} deleted ${whose} photo on ${e.title}` }),
  ]);
  return { ok: true };
}

// ---------- My events ----------

// Events this brother is expected at: mandatory ones meant for him, ones he was picked for, his sober monitor
// shifts and the ones he said Yes to. Used by My events, Your week and the "My events only" calendar sync.
export function mineSql(userId) {
  return {
    sql: `(e.mandatory = 1 AND (e.people IS NULL OR EXISTS (SELECT 1 FROM json_each(e.people) j WHERE j.value = ?)))
      OR EXISTS (SELECT 1 FROM json_each(e.people) j WHERE j.value = ?)
      OR EXISTS (SELECT 1 FROM event_sober s WHERE s.event_id = e.id AND s.user_id = ?)
      OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ? AND r.answer = 'yes')
      OR EXISTS (SELECT 1 FROM cleaning_days cd JOIN cleaning_signups cs ON cs.day_id = cd.id WHERE cd.event_id = e.id AND cs.user_id = ?)`,
    args: [userId, userId, userId, userId, userId],
  };
}

export async function myEvents(db, perms, userId, fromIso, toIso, limit = 200) {
  const v = visFilter(perms.isExec, userId);
  const m = mineSql(userId);
  const { results } = await db.prepare(
    `SELECT e.id, e.title, e.start_at, e.end_at, e.all_day, e.is_deadline, e.location, e.category_id, e.mandatory, e.fine_amount, e.people, e.visibility, e.series_id,
            EXISTS (SELECT 1 FROM json_each(e.people) j WHERE j.value = ?) AS for_me,
            EXISTS (SELECT 1 FROM event_sober s WHERE s.event_id = e.id AND s.user_id = ?) AS sober_me,
            (SELECT answer FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?) AS my_rsvp,
            EXISTS (SELECT 1 FROM cleaning_days cd JOIN cleaning_signups cs ON cs.day_id = cd.id WHERE cd.event_id = e.id AND cs.user_id = ?) AS cleaning_me
     FROM events e WHERE e.deleted_at IS NULL AND e.start_at < ? AND e.end_at > ? AND (${m.sql})${v.sql}
     ORDER BY e.start_at LIMIT ${limit}`
  ).bind(userId, userId, userId, userId, toIso, fromIso, ...m.args, ...v.args).all();
  return results.map((e) => ({
    ...e, all_day: !!e.all_day, is_deadline: !!e.is_deadline, mandatory: !!e.mandatory, for_me: !!e.for_me, sober_me: !!e.sober_me, cleaning_me: !!e.cleaning_me,
    people: e.people ? JSON.parse(e.people) : null,
  }));
}

async function mine(ctx) {
  if (ctx.user.member !== 'active') return { events: [], cleaning: null };
  const from = dateStr(ctx.url.searchParams.get('from') || todayKey(), 'from');
  const days = int(ctx.url.searchParams.get('days') || 28, 'days', { min: 1, max: 180 });
  const fromIso = from === todayKey() ? now() : localToIso(`${from}T00:00`);
  const events = await myEvents(ctx.env.DB, ctx.perms, ctx.user.id, fromIso, localToIso(`${addDays(from, days)}T00:00`));
  return { from, days, events, cleaning: await cleaningFor(ctx) };
}

// This brother's rooms from the live cleaning posting (matched by his pledge class name).
export async function cleaningFor(ctx) {
  const u = ctx.user;
  if (!u.pledge_class) return null;
  const posting = await ctx.env.DB.prepare('SELECT classes_json, expires_at FROM housing_postings WHERE expires_at > ? ORDER BY id DESC LIMIT 1').bind(now()).first();
  if (!posting) return null;
  const c = JSON.parse(posting.classes_json).find((x) => x.name.trim().toLowerCase() === u.pledge_class.trim().toLowerCase());
  return c && c.rooms.length ? { class: c.name, rooms: c.rooms, expires_at: posting.expires_at } : null;
}

// ---------- reminders, banners and due dates (cron, every minute) ----------

const WINDOW = 10 * 60000; // never send more than 10 minutes late

export function whenText(e) {
  if (e.all_day) return fmtDate(dateKey(e.start_at));
  return `${fmtDate(dateKey(e.start_at))} ${fmtTime(e.start_at)}`;
}

async function claim(db, sql, ...args) {
  const r = await db.prepare(sql).bind(...args).run();
  return r.meta.changes === 1;
}

async function sendToAudience(env, e, title, body, label) {
  let ids = await audienceIds(env.DB, e);
  if (e.rsvp) {
    const { results } = await env.DB.prepare("SELECT user_id FROM event_rsvps WHERE event_id = ? AND answer = 'no'").bind(e.id).all();
    const no = new Set(results.map((r) => r.user_id));
    ids = ids.filter((id) => !no.has(id));
  }
  if (ids.length) await sendSystemNotification(env, { title, body, link: `/?event=${e.id}`, userIds: ids, label });
}

export async function eventsCron(env, at = new Date()) {
  const db = env.DB;
  const t = at.getTime();
  const nowIso = at.toISOString();
  const soon = new Date(t + 3 * 86400000).toISOString();
  const { results } = await db.prepare(
    `SELECT e.*, c.name AS category FROM events e JOIN categories c ON c.id = e.category_id
     WHERE e.deleted_at IS NULL AND e.end_at > ? AND e.start_at < ?
       AND ((e.reminder_min IS NOT NULL AND e.reminder_sent_at IS NULL) OR (e.banner_at IS NOT NULL AND e.banner_sent_at IS NULL))`
  ).bind(nowIso, soon).all();
  for (const e of results) {
    const where = [e.all_day ? 'All day' : fmtTime(e.start_at), e.location].filter(Boolean).join(' · ');
    if (e.reminder_min != null && !e.reminder_sent_at) {
      const due = Date.parse(e.start_at) - e.reminder_min * 60000;
      if (due <= t && t - due < WINDOW && Date.parse(e.start_at) > t - 60000
        && await claim(db, 'UPDATE events SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL', nowIso, e.id)) {
        await sendToAudience(env, e, `Reminder: ${e.title}`, `${dateKey(e.start_at) === dateKey(nowIso) ? 'Today' : fmtDate(dateKey(e.start_at))} · ${where}`, 'Event reminder')
          .catch((err) => console.error('reminder', e.id, err));
      }
    }
    if (e.banner_at && !e.banner_sent_at) {
      const due = Date.parse(localToIso(`${dateKey(e.start_at)}T${e.banner_at}`));
      const until = e.all_day ? Date.parse(localToIso(`${addDays(dateKey(e.start_at), 1)}T00:00`)) : Date.parse(e.start_at);
      if (due <= t && t - due < WINDOW && t < until
        && await claim(db, 'UPDATE events SET banner_sent_at = ? WHERE id = ? AND banner_sent_at IS NULL', nowIso, e.id)) {
        await sendToAudience(env, e, `Today: ${e.title}`, where, 'Event banner').catch((err) => console.error('banner', e.id, err));
      }
    }
  }

  // Sober monitors: a reminder 2 hours before.
  const { results: shifts } = await db.prepare(
    `SELECT s.event_id, s.user_id, e.title, e.start_at, e.all_day, e.location FROM event_sober s JOIN events e ON e.id = s.event_id
     WHERE s.reminded_at IS NULL AND e.deleted_at IS NULL AND e.start_at > ? AND e.start_at <= ?`
  ).bind(nowIso, new Date(t + 2 * 3600000).toISOString()).all();
  for (const s of shifts) {
    if (await claim(db, 'UPDATE event_sober SET reminded_at = ? WHERE event_id = ? AND user_id = ? AND reminded_at IS NULL', nowIso, s.event_id, s.user_id)) {
      await sendSystemNotification(env, {
        title: 'Sober monitor shift soon', body: `${s.title} · ${s.all_day ? 'Today' : fmtTime(s.start_at)}${s.location ? ` · ${s.location}` : ''}`,
        link: `/?event=${s.event_id}`, userIds: [s.user_id], label: 'Sober monitors',
      }).catch((err) => console.error('sober reminder', err));
    }
  }

  // Checklist items due today (or overdue): one push to the event's owner at about 9 AM.
  const hm = timeOf(nowIso);
  if (hm.startsWith('09:') && Number(hm.slice(3)) % 5 === 0) await checklistDue(env, nowIso);
}

export async function checklistDue(env, nowIso = now()) {
  const db = env.DB;
  const today = dateKey(nowIso);
  const { results } = await db.prepare(
    `SELECT c.id, c.text, c.event_id, e.title, e.start_at, e.created_by FROM event_checklist c JOIN events e ON e.id = c.event_id
     WHERE c.done_at IS NULL AND c.reminded_at IS NULL AND c.due_date <= ? AND e.deleted_at IS NULL AND e.end_at > ? AND e.created_by IS NOT NULL
     ORDER BY c.due_date LIMIT 200`
  ).bind(today, nowIso).all();
  const byOwner = new Map();
  for (const r of results) {
    if (!(await claim(db, 'UPDATE event_checklist SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL', nowIso, r.id))) continue;
    if (!byOwner.has(r.created_by)) byOwner.set(r.created_by, []);
    byOwner.get(r.created_by).push(r);
  }
  for (const [owner, items] of byOwner) {
    const first = items[0];
    await sendSystemNotification(env, {
      title: items.length === 1 ? `Due: ${first.text}` : `${items.length} checklist items due`,
      body: items.length === 1 ? `For ${first.title} on ${fmtDate(dateKey(first.start_at))}` : items.map((i) => `${i.text} (${i.title})`).join(' · ').slice(0, 180),
      link: `/?event=${first.event_id}`, userIds: [owner], label: 'Event checklist',
    }).catch((err) => console.error('checklist push', err));
  }
  return byOwner.size;
}

// Event-day banners for /api/me: today's events (meant for him) with a banner time. The app shows each one
// from its banner time until the event starts.
export async function bannersFor(ctx) {
  if (ctx.user.member !== 'active') return [];
  const u = ctx.user.id;
  const today = todayKey();
  const v = visFilter(ctx.perms.isExec, u);
  const { results } = await ctx.env.DB.prepare(
    `SELECT e.id, e.title, e.start_at, e.end_at, e.all_day, e.location, e.category_id, e.banner_at FROM events e
     WHERE e.deleted_at IS NULL AND e.banner_at IS NOT NULL AND e.start_at >= ? AND e.start_at < ? AND e.end_at > ?
       AND (e.people IS NULL OR EXISTS (SELECT 1 FROM json_each(e.people) j WHERE j.value = ?))
       AND NOT EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ? AND r.answer = 'no')${v.sql}
     ORDER BY e.start_at LIMIT 5`
  ).bind(localToIso(`${today}T00:00`), localToIso(`${addDays(today, 1)}T00:00`), now(), u, u, ...v.args).all();
  return results.map((e) => ({
    ...e, all_day: !!e.all_day,
    from: localToIso(`${today}T${e.banner_at}`),
    until: e.all_day ? localToIso(`${addDays(today, 1)}T00:00`) : e.start_at,
  }));
}

export const extraRoutes = [
  ['GET', '/api/event-types', listTypes],
  ['POST', '/api/event-types', createType],
  ['PUT', '/api/event-types/:id', updateType],
  ['DELETE', '/api/event-types/:id', deleteType],
  ['GET', '/api/events/checklist-master', getMaster],
  ['PUT', '/api/events/checklist-master', putMaster],
  ['POST', '/api/events/:id/checklist', addChecklist],
  ['PUT', '/api/events/:id/checklist/:item', updateChecklist],
  ['DELETE', '/api/events/:id/checklist/:item', deleteChecklist],
  ['PUT', '/api/events/:id/notes', putNotes],
  ['PUT', '/api/events/:id/sober', putSober],
  ['POST', '/api/events/:id/rsvp', rsvp],
  ['GET', '/api/events/:id/photos', listPhotos],
  ['POST', '/api/events/:id/photos', addPhoto],
  ['GET', '/api/events/:id/photos/:photo', getPhoto],
  ['DELETE', '/api/events/:id/photos/:photo', deletePhoto],
  ['GET', '/api/me/events', mine],
];

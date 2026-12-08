import { HttpError, now, str, int, bool, dateStr, auditStmt, firstName } from '../../lib.js';
import { eventExtras, checklistStmts, cleanChecklist, REMINDERS } from './extras.js';
import { localToIso, isoToLocal, dateKey, addDays, daysBetween, expandSeries, parseLocal, fmtTime, fmtDate } from '../../../shared/time.js';

const SELECT = `SELECT e.*, s.rule AS series_rule, s.until AS series_until,
  cu.name AS created_by_name, uu.name AS updated_by_name
  FROM events e
  LEFT JOIN event_series s ON s.id = e.series_id
  LEFT JOIN users cu ON cu.id = e.created_by
  LEFT JOIN users uu ON uu.id = e.updated_by`;

const EVENT_COLS = ['id', 'title', 'category_id', 'start_at', 'end_at', 'all_day', 'is_deadline', 'location', 'description',
  'mandatory', 'fine_amount', 'visibility', 'people', 'reminder_min', 'banner_at', 'rsvp', 'sober_needed', 'type_id', 'checkin', 'series_id', 'created_by', 'created_at', 'updated_by', 'updated_at', 'deleted_at'];

export const snapshot = (row) => Object.fromEntries(EVENT_COLS.map((c) => [c, row[c] ?? null]));
export const evChange = (row) => ({ t: 'events', k: { id: row.id }, r: row ? snapshot(row) : null });

function out(ctx, e) {
  // Checklist notes are for exec and the event's owner only (added back by getOne when allowed).
  const { notes, reminder_sent_at, banner_sent_at, checkin_secret, checkin_lat, checkin_lng, ...rest } = e;
  return {
    ...rest, all_day: !!e.all_day, is_deadline: !!e.is_deadline, mandatory: !!e.mandatory, rsvp: !!e.rsvp, checkin: !!e.checkin,
    people: e.people ? JSON.parse(e.people) : null, can_edit: ctx.perms.editCats.has(e.category_id),
  };
}

// Who can see an event: exec see everything. Everyone else sees "everyone" events, except
// people-only ones, which only the picked brothers and the brother who made it see.
export function visFilter(isExec, userId) {
  if (isExec) return { sql: '', args: [] };
  return {
    sql: " AND e.visibility = 'everyone' AND (e.people IS NULL OR e.created_by = ? OR EXISTS (SELECT 1 FROM json_each(e.people) j WHERE j.value = ?))",
    args: [userId, userId],
  };
}
const vis = (ctx) => visFilter(ctx.perms.isExec, ctx.user.id);

async function categories(db) {
  const { results } = await db.prepare('SELECT id, name, default_visibility FROM categories').all();
  return new Map(results.map((c) => [c.id, c]));
}

async function list(ctx) {
  const from = dateStr(ctx.url.searchParams.get('from'), 'from');
  const to = dateStr(ctx.url.searchParams.get('to'), 'to');
  if (daysBetween(from, to) > 400 || to <= from) throw new HttpError(400, 'Range is invalid');
  const v = vis(ctx);
  const { results } = await ctx.env.DB.prepare(
    `${SELECT} WHERE e.deleted_at IS NULL AND e.start_at < ? AND e.end_at > ?${v.sql} ORDER BY e.all_day DESC, e.start_at LIMIT 2000`
  ).bind(localToIso(to), localToIso(from), ...v.args).all();
  // Days he's required somewhere get a dot: his sober monitor shifts are marked here.
  const { results: sober } = await ctx.env.DB.prepare(
    'SELECT s.event_id FROM event_sober s JOIN events e ON e.id = s.event_id WHERE s.user_id = ? AND e.start_at < ? AND e.end_at > ?'
  ).bind(ctx.user.id, localToIso(to), localToIso(from)).all();
  const soberIds = new Set(sober.map((s) => s.event_id));
  return results.map((e) => ({ ...out(ctx, e), sober_me: soberIds.has(e.id) }));
}

// Hidden events are invisible (404) to brothers, never just "forbidden".
async function loadVisible(ctx, id) {
  const v = vis(ctx);
  const e = await ctx.env.DB.prepare(`${SELECT} WHERE e.id = ?${v.sql}`).bind(id, ...v.args).first();
  if (!e || e.deleted_at) throw new HttpError(404, 'Event not found');
  return e;
}

async function getOne(ctx) {
  const row = await loadVisible(ctx, ctx.params.id);
  const cat = await ctx.env.DB.prepare('SELECT name FROM categories WHERE id = ?').bind(row.category_id).first();
  const ev = { ...out(ctx, row), ...(await eventExtras(ctx, { ...row, category: cat && cat.name })) };
  if (ev.people) {
    const { results } = await ctx.env.DB.prepare(
      'SELECT u.id, u.name, u.email FROM users u JOIN json_each(?) j ON j.value = u.id ORDER BY u.name COLLATE NOCASE'
    ).bind(JSON.stringify(ev.people)).all();
    ev.people_list = results.map((u) => ({ id: u.id, name: u.name || u.email.split('@')[0] }));
  }
  return ev;
}

// Picked people must be active brothers. Stored sorted by id so edits compare cleanly.
async function parsePeople(db, raw) {
  if (!Array.isArray(raw)) throw new HttpError(400, 'Pick at least one person');
  const ids = [...new Set(raw.map((v) => int(v, 'Person')))].sort((a, b) => a - b);
  if (!ids.length) throw new HttpError(400, 'Pick at least one person');
  if (ids.length > 300) throw new HttpError(400, 'Too many people');
  // Brothers deactivated since they were picked drop off quietly.
  const { results } = await db.prepare("SELECT u.id FROM users u JOIN json_each(?) j ON j.value = u.id WHERE u.status = 'active' ORDER BY u.id")
    .bind(JSON.stringify(ids)).all();
  if (!results.length) throw new HttpError(400, 'Pick at least one active brother');
  return JSON.stringify(results.map((r) => r.id));
}

function requireCat(ctx, catId) {
  if (!ctx.perms.editCats.has(catId)) throw new HttpError(403, "You don't have edit rights for that category.");
}

// Parses the form into DB fields plus NY wall-time pieces used for repeats.
async function parseInput(ctx, b) {
  const cats = await categories(ctx.env.DB);
  const category_id = int(b.category_id, 'Category');
  const cat = cats.get(category_id);
  if (!cat) throw new HttpError(400, 'Unknown category');
  const is_deadline = bool(b.is_deadline);
  const all_day = is_deadline ? 1 : bool(b.all_day);
  let startLocal, endLocal;
  if (all_day) {
    const sd = dateStr(b.start_date, 'Start date');
    const ed = dateStr(b.end_date || sd, 'End date');
    if (ed < sd) throw new HttpError(400, 'End date is before the start date');
    if (daysBetween(sd, ed) > 60) throw new HttpError(400, 'All-day events can span at most 60 days');
    startLocal = `${sd}T00:00`;
    endLocal = `${addDays(ed, 1)}T00:00`;
  } else {
    if (!parseLocal(b.start) || !parseLocal(b.end) || b.start.length !== 16 || b.end.length !== 16) {
      throw new HttpError(400, 'Start and end times are required');
    }
    startLocal = b.start;
    endLocal = b.end;
    if (endLocal <= startLocal) throw new HttpError(400, 'End time must be after the start time');
    if (daysBetween(startLocal.slice(0, 10), endLocal.slice(0, 10)) > 14) throw new HttpError(400, 'Events can last at most 14 days');
  }
  const mandatory = bool(b.mandatory);
  // "people" is stored as visibility 'everyone' plus the list of picked brothers.
  const forPeople = b.visibility === 'people';
  const visibility = forPeople ? 'everyone' : b.visibility === 'exec' || b.visibility === 'everyone' ? b.visibility : cat.default_visibility;
  const people = forPeople ? await parsePeople(ctx.env.DB, b.people) : null;
  return {
    fields: {
      title: str(b.title, 'Title', { min: 1, max: 120 }),
      category_id,
      start_at: localToIso(startLocal),
      end_at: localToIso(endLocal),
      all_day,
      is_deadline,
      location: str(b.location, 'Location', { max: 200, optional: true }),
      description: str(b.description, 'Notes', { max: 4000, optional: true }),
      mandatory,
      fine_amount: mandatory ? int(b.fine_amount, 'Fine', { min: 0, max: 10000, optional: true }) : null,
      visibility,
      people,
      reminder_min: b.reminder_min == null || b.reminder_min === '' ? null : REMINDERS.includes(Number(b.reminder_min)) ? Number(b.reminder_min) : badField('Reminder'),
      banner_at: !b.banner_at ? null : /^([01]\d|2[0-3]):[0-5]\d$/.test(b.banner_at) ? b.banner_at : badField('Banner time'),
      rsvp: bool(b.rsvp),
      checkin: bool(b.checkin),
      sober_needed: b.sober_needed == null || b.sober_needed === '' ? null : int(b.sober_needed, 'Sober monitors', { min: 0, max: 20 }),
      type_id: b.type_id ? int(b.type_id, 'Type') : null,
    },
    startLocal,
    endLocal,
    cat,
  };
}

const badField = (name) => { throw new HttpError(400, `${name} is invalid`); };

const whenText = (e) => (e.all_day ? fmtDate(dateKey(e.start_at)) : `${fmtDate(dateKey(e.start_at))} ${fmtTime(e.start_at)}`);

const FIELD_LABELS = {
  title: 'title', category_id: 'category', start_at: 'time', end_at: 'time', all_day: 'time', is_deadline: 'type',
  location: 'location', description: 'notes', mandatory: 'mandatory', fine_amount: 'fine', visibility: 'visibility', people: "who it's for",
  reminder_min: 'reminder', banner_at: 'banner', rsvp: 'Can you make it', sober_needed: 'sober monitors', checkin: 'check-in',
};

export function describeEdit(actorName, before, after, extra = 0) {
  const who = firstName(actorName);
  const changed = Object.keys(FIELD_LABELS).filter((f) => (before[f] ?? null) !== (after[f] ?? null));
  const suffix = extra ? ` (and ${extra} later event${extra === 1 ? '' : 's'} in the series)` : '';
  if (changed.length && changed.every((f) => f === 'start_at' || f === 'end_at') && !after.all_day) {
    const sameDay = dateKey(before.start_at) === dateKey(after.start_at);
    const fmt = (e) => (sameDay ? fmtTime(e.start_at) : whenText(e));
    return `${who} moved ${after.title} from ${fmt(before)} to ${fmt(after)}${suffix}`;
  }
  if (changed.length === 1 && changed[0] === 'title') return `${who} renamed "${before.title}" to "${after.title}"${suffix}`;
  const labels = [...new Set(changed.map((f) => FIELD_LABELS[f]))];
  return `${who} edited ${after.title}${labels.length ? ` (${labels.join(', ')})` : ''}${suffix}`;
}

async function create(ctx) {
  const db = ctx.env.DB;
  const { fields, startLocal, endLocal, cat } = await parseInput(ctx, ctx.body);
  requireCat(ctx, fields.category_id);
  const checklist = cleanChecklist(ctx.body.checklist);
  const t = now();
  const base = { ...fields, created_by: ctx.user.id, created_at: t, updated_by: ctx.user.id, updated_at: t };

  let occurrences = [[fields.start_at, fields.end_at]];
  let series_id = null;
  const rep = ctx.body.repeat;
  if (rep && rep.rule) {
    if (!['weekly', 'biweekly', 'monthly'].includes(rep.rule)) throw new HttpError(400, 'Unknown repeat rule');
    const until = dateStr(rep.until, 'Repeat end date');
    const startDate = startLocal.slice(0, 10);
    if (until < startDate) throw new HttpError(400, 'Repeat end date is before the event');
    if (daysBetween(startDate, until) > 400) throw new HttpError(400, 'Repeats can run at most about a year');
    const s = await db.prepare('INSERT INTO event_series (rule, until, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING id')
      .bind(rep.rule, until, ctx.user.id, t).first();
    series_id = s.id;
    const dayOffset = daysBetween(startDate, endLocal.slice(0, 10));
    const endTime = endLocal.slice(11);
    occurrences = expandSeries(startLocal, rep.rule, until).map((occ) => [
      localToIso(occ), localToIso(`${addDays(occ.slice(0, 10), dayOffset)}T${endTime}`),
    ]);
  }

  const cols = Object.keys(base).concat('series_id');
  const stmts = occurrences.map(([s, e]) => {
    const row = { ...base, start_at: s, end_at: e, series_id };
    return db.prepare(`INSERT INTO events (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING *`)
      .bind(...cols.map((c) => row[c]));
  });
  const res = await db.batch(stmts);
  const rows = res.map((r) => r.results[0]);
  const first = rows[0];
  // A checklist from the event type or the master list goes on every occurrence, due relative to each one.
  const items = rows.flatMap((r) => checklistStmts(ctx, r.id, r.start_at, checklist));
  for (let i = 0; i < items.length; i += 100) await db.batch(items.slice(i, i + 100));
  const many = rows.length > 1 ? ` (repeats ${rows.length} times)` : '';
  await auditStmt(ctx, {
    action: 'event.create', entity_type: 'event', entity_id: first.id, category_id: first.category_id,
    before: rows.map((r) => ({ t: 'events', k: { id: r.id }, r: null })), after: rows.map(evChange),
    summary: `${firstName(ctx.user.name)} added ${first.title} (${cat.name}) on ${whenText(first)}${many}`, undoable: true,
  }).run();
  return out(ctx, await loadVisible(ctx, first.id));
}

async function seriesTargets(ctx, ev, scope) {
  if (scope !== 'future' || !ev.series_id) return [ev];
  const { results } = await ctx.env.DB.prepare(
    'SELECT * FROM events WHERE series_id = ? AND start_at >= ? AND deleted_at IS NULL ORDER BY start_at'
  ).bind(ev.series_id, ev.start_at).all();
  return results;
}

async function update(ctx) {
  const db = ctx.env.DB;
  const ev = await loadVisible(ctx, ctx.params.id);
  requireCat(ctx, ev.category_id);
  const { fields, startLocal, endLocal } = await parseInput(ctx, ctx.body);
  requireCat(ctx, fields.category_id);
  const targets = await seriesTargets(ctx, ev, ctx.body.scope);
  for (const tgt of targets) requireCat(ctx, tgt.category_id);

  // For "this and all future", shift every occurrence by the same day offset and give it the new times.
  const oldDate = dateKey(ev.start_at);
  const dayShift = daysBetween(oldDate, startLocal.slice(0, 10));
  const durDays = daysBetween(startLocal.slice(0, 10), endLocal.slice(0, 10));
  const t = now();
  const setCols = [...Object.keys(fields), 'updated_by', 'updated_at', 'reminder_sent_at', 'banner_sent_at'];
  const stmts = targets.map((tgt) => {
    const row = { ...fields, updated_by: ctx.user.id, updated_at: t, reminder_sent_at: tgt.reminder_sent_at, banner_sent_at: tgt.banner_sent_at };
    if (tgt.id !== ev.id) {
      const d = addDays(dateKey(tgt.start_at), dayShift);
      row.start_at = localToIso(`${d}T${startLocal.slice(11)}`);
      row.end_at = localToIso(`${addDays(d, durDays)}T${endLocal.slice(11)}`);
    }
    // A new time or a new reminder or banner time sends again.
    if (row.start_at !== tgt.start_at || row.reminder_min !== tgt.reminder_min) row.reminder_sent_at = null;
    if (row.start_at !== tgt.start_at || row.banner_at !== tgt.banner_at) row.banner_sent_at = null;
    return db.prepare(`UPDATE events SET ${setCols.map((c) => `${c} = ?`).join(', ')} WHERE id = ? RETURNING *`)
      .bind(...setCols.map((c) => row[c]), tgt.id);
  });
  const res = await db.batch(stmts);
  const afterRows = res.map((r) => r.results[0]);
  const mine = afterRows.find((r) => r.id === ev.id);
  await auditStmt(ctx, {
    action: 'event.update', entity_type: 'event', entity_id: ev.id, category_id: fields.category_id,
    before: targets.map(evChange), after: afterRows.map(evChange),
    summary: describeEdit(ctx.user.name, ev, mine, targets.length - 1), undoable: true,
  }).run();
  return out(ctx, await loadVisible(ctx, ev.id));
}

async function remove(ctx) {
  const db = ctx.env.DB;
  const ev = await loadVisible(ctx, ctx.params.id);
  requireCat(ctx, ev.category_id);
  const targets = await seriesTargets(ctx, ev, ctx.url.searchParams.get('scope'));
  for (const tgt of targets) requireCat(ctx, tgt.category_id);
  const t = now();
  const res = await db.batch(targets.map((tgt) =>
    db.prepare('UPDATE events SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ? RETURNING *').bind(t, ctx.user.id, t, tgt.id)));
  const extra = targets.length - 1;
  await auditStmt(ctx, {
    action: 'event.delete', entity_type: 'event', entity_id: ev.id, category_id: ev.category_id,
    before: targets.map(evChange), after: res.map((r) => evChange(r.results[0])),
    summary: `${firstName(ctx.user.name)} deleted ${ev.title} on ${whenText(ev)}${extra ? ` and ${extra} later event${extra === 1 ? '' : 's'}` : ''}`,
    undoable: true,
  }).run();
  return { ok: true };
}

async function history(ctx) {
  const id = int(ctx.params.id, 'id');
  const v = vis(ctx);
  const ev = await ctx.env.DB.prepare(`SELECT category_id, visibility FROM events e WHERE e.id = ?${v.sql}`).bind(id, ...v.args).first();
  if (!ev) throw new HttpError(404, 'Event not found');
  if (!ctx.perms.admin && !ctx.perms.editCats.has(ev.category_id)) throw new HttpError(403, 'Only editors can see event history');
  const pattern = `%"k":{"id":${id}}%`;
  const { results } = await ctx.env.DB.prepare(
    `SELECT a.id, a.action, a.summary, a.created_at, a.undoable, a.reverts_id, u.name AS actor_name
     FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.entity_type = 'event' AND (a.entity_id = ? OR a.after_json LIKE ? OR a.before_json LIKE ?)
     ORDER BY a.id DESC LIMIT 100`
  ).bind(String(id), pattern, pattern).all();
  return results;
}

async function schoolDays(ctx) {
  const from = dateStr(ctx.url.searchParams.get('from'), 'from');
  const to = dateStr(ctx.url.searchParams.get('to'), 'to');
  const { results } = await ctx.env.DB.prepare('SELECT date, kind, label FROM school_days WHERE date >= ? AND date < ? ORDER BY date')
    .bind(from, to).all();
  return results;
}

// Search by title or place, past and future, with the same visibility rule as the calendar.
// Upcoming events come first (soonest first), then past ones (most recent first).
async function search(ctx) {
  const q = String(ctx.url.searchParams.get('q') || '').toLowerCase().replace(/[%_]/g, ' ').trim().slice(0, 60);
  const words = q.split(/\s+/).filter((w) => w.length > 1).slice(0, 5);
  if (!words.length) return [];
  const v = vis(ctx);
  const t = now();
  const like = words.map(() => "(lower(e.title) LIKE ? OR lower(COALESCE(e.location, '')) LIKE ?)").join(' AND ');
  const { results } = await ctx.env.DB.prepare(
    `${SELECT} WHERE e.deleted_at IS NULL AND ${like}${v.sql}
     ORDER BY (e.end_at < ?), CASE WHEN e.end_at >= ? THEN e.start_at END ASC, e.start_at DESC LIMIT 30`
  ).bind(...words.flatMap((w) => [`%${w}%`, `%${w}%`]), ...v.args, t, t).all();
  return results.map((e) => out(ctx, e));
}

export const eventRoutes = [
  ['GET', '/api/events', list],
  ['GET', '/api/events/search', search],
  ['POST', '/api/events', create],
  ['GET', '/api/events/:id', getOne],
  ['PUT', '/api/events/:id', update],
  ['DELETE', '/api/events/:id', remove],
  ['GET', '/api/events/:id/history', history],
  ['GET', '/api/school-days', schoolDays],
];

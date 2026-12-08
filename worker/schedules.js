// Spring update phase 6: availability heatmap.
// Class schedules (A imports a CSV in Admin; each brother fixes his own in Profile), linked calendars
// (Google/iPhone/Outlook links for busy times only; Canvas for exams) and the week heatmap for exec.
import { HttpError, now, int, str, auditStmt, firstName, isLimited, bump } from './lib.js';
import { holds } from './members.js';
import { audienceIds } from './apps/calendar/extras.js';
import { parseIcs, isExam } from './ics.js';
import { nyToUtc, todayKey, addDays, startOfWeek, dateKey, fmtDate } from '../shared/time.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ACTIVE = "u.status = 'active' AND u.member = 'active'";
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLOT_FROM = 8 * 60, SLOT_TO = 24 * 60, STEP = 30;
const SLOTS = (SLOT_TO - SLOT_FROM) / STEP;
const BUSY_DAYS = 120;                       // linked calendars are read this far ahead
const REFRESH_HOURS = 12;
const HOSTS = [/^calendar\.google\.com$/, /^(p\d+-)?caldav\.icloud\.com$/, /\.icloud\.com$/, /^outlook\.(live|office|office365)\.com$/,
  /^canvas\.ufl\.edu$/, /\.instructure\.com$/];

const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function cleanClasses(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'Classes are missing');
  if (list.length > 40) throw new HttpError(400, 'At most 40 class times');
  return list.map((c) => {
    const day = int(c.day, 'Day', { min: 0, max: 6 });
    if (!HHMM.test(c.start || '') || !HHMM.test(c.end || '') || c.end <= c.start) throw new HttpError(400, 'Each class needs a start and a later end');
    return { day, start: c.start, end: c.end, label: str(c.label || '', 'Class', { max: 40, optional: true }) || null };
  });
}

const replaceStmts = (db, userId, classes, source, t) => [
  db.prepare('DELETE FROM class_schedules WHERE user_id = ?').bind(userId),
  ...(classes.length ? [db.prepare(
    `INSERT INTO class_schedules (user_id, day, start_time, end_time, label, source, created_at)
     SELECT ?, json_extract(value, '$.day'), json_extract(value, '$.start'), json_extract(value, '$.end'), json_extract(value, '$.label'), ?, ? FROM json_each(?)`
  ).bind(userId, source, t, JSON.stringify(classes))] : []),
];

// ---------- his own schedule and calendars (Profile) ----------

async function mySchedule(ctx) {
  const db = ctx.env.DB, me = ctx.user.id;
  const [{ results: classes }, { results: cals }, { results: exams }] = await Promise.all([
    db.prepare('SELECT id, day, start_time AS start, end_time AS end, label, source FROM class_schedules WHERE user_id = ? ORDER BY day, start_time').bind(me).all(),
    db.prepare(`SELECT c.id, c.kind, c.host, c.last_ok_at, c.last_error, c.created_at,
                  (SELECT COUNT(*) FROM busy_blocks b WHERE b.calendar_id = c.id) AS busy, (SELECT COUNT(*) FROM exams x WHERE x.calendar_id = c.id) AS exams
                FROM linked_calendars c WHERE c.user_id = ? ORDER BY c.id`).bind(me).all(),
    db.prepare('SELECT title, date FROM exams WHERE user_id = ? AND date >= ? ORDER BY date LIMIT 30').bind(me, todayKey()).all(),
  ]);
  return { classes, calendars: cals, exams };
}

async function putMySchedule(ctx) {
  const db = ctx.env.DB;
  const classes = cleanClasses(ctx.body.classes);
  await db.batch([
    ...replaceStmts(db, ctx.user.id, classes, 'hand', now()),
    auditStmt(ctx, { action: 'schedule.edit', entity_type: 'user', entity_id: ctx.user.id, summary: `${firstName(ctx.user.name)} updated his class schedule (${classes.length} class times)` }),
  ]);
  return { ok: true };
}

function cleanUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim().replace(/^webcals?:\/\//i, 'https://')); } catch { throw new HttpError(400, "That doesn't look like a link. Copy the whole link and paste it again."); }
  if (u.protocol !== 'https:') u.protocol = 'https:';
  if (!HOSTS.some((h) => h.test(u.hostname))) throw new HttpError(400, 'Use a Google Calendar, iPhone (iCloud), Outlook or Canvas calendar link');
  if (u.pathname.length < 8) throw new HttpError(400, "That link is missing its private part. Copy the whole link.");
  return u;
}

// Reads one linked calendar and replaces what was kept from it.
export async function refreshCalendar(db, cal) {
  const t = now();
  try {
    const res = await fetch(cal.url, { headers: { 'user-agent': 'DeltaChiApp-CalendarSync/1.0', accept: 'text/calendar, */*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (res.status === 404 || res.status === 401 || res.status === 403) throw new Error('The link stopped working. Remove it and add a new one.');
    if (!res.ok) throw new Error(`The calendar didn't answer (error ${res.status}). It will try again later.`);
    const text = await res.text();
    if (text.length > 6_000_000) throw new Error('That calendar is too big to read');
    if (!/BEGIN:VCALENDAR/.test(text)) throw new Error("That link isn't a calendar feed. Use the private iCal / calendar feed link.");
    const from = Date.now() - 7 * 86400000, to = Date.now() + BUSY_DAYS * 86400000;
    const items = parseIcs(text, from, to);
    const stmts = [db.prepare('DELETE FROM busy_blocks WHERE calendar_id = ?').bind(cal.id), db.prepare('DELETE FROM exams WHERE calendar_id = ?').bind(cal.id)];
    if (cal.kind === 'busy') {
      const blocks = items.filter((i) => i.busy && i.end > i.start).slice(0, 3000).map((i) => [new Date(i.start).toISOString(), new Date(Math.min(i.end, i.start + 2 * 86400000)).toISOString()]);
      if (blocks.length) {
        stmts.push(db.prepare(`INSERT INTO busy_blocks (calendar_id, user_id, start_at, end_at)
          SELECT ?, ?, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)`).bind(cal.id, cal.user_id, JSON.stringify(blocks)));
      }
    } else {
      const ex = items.filter((i) => isExam(i.title)).slice(0, 300)
        .map((i) => ({ title: i.title.slice(0, 120), date: i.allDay ? new Date(i.start).toISOString().slice(0, 10) : dateKey(new Date(i.start).toISOString()), start_at: i.allDay ? null : new Date(i.start).toISOString() }));
      if (ex.length) {
        stmts.push(db.prepare(`INSERT INTO exams (calendar_id, user_id, title, date, start_at)
          SELECT ?, ?, json_extract(value, '$.title'), json_extract(value, '$.date'), json_extract(value, '$.start_at') FROM json_each(?)`).bind(cal.id, cal.user_id, JSON.stringify(ex)));
      }
    }
    stmts.push(db.prepare('UPDATE linked_calendars SET last_fetched_at = ?, last_ok_at = ?, last_error = NULL WHERE id = ?').bind(t, t, cal.id));
    await db.batch(stmts);
    return { ok: true };
  } catch (e) {
    const msg = e.name === 'TimeoutError' ? "The calendar took too long to answer. It will try again later." : String(e.message || e).slice(0, 200);
    await db.prepare('UPDATE linked_calendars SET last_fetched_at = ?, last_error = ? WHERE id = ?').bind(t, msg, cal.id).run();
    return { ok: false, error: msg };
  }
}

async function addCalendar(ctx) {
  const db = ctx.env.DB, me = ctx.user.id;
  const key = `cal-link:${me}`;
  if (await isLimited(db, key, 12, 3600)) throw new HttpError(429, 'Too many tries. Wait an hour.');
  await bump(db, key, 3600);
  const kind = ctx.body.kind === 'canvas' ? 'canvas' : 'busy';
  const u = cleanUrl(ctx.body.url);
  if (kind === 'canvas' && !/canvas|instructure/.test(u.hostname)) throw new HttpError(400, 'Use your Canvas calendar feed link here');
  const { results: mine } = await db.prepare('SELECT id, kind, url FROM linked_calendars WHERE user_id = ?').bind(me).all();
  if (mine.some((c) => c.url === u.href)) throw new HttpError(409, "That calendar is already linked");
  if (kind === 'busy' && mine.filter((c) => c.kind === 'busy').length >= 3) throw new HttpError(400, 'At most 3 calendars. Remove one first.');
  const old = kind === 'canvas' ? mine.filter((c) => c.kind === 'canvas') : [];
  const t = now();
  const row = await db.prepare('INSERT INTO linked_calendars (user_id, kind, url, host, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *').bind(me, kind, u.href, u.hostname, t).first();
  const r = await refreshCalendar(db, row);
  if (!r.ok) {
    await db.prepare('DELETE FROM linked_calendars WHERE id = ?').bind(row.id).run();
    throw new HttpError(400, r.error);
  }
  await db.batch([
    ...old.flatMap((c) => [db.prepare('DELETE FROM exams WHERE calendar_id = ?').bind(c.id), db.prepare('DELETE FROM linked_calendars WHERE id = ?').bind(c.id)]),
    auditStmt(ctx, { action: 'calendar.link', entity_type: 'user', entity_id: me, summary: `${firstName(ctx.user.name)} linked a ${kind === 'canvas' ? 'Canvas' : u.hostname} calendar` }),
  ]);
  return { ok: true, id: row.id };
}

async function removeCalendar(ctx) {
  const db = ctx.env.DB;
  const c = await db.prepare('SELECT * FROM linked_calendars WHERE id = ? AND user_id = ?').bind(int(ctx.params.id, 'id'), ctx.user.id).first();
  if (!c) throw new HttpError(404, 'Calendar not found');
  await db.batch([
    db.prepare('DELETE FROM busy_blocks WHERE calendar_id = ?').bind(c.id),
    db.prepare('DELETE FROM exams WHERE calendar_id = ?').bind(c.id),
    db.prepare('DELETE FROM linked_calendars WHERE id = ?').bind(c.id),
    auditStmt(ctx, { action: 'calendar.unlink', entity_type: 'user', entity_id: ctx.user.id, summary: `${firstName(ctx.user.name)} unlinked a ${c.kind === 'canvas' ? 'Canvas' : c.host} calendar` }),
  ]);
  return { ok: true };
}

// Cron: re-read the calendars that are oldest, a few each minute (about every 12 hours each).
export async function calendarsCron(env) {
  const db = env.DB;
  const { results } = await db.prepare(
    `SELECT c.* FROM linked_calendars c JOIN users u ON u.id = c.user_id
     WHERE ${ACTIVE} AND (c.last_fetched_at IS NULL OR c.last_fetched_at < ?) ORDER BY c.last_fetched_at LIMIT 4`
  ).bind(new Date(Date.now() - REFRESH_HOURS * 3600000).toISOString()).all();
  for (const c of results) await refreshCalendar(db, c);
}

// ---------- Admin › Class schedules (A imports a CSV) ----------

const needA = (ctx) => { if (!holds(ctx, 'A')) throw new HttpError(403, 'Only the A imports class schedules'); };
const needExec = (ctx) => { if (!ctx.perms.isExec && !ctx.perms.admin) throw new HttpError(403, 'Exec only'); };

export function csvRows(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const DAY_WORDS = { mon: 0, monday: 0, m: 0, tue: 1, tues: 1, tuesday: 1, t: 1, tu: 1, wed: 2, wednesday: 2, w: 2, thu: 3, thur: 3, thurs: 3, thursday: 3, r: 3, th: 3,
  fri: 4, friday: 4, f: 4, sat: 5, saturday: 5, s: 5, sa: 5, sun: 6, sunday: 6, u: 6, su: 6 };
export function parseDays(s) {
  const v = s.toLowerCase().trim();
  const words = v.split(/[\s,/&+]+/).filter(Boolean);
  if (words.every((w) => w in DAY_WORDS && w.length > 1)) return [...new Set(words.map((w) => DAY_WORDS[w]))];
  if (/^(m|t|w|r|f|s|u|th|tu|sa|su)+$/.test(v.replace(/\s/g, ''))) {
    const out = [];
    for (const tok of v.replace(/\s/g, '').match(/th|tu|sa|su|[mtwrfsu]/g)) out.push(DAY_WORDS[tok]);
    return [...new Set(out)];
  }
  return null;
}
export function parseClock(s) {
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(s.trim());
  if (!m) return null;
  let h = +m[1];
  const mi = +(m[2] || 0);
  if (m[3]) { if (h === 12) h = 0; if (/p/i.test(m[3])) h += 12; } else if (h >= 1 && h <= 6) h += 12; // "2:00" means 2 PM
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
export function matchName(name, users) {
  const n = norm(name);
  const parts = n.split(' ');
  const f = parts[0], l = parts.length > 1 ? parts[parts.length - 1] : '';
  const tries = [
    (u) => norm(u.name) === n,
    (u) => { const p = norm(u.name).split(' '); return l && p[0] === f && p[p.length - 1] === l; },
    (u) => { const p = norm(u.name).split(' '); return l && p.length > 1 && p[p.length - 1] === l && p[0][0] === f[0]; },
    (u) => !l && norm(u.name).split(' ')[0] === f,
  ];
  for (const t of tries) {
    const hits = users.filter(t);
    if (hits.length === 1) return hits[0];
  }
  return null;
}

async function activeUsers(db) {
  const { results } = await db.prepare(`SELECT u.id, u.name FROM users u WHERE ${ACTIVE} AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`).all();
  return results;
}

async function preview(ctx) {
  needA(ctx);
  const text = str(ctx.body.csv, 'CSV', { max: 400000 });
  const rows = csvRows(text);
  if (rows.length && /^name$/i.test(rows[0][0])) rows.shift();
  const users = await activeUsers(ctx.env.DB);
  const people = new Map(), errors = [];
  rows.forEach((r, i) => {
    const [name, day, start, end, label] = r;
    const line = i + 1;
    const days = day ? parseDays(day) : null;
    const s = start ? parseClock(start) : null, e = end ? parseClock(end) : null;
    if (!name) return errors.push({ line, text: r.join(','), why: 'No name' });
    if (!days || !days.length) return errors.push({ line, text: r.join(','), why: `Day "${day || ''}" not understood` });
    if (!s || !e || e <= s) return errors.push({ line, text: r.join(','), why: 'Start or end time not understood' });
    const key = norm(name);
    if (!people.has(key)) people.set(key, { name, rows: [] });
    for (const d of days) people.get(key).rows.push({ day: d, start: s, end: e, label: (label || '').slice(0, 40) || null });
  });
  const list = [...people.values()].map((p) => {
    const m = matchName(p.name, users);
    return { name: p.name, rows: p.rows, match: m ? { id: m.id, name: m.name } : null };
  });
  return { people: list, errors, users };
}

async function importSchedules(ctx) {
  needA(ctx);
  const db = ctx.env.DB;
  const list = Array.isArray(ctx.body.people) ? ctx.body.people : [];
  if (!list.length || list.length > 400) throw new HttpError(400, 'Nothing to import');
  const ids = list.map((p) => int(p.user_id, 'Brother'));
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Two names point to the same brother. Fix the matches first.');
  const { results: ok } = await db.prepare(`SELECT u.id FROM users u WHERE u.id IN (SELECT value FROM json_each(?)) AND u.status = 'active'`).bind(JSON.stringify(ids)).all();
  if (ok.length !== ids.length) throw new HttpError(400, 'Every name must be matched to an active brother');
  const t = now();
  const stmts = list.flatMap((p, i) => replaceStmts(db, ids[i], cleanClasses(p.rows), 'import', t));
  stmts.push(auditStmt(ctx, { action: 'schedule.import', entity_type: 'setting', entity_id: 'class_schedules', summary: `${firstName(ctx.user.name)} imported class schedules for ${ids.length} brothers` }));
  await db.batch(stmts);
  return { imported: ids.length };
}

async function scheduleList(ctx) {
  needExec(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.name, (SELECT COUNT(*) FROM class_schedules s WHERE s.user_id = u.id) AS classes,
            (SELECT COUNT(*) FROM linked_calendars c WHERE c.user_id = u.id AND c.kind = 'busy') AS calendars,
            (SELECT COUNT(*) FROM linked_calendars c WHERE c.user_id = u.id AND c.kind = 'canvas') AS canvas
     FROM users u WHERE ${ACTIVE} AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`
  ).all();
  return { people: results, can_import: holds(ctx, 'A') };
}

// ---------- the heatmap ----------

async function weekData(db, week) {
  const days = [...Array(7).keys()].map((i) => addDays(week, i));
  const edges = days.map((d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return [...Array(SLOTS + 1).keys()].map((k) => { const mm = SLOT_FROM + k * STEP; return nyToUtc(y, m, dd, Math.floor(mm / 60), mm % 60).getTime(); });
  });
  const wFrom = new Date(edges[0][0]).toISOString(), wTo = new Date(edges[6][SLOTS]).toISOString();
  const users = await activeUsers(db);
  const ids = JSON.stringify(users.map((u) => u.id));
  const [{ results: classes }, { results: blocks }, { results: evs }, { results: noClass }, { results: cals }] = await Promise.all([
    db.prepare('SELECT user_id, day, start_time, end_time FROM class_schedules WHERE user_id IN (SELECT value FROM json_each(?))').bind(ids).all(),
    db.prepare('SELECT user_id, start_at, end_at FROM busy_blocks WHERE start_at < ? AND end_at > ? AND user_id IN (SELECT value FROM json_each(?))').bind(wTo, wFrom, ids).all(),
    db.prepare("SELECT * FROM events WHERE deleted_at IS NULL AND all_day = 0 AND start_at < ? AND end_at > ? ORDER BY start_at").bind(wTo, wFrom).all(),
    db.prepare('SELECT date, kind, label FROM school_days WHERE date >= ? AND date <= ?').bind(days[0], days[6]).all(),
    db.prepare('SELECT DISTINCT user_id FROM linked_calendars WHERE kind = ?').bind('busy').all(),
  ]);
  const idx = new Map(users.map((u, i) => [u.id, i]));
  const N = 7 * SLOTS;
  const why = users.map(() => new Uint8Array(N)); // 0 free, 1 class, 2 his calendar, 3 chapter event
  const offDays = new Set(noClass.map((d) => d.date));
  for (const c of classes) {
    const i = idx.get(c.user_id);
    if (i === undefined || offDays.has(days[c.day])) continue;
    const a = mins(c.start_time), b = mins(c.end_time);
    for (let k = 0; k < SLOTS; k++) {
      const s0 = SLOT_FROM + k * STEP;
      if (a < s0 + STEP && b > s0 && !why[i][c.day * SLOTS + k]) why[i][c.day * SLOTS + k] = 1;
    }
  }
  const mark = (i, from, to, code) => {
    for (let d = 0; d < 7; d++) {
      if (to <= edges[d][0] || from >= edges[d][SLOTS]) continue;
      for (let k = 0; k < SLOTS; k++) if (from < edges[d][k + 1] && to > edges[d][k] && !why[i][d * SLOTS + k]) why[i][d * SLOTS + k] = code;
    }
  };
  for (const b of blocks) { const i = idx.get(b.user_id); if (i !== undefined) mark(i, Date.parse(b.start_at), Date.parse(b.end_at), 2); }
  const events = [];
  for (const e of evs) {
    const from = Date.parse(e.start_at), to = Date.parse(e.end_at);
    if (e.mandatory) for (const uid of await audienceIds(db, e)) { const i = idx.get(uid); if (i !== undefined) mark(i, from, to, 3); }
    const d = days.indexOf(dateKey(e.start_at));
    events.push({ id: e.id, title: e.title, start_at: e.start_at, end_at: e.end_at, mandatory: !!e.mandatory, exec: e.visibility === 'exec', day: d });
  }
  const covered = new Set([...classes.map((c) => c.user_id), ...cals.map((c) => c.user_id)].filter((id) => idx.has(id)));
  return { days, users, why, events, noClass, covered, edges };
}

async function heatmap(ctx) {
  needExec(ctx);
  const db = ctx.env.DB;
  const q = ctx.url.searchParams.get('week');
  const week = startOfWeek(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : todayKey());
  const w = await weekData(db, week);
  const free = w.days.map((_, d) => [...Array(SLOTS).keys()].map((k) => w.why.reduce((n, arr) => n + (arr[d * SLOTS + k] ? 0 : 1), 0)));
  const weeks = [...Array(8).keys()].map((i) => addDays(week, i * 7));
  const [{ results: exams }, { results: load }] = await Promise.all([
    db.prepare(`SELECT x.title, x.date, u.name FROM exams x JOIN users u ON u.id = x.user_id WHERE ${ACTIVE} AND x.date >= ? AND x.date <= ? ORDER BY x.date, u.name`).bind(w.days[0], w.days[6]).all(),
    db.prepare(`SELECT x.date, COUNT(*) AS n, COUNT(DISTINCT x.user_id) AS people FROM exams x JOIN users u ON u.id = x.user_id WHERE ${ACTIVE} AND x.date >= ? AND x.date < ? GROUP BY x.date`).bind(week, addDays(week, 56)).all(),
  ]);
  return {
    week, label: `${fmtDate(week, { dow: false })} – ${fmtDate(w.days[6], { dow: false })}`,
    days: w.days, from: SLOT_FROM, step: STEP, slots: SLOTS, free, total: w.users.length, covered: w.covered.size,
    events: w.events, no_class: w.noClass,
    exams, exam_weeks: weeks.map((s) => {
      const rows = load.filter((r) => r.date >= s && r.date < addDays(s, 7));
      return { week: s, exams: rows.reduce((n, r) => n + r.n, 0) };
    }),
  };
}

async function slot(ctx) {
  needExec(ctx);
  const q = ctx.url.searchParams;
  const week = startOfWeek(/^\d{4}-\d{2}-\d{2}$/.test(q.get('week') || '') ? q.get('week') : todayKey());
  const d = int(q.get('day'), 'day', { min: 0, max: 6 }), k = int(q.get('slot'), 'slot', { min: 0, max: SLOTS - 1 });
  const w = await weekData(ctx.env.DB, week);
  const REASON = { 1: 'Class', 2: 'His calendar', 3: 'Chapter event' };
  const free = [], busy = [];
  w.users.forEach((u, i) => {
    const c = w.why[i][d * SLOTS + k];
    if (c) busy.push({ id: u.id, name: u.name, why: REASON[c] });
    else free.push({ id: u.id, name: u.name, no_info: !w.covered.has(u.id) });
  });
  return { date: w.days[d], start_at: new Date(w.edges[d][k]).toISOString(), end_at: new Date(w.edges[d][k + 1]).toISOString(), free, busy };
}

export const scheduleRoutes = [
  ['GET', '/api/me/schedule', mySchedule],
  ['PUT', '/api/me/schedule', putMySchedule],
  ['POST', '/api/me/calendars', addCalendar],
  ['DELETE', '/api/me/calendars/:id', removeCalendar],
  ['GET', '/api/admin/schedules', scheduleList],
  ['POST', '/api/admin/schedules/preview', preview],
  ['POST', '/api/admin/schedules/import', importSchedules],
  ['GET', '/api/heatmap', heatmap],
  ['GET', '/api/heatmap/slot', slot],
];
export { DAYS };

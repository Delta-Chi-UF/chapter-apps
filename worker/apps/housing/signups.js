// Housing app › Cleaning sign-ups (spring update phase 5).
// The housing team (H, Internal H, External H) or A or B posts a month's cleaning days, each with a cap. Every
// active brother picks his days (up to the month's "required" number); full days close. Each day is a mandatory
// House event with check-in on, and the brothers signed up for it are who's expected there.
import { HttpError, now, int, auditStmt, firstName, getSetting } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { hasFull } from '../../../shared/housing.js';
import { level } from './housing.js';
import { todayKey, localToIso, fmtDate, monthName } from '../../../shared/time.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const canManage = async (ctx) => hasFull(await level(ctx)) || holds(ctx, 'A', 'B');
async function needManage(ctx) {
  if (!(await canManage(ctx))) throw new HttpError(403, 'Only the H, Internal H, External H, A and B manage cleaning days');
}
const monthLabel = (m) => `${monthName(Number(m.slice(5)))} ${m.slice(0, 4)}`;
const ACTIVE = "u.status = 'active' AND u.member = 'active'";

async function defaults(db) {
  try { return JSON.parse(await getSetting(db, 'cleaning_defaults', '')); } catch { return { cap: 25, required: 2, start: '10:00', end: '12:00' }; }
}

async function days(ctx) {
  const db = ctx.env.DB, me = ctx.user.id;
  const manage = await canManage(ctx);
  const { results: months } = await db.prepare(
    "SELECT * FROM cleaning_months WHERE month >= ? ORDER BY month"
  ).bind(todayKey().slice(0, 7)).all();
  let m = ctx.url.searchParams.get('month');
  if (m && !MONTH.test(m)) throw new HttpError(400, 'Month is invalid');
  if (!m) m = (months[0] && months[0].month) || todayKey().slice(0, 7);
  const month = await db.prepare('SELECT * FROM cleaning_months WHERE month = ?').bind(m).first();
  const { results: rows } = await db.prepare(
    `SELECT d.id, d.date, d.cap, d.event_id, d.leader_id, l.name AS leader_name,
            (SELECT COUNT(*) FROM cleaning_signups s WHERE s.day_id = d.id) AS count,
            EXISTS (SELECT 1 FROM cleaning_signups s WHERE s.day_id = d.id AND s.user_id = ?) AS mine
     FROM cleaning_days d JOIN events e ON e.id = d.event_id AND e.deleted_at IS NULL LEFT JOIN users l ON l.id = d.leader_id
     WHERE d.date LIKE ? ORDER BY d.date`
  ).bind(me, `${m}-%`).all();
  const { results: names } = rows.length
    ? await db.prepare(
      `SELECT s.day_id, u.id, u.name FROM cleaning_signups s JOIN users u ON u.id = s.user_id
       WHERE s.day_id IN (SELECT value FROM json_each(?)) ORDER BY s.created_at`
    ).bind(JSON.stringify(rows.map((r) => r.id))).all()
    : { results: [] };
  const today = todayKey();
  const out = {
    month: m, label: monthLabel(m), posted: !!month,
    required: month ? month.required : null, start_time: month ? month.start_time : null, end_time: month ? month.end_time : null,
    months: months.map((x) => ({ month: x.month, label: monthLabel(x.month) })),
    days: rows.map((d) => ({
      id: d.id, date: d.date, cap: d.cap, count: d.count, mine: !!d.mine, full: d.count >= d.cap, past: d.date < today,
      event_id: d.event_id, leader: d.leader_id ? { id: d.leader_id, name: d.leader_name } : null,
      names: names.filter((n) => n.day_id === d.id).map((n) => ({ id: n.id, name: n.name })),
    })),
    my_count: rows.filter((d) => d.mine).length,
    can_manage: manage,
    defaults: manage ? await defaults(db) : undefined,
  };
  // The housing team sees who hasn't picked enough days yet.
  if (manage && month) {
    const { results: short } = await db.prepare(
      `SELECT u.id, u.name, (SELECT COUNT(*) FROM cleaning_signups s JOIN cleaning_days d ON d.id = s.day_id
                              JOIN events e ON e.id = d.event_id AND e.deleted_at IS NULL
                              WHERE s.user_id = u.id AND d.date LIKE ?) AS n
       FROM users u WHERE ${ACTIVE} AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`
    ).bind(`${m}-%`).all();
    out.unpicked = short.filter((u) => u.n < month.required).map((u) => ({ id: u.id, name: u.name, picked: u.n }));
  }
  return out;
}

// Post (or add to) a month: new days become mandatory House events with check-in on.
async function postDays(ctx) {
  await needManage(ctx);
  const db = ctx.env.DB, b = ctx.body;
  const m = String(b.month || '');
  if (!MONTH.test(m)) throw new HttpError(400, 'Pick a month');
  const today = todayKey();
  const dates = [...new Set(Array.isArray(b.dates) ? b.dates.map(String) : [])].sort();
  if (!dates.length) throw new HttpError(400, 'Pick at least one day');
  if (dates.length > 31 || dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || d.slice(0, 7) !== m || d < today)) {
    throw new HttpError(400, `Days must be in ${monthLabel(m)} and not in the past`);
  }
  const cap = int(b.cap, 'Cap', { min: 1, max: 200 });
  const required = int(b.required, 'Days each', { min: 0, max: 10 });
  const start = HHMM.test(b.start || '') ? b.start : null, end = HHMM.test(b.end || '') ? b.end : null;
  if (!start || !end || end <= start) throw new HttpError(400, 'Pick a start and end time');
  const cat = await db.prepare("SELECT id FROM categories WHERE lower(name) LIKE 'house%' ORDER BY id LIMIT 1").first()
    || await db.prepare('SELECT id FROM categories ORDER BY sort LIMIT 1').first();
  const old = await db.prepare('SELECT * FROM cleaning_months WHERE month = ?').bind(m).first();
  const { results: have } = await db.prepare(
    'SELECT d.date FROM cleaning_days d JOIN events e ON e.id = d.event_id AND e.deleted_at IS NULL WHERE d.date LIKE ?'
  ).bind(`${m}-%`).all();
  const fresh = dates.filter((d) => !have.some((h) => h.date === d));
  const t = now();
  // A cancelled day can be posted again: its old row goes first.
  if (fresh.length) await db.prepare('DELETE FROM cleaning_days WHERE date IN (SELECT value FROM json_each(?))').bind(JSON.stringify(fresh)).run();
  const evs = fresh.length ? await db.batch(fresh.map((d) => db.prepare(
    `INSERT INTO events (title, category_id, start_at, end_at, all_day, is_deadline, location, description, mandatory, visibility, checkin, created_by, created_at, updated_by, updated_at)
     VALUES ('House cleaning', ?, ?, ?, 0, 0, 'House', 'Signed-up brothers only. Scan the leader''s code when you finish.', 1, 'everyone', 1, ?, ?, ?, ?) RETURNING id`
  ).bind(cat.id, localToIso(`${d}T${start}`), localToIso(`${d}T${end}`), ctx.user.id, t, ctx.user.id, t))) : [];
  await db.batch([
    db.prepare(`INSERT INTO cleaning_months (month, required, start_time, end_time, posted_by, posted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(month) DO UPDATE SET required = excluded.required, start_time = excluded.start_time, end_time = excluded.end_time, updated_at = excluded.updated_at`)
      .bind(m, required, start, end, ctx.user.id, t, t),
    ...fresh.map((d, i) => db.prepare('INSERT INTO cleaning_days (date, cap, event_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(d, cap, evs[i].results[0].id, ctx.user.id, t)),
    auditStmt(ctx, {
      action: 'cleaning.post', entity_type: 'cleaning', entity_id: m,
      summary: `${firstName(ctx.user.name)} posted ${fresh.length} cleaning day${fresh.length === 1 ? '' : 's'} for ${monthLabel(m)} (cap ${cap}, ${required} each)`,
    }),
  ]);
  if (!old && fresh.length) {
    const { results } = await db.prepare(`SELECT u.id FROM users u WHERE ${ACTIVE}`).all();
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: `Cleaning days for ${monthName(Number(m.slice(5)))} are up`,
      body: required ? `Pick your ${required} day${required === 1 ? '' : 's'} in Housing before they fill up.` : 'Open Housing to pick your days.',
      link: '/?tab=housing', userIds: results.map((r) => r.id), label: 'Everyone',
    }).catch((e) => console.error('cleaning push', e)));
  }
  return { added: fresh.length };
}

async function putMonth(ctx) {
  await needManage(ctx);
  const db = ctx.env.DB;
  const m = String(ctx.body.month || '');
  const row = MONTH.test(m) && await db.prepare('SELECT * FROM cleaning_months WHERE month = ?').bind(m).first();
  if (!row) throw new HttpError(404, 'That month has no cleaning days');
  const required = int(ctx.body.required, 'Days each', { min: 0, max: 10 });
  await db.batch([
    db.prepare('UPDATE cleaning_months SET required = ?, updated_at = ? WHERE month = ?').bind(required, now(), m),
    auditStmt(ctx, {
      action: 'cleaning.month', entity_type: 'cleaning', entity_id: m,
      before: [{ t: 'cleaning_months', k: { month: m }, r: row }], after: [{ t: 'cleaning_months', k: { month: m }, r: { ...row, required } }],
      summary: `${firstName(ctx.user.name)} set ${monthLabel(m)} cleanings to ${required} each`, undoable: true,
    }),
  ]);
  return { ok: true };
}

async function loadDay(ctx) {
  const d = await ctx.env.DB.prepare(
    'SELECT d.*, e.start_at, e.end_at FROM cleaning_days d JOIN events e ON e.id = d.event_id AND e.deleted_at IS NULL WHERE d.id = ?'
  ).bind(int(ctx.params.id, 'id')).first();
  if (!d) throw new HttpError(404, 'That cleaning day was removed');
  return d;
}

// Cap and leader. The leader runs check-in for that day (he shows the code when the cleaning is done).
async function putDay(ctx) {
  await needManage(ctx);
  const db = ctx.env.DB;
  const d = await loadDay(ctx);
  const cap = ctx.body.cap === undefined ? d.cap : int(ctx.body.cap, 'Cap', { min: 1, max: 200 });
  let leader = d.leader_id;
  if (ctx.body.leader_id !== undefined) {
    leader = ctx.body.leader_id ? int(ctx.body.leader_id, 'Leader') : null;
    if (leader && !(await db.prepare(`SELECT 1 FROM users u WHERE u.id = ? AND ${ACTIVE}`).bind(leader).first())) throw new HttpError(400, 'The leader must be an active member');
  }
  const t = now();
  const stmts = [db.prepare('UPDATE cleaning_days SET cap = ?, leader_id = ? WHERE id = ?').bind(cap, leader, d.id)];
  if (leader !== d.leader_id) {
    if (d.leader_id) stmts.push(db.prepare('DELETE FROM event_runners WHERE event_id = ? AND user_id = ?').bind(d.event_id, d.leader_id));
    if (leader) stmts.push(db.prepare('INSERT OR IGNORE INTO event_runners (event_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?)').bind(d.event_id, leader, ctx.user.id, t));
  }
  stmts.push(auditStmt(ctx, {
    action: 'cleaning.day', entity_type: 'cleaning', entity_id: d.date,
    summary: `${firstName(ctx.user.name)} set the ${fmtDate(d.date)} cleaning to cap ${cap}${leader !== d.leader_id ? (leader ? ' with a new leader' : ' with no leader') : ''}`,
  }));
  await db.batch(stmts);
  if (leader && leader !== d.leader_id) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: "You're leading a cleaning", body: `${fmtDate(d.date)}. Assign rooms, then show your check-in code when it's done (open the event › Run check-in).`,
      link: `/?event=${d.event_id}`, userIds: [leader], label: 'Housing',
    }).catch((e) => console.error('leader push', e)));
  }
  return { ok: true };
}

async function deleteDay(ctx) {
  await needManage(ctx);
  const db = ctx.env.DB;
  const d = await loadDay(ctx);
  const { results: signed } = await db.prepare('SELECT user_id FROM cleaning_signups WHERE day_id = ?').bind(d.id).all();
  const t = now();
  await db.batch([
    db.prepare('UPDATE events SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(t, ctx.user.id, t, d.event_id),
    db.prepare('DELETE FROM cleaning_signups WHERE day_id = ?').bind(d.id),
    auditStmt(ctx, {
      action: 'cleaning.cancel', entity_type: 'cleaning', entity_id: d.date,
      summary: `${firstName(ctx.user.name)} cancelled the ${fmtDate(d.date)} cleaning (${signed.length} signed up)`,
    }),
  ]);
  if (signed.length && d.date >= todayKey()) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: 'Cleaning cancelled', body: `The ${fmtDate(d.date)} cleaning was cancelled. Pick another day in Housing.`,
      link: '/?tab=housing', userIds: signed.map((s) => s.user_id), label: 'Housing',
    }).catch((e) => console.error('cancel push', e)));
  }
  return { ok: true };
}

async function signup(ctx) {
  const db = ctx.env.DB;
  if (ctx.user.member !== 'active') throw new HttpError(403, 'Only active members sign up for cleanings');
  const d = await loadDay(ctx);
  if (d.date < todayKey() || Date.parse(d.start_at) <= Date.now()) throw new HttpError(400, 'That cleaning already started');
  const month = await db.prepare('SELECT required FROM cleaning_months WHERE month = ?').bind(d.date.slice(0, 7)).first();
  const { n } = await db.prepare(
    `SELECT COUNT(*) AS n FROM cleaning_signups s JOIN cleaning_days d ON d.id = s.day_id JOIN events e ON e.id = d.event_id AND e.deleted_at IS NULL
     WHERE s.user_id = ? AND d.date LIKE ?`
  ).bind(ctx.user.id, `${d.date.slice(0, 7)}-%`).first();
  if (month && month.required && n >= month.required) throw new HttpError(400, `You already have your ${month.required} days this month. Drop one to pick another.`);
  // Only joins while there's room (one statement, so two brothers can't take the last spot).
  const r = await db.prepare(
    `INSERT OR IGNORE INTO cleaning_signups (day_id, user_id, created_at)
     SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM cleaning_signups WHERE day_id = ?) < ?`
  ).bind(d.id, ctx.user.id, now(), d.id, d.cap).run();
  if (!r.meta.changes) {
    if (await db.prepare('SELECT 1 FROM cleaning_signups WHERE day_id = ? AND user_id = ?').bind(d.id, ctx.user.id).first()) return { ok: true };
    throw new HttpError(409, 'That day just filled up. Pick another.');
  }
  await auditStmt(ctx, {
    action: 'cleaning.signup', entity_type: 'cleaning', entity_id: d.date,
    before: [{ t: 'cleaning_signups', k: { day_id: d.id, user_id: ctx.user.id }, r: null }],
    after: [{ t: 'cleaning_signups', k: { day_id: d.id, user_id: ctx.user.id }, r: { day_id: d.id, user_id: ctx.user.id, created_at: now() } }],
    summary: `${firstName(ctx.user.name)} signed up for the ${fmtDate(d.date)} cleaning`, undoable: true,
  }).run();
  return { ok: true };
}

async function drop(ctx) {
  const db = ctx.env.DB;
  const d = await loadDay(ctx);
  if (Date.parse(d.start_at) <= Date.now()) throw new HttpError(400, 'That cleaning already started');
  const row = await db.prepare('SELECT * FROM cleaning_signups WHERE day_id = ? AND user_id = ?').bind(d.id, ctx.user.id).first();
  if (!row) return { ok: true };
  await db.batch([
    db.prepare('DELETE FROM cleaning_signups WHERE day_id = ? AND user_id = ?').bind(d.id, ctx.user.id),
    auditStmt(ctx, {
      action: 'cleaning.drop', entity_type: 'cleaning', entity_id: d.date,
      before: [{ t: 'cleaning_signups', k: { day_id: d.id, user_id: ctx.user.id }, r: row }],
      after: [{ t: 'cleaning_signups', k: { day_id: d.id, user_id: ctx.user.id }, r: null }],
      summary: `${firstName(ctx.user.name)} dropped the ${fmtDate(d.date)} cleaning`, undoable: true,
    }),
  ]);
  return { ok: true };
}

export const signupRoutes = [
  ['GET', '/api/housing/days', days],
  ['POST', '/api/housing/days', postDays],
  ['PUT', '/api/housing/month', putMonth],
  ['PUT', '/api/housing/days/:id', putDay],
  ['DELETE', '/api/housing/days/:id', deleteDay],
  ['POST', '/api/housing/days/:id/signup', signup],
  ['DELETE', '/api/housing/days/:id/signup', drop],
];

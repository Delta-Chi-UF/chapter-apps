// Spring update phase 8: dues and balances (MyGreek option B), reminders and the yellow / red flags.
// Payments happen only in MyGreek. Once a week the C or D uploads MyGreek's payments report: payments go in each
// brother's payment log, paid fines drop off, and his MyGreek balance updates ("Updated [date]").
import { HttpError, now, str, int, auditStmt, firstName, getSetting } from './lib.js';
import { holds } from './members.js';
import { sendSystemNotification } from './notify.js';
import { csvRows, matchName } from './schedules.js';
import { isC, isD, seesMoney, appealUntil, draftCron, APPEAL_DAYS } from './fines.js';
import { todayKey, addDays, dayOfWeek, nyParts, nyToUtc, fmtDate } from '../shared/time.js';

const ACTIVE = "u.status = 'active' AND u.member = 'active'";
const DAY = 86400000;
const ARREARS_DAYS = 30;
const cents = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
const needCD = (ctx) => { if (!isC(ctx) && !isD(ctx)) throw new HttpError(403, 'Only the C and D do this'); };
const needD = (ctx) => { if (!isD(ctx)) throw new HttpError(403, 'Only the D gives extensions'); };
const canHouse = (ctx) => holds(ctx, 'A', 'B', 'D', 'H');

// ---------- his own page ----------

async function mine(ctx) {
  const db = ctx.env.DB, uid = ctx.user.id;
  const today = todayKey();
  const [fines, bal, pays, report, url, ext, deadlines, excuses, me] = await Promise.all([
    db.prepare(`SELECT f.*, a.status AS appeal_status, a.text AS appeal_text, a.decided_note AS appeal_note, a.new_amount AS appeal_amount
      FROM fines f LEFT JOIN fine_appeals a ON a.fine_id = f.id
      WHERE f.user_id = ? AND (f.status IN ('posted','paid') OR (f.status = 'void' AND f.posted_at IS NOT NULL)) ORDER BY f.posted_at DESC LIMIT 200`).bind(uid).all(),
    db.prepare('SELECT * FROM money_balances WHERE user_id = ?').bind(uid).first(),
    db.prepare('SELECT cents, paid_on, description FROM money_payments WHERE user_id = ? ORDER BY paid_on DESC, id DESC LIMIT 60').bind(uid).all(),
    db.prepare('SELECT MAX(as_of) AS as_of FROM money_reports').first(),
    getSetting(db, 'mygreek_url', ''),
    db.prepare('SELECT until, note FROM money_extensions WHERE user_id = ? AND until >= ?').bind(uid, today).first(),
    db.prepare("SELECT id, title, due_on, audience FROM money_deadlines WHERE due_on >= ? AND (audience = 'all' OR ?) ORDER BY due_on LIMIT 10").bind(today, 1).all(),
    db.prepare(`SELECT x.id, x.event_id, x.reason, x.status, x.decided_note, e.title, e.start_at FROM excuses x JOIN events e ON e.id = x.event_id
      WHERE x.user_id = ? AND e.start_at > ? ORDER BY e.start_at DESC LIMIT 20`).bind(uid, new Date(Date.now() - 60 * DAY).toISOString()).all(),
    db.prepare('SELECT in_house FROM users WHERE id = ?').bind(uid).first(),
  ]);
  const list = fines.results.map((f) => {
    const until = appealUntil(f);
    return {
      id: f.id, reason: f.reason, amount: f.amount, status: f.status, note: f.note, event_id: f.event_id,
      posted_at: f.posted_at, paid_at: f.paid_at, appeal_until: until,
      can_appeal: f.status === 'posted' && !f.appeal_status && Date.now() <= Date.parse(until),
      appeal: f.appeal_status ? { status: f.appeal_status, text: f.appeal_text, note: f.appeal_note, amount: f.appeal_amount } : null,
    };
  });
  return {
    fines: list,
    owed: list.filter((f) => f.status === 'posted').reduce((s, f) => s + f.amount, 0),
    balance: bal ? { cents: bal.balance_cents, past_due_cents: bal.past_due_cents, as_of: bal.as_of } : null,
    payments: pays.results,
    updated: report && report.as_of ? report.as_of : null,
    mygreek_url: url || null,
    extension: ext || null,
    deadlines: deadlines.results.filter((d) => d.audience === 'all' || (me && me.in_house)),
    excuses: excuses.results,
    appeal_days: APPEAL_DAYS,
  };
}

// ---------- flags (A, B, C, D in the member list) ----------

// Yellow = owes money but isn't in arrears. Red = in arrears: a posted fine older than 30 days, or a MyGreek past-due
// amount, with no extension from the D. `why` explains the flag when it's tapped.
export async function computeFlags(db) {
  const today = todayKey();
  const cut = new Date(Date.now() - ARREARS_DAYS * DAY).toISOString();
  const [{ results: fines }, { results: bals }, { results: exts }] = await Promise.all([
    db.prepare("SELECT f.user_id, SUM(f.amount) AS total, COUNT(*) AS n, MIN(f.posted_at) AS oldest FROM fines f JOIN users u ON u.id = f.user_id WHERE f.status = 'posted' AND u.status = 'active' GROUP BY f.user_id").all(),
    db.prepare("SELECT b.* FROM money_balances b JOIN users u ON u.id = b.user_id WHERE u.status = 'active' AND (b.balance_cents > 0 OR b.past_due_cents > 0)").all(),
    db.prepare('SELECT user_id, until, note FROM money_extensions WHERE until >= ?').bind(today).all(),
  ]);
  const out = {};
  const get = (id) => (out[id] ||= { level: 'yellow', why: [], fines: 0, balance_cents: null });
  for (const f of fines) {
    const o = get(f.user_id);
    o.fines = f.total;
    const days = Math.floor((Date.now() - Date.parse(f.oldest)) / DAY);
    o.why.push(`${f.n} unpaid fine${f.n === 1 ? '' : 's'} ($${f.total}), oldest posted ${fmtDate(f.oldest.slice(0, 10), { dow: false })} (${days} days ago)`);
    if (f.oldest < cut) o.red = true;
  }
  for (const b of bals) {
    const o = get(b.user_id);
    o.balance_cents = b.balance_cents;
    o.why.push(`MyGreek: ${cents(b.balance_cents)} owed${b.past_due_cents > 0 ? `, ${cents(b.past_due_cents)} past due` : ''} (report of ${fmtDate(b.as_of, { dow: false })})`);
    if (b.past_due_cents > 0) o.red = true;
  }
  for (const e of exts) {
    if (!out[e.user_id]) continue;
    out[e.user_id].why.push(`Extension from the D until ${fmtDate(e.until, { dow: false })}${e.note ? `: ${e.note}` : ''}`);
    out[e.user_id].extension = e.until;
    out[e.user_id].red = false;
  }
  for (const o of Object.values(out)) { if (o.red) o.level = 'red'; delete o.red; }
  return out;
}

async function flags(ctx) {
  if (!seesMoney(ctx)) throw new HttpError(403, 'Only A, B, C and D see money flags');
  return computeFlags(ctx.env.DB);
}

// ---------- extensions (the D) ----------

async function putExtension(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const userId = int(ctx.params.user, 'Brother');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const until = String(ctx.body.until || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < todayKey()) throw new HttpError(400, 'Pick a date from today on');
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 160 }) : null;
  const before = await db.prepare('SELECT * FROM money_extensions WHERE user_id = ?').bind(userId).first();
  const t = now();
  const after = { user_id: userId, until, note, granted_by: ctx.user.id, granted_at: t };
  await db.batch([
    db.prepare(`INSERT INTO money_extensions (user_id, until, note, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET until = excluded.until, note = excluded.note, granted_by = excluded.granted_by, granted_at = excluded.granted_at`)
      .bind(userId, until, note, ctx.user.id, t),
    auditStmt(ctx, {
      action: 'money.extension', entity_type: 'user', entity_id: userId, undoable: true,
      before: [{ t: 'money_extensions', k: { user_id: userId }, r: before || null }], after: [{ t: 'money_extensions', k: { user_id: userId }, r: after }],
      summary: `${firstName(ctx.user.name)} gave ${u.name} an extension until ${until}`,
    }),
  ]);
  await sendSystemNotification(ctx.env, { title: 'Payment extension', body: `The D gave you until ${fmtDate(until, { dow: false })}.${note ? ` ${note}` : ''}`, link: '/?money=1', userIds: [userId], label: 'The D' });
  return { ok: true };
}

async function deleteExtension(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const userId = int(ctx.params.user, 'Brother');
  const before = await db.prepare('SELECT e.*, u.name FROM money_extensions e JOIN users u ON u.id = e.user_id WHERE e.user_id = ?').bind(userId).first();
  if (!before) return { ok: true };
  const { name, ...row } = before;
  await db.batch([
    db.prepare('DELETE FROM money_extensions WHERE user_id = ?').bind(userId),
    auditStmt(ctx, {
      action: 'money.extension', entity_type: 'user', entity_id: userId, undoable: true,
      before: [{ t: 'money_extensions', k: { user_id: userId }, r: row }], after: [{ t: 'money_extensions', k: { user_id: userId }, r: null }],
      summary: `${firstName(ctx.user.name)} ended ${name}'s extension`,
    }),
  ]);
  return { ok: true };
}

async function listExtensions(ctx) {
  if (!seesMoney(ctx)) throw new HttpError(403, 'Only A, B, C and D see this');
  const { results } = await ctx.env.DB.prepare(
    'SELECT e.user_id, u.name, e.until, e.note, g.name AS by_name FROM money_extensions e JOIN users u ON u.id = e.user_id LEFT JOIN users g ON g.id = e.granted_by WHERE e.until >= ? ORDER BY e.until'
  ).bind(todayKey()).all();
  return results.map((r) => ({ user_id: r.user_id, name: r.name, until: r.until, note: r.note, by: r.by_name ? firstName(r.by_name) : null }));
}

// ---------- deadlines and the in-house list ----------

async function listDeadlines(ctx) {
  if (!seesMoney(ctx)) throw new HttpError(403, 'Only A, B, C and D see this');
  const { results } = await ctx.env.DB.prepare('SELECT * FROM money_deadlines WHERE due_on >= ? ORDER BY due_on').bind(addDays(todayKey(), -30)).all();
  return results;
}

function deadlineFields(b) {
  const title = str(b.title, 'What is due', { min: 2, max: 80 });
  const due_on = String(b.due_on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due_on)) throw new HttpError(400, 'Pick the due date');
  const audience = b.audience === 'house' ? 'house' : 'all';
  const days_before = int(b.days_before ?? 3, 'Days before', { min: 0, max: 30 });
  return { title, due_on, audience, days_before };
}

async function addDeadline(ctx) {
  needCD(ctx);
  const f = deadlineFields(ctx.body);
  const db = ctx.env.DB;
  const r = await db.prepare('INSERT INTO money_deadlines (title, due_on, audience, days_before, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(f.title, f.due_on, f.audience, f.days_before, ctx.user.id, now()).first();
  await db.batch([auditStmt(ctx, { action: 'money.deadline', entity_type: 'money_deadline', entity_id: r.id, summary: `${firstName(ctx.user.name)} added the reminder "${f.title}" due ${f.due_on}` })]);
  return { id: r.id };
}

async function editDeadline(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await db.prepare('SELECT * FROM money_deadlines WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Reminder not found');
  const f = deadlineFields(ctx.body);
  // A new date or lead time sends the reminders again.
  const resend = f.due_on !== before.due_on || f.days_before !== before.days_before;
  await db.batch([
    db.prepare(`UPDATE money_deadlines SET title = ?, due_on = ?, audience = ?, days_before = ?${resend ? ', sent_before_at = NULL, sent_day_at = NULL' : ''} WHERE id = ?`)
      .bind(f.title, f.due_on, f.audience, f.days_before, id),
    auditStmt(ctx, { action: 'money.deadline', entity_type: 'money_deadline', entity_id: id, summary: `${firstName(ctx.user.name)} changed the reminder "${f.title}" (due ${f.due_on})` }),
  ]);
  return { ok: true };
}

async function deleteDeadline(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await db.prepare('SELECT * FROM money_deadlines WHERE id = ?').bind(id).first();
  if (!before) return { ok: true };
  await db.batch([
    db.prepare('DELETE FROM money_deadlines WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'money.deadline', entity_type: 'money_deadline', entity_id: id, summary: `${firstName(ctx.user.name)} deleted the reminder "${before.title}"` }),
  ]);
  return { ok: true };
}

async function house(ctx) {
  if (!canHouse(ctx) && !seesMoney(ctx)) throw new HttpError(403, 'Only A, B, D and H see this');
  const { results } = await ctx.env.DB.prepare(`SELECT u.id, u.name, u.in_house FROM users u WHERE ${ACTIVE} AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`).all();
  return results.map((u) => ({ id: u.id, name: u.name, in_house: !!u.in_house }));
}

async function putHouse(ctx) {
  if (!canHouse(ctx)) throw new HttpError(403, 'Only A, B, D and H set who lives in the house');
  const db = ctx.env.DB;
  const ids = Array.isArray(ctx.body.user_ids) ? [...new Set(ctx.body.user_ids.map((i) => int(i, 'Brother')))] : null;
  if (!ids || ids.length > 300) throw new HttpError(400, 'Pick who lives in the house');
  await db.batch([
    db.prepare('UPDATE users SET in_house = CASE WHEN id IN (SELECT value FROM json_each(?)) THEN 1 ELSE 0 END WHERE in_house = 1 OR id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(ids), JSON.stringify(ids)),
    auditStmt(ctx, { action: 'money.house', entity_type: 'setting', entity_id: 'in_house', summary: `${firstName(ctx.user.name)} set who lives in the house (${ids.length} brothers)` }),
  ]);
  return { ok: true, count: ids.length };
}

// ---------- MyGreek payments report ----------

// "$1,234.56" → 123456; "(12.00)" or "-12" → negative. null when it isn't a number.
export function parseMoney(s) {
  const v = String(s ?? '').trim();
  if (!v) return null;
  const neg = /^\(.*\)$/.test(v) || /^-/.test(v.replace(/^\$/, '')) || /^\$-/.test(v);
  const n = v.replace(/[()$,\s-]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(n)) return null;
  const c = Math.round(parseFloat(n) * 100);
  return neg ? -c : c;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// 2027-01-20, 1/20/2027, 01/20/27, Jan 20, 2027, 20 Jan 2027 (a time after it is ignored) → YYYY-MM-DD.
export function parseDate(s) {
  const v = String(s ?? '').trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let y, m, d, x;
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(v))) [m, d, y] = [+x[1], +x[2], +x[3]];
  else if ((x = /^([a-z]{3})[a-z]* (\d{1,2}) (\d{4})/.exec(v))) [m, d, y] = [MONTHS.indexOf(x[1]) + 1, +x[2], +x[3]];
  else if ((x = /^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})/.exec(v))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2]) + 1, +x[3]];
  else return null;
  if (y < 100) y += 2000;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2100)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const FIELDS = ['name', 'first', 'last', 'email', 'amount', 'date', 'desc', 'balance', 'past_due', 'status'];
// MyGreek (app.mygreek.us) exports: Payments (Amount, Status, Payment Method, Charges, Member, Date, Description, ...),
// Balances › Member Balances (Name, Balance, Payment Plan, Last Payment, ...) and Balances › Member Charges
// (Member Name, Charge Name, Balance, Payment Plan): one line per charge, so balances add up per brother.
const FAILED = /fail|declin|refund|cancel|void|pending|revers|dispute/i;
// Best guess of which column is which, from the header row. The C or D can change it on the upload screen.
export function guessMap(headers) {
  const h = headers.map((x) => x.toLowerCase());
  const find = (re, not) => { const i = h.findIndex((x) => re.test(x) && !(not && not.test(x))); return i < 0 ? null : i; };
  return {
    first: find(/first/), last: find(/last/, /last (payment|paid)|date/),
    name: find(/name|member/, /first|last|user ?name|event|item|org|charge/),
    email: find(/e-?mail/),
    amount: find(/amount|paid|payment/, /balance|due|date|method|type|plan|last|reason|\bid\b/),
    date: find(/date|paid on|posted/),
    desc: find(/desc|memo|item|charge|note|category|for/),
    balance: find(/balance|owed|owes|outstanding/, /past|over/),
    past_due: find(/past ?due|overdue|late/, /fee/),
    status: find(/status|result/),
  };
}

function readMap(raw, headers) {
  const map = {};
  for (const k of FIELDS) {
    const v = raw ? raw[k] : null;
    map[k] = v === null || v === undefined || v === '' ? null : int(v, 'Column', { min: 0, max: headers.length - 1 });
  }
  if (map.name === null && map.email === null && (map.first === null || map.last === null)) throw new HttpError(400, 'Pick the column with the name or email');
  if (map.amount === null && map.balance === null) throw new HttpError(400, 'Pick the payment amount column or the balance column');
  return map;
}

async function reportPreview(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const rows = csvRows(str(ctx.body.csv, 'Report', { min: 3, max: 2000000 }));
  if (rows.length < 2) throw new HttpError(400, 'The file needs a header row and at least one line');
  const headers = rows.shift().map((x, i) => x || `Column ${i + 1}`);
  const map = ctx.body.map ? readMap(ctx.body.map, headers) : readMap(guessMap(headers), headers);
  const { results: users } = await db.prepare(`SELECT u.id, u.name, u.email FROM users u WHERE u.status = 'active' AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`).all();
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const people = new Map(), errors = [];
  let skipped = 0;
  const cell = (r, k) => (map[k] === null ? '' : (r[map[k]] || '').trim());
  rows.forEach((r, i) => {
    const line = i + 2;
    const email = cell(r, 'email').toLowerCase();
    const name = cell(r, 'name') || [cell(r, 'first'), cell(r, 'last')].filter(Boolean).join(' ');
    if (!name && !email) return;
    const amount = map.amount === null ? null : parseMoney(cell(r, 'amount'));
    const date = map.date === null ? null : parseDate(cell(r, 'date'));
    const balance = map.balance === null ? null : parseMoney(cell(r, 'balance'));
    const past = map.past_due === null ? null : parseMoney(cell(r, 'past_due'));
    if (map.amount !== null && cell(r, 'amount') && amount === null) return errors.push({ line, text: r.join(', ').slice(0, 120), why: `Amount "${cell(r, 'amount')}" isn't a number` });
    if (map.date !== null && cell(r, 'date') && !date) return errors.push({ line, text: r.join(', ').slice(0, 120), why: `Date "${cell(r, 'date')}" not understood` });
    if (FAILED.test(cell(r, 'status'))) { skipped++; return; }      // failed or refunded payments
    const key = email || name.toLowerCase();
    if (!people.has(key)) people.set(key, { key, name: name || email, email: email || null, payments: [], balance_cents: null, past_due_cents: null, fine_balance_cents: null });
    const p = people.get(key);
    const desc = cell(r, 'desc');
    if (amount !== null && amount !== 0) p.payments.push({ cents: amount, date: date || null, desc: desc.slice(0, 120) || null });
    if (balance !== null) {
      p.balance_cents = (p.balance_cents || 0) + balance;
      // A charge named like a fine ("12/7 Fine"): what's left of his fines in MyGreek.
      if (/fine/i.test(desc)) p.fine_balance_cents = (p.fine_balance_cents || 0) + balance;
    }
    if (past !== null) p.past_due_cents = (p.past_due_cents || 0) + past;
  });
  const list = [...people.values()].map((p) => {
    const m = (p.email && byEmail.get(p.email)) || matchName(p.name, users);
    return { ...p, match: m ? { id: m.id, name: m.name } : null };
  });
  return { headers, map, sample: rows.slice(0, 5), people: list, errors, skipped, users: users.map((u) => ({ id: u.id, name: u.name })) };
}

// Import: payments go in the log (the same line twice is skipped), new fine payments pay his oldest posted fines,
// a balance of $0 or less marks every fine posted before the report's day paid, and with MyGreek's Member Charges
// export, his oldest fines are marked paid until what's left matches the fine charges still open in MyGreek.
async function reportImport(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const list = Array.isArray(ctx.body.people) ? ctx.body.people : [];
  if (!list.length || list.length > 500) throw new HttpError(400, 'Nothing to import');
  const asOf = String(ctx.body.as_of || todayKey());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || asOf > addDays(todayKey(), 1)) throw new HttpError(400, 'The report date is invalid');
  const apply = ['all', 'fine_rows', 'none'].includes(ctx.body.apply) ? ctx.body.apply : 'fine_rows';
  const fileName = ctx.body.file_name ? str(ctx.body.file_name, 'File name', { max: 120 }) : null;
  const ids = list.map((p) => int(p.user_id, 'Brother'));
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Two lines point to the same brother. Fix the matches first.');
  const { results: ok } = await db.prepare("SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?)) AND status = 'active'").bind(JSON.stringify(ids)).all();
  if (ok.length !== ids.length) throw new HttpError(400, 'Every line must be matched to an active brother');
  const t = now();
  const report = await db.prepare('INSERT INTO money_reports (uploaded_by, uploaded_at, file_name, as_of, people, payments, fines_paid) VALUES (?, ?, ?, ?, ?, 0, 0) RETURNING id')
    .bind(ctx.user.id, t, fileName, asOf, ids.length).first();
  let paymentsAdded = 0, finesPaid = 0;
  const asOfStart = nyToUtc(...asOf.split('-').map(Number), 0, 0).toISOString();    // fines posted before the report's day
  for (let i = 0; i < list.length; i++) {
    const uid = ids[i], p = list[i];
    const pays = (Array.isArray(p.payments) ? p.payments : []).slice(0, 200).map((x) => ({
      cents: int(x.cents, 'Amount', { min: -10000000, max: 10000000 }),
      date: x.date && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : asOf,
      desc: x.desc ? String(x.desc).slice(0, 120) : null,
    }));
    const keyed = pays.map((x, n) => ({ ...x, dedupe: `${uid}:${x.date}:${x.cents}:${x.desc || ''}:${pays.slice(0, n).filter((y) => y.date === x.date && y.cents === x.cents && y.desc === x.desc).length}` }));
    const { results: seen } = keyed.length
      ? await db.prepare('SELECT dedupe FROM money_payments WHERE dedupe IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keyed.map((x) => x.dedupe))).all()
      : { results: [] };
    const seenSet = new Set(seen.map((s) => s.dedupe));
    const fresh = keyed.filter((x) => !seenSet.has(x.dedupe));
    const stmts = fresh.map((x) => db.prepare('INSERT OR IGNORE INTO money_payments (user_id, cents, paid_on, description, report_id, dedupe) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid, x.cents, x.date, x.desc, report.id, x.dedupe));
    paymentsAdded += fresh.length;
    // Fine payments pay his oldest posted fines first; what's left over doesn't carry.
    let credit = fresh.filter((x) => x.cents > 0 && (apply === 'all' || (apply === 'fine_rows' && /fine/i.test(x.desc || '')))).reduce((s, x) => s + x.cents, 0);
    const bal = p.balance_cents === null || p.balance_cents === undefined ? null : int(p.balance_cents, 'Balance', { min: -10000000, max: 10000000 });
    const past = p.past_due_cents === null || p.past_due_cents === undefined ? null : int(p.past_due_cents, 'Past due', { min: -10000000, max: 10000000 });
    const fineBal = p.fine_balance_cents === null || p.fine_balance_cents === undefined ? null : int(p.fine_balance_cents, 'Fines balance', { min: -10000000, max: 10000000 });
    const { results: open } = await db.prepare("SELECT id, amount, posted_at FROM fines WHERE user_id = ? AND status = 'posted' ORDER BY posted_at, id").bind(uid).all();
    const paidIds = [];
    let left = open.filter((f) => f.posted_at < asOfStart).reduce((s, f) => s + f.amount * 100, 0);
    for (const f of open) {
      const before = f.posted_at < asOfStart;
      if (before && bal !== null && bal <= 0) { paidIds.push(f.id); continue; }
      if (before && fineBal !== null && left - f.amount * 100 >= Math.max(0, fineBal)) { left -= f.amount * 100; paidIds.push(f.id); continue; }
      if (credit >= f.amount * 100) { credit -= f.amount * 100; paidIds.push(f.id); }
    }
    if (paidIds.length) {
      stmts.push(db.prepare("UPDATE fines SET status = 'paid', paid_at = ?, paid_how = 'report', paid_by = ? WHERE id IN (SELECT value FROM json_each(?)) AND status = 'posted'")
        .bind(t, ctx.user.id, JSON.stringify(paidIds)));
      finesPaid += paidIds.length;
    }
    if (bal !== null) {
      stmts.push(db.prepare(`INSERT INTO money_balances (user_id, balance_cents, past_due_cents, as_of, report_id) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET balance_cents = excluded.balance_cents, past_due_cents = excluded.past_due_cents, as_of = excluded.as_of, report_id = excluded.report_id
        WHERE excluded.as_of >= money_balances.as_of`).bind(uid, bal, past, asOf, report.id));
    }
    if (stmts.length) await db.batch(stmts);
  }
  await db.batch([
    db.prepare('UPDATE money_reports SET payments = ?, fines_paid = ? WHERE id = ?').bind(paymentsAdded, finesPaid, report.id),
    auditStmt(ctx, { action: 'money.report', entity_type: 'money_report', entity_id: report.id, summary: `${firstName(ctx.user.name)} uploaded the MyGreek report of ${asOf}: ${ids.length} brothers, ${paymentsAdded} new payments, ${finesPaid} fines paid` }),
  ]);
  return { report_id: report.id, people: ids.length, payments: paymentsAdded, fines_paid: finesPaid };
}

// ---------- reminders ----------

export async function claimSetting(db, key, value) {
  const cur = await getSetting(db, key, '');
  if (cur === value) return false;
  const r = await db.prepare(cur === ''
    ? 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value = \'\''
    : 'UPDATE settings SET value = ? WHERE key = ? AND value = ?').bind(...(cur === '' ? [key, value] : [value, key, cur])).run();
  return r.meta.changes > 0;
}

// Mondays at 10 AM: one push to each brother with unpaid posted fines. Dues deadlines and rent / meal plan dates:
// a push N days before and on the day, at 10 AM, to everyone or only brothers in the house.
export async function remindersCron(env, at = new Date()) {
  const db = env.DB;
  const p = nyParts(at);
  if (p.h !== 10) return;
  const today = todayKey();
  if (dayOfWeek(today) === 1 && (await claimSetting(db, 'fines_nudged_day', today))) {
    const url = await getSetting(db, 'mygreek_url', '');
    const { results } = await db.prepare(`SELECT f.user_id, SUM(f.amount) AS total FROM fines f JOIN users u ON u.id = f.user_id
      WHERE f.status = 'posted' AND ${ACTIVE} GROUP BY f.user_id`).all();
    const byTotal = new Map();
    for (const r of results) { if (!byTotal.has(r.total)) byTotal.set(r.total, []); byTotal.get(r.total).push(r.user_id); }
    for (const [total, ids] of byTotal) {
      await sendSystemNotification(env, { title: `You owe $${total} in fines`, body: `Pay in MyGreek${url ? '' : ' (ask the D for the link)'}. Details in Profile › Fines and dues.`, link: '/?money=1', userIds: ids, label: 'Fines reminder' });
    }
  }
  const { results: due } = await db.prepare(`SELECT * FROM money_deadlines WHERE (due_on = ? AND sent_day_at IS NULL)
    OR (days_before > 0 AND date(due_on, '-' || days_before || ' days') = ? AND sent_before_at IS NULL)`).bind(today, today).all();
  for (const d of due) {
    const onDay = d.due_on === today;
    const claim = await db.prepare(`UPDATE money_deadlines SET ${onDay ? 'sent_day_at' : 'sent_before_at'} = ? WHERE id = ? AND ${onDay ? 'sent_day_at' : 'sent_before_at'} IS NULL`).bind(now(), d.id).run();
    if (!claim.meta.changes) continue;
    const { results: users } = await db.prepare(`SELECT u.id FROM users u WHERE ${ACTIVE}${d.audience === 'house' ? ' AND u.in_house = 1' : ''}`).all();
    if (!users.length) continue;
    await sendSystemNotification(env, {
      title: onDay ? `Due today: ${d.title}` : `Due ${fmtDate(d.due_on, { dow: true })}: ${d.title}`,
      body: 'Pay in MyGreek. Talk to the D if you need more time.', link: '/?money=1', userIds: users.map((u) => u.id), label: 'Dues reminder',
    });
  }
}

// Every 15 minutes from index.js: draft fines from attendance, then reminders (only in the 10 AM hour).
export async function moneyCron(env, at = new Date()) {
  await draftCron(env);
  await remindersCron(env, at);
}

// For Your week and Home: his unpaid posted fines.
export async function finesDue(db, userId) {
  const r = await db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM fines WHERE user_id = ? AND status = 'posted'").bind(userId).first();
  return r.n ? { count: r.n, total: r.total } : null;
}

export const moneyRoutes = [
  ['GET', '/api/money/me', mine],
  ['GET', '/api/money/flags', flags],
  ['GET', '/api/money/extensions', listExtensions],
  ['PUT', '/api/money/extensions/:user', putExtension],
  ['DELETE', '/api/money/extensions/:user', deleteExtension],
  ['GET', '/api/money/deadlines', listDeadlines],
  ['POST', '/api/money/deadlines', addDeadline],
  ['PUT', '/api/money/deadlines/:id', editDeadline],
  ['DELETE', '/api/money/deadlines/:id', deleteDeadline],
  ['GET', '/api/money/house', house],
  ['PUT', '/api/money/house', putHouse],
  ['POST', '/api/money/report/preview', reportPreview],
  ['POST', '/api/money/report/import', reportImport],
];

// Spring update phase 8: fines, excuses and appeals.
// The app drafts fines from attendance after each mandatory event with check-in (and each cleaning). The C checks
// them against excuses and posts them; each brother sees his on Profile and can appeal for a week (the Finance
// Committee decides). Excuses: an Excuse button on mandatory events until they start; the C decides every one.
import { HttpError, now, str, int, auditStmt, firstName, getSetting, isLimited, bump } from './lib.js';
import { holds } from './members.js';
import { sendSystemNotification } from './notify.js';
import { expectedIds } from './apps/calendar/attendance.js';
import { dateKey, fmtDate, todayKey, nyParts } from '../shared/time.js';

const ACTIVE = "u.status = 'active' AND u.member = 'active'";
export const APPEAL_DAYS = 7;
const LATE_MIN = 15;                       // 15+ minutes late is a tardy (half fine)
const DRAFT_AFTER = 3 * 3600000;           // drafts wait 3 hours after the end, so hand marks land first
const LOOKBACK = 14 * 86400000;            // events older than 2 weeks are never drafted
const DAY = 86400000;

// Spring = January to July, fall = August to December. The bylaws count free misses and cleanings per semester.
export const termOf = (iso) => { const k = dateKey(iso); return k.slice(0, 4) + (+k.slice(5, 7) <= 7 ? 'S' : 'F'); };
const ordinal = (n) => ['1st', '2nd', '3rd'][n - 1] || `${n}th`;
const shortDate = (iso) => fmtDate(dateKey(iso), { dow: false });
const dollars = (n) => `$${n}`;
export const appealUntil = (f) => (f.posted_at ? new Date(Date.parse(f.posted_at) + APPEAL_DAYS * DAY).toISOString() : null);

export const isC = (ctx) => holds(ctx, 'C');
export const isD = (ctx) => holds(ctx, 'D');
export const seesMoney = (ctx) => holds(ctx, 'A', 'B', 'C', 'D');

// Brothers holding a position (for pushes to the C).
export async function holderIds(db, key) {
  const { results } = await db.prepare(
    "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.key = ? AND u.status = 'active'"
  ).bind(key).all();
  return results.map((r) => r.user_id);
}

// The Finance Committee = the Resources committee with "Finance" in its title. If it has no members, the C decides appeals.
export async function financeIds(db) {
  const { results } = await db.prepare(
    `SELECT DISTINCT m.user_id FROM resources_members m JOIN resources_items i ON i.id = m.item_id JOIN users u ON u.id = m.user_id
     WHERE i.kind = 'people' AND i.section LIKE '%ommittee%' AND i.title LIKE '%inance%' AND u.status = 'active'`
  ).all();
  return results.map((r) => r.user_id);
}
export async function appealDeciders(db) {
  const fin = await financeIds(db);
  return fin.length ? fin : holderIds(db, 'C');
}
const canDecideAppeals = async (ctx) => (await appealDeciders(ctx.env.DB)).includes(ctx.user.id);

const needC = (ctx) => { if (!isC(ctx)) throw new HttpError(403, 'Only the C runs fines'); };
const needCD = (ctx) => { if (!isC(ctx) && !isD(ctx)) throw new HttpError(403, 'Only the C and D do this'); };

// ---------- drafting ----------

const isChapterEvent = (e, typeName) => /\bchapter\b/i.test(typeName || e.title || '');
const cleaningCount = async (db, userId, term) => (await db.prepare(
  "SELECT COUNT(*) AS n FROM fines WHERE user_id = ? AND term = ? AND kind IN ('cleaning','short') AND status IN ('draft','posted','paid')"
).bind(userId, term).first()).n;
const usedFree = async (db, userId, term, kind) => (await db.prepare(
  "SELECT COUNT(*) AS n FROM fines WHERE user_id = ? AND term = ? AND kind = ? AND chapter = 1 AND status != 'void'"
).bind(userId, term, kind).first()).n > 0;

const insertFine = (db, f) => db.prepare(
  `INSERT OR IGNORE INTO fines (user_id, event_id, kind, chapter, term, reason, amount, status, note, dedupe, created_by, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
).bind(f.user_id, f.event_id ?? null, f.kind, f.chapter ? 1 : 0, f.term, f.reason, f.amount, f.status || 'draft', f.note ?? null, f.dedupe ?? null, f.created_by ?? null, now());

// Drafts for one event (or one brother at it): expected − checked in − excused = missed; 15+ minutes late = half fine.
// Cleanings: $10, $20, then $30 for each missed cleaning in the semester. The first unexcused chapter absence and the
// first tardy each semester are free (kept as "free" so the next one counts).
export async function draftEvent(db, e, onlyUser = null) {
  const day = await db.prepare('SELECT id FROM cleaning_days WHERE event_id = ?').bind(e.id).first();
  if (!day && !(e.mandatory && e.checkin && e.fine_amount > 0)) return 0;
  const from = await getSetting(db, 'fines_from', '');
  if (!from || dateKey(e.start_at) < from) return 0;
  let ids = await expectedIds(db, e);
  if (onlyUser) ids = ids.filter((i) => i === onlyUser);
  if (!ids.length) return 0;
  const [{ results: att }, { results: exc }, type] = await Promise.all([
    db.prepare('SELECT user_id, status, minutes_late FROM attendance WHERE event_id = ?').bind(e.id).all(),
    db.prepare("SELECT user_id FROM excuses WHERE event_id = ? AND status = 'approved'").bind(e.id).all(),
    e.type_id ? db.prepare('SELECT name FROM event_types WHERE id = ?').bind(e.type_id).first() : null,
  ]);
  const byUser = new Map(att.map((a) => [a.user_id, a]));
  const excused = new Set(exc.map((x) => x.user_id));
  const chapter = !day && isChapterEvent(e, type && type.name);
  const term = termOf(e.start_at);
  let made = 0;
  for (const uid of ids) {
    if (excused.has(uid)) continue;
    const a = byUser.get(uid);
    let kind;
    if (!a) kind = day ? 'cleaning' : 'missed';
    else if (!day && a.status === 'late' && a.minutes_late >= LATE_MIN) kind = 'late';
    else continue;
    const f = { user_id: uid, event_id: e.id, kind, chapter, term, dedupe: `ev:${e.id}:${uid}` };
    if (kind === 'cleaning') {
      const n = (await cleaningCount(db, uid, term)) + 1;
      Object.assign(f, { amount: Math.min(30, 10 * n), reason: `Missed cleaning ${shortDate(e.start_at)} (${ordinal(n)} this semester)` });
    } else {
      Object.assign(f, {
        amount: kind === 'late' ? Math.ceil(e.fine_amount / 2) : e.fine_amount,
        reason: kind === 'late' ? `${a.minutes_late} min late to ${e.title} ${shortDate(e.start_at)}` : `Missed ${e.title} ${shortDate(e.start_at)}`,
      });
      if (chapter && !(await usedFree(db, uid, term, kind))) {
        Object.assign(f, { status: 'free', note: `First unexcused ${kind === 'late' ? 'tardy' : 'chapter absence'} this semester: no fine (bylaws)` });
      }
    }
    const r = await insertFine(db, f).run();
    made += r.meta.changes || 0;
  }
  return made;
}

// Attendance changed after drafting (marked present by hand, or taken away): redo that brother's draft.
export async function redraftOne(db, e, userId) {
  if (!e.fines_drafted_at) return;
  await db.prepare("DELETE FROM fines WHERE event_id = ? AND user_id = ? AND status IN ('draft','free')").bind(e.id, userId).run();
  await draftEvent(db, e, userId);
}

// Picking fewer cleaning days than the month required: one cleaning fine per day short, drafted after the month ends.
async function draftShort(db, month) {
  const from = await getSetting(db, 'fines_from', '');
  if (!from || `${month.month}-01` < from) return 0;
  const { results } = await db.prepare(
    `SELECT u.id, (SELECT COUNT(*) FROM cleaning_signups s JOIN cleaning_days d ON d.id = s.day_id WHERE s.user_id = u.id AND d.date LIKE ?) AS picked
     FROM users u WHERE ${ACTIVE}`
  ).bind(`${month.month}-%`).all();
  const term = termOf(`${month.month}-15T12:00:00.000Z`);
  let made = 0;
  for (const u of results) {
    for (let i = u.picked; i < month.required; i++) {
      const n = (await cleaningCount(db, u.id, term)) + 1;
      const r = await insertFine(db, {
        user_id: u.id, kind: 'short', term, amount: Math.min(30, 10 * n), dedupe: `short:${month.month}:${u.id}:${i}`,
        reason: `Signed up for ${u.picked} of ${month.required} cleanings in ${fmtDate(`${month.month}-01`, { dow: false, long: true }).replace(/ 1$/, '')} (${ordinal(n)} this semester)`,
      }).run();
      made += r.meta.changes || 0;
    }
  }
  return made;
}

// From the cron: draft every mandatory event that ended 3+ hours ago (each claimed once), then last month's shortfalls.
export async function draftCron(env) {
  const db = env.DB;
  const t = Date.now();
  const { results } = await db.prepare(
    `SELECT e.* FROM events e WHERE e.deleted_at IS NULL AND e.fines_drafted_at IS NULL AND e.end_at <= ? AND e.end_at >= ?
       AND ((e.mandatory = 1 AND e.checkin = 1 AND e.fine_amount > 0) OR e.id IN (SELECT event_id FROM cleaning_days WHERE event_id IS NOT NULL)) ORDER BY e.end_at LIMIT 20`
  ).bind(new Date(t - DRAFT_AFTER).toISOString(), new Date(t - LOOKBACK).toISOString()).all();
  let made = 0;
  for (const e of results) {
    const claim = await db.prepare('UPDATE events SET fines_drafted_at = ? WHERE id = ? AND fines_drafted_at IS NULL').bind(now(), e.id).run();
    if (!claim.meta.changes) continue;
    made += await draftEvent(db, { ...e, fines_drafted_at: now() });
  }
  const month = todayKey().slice(0, 7);
  const { results: months } = await db.prepare('SELECT * FROM cleaning_months WHERE short_drafted_at IS NULL AND month < ? LIMIT 3').bind(month).all();
  for (const m of months) {
    const claim = await db.prepare('UPDATE cleaning_months SET short_drafted_at = ? WHERE month = ? AND short_drafted_at IS NULL').bind(now(), m.month).run();
    if (claim.meta.changes) made += await draftShort(db, m);
  }
  if (made) {
    const drafts = (await db.prepare("SELECT COUNT(*) AS n FROM fines WHERE status = 'draft'").first()).n;
    await sendSystemNotification(env, {
      title: 'Fines to review', body: `${drafts} drafted fine${drafts === 1 ? '' : 's'} waiting. Check excuses, then post them.`,
      link: '/?money=manage', userIds: await holderIds(db, 'C'), label: 'The C',
    });
  }
  return made;
}

// ---------- the C: review and post ----------

const FINE_COLS = `f.*, u.name AS user_name, e.title AS event_title, e.start_at AS event_start,
  (SELECT x.status FROM excuses x WHERE x.event_id = f.event_id AND x.user_id = f.user_id) AS excuse`;
const outFine = (f) => ({
  id: f.id, user_id: f.user_id, user_name: f.user_name, event_id: f.event_id, event_title: f.event_title, event_start: f.event_start,
  kind: f.kind, reason: f.reason, amount: f.amount, status: f.status, note: f.note, excuse: f.excuse || null,
  created_at: f.created_at, posted_at: f.posted_at, paid_at: f.paid_at, paid_how: f.paid_how, batch_id: f.batch_id, appeal_until: appealUntil(f),
});

async function loadFine(db, id) {
  const f = await db.prepare(`SELECT ${FINE_COLS} FROM fines f JOIN users u ON u.id = f.user_id LEFT JOIN events e ON e.id = f.event_id WHERE f.id = ?`)
    .bind(int(id, 'id')).first();
  if (!f) throw new HttpError(404, 'Fine not found');
  return f;
}
const fineRow = (f) => {
  const r = { ...f };
  for (const k of ['user_name', 'event_title', 'event_start', 'excuse']) delete r[k];
  return r;
};

async function addFine(ctx) {
  needC(ctx);
  const db = ctx.env.DB;
  const userId = int(ctx.body.user_id, 'Brother');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const amount = int(ctx.body.amount, 'Amount', { min: 1, max: 1000 });
  const reason = str(ctx.body.reason, 'Reason', { min: 2, max: 120 });
  const r = await insertFine(db, { user_id: userId, kind: 'manual', term: termOf(now()), amount, reason, created_by: ctx.user.id }).run();
  const id = r.meta.last_row_id;
  await db.batch([auditStmt(ctx, { action: 'fine.add', entity_type: 'fine', entity_id: id, summary: `${firstName(ctx.user.name)} drafted a ${dollars(amount)} fine for ${u.name}: ${reason}` })]);
  return { id };
}

async function editFine(ctx) {
  needC(ctx);
  const db = ctx.env.DB;
  const f = await loadFine(db, ctx.params.id);
  if (f.status !== 'draft' && f.status !== 'posted') throw new HttpError(409, 'Only drafted or posted fines can be changed');
  const amount = ctx.body.amount === undefined ? f.amount : int(ctx.body.amount, 'Amount', { min: 1, max: 1000 });
  const reason = ctx.body.reason === undefined ? f.reason : str(ctx.body.reason, 'Reason', { min: 2, max: 120 });
  const t = now();
  const after = { ...fineRow(f), amount, reason, updated_by: ctx.user.id, updated_at: t };
  await db.batch([
    db.prepare('UPDATE fines SET amount = ?, reason = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(amount, reason, ctx.user.id, t, f.id),
    auditStmt(ctx, {
      action: 'fine.edit', entity_type: 'fine', entity_id: f.id, undoable: true,
      before: [{ t: 'fines', k: { id: f.id }, r: fineRow(f) }], after: [{ t: 'fines', k: { id: f.id }, r: after }],
      summary: `${firstName(ctx.user.name)} changed ${f.user_name}'s fine to ${dollars(amount)}: ${reason}`,
    }),
  ]);
  return { ok: true };
}

// Remove a fine: a draft just disappears from the list; a posted one is voided and the brother is told.
async function voidFine(ctx) {
  needC(ctx);
  const db = ctx.env.DB;
  const f = await loadFine(db, ctx.params.id);
  if (!['draft', 'posted', 'free'].includes(f.status)) throw new HttpError(409, f.status === 'paid' ? 'He already paid this one' : 'Already removed');
  const note = ctx.body && ctx.body.note ? str(ctx.body.note, 'Note', { max: 160 }) : null;
  const t = now();
  await db.batch([
    db.prepare("UPDATE fines SET status = 'void', note = COALESCE(?, note), void_by = ?, void_at = ? WHERE id = ?").bind(note, ctx.user.id, t, f.id),
    auditStmt(ctx, {
      action: 'fine.void', entity_type: 'fine', entity_id: f.id, undoable: true,
      before: [{ t: 'fines', k: { id: f.id }, r: fineRow(f) }], after: [{ t: 'fines', k: { id: f.id }, r: { ...fineRow(f), status: 'void', note: note || f.note, void_by: ctx.user.id, void_at: t } }],
      summary: `${firstName(ctx.user.name)} removed ${f.user_name}'s ${dollars(f.amount)} fine (${f.reason})`,
    }),
  ]);
  if (f.status === 'posted') {
    await sendSystemNotification(ctx.env, { title: 'Fine removed', body: `${f.reason} (${dollars(f.amount)}) was removed.${note ? ` ${note}` : ''}`, link: '/?money=1', userIds: [f.user_id], label: 'The C' });
  }
  return { ok: true };
}

// Post drafts: they show on each brother's Profile, a 1-week appeal window starts, and each brother gets one push.
async function postFines(ctx) {
  needC(ctx);
  const db = ctx.env.DB;
  const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids.map((i) => int(i, 'Fine')) : [];
  if (!ids.length || ids.length > 500) throw new HttpError(400, 'Pick the fines to post');
  const { results: list } = await db.prepare(`SELECT f.*, u.name AS user_name FROM fines f JOIN users u ON u.id = f.user_id
    WHERE f.id IN (SELECT value FROM json_each(?)) AND f.status = 'draft'`).bind(JSON.stringify(ids)).all();
  if (!list.length) throw new HttpError(409, 'Those fines were already posted or removed');
  const t = now();
  const total = list.reduce((s, f) => s + f.amount, 0);
  const batch = await db.prepare('INSERT INTO fine_batches (posted_by, posted_at, count, total) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(ctx.user.id, t, list.length, total).first();
  await db.batch([
    db.prepare("UPDATE fines SET status = 'posted', posted_by = ?, posted_at = ?, batch_id = ? WHERE id IN (SELECT value FROM json_each(?)) AND status = 'draft'")
      .bind(ctx.user.id, t, batch.id, JSON.stringify(list.map((f) => f.id))),
    auditStmt(ctx, { action: 'fine.post', entity_type: 'fine_batch', entity_id: batch.id, summary: `${firstName(ctx.user.name)} posted ${list.length} fine${list.length === 1 ? '' : 's'} (${dollars(total)})` }),
  ]);
  const byUser = new Map();
  for (const f of list) { if (!byUser.has(f.user_id)) byUser.set(f.user_id, []); byUser.get(f.user_id).push(f); }
  ctx.waitUntil(Promise.all([...byUser].map(([uid, fs]) => sendSystemNotification(ctx.env, {
    title: fs.length === 1 ? `New fine: ${dollars(fs[0].amount)}` : `${fs.length} new fines: ${dollars(fs.reduce((s, f) => s + f.amount, 0))}`,
    body: `${fs.map((f) => f.reason).join('; ')}. You can appeal for a week in Profile › Fines and dues.`.slice(0, 300),
    link: '/?money=1', userIds: [uid], label: 'The C',
  }))).catch((e) => console.error('fine pushes', e)));
  return { batch_id: batch.id, posted: list.length, total };
}

// Mark paid by hand (paid outside the weekly report), or take it back.
async function markPaid(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const f = await loadFine(db, ctx.params.id);
  const paid = !!ctx.body.paid;
  if (paid ? f.status !== 'posted' : f.status !== 'paid') throw new HttpError(409, paid ? 'Only posted fines can be marked paid' : "That fine isn't marked paid");
  const t = now();
  const after = paid ? { ...fineRow(f), status: 'paid', paid_at: t, paid_how: 'hand', paid_by: ctx.user.id } : { ...fineRow(f), status: 'posted', paid_at: null, paid_how: null, paid_by: null };
  await db.batch([
    db.prepare('UPDATE fines SET status = ?, paid_at = ?, paid_how = ?, paid_by = ? WHERE id = ?').bind(after.status, after.paid_at, after.paid_how, after.paid_by, f.id),
    auditStmt(ctx, {
      action: 'fine.paid', entity_type: 'fine', entity_id: f.id, undoable: true,
      before: [{ t: 'fines', k: { id: f.id }, r: fineRow(f) }], after: [{ t: 'fines', k: { id: f.id }, r: after }],
      summary: `${firstName(ctx.user.name)} marked ${f.user_name}'s ${dollars(f.amount)} fine ${paid ? 'paid' : 'not paid'}`,
    }),
  ]);
  return { ok: true };
}

// The list for MyGreek: one posting's fines as a CSV (name, email, amount, reason).
async function batchCsv(ctx) {
  needCD(ctx);
  const id = int(ctx.params.id, 'id');
  const { results } = await ctx.env.DB.prepare(
    "SELECT u.name, u.email, f.amount, f.reason, f.status FROM fines f JOIN users u ON u.id = f.user_id WHERE f.batch_id = ? ORDER BY u.name COLLATE NOCASE"
  ).bind(id).all();
  if (!results.length) throw new HttpError(404, 'Nothing in that posting');
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Name,Email,Amount,Reason,Status', ...results.map((r) => [r.name, r.email, r.amount.toFixed(2), r.reason, r.status].map(q).join(','))];
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="fines-${id}.csv"`, 'cache-control': 'no-store' },
  });
}

// One posting, ready to charge in MyGreek. MyGreek has no file import for charges: the C makes one charge per amount
// (named like "12/7 Fine", so its payments say "Fine") and picks the brothers by name.
async function batchOne(ctx) {
  needCD(ctx);
  const id = int(ctx.params.id, 'id');
  const b = await ctx.env.DB.prepare('SELECT * FROM fine_batches WHERE id = ?').bind(id).first();
  if (!b) throw new HttpError(404, 'Posting not found');
  const { results } = await ctx.env.DB.prepare(
    "SELECT u.name, f.amount, f.reason, f.status FROM fines f JOIN users u ON u.id = f.user_id WHERE f.batch_id = ? ORDER BY f.amount DESC, u.name COLLATE NOCASE"
  ).bind(id).all();
  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.amount)) groups.set(r.amount, []);
    groups.get(r.amount).push({ name: r.name, reason: r.reason, status: r.status });
  }
  const { m, d } = nyParts(new Date(b.posted_at));
  return {
    id, posted_at: b.posted_at, count: b.count, total: b.total, charge_name: `${m}/${d} Fine`,
    groups: [...groups].map(([amount, people]) => ({ amount, people })),
  };
}

async function draftNow(ctx) {
  needC(ctx);
  return { drafted: await draftCron(ctx.env) };
}

async function saveSettings(ctx) {
  needCD(ctx);
  const db = ctx.env.DB;
  const stmts = [];
  const parts = [];
  if (ctx.body.fines_from !== undefined) {
    const v = String(ctx.body.fines_from || '');
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, 'Start date is invalid');
    stmts.push(db.prepare("INSERT INTO settings (key, value) VALUES ('fines_from', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(v));
    parts.push(v ? `fines start ${v}` : 'fines off');
  }
  if (ctx.body.mygreek_url !== undefined) {
    const v = String(ctx.body.mygreek_url || '').trim();
    if (v && (!/^https:\/\/[^\s]+$/.test(v) || v.length > 300)) throw new HttpError(400, 'The MyGreek link must start with https://');
    stmts.push(db.prepare("INSERT INTO settings (key, value) VALUES ('mygreek_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(v));
    parts.push('MyGreek link');
  }
  if (!stmts.length) throw new HttpError(400, 'Nothing to save');
  stmts.push(auditStmt(ctx, { action: 'fine.settings', entity_type: 'setting', entity_id: 'fines', summary: `${firstName(ctx.user.name)} changed fine settings: ${parts.join(', ')}` }));
  await db.batch(stmts);
  return { ok: true };
}

// ---------- excuses ----------

async function loadEvent(db, id) {
  const e = await db.prepare('SELECT * FROM events WHERE id = ? AND deleted_at IS NULL').bind(int(id, 'id')).first();
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}
const outExcuse = (x) => x && ({
  id: x.id, event_id: x.event_id, reason: x.reason, note: x.note, has_photo: !!x.has_photo, status: x.status,
  created_at: x.created_at, decided_at: x.decided_at, decided_note: x.decided_note, decided_by: x.decider ? firstName(x.decider) : null,
});
const EXCUSE_COLS = 'x.id, x.event_id, x.user_id, x.reason, x.note, (x.photo IS NOT NULL) AS has_photo, x.status, x.created_at, x.decided_at, x.decided_note';

export async function myExcuse(db, eventId, userId) {
  return outExcuse(await db.prepare(`SELECT ${EXCUSE_COLS}, d.name AS decider FROM excuses x LEFT JOIN users d ON d.id = x.decided_by WHERE x.event_id = ? AND x.user_id = ?`)
    .bind(eventId, userId).first());
}

async function putExcuse(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(db, ctx.params.id);
  if (Date.now() >= Date.parse(e.start_at)) throw new HttpError(409, 'Excuses close when the event starts');
  if (!(await expectedIds(db, e)).includes(ctx.user.id)) throw new HttpError(403, "You aren't expected at this event");
  const reason = ['class', 'test', 'other'].includes(ctx.body.reason) ? ctx.body.reason : null;
  if (!reason) throw new HttpError(400, 'Pick class, test or other');
  const note = str(ctx.body.note, 'Explain', { min: 3, max: 400 });
  let photo = ctx.body.photo ?? undefined;
  if (photo !== undefined && photo !== null && (typeof photo !== 'string' || photo.length > 900000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo))) {
    throw new HttpError(400, 'The photo must be a JPEG under about 600 KB');
  }
  const key = `excuse:${ctx.user.id}`;
  if (await isLimited(db, key, 20, 3600)) throw new HttpError(429, 'Too many excuses in an hour. Try again later.');
  const before = await db.prepare('SELECT id, status FROM excuses WHERE event_id = ? AND user_id = ?').bind(e.id, ctx.user.id).first();
  if (before && before.status !== 'pending') throw new HttpError(409, `The C already ${before.status === 'approved' ? 'approved' : 'denied'} your excuse`);
  const t = now();
  await db.batch([
    before
      ? db.prepare(`UPDATE excuses SET reason = ?, note = ?, ${photo === undefined ? '' : 'photo = ?, '}updated_at = ? WHERE id = ?`)
        .bind(...[reason, note, ...(photo === undefined ? [] : [photo]), t, before.id])
      : db.prepare('INSERT INTO excuses (event_id, user_id, reason, note, photo, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(e.id, ctx.user.id, reason, note, photo || null, t),
    auditStmt(ctx, { action: before ? 'excuse.edit' : 'excuse.add', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} ${before ? 'changed his' : 'sent an'} excuse for ${e.title} (${reason})` }),
  ]);
  await bump(db, key, 3600);
  if (!before) {
    ctx.waitUntil(holderIds(db, 'C').then((ids) => sendSystemNotification(ctx.env, {
      title: 'New excuse', body: `${ctx.user.name}: ${e.title} ${shortDate(e.start_at)} (${reason === 'other' ? 'other reason' : reason})`, link: '/?money=manage', userIds: ids, label: 'The C',
    })).catch((err) => console.error('excuse push', err)));
  }
  return { excuse: await myExcuse(db, e.id, ctx.user.id) };
}

async function deleteExcuse(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(db, ctx.params.id);
  const x = await db.prepare('SELECT id, status FROM excuses WHERE event_id = ? AND user_id = ?').bind(e.id, ctx.user.id).first();
  if (!x) throw new HttpError(404, 'No excuse to take back');
  if (x.status !== 'pending') throw new HttpError(409, 'The C already decided it');
  await db.batch([
    db.prepare('DELETE FROM excuses WHERE id = ?').bind(x.id),
    auditStmt(ctx, { action: 'excuse.delete', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} took back his excuse for ${e.title}` }),
  ]);
  return { ok: true };
}

async function excusePhoto(ctx) {
  const x = await ctx.env.DB.prepare('SELECT user_id, photo FROM excuses WHERE id = ?').bind(int(ctx.params.id, 'id')).first();
  if (!x || !x.photo) throw new HttpError(404, 'No photo');
  if (x.user_id !== ctx.user.id && !holds(ctx, 'A', 'B', 'C', 'D')) throw new HttpError(403, 'Only he, A, B, C and D see this');
  const [, type, b64] = x.photo.match(/^data:([^;]+);base64,(.*)$/);
  return new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), { headers: { 'content-type': type, 'cache-control': 'private, no-store' } });
}

// The C approves (cancels the fine for that event, posted or not) or denies, with an optional note.
async function decideExcuse(ctx) {
  needC(ctx);
  const db = ctx.env.DB;
  const x = await db.prepare(`SELECT x.*, u.name AS user_name, e.title, e.start_at, e.category_id FROM excuses x JOIN users u ON u.id = x.user_id
    JOIN events e ON e.id = x.event_id WHERE x.id = ?`).bind(int(ctx.params.id, 'id')).first();
  if (!x) throw new HttpError(404, 'Excuse not found');
  const approve = !!ctx.body.approve;
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 200 }) : null;
  const status = approve ? 'approved' : 'denied';
  if (x.status === status) return { ok: true };
  const t = now();
  const stmts = [
    db.prepare('UPDATE excuses SET status = ?, decided_by = ?, decided_at = ?, decided_note = ? WHERE id = ?').bind(status, ctx.user.id, t, note, x.id),
    auditStmt(ctx, { action: 'excuse.decide', entity_type: 'event', entity_id: x.event_id, category_id: x.category_id, summary: `${firstName(ctx.user.name)} ${status} ${x.user_name}'s excuse for ${x.title}` }),
  ];
  let voided = 0;
  if (approve) {
    voided = (await db.prepare("SELECT COUNT(*) AS n FROM fines WHERE event_id = ? AND user_id = ? AND status IN ('draft','posted','free')").bind(x.event_id, x.user_id).first()).n;
    stmts.push(db.prepare("UPDATE fines SET status = 'void', note = 'Excused', void_by = ?, void_at = ? WHERE event_id = ? AND user_id = ? AND status IN ('draft','posted','free')")
      .bind(ctx.user.id, t, x.event_id, x.user_id));
  }
  await db.batch(stmts);
  const paid = approve ? (await db.prepare("SELECT COUNT(*) AS n FROM fines WHERE event_id = ? AND user_id = ? AND status = 'paid'").bind(x.event_id, x.user_id).first()).n : 0;
  await sendSystemNotification(ctx.env, {
    title: approve ? 'Excuse approved' : 'Excuse denied', body: `${x.title} ${shortDate(x.start_at)}.${note ? ` ${note}` : ''}${voided ? ' Your fine for it was removed.' : ''}`,
    link: '/?money=1', userIds: [x.user_id], label: 'The C',
  });
  return { ok: true, voided, paid_already: paid };
}

// ---------- appeals ----------

async function appeal(ctx) {
  const db = ctx.env.DB;
  const f = await loadFine(db, ctx.params.id);
  if (f.user_id !== ctx.user.id) throw new HttpError(403, 'You can only appeal your own fines');
  if (f.status !== 'posted') throw new HttpError(409, 'Only unpaid posted fines can be appealed');
  if (Date.now() > Date.parse(appealUntil(f))) throw new HttpError(409, 'The appeal window (1 week after posting) has closed');
  const text = str(ctx.body.text, 'Why', { min: 5, max: 600 });
  const exists = await db.prepare('SELECT 1 FROM fine_appeals WHERE fine_id = ?').bind(f.id).first();
  if (exists) throw new HttpError(409, 'You already appealed this fine');
  await db.batch([
    db.prepare('INSERT INTO fine_appeals (fine_id, user_id, text, created_at) VALUES (?, ?, ?, ?)').bind(f.id, ctx.user.id, text, now()),
    auditStmt(ctx, { action: 'fine.appeal', entity_type: 'fine', entity_id: f.id, summary: `${firstName(ctx.user.name)} appealed his ${dollars(f.amount)} fine (${f.reason})` }),
  ]);
  ctx.waitUntil(appealDeciders(db).then((ids) => sendSystemNotification(ctx.env, {
    title: 'New fine appeal', body: `${ctx.user.name}: ${f.reason} (${dollars(f.amount)})`, link: '/?money=manage', userIds: ids, label: 'Finance Committee',
  })).catch((e) => console.error('appeal push', e)));
  return { ok: true };
}

async function decideAppeal(ctx) {
  const db = ctx.env.DB;
  if (!(await canDecideAppeals(ctx))) throw new HttpError(403, 'Only the Finance Committee decides appeals');
  const a = await db.prepare('SELECT * FROM fine_appeals WHERE id = ?').bind(int(ctx.params.id, 'id')).first();
  if (!a) throw new HttpError(404, 'Appeal not found');
  if (a.status !== 'pending') throw new HttpError(409, 'Already decided');
  const f = await loadFine(db, a.fine_id);
  if (f.user_id === ctx.user.id) throw new HttpError(403, "You can't decide your own appeal");
  const outcome = ['upheld', 'reduced', 'voided'].includes(ctx.body.outcome) ? ctx.body.outcome : null;
  if (!outcome) throw new HttpError(400, 'Pick keep, lower or remove');
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 200 }) : null;
  const amount = outcome === 'reduced' ? int(ctx.body.amount, 'New amount', { min: 1, max: f.amount - 1 }) : f.amount;
  const t = now();
  const stmts = [db.prepare('UPDATE fine_appeals SET status = ?, decided_by = ?, decided_at = ?, decided_note = ?, old_amount = ?, new_amount = ? WHERE id = ? AND status = ?')
    .bind(outcome, ctx.user.id, t, note, f.amount, outcome === 'voided' ? 0 : amount, a.id, 'pending')];
  if (outcome === 'reduced' && f.status === 'posted') stmts.push(db.prepare('UPDATE fines SET amount = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(amount, ctx.user.id, t, f.id));
  if (outcome === 'voided' && f.status === 'posted') stmts.push(db.prepare("UPDATE fines SET status = 'void', note = 'Appeal granted', void_by = ?, void_at = ? WHERE id = ?").bind(ctx.user.id, t, f.id));
  const words = { upheld: 'kept', reduced: `lowered to ${dollars(amount)}`, voided: 'removed' }[outcome];
  stmts.push(auditStmt(ctx, { action: 'fine.appeal.decide', entity_type: 'fine', entity_id: f.id, summary: `${firstName(ctx.user.name)} decided ${f.user_name}'s appeal: fine ${words} (${f.reason})` }));
  await db.batch(stmts);
  await sendSystemNotification(ctx.env, {
    title: `Appeal decided: fine ${words}`, body: `${f.reason}.${note ? ` ${note}` : ''}`, link: '/?money=1', userIds: [f.user_id], label: 'Finance Committee',
  });
  return { ok: true };
}

// ---------- the manage page (A, B, C, D and the Finance Committee) ----------

async function manage(ctx) {
  const db = ctx.env.DB;
  const deciders = await appealDeciders(db);
  const can = { c: isC(ctx), d: isD(ctx), appeals: deciders.includes(ctx.user.id), see: seesMoney(ctx) };
  if (!can.see && !can.appeals) throw new HttpError(403, 'Only A, B, C, D and the Finance Committee see this');
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const q = (sql, ...args) => db.prepare(sql).bind(...args).all().then((r) => r.results);
  const [drafts, excuses, appeals, owed, batches, reports, settings] = await Promise.all([
    can.see ? q(`SELECT ${FINE_COLS} FROM fines f JOIN users u ON u.id = f.user_id LEFT JOIN events e ON e.id = f.event_id WHERE f.status = 'draft' ORDER BY f.created_at DESC, u.name LIMIT 1000`) : [],
    can.see ? q(`SELECT ${EXCUSE_COLS}, u.name AS user_name, e.title AS event_title, e.start_at AS event_start, d.name AS decider
      FROM excuses x JOIN users u ON u.id = x.user_id JOIN events e ON e.id = x.event_id LEFT JOIN users d ON d.id = x.decided_by
      WHERE x.status = 'pending' OR x.decided_at > ? ORDER BY (x.status != 'pending'), e.start_at DESC LIMIT 200`, since) : [],
    q(`SELECT a.*, u.name AS user_name, f.reason, f.amount, f.status AS fine_status, d.name AS decider FROM fine_appeals a JOIN fines f ON f.id = a.fine_id
      JOIN users u ON u.id = a.user_id LEFT JOIN users d ON d.id = a.decided_by WHERE a.status = 'pending' OR a.decided_at > ? ORDER BY (a.status != 'pending'), a.created_at DESC LIMIT 100`, since),
    can.see ? q(`SELECT ${FINE_COLS} FROM fines f JOIN users u ON u.id = f.user_id LEFT JOIN events e ON e.id = f.event_id WHERE f.status = 'posted' ORDER BY u.name COLLATE NOCASE, f.posted_at LIMIT 1000`) : [],
    can.see ? q('SELECT b.*, u.name AS by_name FROM fine_batches b LEFT JOIN users u ON u.id = b.posted_by ORDER BY b.id DESC LIMIT 10') : [],
    can.see ? q('SELECT r.*, u.name AS by_name FROM money_reports r LEFT JOIN users u ON u.id = r.uploaded_by ORDER BY r.id DESC LIMIT 5') : [],
    Promise.all([getSetting(db, 'fines_from', ''), getSetting(db, 'mygreek_url', '')]),
  ]);
  return {
    can,
    drafts: drafts.map(outFine),
    excuses: excuses.map((x) => ({ ...outExcuse(x), user_id: x.user_id, user_name: x.user_name, event_title: x.event_title, event_start: x.event_start })),
    appeals: appeals.map((a) => ({
      id: a.id, fine_id: a.fine_id, user_id: a.user_id, user_name: a.user_name, text: a.text, status: a.status, created_at: a.created_at,
      reason: a.reason, amount: a.amount, fine_status: a.fine_status, decided_note: a.decided_note, new_amount: a.new_amount,
      decided_by: a.decider ? firstName(a.decider) : null, mine: a.user_id === ctx.user.id,
    })),
    owed: owed.map(outFine),
    batches: batches.map((b) => ({ id: b.id, posted_at: b.posted_at, count: b.count, total: b.total, by: b.by_name ? firstName(b.by_name) : null })),
    reports: reports.map((r) => ({ id: r.id, uploaded_at: r.uploaded_at, as_of: r.as_of, file_name: r.file_name, people: r.people, payments: r.payments, fines_paid: r.fines_paid, by: r.by_name ? firstName(r.by_name) : null })),
    settings: { fines_from: settings[0], mygreek_url: settings[1] },
    finance_committee: deciders.length > 0,
  };
}

// For /api/me: what he owes, whether he sees the manage page, and what needs the C's or the committee's attention.
export async function moneyMe(ctx) {
  const db = ctx.env.DB;
  const deciders = await appealDeciders(db);
  const decides = deciders.includes(ctx.user.id);
  const [owed, cTodo, aTodo] = await Promise.all([
    db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM fines WHERE user_id = ? AND status = 'posted'").bind(ctx.user.id).first(),
    isC(ctx) ? db.prepare("SELECT (SELECT COUNT(*) FROM fines WHERE status = 'draft') + (SELECT COUNT(*) FROM excuses WHERE status = 'pending') AS n").first() : null,
    decides ? db.prepare("SELECT COUNT(*) AS n FROM fine_appeals WHERE status = 'pending' AND user_id != ?").bind(ctx.user.id).first() : null,
  ]);
  return { owed: owed.total, manage: seesMoney(ctx) || decides, todo: (cTodo ? cTodo.n : 0) + (aTodo ? aTodo.n : 0) };
}

export const fineRoutes = [
  ['GET', '/api/fines/manage', manage],
  ['POST', '/api/fines', addFine],
  ['PUT', '/api/fines/settings', saveSettings],
  ['POST', '/api/fines/post', postFines],
  ['POST', '/api/fines/draft-now', draftNow],
  ['GET', '/api/fines/batches/:id/csv', batchCsv],
  ['GET', '/api/fines/batches/:id', batchOne],
  ['PUT', '/api/fines/:id', editFine],
  ['DELETE', '/api/fines/:id', voidFine],
  ['POST', '/api/fines/:id/paid', markPaid],
  ['POST', '/api/fines/:id/appeal', appeal],
  ['POST', '/api/appeals/:id/decide', decideAppeal],
  ['PUT', '/api/events/:id/excuse', putExcuse],
  ['DELETE', '/api/events/:id/excuse', deleteExcuse],
  ['GET', '/api/excuses/:id/photo', excusePhoto],
  ['POST', '/api/excuses/:id/decide', decideExcuse],
];

// Requests app › Reimbursements (spring update phase 9, migration 0029; renamed from Receipts in round 2).
// Every brother sends a request (item, cost, budget, how he paid, and a receipt photo if he has one; he can add
// the photo later while it waits). Approval follows the bylaws:
// B and D approve; over $100, A, B and D. Nobody approves his own receipt: A stands in for his position
// (or, when A is already needed, that position is simply dropped). Personal-payment receipts become
// reimbursements the D marks paid. Budgets and totals are for A, B and D only, per semester.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds, termOf } from '../../fines.js';
import { todayKey, addDays } from '../../../shared/time.js';

export const OVER = 10000;              // over $100 needs A too
const METHODS = { card: 'Chapter card', personal: 'My own money (pay me back)', other: 'Other' };
const KEYS = ['A', 'B', 'D'];
const LINK = '/?tab=requests';
const money = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
const myKeys = (ctx) => KEYS.filter((k) => holds(ctx, k));
const seesBudgets = (ctx) => holds(ctx, 'A', 'B', 'D');
const needBudgets = (ctx) => { if (!seesBudgets(ctx)) throw new HttpError(403, 'Only A, B and D see budgets'); };
const isTerm = (t) => /^\d{4}[SF]$/.test(t);
const curTerm = () => termOf(now());

// Who must approve a receipt of this cost sent by someone holding these positions.
export function needsFor(costCents, held) {
  let needs = costCents > OVER ? ['A', 'B', 'D'] : ['B', 'D'];
  for (const k of held) {
    if (!needs.includes(k)) continue;
    needs = needs.filter((x) => x !== k);
    if (k !== 'A' && !needs.includes('A')) needs.unshift('A');
  }
  return needs;
}

function push(ctx, userIds, title, body) {
  const ids = [...new Set(userIds)].filter((id) => id !== ctx.user.id);
  if (!ids.length) return;
  ctx.waitUntil(sendSystemNotification(ctx.env, { title, body, link: LINK, userIds: ids, label: 'Requests' }).catch((e) => console.error('requests push', e)));
}
const approverIds = async (db, keys) => (await Promise.all(keys.map((k) => holderIds(db, k)))).flat();

const COLS = `r.id, r.user_id, r.budget_id, r.term, r.item, r.cost_cents, r.method, r.purchased_on, r.note, r.needs, r.status, r.has_photo,
  r.created_at, r.decided_at, r.paid_at, r.paid_note, u.name AS user_name, b.name AS budget_name, p.name AS paid_by_name`;
const FROM = 'FROM receipts r JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id LEFT JOIN users p ON p.id = r.paid_by';

async function withApprovals(db, rows) {
  if (!rows.length) return [];
  const { results } = await db.prepare(`SELECT a.receipt_id, a.role_key, a.decision, a.note, a.at, u.name FROM receipt_approvals a JOIN users u ON u.id = a.user_id
    WHERE a.receipt_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map((r) => r.id))).all();
  return rows.map((r) => ({
    id: r.id, user_id: r.user_id, user_name: r.user_name, budget_id: r.budget_id, budget_name: r.budget_name, term: r.term,
    item: r.item, cost_cents: r.cost_cents, method: r.method, purchased_on: r.purchased_on, note: r.note, needs: JSON.parse(r.needs),
    status: r.status, has_photo: !!r.has_photo, created_at: r.created_at, decided_at: r.decided_at, paid_at: r.paid_at, paid_note: r.paid_note,
    paid_by: r.paid_by_name ? firstName(r.paid_by_name) : null,
    approvals: results.filter((a) => a.receipt_id === r.id).map((a) => ({ key: a.role_key, decision: a.decision, note: a.note, at: a.at, by: a.name })),
  }));
}

// Budgets of a semester with live totals: spent = approved and paid receipts; pending = waiting.
async function budgetTotals(db, term) {
  const { results } = await db.prepare(`SELECT b.id, b.name, b.allocated_cents, b.sort,
      COALESCE(SUM(CASE WHEN r.status IN ('approved', 'paid') THEN r.cost_cents END), 0) AS spent_cents,
      COALESCE(SUM(CASE WHEN r.status = 'pending' THEN r.cost_cents END), 0) AS pending_cents
    FROM budgets b LEFT JOIN receipts r ON r.budget_id = b.id AND r.deleted_at IS NULL
    WHERE b.term = ? AND b.archived = 0 GROUP BY b.id ORDER BY b.sort, b.name COLLATE NOCASE`).bind(term).all();
  return results.map((b) => ({ ...b, remaining_cents: b.allocated_cents - b.spent_cents, pct: b.allocated_cents ? Math.round((b.spent_cents / b.allocated_cents) * 100) : null }));
}

async function find(db, id) {
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!r) throw new HttpError(404, 'That receipt is gone');
  return r;
}

// One call for the Receipts tab.
async function home(ctx) {
  const db = ctx.env.DB;
  const keys = myKeys(ctx), budgets = seesBudgets(ctx), term = curTerm();
  const q = (sql, ...a) => db.prepare(sql).bind(...a).all().then((r) => r.results);
  const [mine, waiting, reimburse, names, totals] = await Promise.all([
    q(`SELECT ${COLS} ${FROM} WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY r.created_at DESC LIMIT 50`, ctx.user.id),
    keys.length ? q(`SELECT ${COLS} ${FROM} WHERE r.status = 'pending' AND r.deleted_at IS NULL AND r.user_id != ?
      AND EXISTS (SELECT 1 FROM json_each(r.needs) n WHERE n.value IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM receipt_approvals a WHERE a.receipt_id = r.id AND a.role_key = n.value))
      ORDER BY r.created_at`, ctx.user.id, JSON.stringify(keys)) : [],
    budgets ? q(`SELECT ${COLS} ${FROM} WHERE r.status = 'approved' AND r.method = 'personal' AND r.deleted_at IS NULL ORDER BY r.decided_at`) : [],
    q('SELECT id, name FROM budgets WHERE term = ? AND archived = 0 ORDER BY sort, name COLLATE NOCASE', term),
    budgets ? budgetTotals(db, term) : null,
  ]);
  return {
    me: { keys, budgets, pays: holds(ctx, 'D') },
    term, methods: METHODS, over_cents: OVER,
    mine: await withApprovals(db, mine), waiting: await withApprovals(db, waiting), reimburse: await withApprovals(db, reimburse),
    budget_names: names, budgets: totals,
  };
}

// A, B and D: every receipt of a semester, with budget totals.
async function all(ctx) {
  needBudgets(ctx);
  const db = ctx.env.DB;
  const term = ctx.url.searchParams.get('term') || curTerm();
  if (!isTerm(term)) throw new HttpError(400, 'Pick a semester');
  const [{ results }, totals, { results: terms }] = await Promise.all([
    db.prepare(`SELECT ${COLS} ${FROM} WHERE r.term = ? AND r.deleted_at IS NULL ORDER BY r.created_at DESC LIMIT 2000`).bind(term).all(),
    budgetTotals(db, term),
    db.prepare('SELECT DISTINCT term FROM budgets UNION SELECT DISTINCT term FROM receipts ORDER BY term DESC').all(),
  ]);
  return { term, terms: [...new Set([curTerm(), ...terms.map((t) => t.term)])], receipts: await withApprovals(db, results), budgets: totals };
}

async function csv(ctx) {
  needBudgets(ctx);
  const term = ctx.url.searchParams.get('term') || curTerm();
  if (!isTerm(term)) throw new HttpError(400, 'Pick a semester');
  const { results } = await ctx.env.DB.prepare(`SELECT ${COLS} ${FROM} WHERE r.term = ? AND r.deleted_at IS NULL ORDER BY r.purchased_on, r.id`).bind(term).all();
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Date,Brother,Budget,Item,Cost,Paid with,Status,Paid back,Note',
    ...results.map((r) => [r.purchased_on, r.user_name, r.budget_name || '', r.item, (r.cost_cents / 100).toFixed(2), METHODS[r.method] || r.method,
      r.status, r.paid_at ? r.paid_at.slice(0, 10) : '', r.note || ''].map(q).join(','))];
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="receipts-${term}.csv"`, 'cache-control': 'no-store' },
  });
}

// Round 2: the receipt photo is optional (null/empty = none).
function readPhoto(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > 1400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) {
    throw new HttpError(400, 'The receipt photo must be a JPEG or PNG');
  }
  return v;
}

async function create(ctx) {
  const db = ctx.env.DB, b = ctx.body;
  const item = str(b.item, 'What you bought', { min: 2, max: 120 });
  const cost = int(b.cost_cents, 'Cost', { min: 1, max: 10000000 });
  const method = METHODS[b.method] ? b.method : null;
  if (!method) throw new HttpError(400, 'Pick how you paid');
  const day = String(b.purchased_on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > addDays(todayKey(), 1) || day < addDays(todayKey(), -365)) throw new HttpError(400, 'Pick the day you bought it');
  const note = b.note ? str(b.note, 'Note', { max: 400 }) : null;
  const photo = readPhoto(b.photo);
  const term = curTerm();
  let budget = null;
  if (b.budget_id != null && b.budget_id !== '') {
    budget = await db.prepare('SELECT id, name FROM budgets WHERE id = ? AND term = ? AND archived = 0').bind(int(b.budget_id, 'Budget'), term).first();
    if (!budget) throw new HttpError(400, 'That budget is gone. Pick another.');
  }
  const key = `receipt:${ctx.user.id}`;
  if (await isLimited(db, key, 20, 3600)) throw new HttpError(429, 'That is a lot of receipts. Try again in an hour.');
  const needs = needsFor(cost, myKeys(ctx));
  const t = now();
  const r = await db.prepare(`INSERT INTO receipts (user_id, budget_id, term, item, cost_cents, method, purchased_on, note, needs, has_photo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(ctx.user.id, budget ? budget.id : null, term, item, cost, method, day, note, JSON.stringify(needs), photo ? 1 : 0, t).first();
  await db.batch([
    ...(photo ? [db.prepare('INSERT INTO receipt_photos (receipt_id, photo) VALUES (?, ?)').bind(r.id, photo)] : []),
    auditStmt(ctx, { action: 'receipt.new', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} asked to be reimbursed: ${item}, ${money(cost)}${budget ? ` (${budget.name})` : ''}${photo ? '' : ', no receipt'}` }),
  ]);
  await bump(db, key, 3600);
  push(ctx, await approverIds(db, needs), 'Reimbursement to approve', `${firstName(ctx.user.name)}: ${item}, ${money(cost)}${budget ? ` from ${budget.name}` : ''}`);
  return { id: r.id, needs };
}

async function photo(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Receipt'));
  if (r.user_id !== ctx.user.id && !seesBudgets(ctx)) throw new HttpError(403, 'Not your receipt');
  const p = await db.prepare('SELECT photo FROM receipt_photos WHERE receipt_id = ?').bind(r.id).first();
  if (!p) throw new HttpError(404, 'No photo');
  const [, type, data] = /^data:([^;]+);base64,(.*)$/.exec(p.photo);
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'private, max-age=3600' } });
}

// Approve or deny as every position he holds that this receipt still needs.
async function decide(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Receipt'));
  if (r.user_id === ctx.user.id) throw new HttpError(403, "You can't approve your own receipt");
  if (r.status !== 'pending') throw new HttpError(409, 'Someone already decided this receipt');
  const approve = !!ctx.body.approve;
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 200 }) : null;
  if (!approve && !note) throw new HttpError(400, 'Say why you are denying it');
  const needs = JSON.parse(r.needs);
  const { results: done } = await db.prepare('SELECT role_key FROM receipt_approvals WHERE receipt_id = ?').bind(r.id).all();
  const left = needs.filter((k) => !done.some((d) => d.role_key === k));
  const mine = left.filter((k) => holds(ctx, k));
  if (!mine.length) throw new HttpError(403, needs.some((k) => holds(ctx, k)) ? 'You already approved this one' : 'Only B and D approve receipts (and A over $100)');
  const t = now();
  const finished = !approve || mine.length === left.length;
  const status = !approve ? 'denied' : finished ? 'approved' : 'pending';
  const stmts = mine.map((k) => db.prepare('INSERT INTO receipt_approvals (receipt_id, role_key, user_id, decision, note, at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(r.id, k, ctx.user.id, approve ? 'approve' : 'deny', note, t));
  if (finished) stmts.push(db.prepare("UPDATE receipts SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(status, t, r.id));
  stmts.push(auditStmt(ctx, { action: approve ? 'receipt.approve' : 'receipt.deny', entity_type: 'receipt', entity_id: r.id,
    summary: `${firstName(ctx.user.name)} ${approve ? 'approved' : 'denied'} the receipt "${r.item}" (${money(r.cost_cents)}) as ${mine.join(' and ')}${note ? `: ${note}` : ''}` }));
  await db.batch(stmts);
  if (!approve) push(ctx, [r.user_id], 'Reimbursement denied', `${r.item} (${money(r.cost_cents)}): ${note}`);
  else if (finished) {
    push(ctx, [r.user_id], 'Reimbursement approved', `${r.item} (${money(r.cost_cents)})${r.method === 'personal' ? '. The D will pay you back.' : ''}`);
    if (r.method === 'personal') push(ctx, await holderIds(db, 'D'), 'Reimbursement to pay', `${r.item}, ${money(r.cost_cents)}`);
  }
  return { ok: true, status };
}

// The sender adds (or replaces) the receipt photo while it still waits. No push: approvers see it when they open it.
async function addPhoto(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Receipt'));
  if (r.user_id !== ctx.user.id) throw new HttpError(403, 'You can only add a photo to your own request');
  if (r.status !== 'pending') throw new HttpError(409, 'It was already decided');
  const photo = readPhoto(ctx.body.photo);
  if (!photo) throw new HttpError(400, 'Take or pick a photo of the receipt');
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO receipt_photos (receipt_id, photo) VALUES (?, ?)').bind(r.id, photo),
    db.prepare('UPDATE receipts SET has_photo = 1 WHERE id = ?').bind(r.id),
    auditStmt(ctx, { action: 'receipt.photo', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} added the receipt photo to "${r.item}"` }),
  ]);
  return { ok: true };
}

// The sender takes back a receipt nobody has decided on.
async function remove(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Receipt'));
  if (r.user_id !== ctx.user.id) throw new HttpError(403, 'You can only take back your own receipt');
  if (r.status !== 'pending') throw new HttpError(409, 'It was already decided');
  await db.batch([
    db.prepare("UPDATE receipts SET deleted_at = ? WHERE id = ? AND status = 'pending'").bind(now(), r.id),
    db.prepare('DELETE FROM receipt_photos WHERE receipt_id = ?').bind(r.id),
    auditStmt(ctx, { action: 'receipt.remove', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} took back his receipt "${r.item}"` }),
  ]);
  return { ok: true };
}

// The D pays back a personal-payment receipt (outside the app) and marks it paid.
async function paid(ctx) {
  if (!holds(ctx, 'D')) throw new HttpError(403, 'Only the D marks reimbursements paid');
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Receipt'));
  if (r.method !== 'personal' || r.status !== 'approved') throw new HttpError(409, 'Only approved reimbursements can be marked paid');
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 120 }) : null;
  await db.batch([
    db.prepare("UPDATE receipts SET status = 'paid', paid_at = ?, paid_by = ?, paid_note = ? WHERE id = ? AND status = 'approved'").bind(now(), ctx.user.id, note, r.id),
    auditStmt(ctx, { action: 'receipt.paid', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} paid back "${r.item}" (${money(r.cost_cents)})` }),
  ]);
  push(ctx, [r.user_id], 'Paid back', `${r.item}: ${money(r.cost_cents)}${note ? ` · ${note}` : ''}`);
  return { ok: true };
}

// ---------- budgets (A, B and D) ----------

function budgetFields(b) {
  return {
    name: str(b.name, 'Budget name', { min: 2, max: 60 }),
    allocated_cents: int(b.allocated_cents, 'Amount', { min: 0, max: 100000000 }),
  };
}

async function addBudget(ctx) {
  needBudgets(ctx);
  const db = ctx.env.DB, f = budgetFields(ctx.body);
  const term = ctx.body.term && isTerm(ctx.body.term) ? ctx.body.term : curTerm();
  const sort = (await db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM budgets WHERE term = ?').bind(term).first()).n;
  const r = await db.prepare('INSERT INTO budgets (term, name, allocated_cents, sort, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
    .bind(term, f.name, f.allocated_cents, sort, ctx.user.id, now()).first();
  await auditStmt(ctx, { action: 'budget.add', entity_type: 'budget', entity_id: r.id, undoable: true,
    before: [{ t: 'budgets', k: { id: r.id }, r: null }], after: [{ t: 'budgets', k: { id: r.id }, r }],
    summary: `${firstName(ctx.user.name)} added the ${f.name} budget (${money(f.allocated_cents)})` }).run();
  return { id: r.id };
}

async function editBudget(ctx) {
  needBudgets(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'Budget');
  const before = await db.prepare('SELECT * FROM budgets WHERE id = ?').bind(id).first();
  if (!before) throw new HttpError(404, 'Budget not found');
  const f = budgetFields({ name: before.name, allocated_cents: before.allocated_cents, ...ctx.body });
  const after = { ...before, ...f, updated_by: ctx.user.id, updated_at: now() };
  await db.batch([
    db.prepare('UPDATE budgets SET name = ?, allocated_cents = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(f.name, f.allocated_cents, ctx.user.id, after.updated_at, id),
    auditStmt(ctx, { action: 'budget.edit', entity_type: 'budget', entity_id: id, undoable: true,
      before: [{ t: 'budgets', k: { id }, r: before }], after: [{ t: 'budgets', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} set the ${f.name} budget to ${money(f.allocated_cents)}${before.name !== f.name ? ` (was ${before.name})` : before.allocated_cents !== f.allocated_cents ? ` (was ${money(before.allocated_cents)})` : ''}` }),
  ]);
  return { ok: true };
}

// Removing hides it; receipts keep their budget name.
async function archiveBudget(ctx) {
  needBudgets(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'Budget');
  const before = await db.prepare('SELECT * FROM budgets WHERE id = ?').bind(id).first();
  if (!before || before.archived) return { ok: true };
  const after = { ...before, archived: 1 };
  await db.batch([
    db.prepare('UPDATE budgets SET archived = 1 WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'budget.remove', entity_type: 'budget', entity_id: id, undoable: true,
      before: [{ t: 'budgets', k: { id }, r: before }], after: [{ t: 'budgets', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} removed the ${before.name} budget` }),
  ]);
  return { ok: true };
}

// Start a semester from the last one: same names and amounts.
async function copyBudgets(ctx) {
  needBudgets(ctx);
  const db = ctx.env.DB, term = curTerm();
  const have = await db.prepare('SELECT COUNT(*) AS n FROM budgets WHERE term = ? AND archived = 0').bind(term).first();
  if (have.n) throw new HttpError(409, 'This semester already has budgets');
  const last = await db.prepare('SELECT term FROM budgets WHERE term < ? AND archived = 0 ORDER BY term DESC LIMIT 1').bind(term).first();
  if (!last) throw new HttpError(404, 'No earlier semester to copy');
  const t = now();
  await db.batch([
    db.prepare(`INSERT INTO budgets (term, name, allocated_cents, sort, created_by, created_at)
      SELECT ?, name, allocated_cents, sort, ?, ? FROM budgets WHERE term = ? AND archived = 0`).bind(term, ctx.user.id, t, last.term),
    auditStmt(ctx, { action: 'budget.copy', entity_type: 'budget', summary: `${firstName(ctx.user.name)} copied the ${last.term} budgets into ${term}` }),
  ]);
  return { ok: true, from: last.term };
}

// For /api/me: receipts waiting on this brother's approval (and reimbursements for the D).
export async function requestsMe(ctx) {
  const keys = myKeys(ctx);
  if (!keys.length) return { todo: 0 };
  const db = ctx.env.DB;
  const [w, p] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM receipts r WHERE r.status = 'pending' AND r.deleted_at IS NULL AND r.user_id != ?
      AND EXISTS (SELECT 1 FROM json_each(r.needs) n WHERE n.value IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM receipt_approvals a WHERE a.receipt_id = r.id AND a.role_key = n.value))`).bind(ctx.user.id, JSON.stringify(keys)).first(),
    keys.includes('D') ? db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE status = 'approved' AND method = 'personal' AND deleted_at IS NULL").first() : { n: 0 },
  ]);
  return { todo: w.n + p.n };
}

// For the A's dashboard (phase 11).
export { budgetTotals, curTerm };

export const requestRoutes = [
  ['GET', '/api/requests', home],
  ['GET', '/api/requests/all', all],
  ['GET', '/api/requests/csv', csv],
  ['POST', '/api/receipts', create],
  ['GET', '/api/receipts/:id/photo', photo],
  ['PUT', '/api/receipts/:id/photo', addPhoto],
  ['POST', '/api/receipts/:id/decide', decide],
  ['DELETE', '/api/receipts/:id', remove],
  ['POST', '/api/receipts/:id/paid', paid],
  ['POST', '/api/budgets', addBudget],
  ['POST', '/api/budgets/copy', copyBudgets],
  ['PUT', '/api/budgets/:id', editBudget],
  ['DELETE', '/api/budgets/:id', archiveBudget],
];

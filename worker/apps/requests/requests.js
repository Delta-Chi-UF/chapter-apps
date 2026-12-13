// Money app: Budgets and Refunds (Dec 2026, Erik; replaced Reimbursements; migrations 0029 and 0036; was the Requests app).
// Every brother logs a purchase: what it was for, cost, the budget (required), the day, and how he paid: the chapter
// card or his own money. His own money needs a receipt photo (the D pays him back from it); a card purchase may add one.
// Approval: the brother holding D, or an approver the D names (budget_approvers). One decision settles it. Nobody
// decides his own, and nothing is ever approved without a person tapping Approve.
// Everyone sees each budget's progress and a public list of approved purchases: date, amount, budget and what it was
// for, never who bought it. A, B and D add and change budgets and see every request with names, plus the CSV.
// The D also gets the discrepancy queue (bank.js).
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds, termOf } from '../../fines.js';
import { todayKey, addDays } from '../../../shared/time.js';
import { bankMe } from './bank.js';

// New purchases: card or personal. 'other' is kept only so older rows still have a label.
const METHODS = { card: 'Chapter card', personal: 'My own money (pay me back)' };
const METHOD_LABELS = { ...METHODS, other: 'Other' };
export const PAID_HOW = ['Zelle', 'Check', 'Venmo', 'Cash', 'Other'];
const LINK = '/?tab=requests'; // Money › Refunds (the tab kept this id)
const money = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
const isD = (ctx) => holds(ctx, 'D');
const manages = (ctx) => holds(ctx, 'A', 'B', 'D');
const needManage = (ctx) => { if (!manages(ctx)) throw new HttpError(403, 'Only A, B and D change budgets'); };
const needD = (ctx) => { if (!isD(ctx)) throw new HttpError(403, 'Only the D does this'); };
const isTerm = (t) => /^\d{4}[SF]$/.test(t);
const curTerm = () => termOf(now());

function push(ctx, userIds, title, body) {
  const ids = [...new Set(userIds)].filter((id) => id !== ctx.user.id);
  if (!ids.length) return;
  ctx.waitUntil(sendSystemNotification(ctx.env, { title, body, link: LINK, userIds: ids, label: 'Money' }).catch((e) => console.error('budgets push', e)));
}

// Who approves: whoever holds D, plus the D's named approvers (active accounts only).
export async function approverIds(db) {
  const [d, { results }] = await Promise.all([
    holderIds(db, 'D'),
    db.prepare("SELECT a.user_id FROM budget_approvers a JOIN users u ON u.id = a.user_id WHERE u.status = 'active'").all(),
  ]);
  return [...new Set([...d, ...results.map((r) => r.user_id)])];
}
async function approves(ctx) {
  if (isD(ctx)) return true;
  return !!(await ctx.env.DB.prepare("SELECT 1 AS x FROM budget_approvers a JOIN users u ON u.id = a.user_id WHERE a.user_id = ? AND u.status = 'active'").bind(ctx.user.id).first());
}

const COLS = `r.id, r.user_id, r.budget_id, r.term, r.item, r.cost_cents, r.method, r.purchased_on, r.note, r.status, r.has_photo,
  r.created_at, r.decided_at, r.paid_at, r.paid_note, r.paid_how, u.name AS user_name, b.name AS budget_name, p.name AS paid_by_name`;
const FROM = 'FROM receipts r JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id LEFT JOIN users p ON p.id = r.paid_by';

async function withApprovals(db, rows) {
  if (!rows.length) return [];
  const { results } = await db.prepare(`SELECT a.receipt_id, a.role_key, a.decision, a.note, a.at, u.name FROM receipt_approvals a JOIN users u ON u.id = a.user_id
    WHERE a.receipt_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map((r) => r.id))).all();
  return rows.map((r) => ({
    id: r.id, user_id: r.user_id, user_name: r.user_name, budget_id: r.budget_id, budget_name: r.budget_name, term: r.term,
    item: r.item, cost_cents: r.cost_cents, method: r.method, purchased_on: r.purchased_on, note: r.note,
    status: r.status, has_photo: !!r.has_photo, created_at: r.created_at, decided_at: r.decided_at, paid_at: r.paid_at, paid_note: r.paid_note,
    paid_how: r.paid_how, paid_by: r.paid_by_name ? firstName(r.paid_by_name) : null,
    approvals: results.filter((a) => a.receipt_id === r.id).map((a) => ({ key: a.role_key, decision: a.decision, note: a.note, at: a.at, by: a.name })),
  }));
}

// Budgets of a semester with live totals: spent = approved and paid purchases; pending = waiting.
async function budgetTotals(db, term) {
  const { results } = await db.prepare(`SELECT b.id, b.name, b.allocated_cents, b.sort,
      COALESCE(SUM(CASE WHEN r.status IN ('approved', 'paid') THEN r.cost_cents END), 0) AS spent_cents,
      COALESCE(SUM(CASE WHEN r.status = 'pending' THEN r.cost_cents END), 0) AS pending_cents
    FROM budgets b LEFT JOIN receipts r ON r.budget_id = b.id AND r.deleted_at IS NULL
    WHERE b.term = ? AND b.archived = 0 GROUP BY b.id ORDER BY b.sort, b.name COLLATE NOCASE`).bind(term).all();
  return results.map((b) => ({ ...b, remaining_cents: b.allocated_cents - b.spent_cents, pct: b.allocated_cents ? Math.round((b.spent_cents / b.allocated_cents) * 100) : null }));
}
// What every brother sees: no waiting amounts.
const publicTotals = (list) => list.map(({ pending_cents, ...b }) => b);

// The public list: approved purchases only, and only these four things. Never who bought it, the note or the photo.
async function publicList(db, term, limit) {
  const { results } = await db.prepare(`SELECT r.id, r.purchased_on, r.cost_cents, r.item, b.name AS budget_name
    FROM receipts r LEFT JOIN budgets b ON b.id = r.budget_id
    WHERE r.term = ? AND r.status IN ('approved', 'paid') AND r.deleted_at IS NULL
    ORDER BY r.purchased_on DESC, r.id DESC LIMIT ?`).bind(term, limit).all();
  return results.map((r) => ({ id: r.id, date: r.purchased_on, amount_cents: r.cost_cents, budget: r.budget_name || 'No budget', item: r.item }));
}

async function find(db, id) {
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!r) throw new HttpError(404, 'That purchase is gone');
  return r;
}

// One call for the Budgets tab.
async function home(ctx) {
  const db = ctx.env.DB;
  const term = curTerm(), mgr = manages(ctx), d = isD(ctx), canApprove = await approves(ctx);
  const q = (sql, ...a) => db.prepare(sql).bind(...a).all().then((r) => r.results);
  const [mine, waiting, reimburse, names, totals, spending] = await Promise.all([
    q(`SELECT ${COLS} ${FROM} WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY r.created_at DESC LIMIT 50`, ctx.user.id),
    canApprove ? q(`SELECT ${COLS} ${FROM} WHERE r.status = 'pending' AND r.deleted_at IS NULL AND r.user_id != ? ORDER BY r.created_at`, ctx.user.id) : [],
    mgr ? q(`SELECT ${COLS} ${FROM} WHERE r.status = 'approved' AND r.method = 'personal' AND r.deleted_at IS NULL ORDER BY r.decided_at`) : [],
    q('SELECT id, name FROM budgets WHERE term = ? AND archived = 0 ORDER BY sort, name COLLATE NOCASE', term),
    budgetTotals(db, term),
    publicList(db, term, 15),
  ]);
  return {
    me: { approves: canApprove, manages: mgr, pays: d, d },
    term, methods: METHOD_LABELS, paid_how: PAID_HOW,
    mine: await withApprovals(db, mine), waiting: await withApprovals(db, waiting), reimburse: await withApprovals(db, reimburse),
    budget_names: names, budgets: mgr ? totals : publicTotals(totals), spending,
  };
}

// Everyone: a semester's budgets and its public purchase list.
async function publicPage(ctx) {
  const db = ctx.env.DB;
  const term = ctx.url.searchParams.get('term') || curTerm();
  if (!isTerm(term)) throw new HttpError(400, 'Pick a semester');
  const [totals, list, { results: terms }] = await Promise.all([
    budgetTotals(db, term), publicList(db, term, 2000),
    db.prepare('SELECT DISTINCT term FROM budgets UNION SELECT DISTINCT term FROM receipts ORDER BY term DESC').all(),
  ]);
  return { term, terms: [...new Set([curTerm(), ...terms.map((t) => t.term)])], budgets: publicTotals(totals), spending: list };
}

// A, B and D: every request of a semester with names, with budget totals.
async function all(ctx) {
  needManage(ctx);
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
  needManage(ctx);
  const term = ctx.url.searchParams.get('term') || curTerm();
  if (!isTerm(term)) throw new HttpError(400, 'Pick a semester');
  const { results } = await ctx.env.DB.prepare(`SELECT ${COLS} ${FROM} WHERE r.term = ? AND r.deleted_at IS NULL ORDER BY r.purchased_on, r.id`).bind(term).all();
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Date,Brother,Budget,Item,Cost,Paid with,Status,Paid back,Paid back how,Note',
    ...results.map((r) => [r.purchased_on, r.user_name, r.budget_name || '', r.item, (r.cost_cents / 100).toFixed(2), METHOD_LABELS[r.method] || r.method,
      r.status, r.paid_at ? r.paid_at.slice(0, 10) : '', r.paid_how || '', r.note || ''].map(q).join(','))];
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="purchases-${term}.csv"`, 'cache-control': 'no-store' },
  });
}

function readPhoto(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > 1400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) {
    throw new HttpError(400, 'The receipt photo must be a JPEG or PNG');
  }
  return v;
}

async function create(ctx) {
  const db = ctx.env.DB, b = ctx.body;
  const item = str(b.item, 'What it was for', { min: 2, max: 120 });
  const cost = int(b.cost_cents, 'Cost', { min: 1, max: 10000000 });
  const method = METHODS[b.method] ? b.method : null;
  if (!method) throw new HttpError(400, 'Pick how you paid: chapter card or your own money');
  const day = String(b.purchased_on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > addDays(todayKey(), 1) || day < addDays(todayKey(), -365)) throw new HttpError(400, 'Pick the day you bought it');
  const note = b.note ? str(b.note, 'Note', { max: 400 }) : null;
  const photo = readPhoto(b.photo);
  if (method === 'personal' && !photo) throw new HttpError(400, 'Paid with your own money? Add a photo of the receipt so the D can pay you back.');
  const term = curTerm();
  if (b.budget_id == null || b.budget_id === '') throw new HttpError(400, 'Pick the budget it comes out of');
  const budget = await db.prepare('SELECT id, name FROM budgets WHERE id = ? AND term = ? AND archived = 0').bind(int(b.budget_id, 'Budget'), term).first();
  if (!budget) throw new HttpError(400, 'That budget is gone. Pick another.');
  const key = `receipt:${ctx.user.id}`;
  if (await isLimited(db, key, 20, 3600)) throw new HttpError(429, 'That is a lot of purchases. Try again in an hour.');
  const t = now();
  const r = await db.prepare(`INSERT INTO receipts (user_id, budget_id, term, item, cost_cents, method, purchased_on, note, needs, has_photo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(ctx.user.id, budget.id, term, item, cost, method, day, note, '["approver"]', photo ? 1 : 0, t).first();
  await db.batch([
    ...(photo ? [db.prepare('INSERT INTO receipt_photos (receipt_id, photo) VALUES (?, ?)').bind(r.id, photo)] : []),
    auditStmt(ctx, { action: 'receipt.new', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} logged a purchase: ${item}, ${money(cost)} from ${budget.name} (${method === 'card' ? 'chapter card' : 'his own money'})${photo ? '' : ', no receipt'}` }),
  ]);
  await bump(db, key, 3600);
  push(ctx, await approverIds(db), 'Purchase to approve', `${firstName(ctx.user.name)}: ${item}, ${money(cost)} from ${budget.name}`);
  return { id: r.id };
}

async function photo(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Purchase'));
  if (r.user_id !== ctx.user.id && !manages(ctx) && !(await approves(ctx))) throw new HttpError(403, 'Not your receipt');
  const p = await db.prepare('SELECT photo FROM receipt_photos WHERE receipt_id = ?').bind(r.id).first();
  if (!p) throw new HttpError(404, 'No photo');
  const [, type, data] = /^data:([^;]+);base64,(.*)$/.exec(p.photo);
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'private, max-age=3600' } });
}

// The D or one of his approvers approves or denies it. The first decision wins. Nobody decides his own.
// This is the only place a purchase becomes approved.
async function decide(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Purchase'));
  if (!(await approves(ctx))) throw new HttpError(403, 'Only the D and the approvers he names approve purchases');
  if (r.user_id === ctx.user.id) throw new HttpError(403, "You can't approve your own purchase");
  if (r.status !== 'pending') throw new HttpError(409, 'Someone already decided this purchase');
  const approve = ctx.body.approve === true;
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 200 }) : null;
  if (!approve && !note) throw new HttpError(400, 'Say why you are denying it');
  const t = now(), status = approve ? 'approved' : 'denied', key = isD(ctx) ? 'D' : 'AP';
  const claim = await db.prepare("UPDATE receipts SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending' AND deleted_at IS NULL").bind(status, t, r.id).run();
  if (!claim.meta.changes) throw new HttpError(409, 'Someone already decided this purchase');
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO receipt_approvals (receipt_id, role_key, user_id, decision, note, at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(r.id, key, ctx.user.id, approve ? 'approve' : 'deny', note, t),
    auditStmt(ctx, { action: approve ? 'receipt.approve' : 'receipt.deny', entity_type: 'receipt', entity_id: r.id,
      summary: `${firstName(ctx.user.name)} ${approve ? 'approved' : 'denied'} the purchase "${r.item}" (${money(r.cost_cents)})${note ? `: ${note}` : ''}` }),
  ]);
  if (!approve) push(ctx, [r.user_id], 'Purchase denied', `${r.item} (${money(r.cost_cents)}): ${note}`);
  else {
    push(ctx, [r.user_id], 'Purchase approved', `${r.item} (${money(r.cost_cents)})${r.method === 'personal' ? '. The D will pay you back.' : ''}`);
    if (r.method === 'personal') push(ctx, await holderIds(db, 'D'), 'Reimbursement to pay', `${r.item}, ${money(r.cost_cents)}`);
  }
  return { ok: true, status };
}

// The sender adds (or replaces) the receipt photo while it still waits.
async function addPhoto(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Purchase'));
  if (r.user_id !== ctx.user.id) throw new HttpError(403, 'You can only add a photo to your own purchase');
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

// The sender takes back a purchase nobody has decided on.
async function remove(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Purchase'));
  if (r.user_id !== ctx.user.id) throw new HttpError(403, 'You can only take back your own purchase');
  if (r.status !== 'pending') throw new HttpError(409, 'It was already decided');
  await db.batch([
    db.prepare("UPDATE receipts SET deleted_at = ? WHERE id = ? AND status = 'pending'").bind(now(), r.id),
    db.prepare('DELETE FROM receipt_photos WHERE receipt_id = ?').bind(r.id),
    db.prepare("UPDATE bank_txns SET receipt_id = NULL, matched_how = NULL, status = 'open' WHERE receipt_id = ? AND matched_how = 'auto'").bind(r.id),
    auditStmt(ctx, { action: 'receipt.remove', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} took back his purchase "${r.item}"` }),
  ]);
  return { ok: true };
}

// The D pays a brother back (outside the app) and marks how.
async function paid(ctx) {
  needD(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Purchase'));
  if (r.method !== 'personal' || r.status !== 'approved') throw new HttpError(409, 'Only approved reimbursements can be marked paid');
  const how = PAID_HOW.includes(ctx.body.how) ? ctx.body.how : null;
  if (!how) throw new HttpError(400, 'Pick how you paid him back');
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 120 }) : null;
  await db.batch([
    db.prepare("UPDATE receipts SET status = 'paid', paid_at = ?, paid_by = ?, paid_how = ?, paid_note = ? WHERE id = ? AND status = 'approved'").bind(now(), ctx.user.id, how, note, r.id),
    auditStmt(ctx, { action: 'receipt.paid', entity_type: 'receipt', entity_id: r.id, summary: `${firstName(ctx.user.name)} paid back "${r.item}" (${money(r.cost_cents)}) by ${how}` }),
  ]);
  push(ctx, [r.user_id], 'Paid back', `${r.item}: ${money(r.cost_cents)} by ${how}${note ? ` · ${note}` : ''}`);
  return { ok: true };
}

// ---------- approvers (the D names them) ----------

async function listApprovers(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const [d, { results }] = await Promise.all([
    db.prepare(`SELECT DISTINCT u.id, u.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
      WHERE r.key = 'D' AND u.status = 'active'`).all(),
    db.prepare(`SELECT u.id, u.name, a.added_at FROM budget_approvers a JOIN users u ON u.id = a.user_id WHERE u.status = 'active' ORDER BY u.name COLLATE NOCASE`).all(),
  ]);
  return { d: d.results, approvers: results };
}

async function setApprovers(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const ids = Array.isArray(ctx.body.user_ids) ? [...new Set(ctx.body.user_ids.map((x) => int(x, 'Brother')))] : null;
  if (!ids) throw new HttpError(400, 'Pick the approvers');
  if (ids.length > 20) throw new HttpError(400, 'Pick 20 or fewer');
  const { results: found } = await db.prepare("SELECT id, name FROM users WHERE status = 'active' AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  if (found.length !== ids.length) throw new HttpError(400, 'One of those accounts is gone');
  const { results: before } = await db.prepare('SELECT * FROM budget_approvers').all();
  const keep = new Set(ids), had = new Set(before.map((r) => r.user_id));
  const added = found.filter((u) => !had.has(u.id)), removed = before.filter((r) => !keep.has(r.user_id));
  if (!added.length && !removed.length) return { ok: true };
  const t = now();
  await db.batch([
    ...removed.map((r) => db.prepare('DELETE FROM budget_approvers WHERE user_id = ?').bind(r.user_id)),
    ...added.map((u) => db.prepare('INSERT INTO budget_approvers (user_id, added_by, added_at) VALUES (?, ?, ?)').bind(u.id, ctx.user.id, t)),
    auditStmt(ctx, { action: 'budget.approvers', entity_type: 'budget', summary: `${firstName(ctx.user.name)} changed who approves purchases: ${found.map((u) => u.name).join(', ') || 'only the D'}` }),
  ]);
  push(ctx, added.map((u) => u.id), 'You approve purchases now', 'The D added you as a purchase approver. Money › Refunds shows what waits on you.');
  return { ok: true };
}

// ---------- budgets (A, B and D change them; everyone sees them) ----------

function budgetFields(b) {
  return {
    name: str(b.name, 'Budget name', { min: 2, max: 60 }),
    allocated_cents: int(b.allocated_cents, 'Amount', { min: 0, max: 100000000 }),
  };
}

async function addBudget(ctx) {
  needManage(ctx);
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
  needManage(ctx);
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

async function archiveBudget(ctx) {
  needManage(ctx);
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

async function copyBudgets(ctx) {
  needManage(ctx);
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

// For /api/me: purchases waiting on his approval, reimbursements to pay (D) and open discrepancies (D, from bank.js).
export async function requestsMe(ctx) {
  const db = ctx.env.DB;
  const canApprove = await approves(ctx);
  if (!canApprove && !isD(ctx)) return { todo: 0, bank: 0 };
  const [w, p, bank] = await Promise.all([
    canApprove ? db.prepare("SELECT COUNT(*) AS n FROM receipts r WHERE r.status = 'pending' AND r.deleted_at IS NULL AND r.user_id != ?").bind(ctx.user.id).first() : { n: 0 },
    isD(ctx) ? db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE status = 'approved' AND method = 'personal' AND deleted_at IS NULL").first() : { n: 0 },
    bankMe(ctx),
  ]);
  // todo = the Refunds tab (waiting on him + to pay back); bank = the D's unmatched bank rows (Budgets tab, Activity).
  return { todo: w.n + p.n, bank };
}

// For the A's dashboard.
export { budgetTotals, curTerm };

export const requestRoutes = [
  ['GET', '/api/requests', home],
  ['GET', '/api/requests/public', publicPage],
  ['GET', '/api/requests/all', all],
  ['GET', '/api/requests/csv', csv],
  ['POST', '/api/receipts', create],
  ['GET', '/api/receipts/:id/photo', photo],
  ['PUT', '/api/receipts/:id/photo', addPhoto],
  ['POST', '/api/receipts/:id/decide', decide],
  ['DELETE', '/api/receipts/:id', remove],
  ['POST', '/api/receipts/:id/paid', paid],
  ['GET', '/api/budgets/approvers', listApprovers],
  ['PUT', '/api/budgets/approvers', setApprovers],
  ['POST', '/api/budgets', addBudget],
  ['POST', '/api/budgets/copy', copyBudgets],
  ['PUT', '/api/budgets/:id', editBudget],
  ['DELETE', '/api/budgets/:id', archiveBudget],
];

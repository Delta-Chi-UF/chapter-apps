// Money › Activity (and its Bank check page) (Dec 2026, Erik; migration 0036; was Requests › Budgets › Discrepancies). Only the brother holding D sees any of it.
// The chapter's Wells Fargo checking transactions come from MyGreek's Transactions register. MyGreek has no API the
// Worker can call, so a scheduled Claude task reads them with the MyGreek connector every two days and sends them to
// POST /api/bank/ingest with the D's bank feed key. The D can also upload a CSV by hand (POST /api/bank/import).
// reconcile() pairs each money-out row with a logged purchase (chapter card: same amount, bought within 5 days) or a
// reimbursement the D paid back (same amount, within 7 days of Paid back). What's left is the queue:
//   charge    money left the account and nobody logged a purchase for it
//   unapproved  a purchase matches it, but it's still waiting or was denied
//   missing   an approved card purchase or a payback that hasn't shown up on the bank after 7 days
// Bills that never go through a purchase (mortgage, lawn care) are covered by rules the D adds: matching rows are set aside.
import { HttpError, now, str, int, auditStmt, firstName, getSetting, randomToken, sha256Hex, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds, termOf } from '../../fines.js';
import { csvRows } from '../../schedules.js';
import { parseMoney, parseDate, claimSetting } from '../../money.js';
import { todayKey, addDays, nyParts } from '../../../shared/time.js';

const LINK = '/?tab=money'; // Money › Budgets (Activity lives there)
const money = (c) => `$${(Math.abs(c) / 100).toFixed(2).replace(/\.00$/, '')}`;
const needD = (ctx) => { if (!holds(ctx, 'D')) throw new HttpError(403, 'Only the D sees the discrepancy queue'); };
const CARD_DAYS = 5, PAYBACK_DAYS = 7, LATE_DAYS = 7, STALE_DAYS = 4;
const dayDiff = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000;
const setSetting = (db, key, value) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value);

// ---------- matching ----------

// Pair open money-out rows with purchases and paybacks, then set aside rows a rule covers. Safe to run any time.
export async function reconcile(db) {
  const from = await getSetting(db, 'bank_check_from', '2027-01-01');
  const lookback = addDays(todayKey(), -150);
  const since = from < lookback ? from : lookback;
  const [{ results: txns }, { results: recs }, { results: rules }] = await Promise.all([
    db.prepare("SELECT id, posted_on, amount_cents, description FROM bank_txns WHERE status = 'open' AND amount_cents < 0 AND posted_on >= ? ORDER BY posted_on, id").bind(since).all(),
    db.prepare(`SELECT r.id, r.method, r.cost_cents, r.purchased_on, substr(r.paid_at, 1, 10) AS paid_on FROM receipts r
      WHERE r.deleted_at IS NULL AND r.bank_ok_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM bank_txns t WHERE t.receipt_id = r.id)
        AND ((r.method = 'card' AND r.status IN ('pending', 'approved', 'paid', 'denied')) OR (r.method = 'personal' AND r.status = 'paid'))
        AND r.purchased_on >= ?`).bind(addDays(since, -30)).all(),
    db.prepare('SELECT match FROM bank_rules').all(),
  ]);
  const used = new Set(), stmts = [];
  for (const t of txns) {
    const amt = -t.amount_cents;
    let best = null, bestGap = Infinity;
    for (const r of recs) {
      if (used.has(r.id) || r.cost_cents !== amt) continue;
      const day = r.method === 'card' ? r.purchased_on : r.paid_on;
      if (!day) continue;
      const gap = dayDiff(day, t.posted_on), limit = r.method === 'card' ? CARD_DAYS : PAYBACK_DAYS;
      // The bank posts on or after the purchase, so a card row may sit up to 1 day before it (time zones), no more.
      if (gap > limit || (r.method === 'card' && t.posted_on < addDays(day, -1))) continue;
      if (gap < bestGap) { best = r; bestGap = gap; }
    }
    if (best) {
      used.add(best.id);
      stmts.push(db.prepare("UPDATE bank_txns SET receipt_id = ?, matched_how = 'auto', status = 'matched' WHERE id = ? AND status = 'open'").bind(best.id, t.id));
      continue;
    }
    const d = t.description.toLowerCase();
    if (rules.some((x) => x.match && d.includes(x.match.toLowerCase()))) {
      stmts.push(db.prepare("UPDATE bank_txns SET status = 'ignored' WHERE id = ? AND status = 'open'").bind(t.id));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return stmts.length;
}

// The queue, newest first. Also used for the D's badge (count only).
async function queue(db) {
  const from = await getSetting(db, 'bank_check_from', '2027-01-01');
  const last = await getSetting(db, 'bank_last_import', '');
  const late = addDays(todayKey(), -LATE_DAYS);
  const [{ results: charges }, { results: unapproved }, missing] = await Promise.all([
    db.prepare(`SELECT id, posted_on, amount_cents, description, account FROM bank_txns
      WHERE status = 'open' AND amount_cents < 0 AND posted_on >= ? ORDER BY posted_on DESC, id DESC LIMIT 300`).bind(from).all(),
    db.prepare(`SELECT t.id, t.posted_on, t.amount_cents, t.description, r.id AS receipt_id, r.item, r.status AS receipt_status, u.name AS user_name, b.name AS budget_name
      FROM bank_txns t JOIN receipts r ON r.id = t.receipt_id JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id
      WHERE t.status = 'matched' AND r.status IN ('pending', 'denied') AND t.posted_on >= ? ORDER BY t.posted_on DESC`).bind(from).all(),
    // Only once the bank feed has run, or every purchase would look missing.
    last ? db.prepare(`SELECT r.id, r.item, r.cost_cents, r.method, r.status, r.purchased_on, substr(r.paid_at, 1, 10) AS paid_on, r.paid_how, u.name AS user_name, b.name AS budget_name
      FROM receipts r JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id
      WHERE r.deleted_at IS NULL AND r.bank_ok_at IS NULL AND NOT EXISTS (SELECT 1 FROM bank_txns t WHERE t.receipt_id = r.id)
        AND ((r.method = 'card' AND r.status IN ('approved', 'paid') AND r.purchased_on >= ? AND r.purchased_on <= ?)
          OR (r.method = 'personal' AND r.status = 'paid' AND substr(r.paid_at, 1, 10) >= ? AND substr(r.paid_at, 1, 10) <= ?))
      ORDER BY r.purchased_on DESC`).bind(from, late, from, late).all().then((x) => x.results) : [],
  ]);
  return { charges, unapproved, missing, count: charges.length + unapproved.length + missing.length };
}

export async function bankMe(ctx) {
  if (!holds(ctx, 'D')) return 0;
  return (await queue(ctx.env.DB)).count;
}

// ---------- Money › Activity (A, B and D) ----------

// Bank text like "PURCHASE AUTHORIZED ON 01/12 PUBLIX #1432 GAINESVILLE FL S386012345678901 CARD 1234" → "Publix".
// Best effort for the list; the raw text is always shown on the row's sheet.
export function merchant(desc) {
  let s = String(desc || '')
    .replace(/^(recurring payment|purchase|pos purchase|pos|debit card purchase|checkcard|card purchase)( authorized| return)?( on)?\s*(\d{1,2}\/\d{1,2}(\/\d{2,4})?)?\s*/i, '')
    .replace(/\s+ref\b.*$/i, '').replace(/\bcard\s*\d{4}\b.*$/i, '').replace(/\b[SP]\d{9,}\b.*$/, '').replace(/#\s*\d+/g, '').replace(/\b\d{4,}\b/g, '')
    .replace(/\s+/g, ' ').trim();
  const words = s.split(' ');
  // Drop a trailing "CITY ST" when there's a name before it.
  if (words.length > 2 && /^[A-Z]{2}$/.test(words.at(-1))) s = words.slice(0, -2).join(' ');
  s = s.replace(/[*]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return String(desc || '').slice(0, 40);
  return s.toLowerCase().replace(/(^|[\s/&-])([a-z])/g, (m) => m.toUpperCase()).slice(0, 40);
}

// Every Wells Fargo row of a semester, money in and out, with the purchase or payback it matched. A, B and D only:
// brothers' Activity is the public purchase list (/api/requests/public), which never shows names or the bank's text.
// Spring = January through July, fall = August through December (termOf in fines.js).
async function activity(ctx) {
  if (!holds(ctx, 'A', 'B', 'D')) throw new HttpError(403, 'Only A, B and D see the bank feed');
  const db = ctx.env.DB;
  const term = ctx.url.searchParams.get('term') || termOf(now());
  if (!/^\d{4}[SF]$/.test(term)) throw new HttpError(400, 'Pick a semester');
  const y = term.slice(0, 4), spring = term.endsWith('S');
  const d = holds(ctx, 'D');
  if (d) await reconcile(db);
  const [{ results }, last, from] = await Promise.all([
    db.prepare(`SELECT t.id, t.posted_on, t.amount_cents, t.description, t.status, t.note, t.receipt_id,
        r.item, r.status AS receipt_status, r.method, u.name AS user_name, b.name AS budget_name
      FROM bank_txns t LEFT JOIN receipts r ON r.id = t.receipt_id LEFT JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id
      WHERE t.posted_on BETWEEN ? AND ? ORDER BY t.posted_on DESC, t.id DESC LIMIT 1500`).bind(spring ? `${y}-01-01` : `${y}-08-01`, spring ? `${y}-07-31` : `${y}-12-31`).all(),
    getSetting(db, 'bank_last_import', ''),
    getSetting(db, 'bank_check_from', '2027-01-01'),
  ]);
  const [at, source] = last ? last.split('|') : [null, null];
  return {
    term, d, last_import: at, last_source: source || null,
    rows: results.map((t) => ({
      id: t.id, date: t.posted_on, amount_cents: t.amount_cents, description: t.description, merchant: merchant(t.description),
      status: t.status, note: t.note, receipt_id: t.receipt_id, item: t.item, receipt_status: t.receipt_status, method: t.method,
      user_name: t.user_name, budget: t.budget_name,
      // The D's to-do: money out nobody logged, since the bank check started.
      needs: d && t.status === 'open' && t.amount_cents < 0 && t.posted_on >= from,
    })),
  };
}

// ---------- taking rows in ----------

function cleanRow(x, i) {
  if (!x || typeof x !== 'object') throw new HttpError(400, `Row ${i + 1} is not a transaction`);
  const id = String(x.id ?? '').trim();
  if (!/^[\w:.-]{1,80}$/.test(id)) throw new HttpError(400, `Row ${i + 1} needs an id`);
  const date = String(x.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, `Row ${i + 1} needs a date like 2027-01-20`);
  const amount = Number(x.amount_cents);
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000000) throw new HttpError(400, `Row ${i + 1} needs amount_cents (negative = money out)`);
  return { ext_id: id, posted_on: date, amount_cents: amount, description: String(x.description || '').slice(0, 300).trim() || '(no description)', account: x.account ? String(x.account).slice(0, 80) : null };
}

async function store(db, rows) {
  const t = now();
  let added = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const res = await db.batch(rows.slice(i, i + 50).map((r) => db.prepare(`INSERT OR IGNORE INTO bank_txns (ext_id, posted_on, amount_cents, description, account, imported_at)
      VALUES (?, ?, ?, ?, ?, ?)`).bind(r.ext_id, r.posted_on, r.amount_cents, r.description, r.account, t)));
    added += res.reduce((s, x) => s + (x.meta.changes || 0), 0);
  }
  return added;
}

// After new rows: match, remember when, and tell the D if the queue grew.
async function afterImport(env, db, source, before) {
  await reconcile(db);
  await setSetting(db, 'bank_last_import', `${now()}|${source}`).run();
  const after = (await queue(db)).count;
  if (after > before) {
    const ids = await holderIds(db, 'D');
    if (ids.length) await sendSystemNotification(env, { title: 'Bank check: something to look at', body: `${after - before} new ${after - before === 1 ? 'charge needs' : 'charges need'} a look in Money › Activity.`, link: LINK, userIds: ids, label: 'Money' }).catch((e) => console.error('bank push', e));
  }
  return after;
}

// The scheduled check. Public route; the key is the D's bank feed key (only its hash is stored).
async function ingest(ctx) {
  const db = ctx.env.DB;
  const limitKey = `bankfeed:${ctx.ip}`;
  if (await isLimited(db, limitKey, 20, 3600)) throw new HttpError(429, 'Too many tries. Wait an hour.');
  const auth = ctx.req.headers.get('authorization') || '';
  const token = /^Bearer ([\w-]{20,200})$/.exec(auth);
  const hash = await getSetting(db, 'bank_feed_hash', '');
  if (!token || !hash || (await sha256Hex(token[1])) !== hash) {
    await bump(db, limitKey, 3600);
    throw new HttpError(401, 'Bad bank feed key');
  }
  const list = ctx.body.rows;
  if (!Array.isArray(list) || list.length > 2000) throw new HttpError(400, 'Send rows: a list of up to 2000 transactions');
  const rows = list.map((x, i) => {
    const r = cleanRow(x, i);
    return { ...r, ext_id: `mygreek:${r.ext_id}` };
  });
  const before = (await queue(db)).count;
  const added = await store(db, rows);
  const open = await afterImport(ctx.env, db, 'MyGreek', before);
  return { ok: true, received: rows.length, added, open };
}

// The D uploads a CSV of bank transactions by hand (MyGreek Transactions export or the Wells Fargo download).
const pick = (h, re, not) => { const i = h.findIndex((x) => re.test(x) && !(not && not.test(x))); return i < 0 ? null : i; };
async function importCsv(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const rows = csvRows(str(ctx.body.csv, 'File', { min: 3, max: 2000000 }));
  if (rows.length < 2) throw new HttpError(400, 'The file needs a header row and at least one line');
  const h = rows.shift().map((x) => x.toLowerCase());
  const col = { date: pick(h, /date|posted/), desc: pick(h, /desc|merchant|memo|payee|name|details/), amount: pick(h, /amount/), debit: pick(h, /debit|withdraw|out/), credit: pick(h, /credit|deposit|\bin\b/), id: pick(h, /^id$|transaction id|reference/) };
  if (col.date === null || (col.amount === null && col.debit === null)) throw new HttpError(400, 'Couldn\'t find the Date and Amount columns. Export with headers.');
  const out = [];
  for (const r of rows) {
    const date = parseDate(r[col.date]);
    let amount = col.amount !== null ? parseMoney(r[col.amount]) : null;
    if (amount === null && col.debit !== null) {
      const d = parseMoney(r[col.debit]), c = col.credit !== null ? parseMoney(r[col.credit]) : null;
      amount = d ? -Math.abs(d) : c ? Math.abs(c) : null;
    }
    if (!date || !amount) continue;
    const desc = col.desc !== null ? r[col.desc] : '';
    const id = col.id !== null && r[col.id] ? `mygreek:${r[col.id]}` : `csv:${(await sha256Hex(`${date}|${amount}|${desc}`)).slice(0, 24)}`;
    out.push({ ext_id: id, posted_on: date, amount_cents: amount, description: (desc || '(no description)').slice(0, 300), account: null });
  }
  if (!out.length) throw new HttpError(400, 'No transactions found in that file');
  const before = (await queue(db)).count;
  const added = await store(db, out);
  const open = await afterImport(ctx.env, db, 'CSV upload', before);
  await auditStmt(ctx, { action: 'bank.import', entity_type: 'bank', summary: `${firstName(ctx.user.name)} uploaded ${out.length} bank transactions (${added} new)` }).run();
  return { ok: true, received: out.length, added, open };
}

// ---------- the D's queue ----------

async function page(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  await reconcile(db);
  const [q, { results: rules }, from, last, hash, { results: recent }] = await Promise.all([
    queue(db),
    db.prepare('SELECT id, match, note FROM bank_rules ORDER BY match COLLATE NOCASE').all(),
    getSetting(db, 'bank_check_from', '2027-01-01'),
    getSetting(db, 'bank_last_import', ''),
    getSetting(db, 'bank_feed_hash', ''),
    db.prepare(`SELECT t.id, t.posted_on, t.amount_cents, t.description, t.status, t.matched_how, t.note, r.item
      FROM bank_txns t LEFT JOIN receipts r ON r.id = t.receipt_id
      WHERE t.status IN ('matched', 'ok') AND t.amount_cents < 0 ORDER BY COALESCE(t.resolved_at, t.imported_at) DESC, t.posted_on DESC LIMIT 25`).all(),
  ]);
  const [at, source] = last ? last.split('|') : [null, null];
  const stale = !at || Date.now() - Date.parse(at) > STALE_DAYS * 86400000;
  return { ...q, rules, check_from: from, last_import: at, last_source: source || null, stale, has_key: !!hash, recent };
}

// Purchases the D can link a bank row to by hand: same semester window, not already linked.
async function candidates(ctx) {
  needD(ctx);
  const db = ctx.env.DB, t = await db.prepare('SELECT * FROM bank_txns WHERE id = ?').bind(int(ctx.params.id, 'Transaction')).first();
  if (!t) throw new HttpError(404, 'That transaction is gone');
  const { results } = await db.prepare(`SELECT r.id, r.item, r.cost_cents, r.method, r.status, r.purchased_on, u.name AS user_name, b.name AS budget_name
    FROM receipts r JOIN users u ON u.id = r.user_id LEFT JOIN budgets b ON b.id = r.budget_id
    WHERE r.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM bank_txns x WHERE x.receipt_id = r.id)
      AND r.purchased_on BETWEEN ? AND ? ORDER BY ABS(r.cost_cents - ?), r.purchased_on DESC LIMIT 30`)
    .bind(addDays(t.posted_on, -45), addDays(t.posted_on, 5), -t.amount_cents).all();
  return { txn: t, purchases: results };
}

async function findTxn(db, id) {
  const t = await db.prepare('SELECT * FROM bank_txns WHERE id = ?').bind(id).first();
  if (!t) throw new HttpError(404, 'That transaction is gone');
  return t;
}

// The D says a bank row is fine (with a reason), links it to a purchase, or puts it back in the queue.
async function txnOk(ctx) {
  needD(ctx);
  const db = ctx.env.DB, t = await findTxn(db, int(ctx.params.id, 'Transaction'));
  const note = str(ctx.body.note, 'Reason', { min: 2, max: 200 });
  await db.batch([
    db.prepare("UPDATE bank_txns SET status = 'ok', note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").bind(note, ctx.user.id, now(), t.id),
    auditStmt(ctx, { action: 'bank.ok', entity_type: 'bank', entity_id: t.id, summary: `${firstName(ctx.user.name)} cleared the bank charge ${money(t.amount_cents)} "${t.description}": ${note}` }),
  ]);
  return { ok: true };
}

async function txnLink(ctx) {
  needD(ctx);
  const db = ctx.env.DB, t = await findTxn(db, int(ctx.params.id, 'Transaction'));
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ? AND deleted_at IS NULL').bind(int(ctx.body.receipt_id, 'Purchase')).first();
  if (!r) throw new HttpError(404, 'That purchase is gone');
  const taken = await db.prepare('SELECT id FROM bank_txns WHERE receipt_id = ? AND id != ?').bind(r.id, t.id).first();
  if (taken) throw new HttpError(409, 'That purchase is already matched to another bank row');
  await db.batch([
    db.prepare("UPDATE bank_txns SET receipt_id = ?, matched_how = 'hand', status = 'matched', resolved_by = ?, resolved_at = ? WHERE id = ?").bind(r.id, ctx.user.id, now(), t.id),
    auditStmt(ctx, { action: 'bank.link', entity_type: 'bank', entity_id: t.id, summary: `${firstName(ctx.user.name)} matched the bank charge ${money(t.amount_cents)} to "${r.item}" (${money(r.cost_cents)})` }),
  ]);
  return { ok: true };
}

async function txnReopen(ctx) {
  needD(ctx);
  const db = ctx.env.DB, t = await findTxn(db, int(ctx.params.id, 'Transaction'));
  await db.batch([
    db.prepare("UPDATE bank_txns SET status = 'open', receipt_id = NULL, matched_how = NULL, note = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = ?").bind(t.id),
    auditStmt(ctx, { action: 'bank.reopen', entity_type: 'bank', entity_id: t.id, summary: `${firstName(ctx.user.name)} put the bank charge ${money(t.amount_cents)} "${t.description}" back in the queue` }),
  ]);
  return { ok: true };
}

// A purchase or payback that never shows on the bank (paid with something else, a refund): the D clears it with a reason.
async function receiptOk(ctx) {
  needD(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'Purchase');
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!r) throw new HttpError(404, 'That purchase is gone');
  const note = str(ctx.body.note, 'Reason', { min: 2, max: 200 });
  await db.batch([
    db.prepare('UPDATE receipts SET bank_ok_at = ?, bank_ok_by = ?, bank_ok_note = ? WHERE id = ?').bind(now(), ctx.user.id, note, id),
    auditStmt(ctx, { action: 'bank.receipt_ok', entity_type: 'receipt', entity_id: id, summary: `${firstName(ctx.user.name)} cleared "${r.item}" (${money(r.cost_cents)}) with no bank match: ${note}` }),
  ]);
  return { ok: true };
}

async function addRule(ctx) {
  needD(ctx);
  const db = ctx.env.DB;
  const match = str(ctx.body.match, 'Text to match', { min: 3, max: 60 });
  const note = ctx.body.note ? str(ctx.body.note, 'Note', { max: 120 }) : null;
  const r = await db.prepare('INSERT INTO bank_rules (match, note, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING id').bind(match, note, ctx.user.id, now()).first();
  await auditStmt(ctx, { action: 'bank.rule', entity_type: 'bank', entity_id: r.id, summary: `${firstName(ctx.user.name)} set aside bank charges matching "${match}"${note ? ` (${note})` : ''}` }).run();
  await reconcile(db);
  return { id: r.id };
}

async function removeRule(ctx) {
  needD(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'Rule');
  const r = await db.prepare('SELECT * FROM bank_rules WHERE id = ?').bind(id).first();
  if (!r) return { ok: true };
  // Rows that rule set aside go back to the queue (or match a purchase).
  const { results: rest } = await db.prepare('SELECT match FROM bank_rules WHERE id != ?').bind(id).all();
  const { results: ignored } = await db.prepare("SELECT id, description FROM bank_txns WHERE status = 'ignored'").all();
  const back = ignored.filter((t) => t.description.toLowerCase().includes(r.match.toLowerCase()) && !rest.some((x) => t.description.toLowerCase().includes(x.match.toLowerCase())));
  await db.batch([
    db.prepare('DELETE FROM bank_rules WHERE id = ?').bind(id),
    ...(back.length ? [db.prepare("UPDATE bank_txns SET status = 'open' WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(back.map((t) => t.id)))] : []),
    auditStmt(ctx, { action: 'bank.rule_remove', entity_type: 'bank', entity_id: id, summary: `${firstName(ctx.user.name)} stopped setting aside bank charges matching "${r.match}"` }),
  ]);
  await reconcile(db);
  return { ok: true };
}

async function settings(ctx) {
  needD(ctx);
  const from = String(ctx.body.check_from || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from < '2024-01-01' || from > addDays(todayKey(), 365)) throw new HttpError(400, 'Pick a start day');
  await ctx.env.DB.batch([
    setSetting(ctx.env.DB, 'bank_check_from', from),
    auditStmt(ctx, { action: 'bank.settings', entity_type: 'bank', summary: `${firstName(ctx.user.name)} set the bank check to start ${from}` }),
  ]);
  return { ok: true };
}

// A new bank feed key, shown once. Making one turns the old one off.
async function newKey(ctx) {
  needD(ctx);
  const token = `dcbank_${randomToken(24)}`;
  await ctx.env.DB.batch([
    setSetting(ctx.env.DB, 'bank_feed_hash', await sha256Hex(token)),
    auditStmt(ctx, { action: 'bank.key', entity_type: 'bank', summary: `${firstName(ctx.user.name)} made a new bank feed key (the old one stopped working)` }),
  ]);
  return { key: token };
}

// Once a day at 10 AM: if the bank check hasn't sent anything in 4 days, tell the D.
export async function bankCron(env, at = new Date()) {
  if (nyParts(at).h !== 10) return;
  const db = env.DB;
  if (!(await getSetting(db, 'bank_feed_hash', ''))) return;
  const last = await getSetting(db, 'bank_last_import', '');
  const when = last ? Date.parse(last.split('|')[0]) : 0;
  if (Date.now() - when < STALE_DAYS * 86400000) return;
  if (!(await claimSetting(db, 'bank_stale_day', todayKey()))) return;
  const ids = await holderIds(db, 'D');
  if (ids.length) await sendSystemNotification(env, { title: 'The bank check stopped', body: `Nothing from MyGreek in ${STALE_DAYS}+ days. Open Money › Activity › Bank check.`, link: LINK, userIds: ids, label: 'Money' });
}

export const bankRoutes = [
  ['POST', '/api/bank/ingest', ingest, { public: true }],
  ['GET', '/api/bank', page],
  ['GET', '/api/bank/activity', activity],
  ['POST', '/api/bank/import', importCsv],
  ['POST', '/api/bank/key', newKey],
  ['PUT', '/api/bank/settings', settings],
  ['POST', '/api/bank/rules', addRule],
  ['DELETE', '/api/bank/rules/:id', removeRule],
  ['GET', '/api/bank/txns/:id/candidates', candidates],
  ['POST', '/api/bank/txns/:id/ok', txnOk],
  ['POST', '/api/bank/txns/:id/link', txnLink],
  ['POST', '/api/bank/txns/:id/reopen', txnReopen],
  ['POST', '/api/receipts/:id/bank-ok', receiptOk],
];

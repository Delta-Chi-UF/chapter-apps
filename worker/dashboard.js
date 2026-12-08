// A's dashboard (spring update phase 11): one read-only summary at the top of Admin for A and B.
// Everything is counted live from the other apps' tables; nothing is stored. Concern forms stay out (only the G sees them).
import { HttpError } from './lib.js';
import { holds } from './members.js';
import { computeFlags } from './money.js';
import { expectedIds } from './apps/calendar/attendance.js';
import { budgetTotals } from './apps/requests/requests.js';
import { termOf } from './fines.js';

const DAY = 86400000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

async function dashboard(ctx) {
  if (!holds(ctx, 'A', 'B')) throw new HttpError(403, 'Only A and B see the dashboard');
  const db = ctx.env.DB;
  const q = (sql, ...a) => db.prepare(sql).bind(...a).all().then((r) => r.results);
  const t = new Date().toISOString();

  const [members, posts, notes, events, repairs, receipts, tree, flags, budgets] = await Promise.all([
    q(`SELECT u.id, u.name, (SELECT MAX(last_seen_at) FROM sessions WHERE user_id = u.id) AS seen,
         (SELECT COUNT(*) FROM push_subscriptions WHERE user_id = u.id) AS phones
       FROM users u WHERE u.status = 'active' AND u.member = 'active' AND u.name IS NOT NULL AND u.name != '' ORDER BY u.name`),
    q(`SELECT p.id, p.title, p.created_at, p.ack,
         (SELECT json_group_array(user_id) FROM post_seen WHERE post_id = p.id) AS seen_ids,
         (SELECT COUNT(*) FROM post_seen WHERE post_id = p.id AND acked_at IS NOT NULL) AS acked
       FROM posts p WHERE p.board = 'important' AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 5`),
    q(`SELECT n.id, n.title, n.kind, COALESCE(n.sent_at, n.created_at) AS at,
         (SELECT COUNT(*) FROM notification_recipients r WHERE r.notification_id = n.id) AS sent,
         (SELECT COUNT(*) FROM notification_recipients r WHERE r.notification_id = n.id AND r.read_at IS NOT NULL) AS read
       FROM notifications n WHERE n.status = 'sent' AND n.kind = 'manual' AND COALESCE(n.sent_at, n.created_at) >= ?
       ORDER BY at DESC LIMIT 10`, ago(30)),
    q(`SELECT e.* FROM events e WHERE e.deleted_at IS NULL AND e.mandatory = 1 AND e.checkin = 1 AND e.end_at <= ? AND e.start_at >= ?
       ORDER BY e.start_at DESC LIMIT 6`, t, ago(30)),
    q(`SELECT status, COUNT(*) AS n FROM housing_repairs WHERE status IN ('pending', 'open') GROUP BY status`),
    q(`SELECT
         SUM(status = 'pending') AS pending,
         SUM(status = 'approved' AND method = 'personal') AS to_pay,
         SUM(CASE WHEN status = 'approved' AND method = 'personal' THEN cost_cents ELSE 0 END) AS to_pay_cents
       FROM receipts WHERE deleted_at IS NULL`),
    db.prepare("SELECT COUNT(*) AS n FROM tree_changes WHERE status = 'submitted'").first(),
    computeFlags(db),
    budgetTotals(db, termOf(t)),
  ]);

  const total = members.length;
  const names = new Map(members.map((m) => [m.id, m.name]));
  const week = ago(7), twoWeeks = ago(14);

  // App use: who opened the app this week, and who hasn't in 14 days.
  const use = {
    total,
    today: members.filter((m) => m.seen && m.seen >= ago(1)).length,
    week: members.filter((m) => m.seen && m.seen >= week).length,
    away: members.filter((m) => !m.seen || m.seen < twoWeeks).map((m) => ({ id: m.id, name: m.name, seen: m.seen })),
  };
  const noPush = members.filter((m) => !m.phones).map((m) => ({ id: m.id, name: m.name, seen: m.seen }));

  // Important posts: who hasn't seen each one (active members who existed when it went up count).
  const important = posts.map((p) => {
    const seen = new Set(JSON.parse(p.seen_ids || '[]'));
    const missing = members.filter((m) => !seen.has(m.id)).map((m) => m.name);
    return { id: p.id, title: p.title, created_at: p.created_at, ack: !!p.ack, acked: p.acked, seen: total - missing.length, total, missing };
  });

  const reads = notes.map((n) => ({ id: n.id, title: n.title, at: n.at, sent: n.sent, read: n.read }));
  const sentAll = reads.reduce((s, n) => s + n.sent, 0), readAll = reads.reduce((s, n) => s + n.read, 0);

  // Attendance at recent mandatory check-in events.
  const attendance = [];
  for (const e of events) {
    const ids = await expectedIds(db, e);
    const { results: att } = await db.prepare('SELECT user_id, status FROM attendance WHERE event_id = ?').bind(e.id).all();
    const at = new Map(att.map((a) => [a.user_id, a.status]));
    const exp = ids.length;
    const present = ids.filter((id) => at.get(id) === 'present').length;
    const late = ids.filter((id) => at.get(id) === 'late').length;
    attendance.push({ id: e.id, title: e.title, start_at: e.start_at, expected: exp, present, late,
      missing: ids.filter((id) => !at.has(id)).map((id) => names.get(id) || 'A brother') });
  }

  // Fines and dues.
  const flagList = Object.entries(flags).map(([id, f]) => ({ id: +id, name: names.get(+id) || null, ...f })).filter((f) => f.name);
  const money = {
    fines_cents: flagList.reduce((s, f) => s + Math.round((f.fines || 0) * 100), 0),
    owing: flagList.length,
    red: flagList.filter((f) => f.level === 'red').map((f) => ({ id: f.id, name: f.name, why: f.why })),
    yellow: flagList.filter((f) => f.level === 'yellow').length,
    balance_cents: flagList.reduce((s, f) => s + Math.max(0, f.balance_cents || 0), 0),
  };

  const rep = Object.fromEntries(repairs.map((r) => [r.status, r.n]));
  const r0 = receipts[0] || {};
  return {
    use, noPush, important, attendance, money,
    reads: { list: reads, rate: sentAll ? Math.round((readAll / sentAll) * 100) : null },
    budgets: budgets.map((b) => ({ id: b.id, name: b.name, allocated_cents: b.allocated_cents, spent_cents: b.spent_cents, pending_cents: b.pending_cents, pct: b.pct })),
    open: { repairs_pending: rep.pending || 0, repairs_open: rep.open || 0, receipts_pending: r0.pending || 0, to_pay: r0.to_pay || 0, to_pay_cents: r0.to_pay_cents || 0, tree: tree.n },
  };
}

export const dashboardRoutes = [['GET', '/api/admin/dashboard', dashboard]];

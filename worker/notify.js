import { HttpError, now, str, int, auditStmt, firstName } from './lib.js';
import { sendPush, lastPushError } from './webpush.js';
import { localToIso, parseLocal } from '../shared/time.js';

export async function adminUserIds(db) {
  const { results } = await db.prepare(
    `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
     WHERE u.status = 'active' AND r.is_admin = 1 AND r.enabled = 1`
  ).all();
  return results.map((r) => r.id);
}

async function resolveAudience(db, a) {
  let q;
  switch (a.type) {
    case 'everyone': q = db.prepare("SELECT id FROM users WHERE status = 'active' AND member = 'active'"); break;
    case 'exec': q = db.prepare("SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.status = 'active' AND r.is_exec = 1"); break;
    case 'group': q = db.prepare("SELECT u.id FROM users u JOIN group_members g ON g.user_id = u.id WHERE u.status = 'active' AND g.group_id = ?").bind(a.value); break;
    case 'role': q = db.prepare("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id WHERE u.status = 'active' AND ur.role_id = ?").bind(a.value); break;
    case 'committee': q = db.prepare(
      `SELECT DISTINCT u.id FROM users u JOIN resources_members m ON m.user_id = u.id JOIN resources_items i ON i.id = m.item_id
       WHERE u.status = 'active' AND i.id = ? AND i.kind = 'people' AND i.section LIKE '%committee%'`).bind(a.value); break;
    case 'people': {
      const ids = a.value.slice(0, 500);
      if (!ids.length) return [];
      q = db.prepare(`SELECT id FROM users WHERE status = 'active' AND id IN (${ids.map(() => '?').join(',')})`).bind(...ids);
      break;
    }
    default: throw new HttpError(400, 'Unknown audience');
  }
  return (await q.all()).results.map((r) => r.id);
}

async function audienceLabel(db, a) {
  if (a.type === 'everyone') return 'Everyone';
  if (a.type === 'exec') return 'Exec';
  if (a.type === 'group') return (await db.prepare('SELECT name FROM groups WHERE id = ?').bind(a.value).first() || { name: 'Group' }).name;
  if (a.type === 'role') return (await db.prepare('SELECT name FROM roles WHERE id = ?').bind(a.value).first() || { name: 'Role' }).name;
  if (a.type === 'committee') return (await db.prepare('SELECT title FROM resources_items WHERE id = ?').bind(a.value).first() || { title: 'Committee' }).title;
  return `${a.value.length} ${a.value.length === 1 ? 'person' : 'people'}`;
}

// Inactive and alumni brothers get no notifications at all (no push, nothing in the bell).
async function onlyActiveMembers(db, ids) {
  const keep = new Set();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT id FROM users WHERE member = 'active' AND id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
    results.forEach((r) => keep.add(r.id));
  }
  return ids.filter((id) => keep.has(id));
}

async function deliver(env, n, allIds) {
  const db = env.DB;
  const userIds = await onlyActiveMembers(db, allIds);
  for (let i = 0; i < userIds.length; i += 50) {
    const chunk = userIds.slice(i, i + 50);
    await db.prepare(`INSERT OR IGNORE INTO notification_recipients (notification_id, user_id) VALUES ${chunk.map(() => '(?, ?)').join(', ')}`)
      .bind(...chunk.flatMap((u) => [n.id, u])).run();
  }
  let pushed = 0;
  if (userIds.length) {
    const subs = [];
    for (let i = 0; i < userIds.length; i += 90) {
      const chunk = userIds.slice(i, i + 90);
      const { results } = await db.prepare(
        `SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id
         WHERE u.status = 'active' AND s.user_id IN (${chunk.map(() => '?').join(',')})`
      ).bind(...chunk).all();
      subs.push(...results);
    }
    const payload = { title: n.title, body: n.body, url: n.link || '/?inbox=1', tag: `n${n.id}` };
    const results = await Promise.all(subs.map((s) => sendPush(env, s, payload).then((r) => [s, r])));
    const gone = results.filter(([, r]) => r === 'gone').map(([s]) => s.id);
    pushed = results.filter(([, r]) => r === 'ok').length;
    if (gone.length) await db.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => '?').join(',')})`).bind(...gone).run();
  }
  await db.prepare("UPDATE notifications SET status = 'sent', sent_at = ?, recipient_count = ?, push_count = ? WHERE id = ?")
    .bind(now(), userIds.length, pushed, n.id).run();
  return { recipients: userIds.length, pushed };
}

export async function sendSystemNotification(env, { title, body, link, userIds, label = 'A, B and C' }) {
  const n = await env.DB.prepare(
    "INSERT INTO notifications (title, body, link, audience, kind, status, created_at) VALUES (?, ?, ?, ?, 'system', 'scheduled', ?) RETURNING *"
  ).bind(title, body, link, JSON.stringify({ type: 'people', value: userIds, label }), now()).first();
  return deliver(env, n, userIds);
}

const LINK_RE = /^\/\?(event|poll|availability)=\d+$/;

async function compose(ctx) {
  const db = ctx.env.DB;
  const b = ctx.body;
  const title = str(b.title, 'Title', { min: 1, max: 80 });
  const body = str(b.body, 'Message', { max: 500 });
  const link = b.link ? String(b.link) : null;
  if (link && !LINK_RE.test(link)) throw new HttpError(400, 'Link must point to an event, poll or availability request');
  const a = b.audience || {};
  const audience = { type: a.type };
  if (a.type === 'group' || a.type === 'role' || a.type === 'committee') audience.value = int(a.value, 'Audience');
  if (a.type === 'people') audience.value = [...new Set((Array.isArray(a.value) ? a.value : []).map((v) => int(v, 'Person')))];
  audience.label = await audienceLabel(db, audience);
  let scheduled = null;
  if (b.scheduled_for) {
    if (!parseLocal(b.scheduled_for)) throw new HttpError(400, 'Schedule time is invalid');
    scheduled = localToIso(b.scheduled_for);
    if (scheduled <= now()) scheduled = null;
  }
  const userIds = await resolveAudience(db, audience);
  if (!userIds.length) throw new HttpError(400, 'Nobody is in that audience');
  const n = await db.prepare(
    "INSERT INTO notifications (title, body, link, audience, kind, status, scheduled_for, sent_by, created_at) VALUES (?, ?, ?, ?, 'manual', 'scheduled', ?, ?, ?) RETURNING *"
  ).bind(title, body, link, JSON.stringify(audience), scheduled, ctx.user.id, now()).first();
  await auditStmt(ctx, {
    action: scheduled ? 'notification.schedule' : 'notification.send', entity_type: 'notification', entity_id: n.id,
    summary: `${firstName(ctx.user.name)} ${scheduled ? 'scheduled' : 'sent'} "${title}" to ${audience.label}`,
  }).run();
  if (scheduled) return { scheduled: true, recipients: userIds.length };
  return deliver(ctx.env, n, userIds);
}

async function log(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT n.*, u.name AS sent_by_name FROM notifications n LEFT JOIN users u ON u.id = n.sent_by ORDER BY n.id DESC LIMIT 100`
  ).all();
  return results.map((n) => ({ ...n, audience: JSON.parse(n.audience) }));
}

// Removes a notification from the log and from everyone's inbox. A scheduled one is never sent.
// Pushes that already reached phones can't be pulled back.
async function remove(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const n = await db.prepare('SELECT * FROM notifications WHERE id = ?').bind(id).first();
  if (!n) throw new HttpError(404, 'Notification not found');
  await db.batch([
    db.prepare('DELETE FROM notification_recipients WHERE notification_id = ?').bind(id),
    db.prepare('DELETE FROM notifications WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'notification.delete', entity_type: 'notification', entity_id: id,
      summary: `${firstName(ctx.user.name)} deleted ${n.status === 'scheduled' ? 'the scheduled' : 'the'} notification "${n.title}"`,
    }),
  ]);
  return { ok: true };
}

async function inbox(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT n.id, n.title, n.body, n.link, n.sent_at, r.read_at, u.name AS sent_by_name
     FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id LEFT JOIN users u ON u.id = n.sent_by
     WHERE r.user_id = ? ORDER BY n.sent_at DESC LIMIT 100`
  ).bind(ctx.user.id).all();
  return results;
}

async function markRead(ctx) {
  const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids.map((i) => int(i, 'id')) : null;
  const db = ctx.env.DB;
  if (ids && ids.length) {
    await db.prepare(`UPDATE notification_recipients SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND notification_id IN (${ids.map(() => '?').join(',')})`)
      .bind(now(), ctx.user.id, ...ids).run();
  } else {
    await db.prepare('UPDATE notification_recipients SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now(), ctx.user.id).run();
  }
  return { ok: true };
}

async function subscribe(ctx) {
  const b = ctx.body;
  const endpoint = str(b.endpoint, 'endpoint', { max: 1000, min: 10 });
  if (!/^https:\/\//.test(endpoint)) throw new HttpError(400, 'Invalid endpoint');
  const p256dh = str(b.keys && b.keys.p256dh, 'p256dh', { max: 200, min: 20 });
  const auth = str(b.keys && b.keys.auth, 'auth', { max: 100, min: 8 });
  await ctx.env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
  ).bind(ctx.user.id, endpoint, p256dh, auth, now()).run();
  return { ok: true };
}

async function unsubscribe(ctx) {
  await ctx.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(String(ctx.body.endpoint || ''), ctx.user.id).run();
  return { ok: true };
}

async function testPush(ctx) {
  const { results } = await ctx.env.DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').bind(ctx.user.id).all();
  if (!results.length) throw new HttpError(400, 'This device is not set up for notifications yet');
  const outcomes = await Promise.all(results.map((s) => sendPush(ctx.env, s, {
    title: 'Test notification', body: 'Notifications are working on this device.', url: '/?tab=profile', tag: 'test',
  }).then((r) => [s, r])));
  const gone = outcomes.filter(([, r]) => r === 'gone').map(([s]) => s.id);
  if (gone.length) await ctx.env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => '?').join(',')})`).bind(...gone).run();
  return { devices: results.length, sent: outcomes.filter(([, r]) => r === 'ok').length, error: lastPushError };
}

// ---------- cron ----------

const BACKUP_TABLES = ['users', 'invites', 'roles', 'user_roles', 'categories', 'role_categories', 'reset_requests', 'event_series', 'events',
  'school_days', 'groups', 'group_members', 'polls', 'poll_options', 'poll_votes', 'availability_requests', 'availability_slots',
  'availability_responses', 'notifications', 'notification_recipients', 'push_subscriptions', 'audit_log', 'settings', 'calendar_feeds',
  'role_requests', 'join_requests', 'resources_items', 'resources_members', 'resources_misses',
  'dodgebeer_players', 'dodgebeer_games', 'dodgebeer_game_players', 'dodgebeer_feats',
  'deltadie_config', 'deltadie_teams', 'deltadie_players', 'deltadie_games', 'deltadie_game_stats', 'deltadie_approvals', 'deltadie_notes',
  'deltadie_photos', 'deltadie_history', 'deltadie_votes', 'deltadie_old_availability',
  'rush_pnms', 'rush_photos', 'rush_ratings', 'rush_comments', 'rush_looks', 'rush_roles', 'rush_queue', 'rush_interview_ratings',
  'rush_assignments', 'rush_signup_log', 'rush_pre_ratings', 'rush_actions', 'housing_roles', 'housing_repairs',
  'pool_players', 'pool_matches', 'pool_meta',
  'housing_classes', 'housing_rooms', 'housing_assignments', 'housing_postings', 'pledge_classes', 'link_requests',
  'posts', 'post_photos', 'post_seen', 'bulletin_posters', 'alarms',
  'event_types', 'event_checklist', 'event_sober', 'event_rsvps', 'event_photos',
  'class_schedules', 'linked_calendars', 'busy_blocks', 'exams',
  'event_runners', 'attendance', 'cleaning_months', 'cleaning_days', 'cleaning_signups',
  'fines', 'fine_batches', 'excuses', 'fine_appeals', 'money_reports', 'money_payments', 'money_balances', 'money_extensions', 'money_deadlines',
  'budgets', 'receipts', 'receipt_photos', 'receipt_approvals', 'concerns', 'housing_repair_photos', 'tree_people', 'tree_changes', 'rush_outreach_team', 'rush_leads',
  'frat_families', 'frat_family_photos', 'tree_layout', 'rides', 'ride_drivers', 'late_plates', 'budget_approvers', 'bank_txns', 'bank_rules'];
// Photo tables are read a few rows at a time so a night's backup never holds them all in memory.
const PHOTO_TABLES = new Set(['rush_photos', 'deltadie_photos', 'post_photos', 'event_photos', 'receipt_photos', 'housing_repair_photos', 'frat_family_photos']);

async function backup(env) {
  if (!env.BACKUPS) return;
  const day = new Date().toISOString().slice(0, 10);
  // Each table is one JSON file; a big one (photos) splits into table.part2.json, part3… of about 20 MB (KV holds 25 MB a value).
  for (const t of BACKUP_TABLES) {
    const page = PHOTO_TABLES.has(t) ? 20 : 2000;
    let part = 1, buf = [], size = 0;
    const flush = async () => {
      await env.BACKUPS.put(`backup/${day}/${t}${part === 1 ? '' : `.part${part}`}.json`, `[${buf.join(',')}]`, { expirationTtl: 31 * 86400 });
      part++; buf = []; size = 0;
    };
    for (let off = 0; ; off += page) {
      const { results } = await env.DB.prepare(`SELECT * FROM ${t} ORDER BY rowid LIMIT ? OFFSET ?`).bind(page, off).all();
      for (const r of results) {
        const j = JSON.stringify(r);
        if (buf.length && size + j.length > 20e6) await flush();
        buf.push(j); size += j.length;
      }
      if (results.length < page) break;
    }
    await flush();
  }
  await env.BACKUPS.put('backup/latest', day);
}

export async function scheduled(event, env) {
  const db = env.DB;
  const { results } = await db.prepare("SELECT * FROM notifications WHERE status = 'scheduled' AND kind = 'manual' AND scheduled_for <= ? LIMIT 20")
    .bind(now()).all();
  for (const n of results) {
    // Claim it first so two Workers sharing this database (hub + legacy calendar) never send it twice.
    const claim = await db.prepare("UPDATE notifications SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'scheduled'").bind(now(), n.id).run();
    if (!claim.meta.changes) continue;
    const audience = JSON.parse(n.audience);
    await deliver(env, n, await resolveAudience(db, audience));
  }
  const d = new Date(event.scheduledTime || Date.now());
  // 07:00 UTC = 2–3am in Gainesville: nightly backup and housekeeping.
  if (d.getUTCHours() === 7 && d.getUTCMinutes() === 0) {
    await backup(env);
    await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()).run();
    await db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(Math.floor(Date.now() / 1000) - 2 * 86400).run();
  }
}

const A = { admin: true };
export const notifyRoutes = [
  ['POST', '/api/admin/notifications', compose, A],
  ['GET', '/api/admin/notifications', log, A],
  ['DELETE', '/api/admin/notifications/:id', remove, A],
  ['GET', '/api/inbox', inbox],
  ['POST', '/api/inbox/read', markRead],
  ['POST', '/api/push/subscribe', subscribe],
  ['POST', '/api/push/unsubscribe', unsubscribe],
  ['POST', '/api/push/test', testPush],
];

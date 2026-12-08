import { HttpError, now, str, int, auditStmt, firstName } from './lib.js';
import { holds } from './members.js';
import { sendSystemNotification } from './notify.js';

// Emergency alarm. Whoever holds A, B or F (whatever the Roles switch says) sounds it with a hold-to-send button:
// every active brother gets "Emergency. Wait for instructions." and a red banner on every screen of the app.
// Follow-up messages say what to do; All clear ends it. Every push lands in the notification log.

const canRun = (ctx) => holds(ctx, 'A', 'B', 'F');

export function currentAlarm(db) {
  return db.prepare(
    `SELECT a.*, s.name AS started_name, m.name AS message_name FROM alarms a
     LEFT JOIN users s ON s.id = a.started_by LEFT JOIN users m ON m.id = a.message_by
     WHERE a.cleared_at IS NULL ORDER BY a.id DESC LIMIT 1`
  ).first();
}

export function alarmView(ctx, a) {
  if (!a) return null;
  return {
    id: a.id, started_at: a.started_at, started_by: firstName(a.started_name),
    message: a.message, message_at: a.message_at, message_by: a.message ? firstName(a.message_name) : null,
    can_run: canRun(ctx),
  };
}

async function everyone(db) {
  const { results } = await db.prepare("SELECT id FROM users WHERE status = 'active' AND member = 'active'").all();
  return results.map((r) => r.id);
}

const push = async (ctx, title, body) => sendSystemNotification(ctx.env, {
  title, body, link: '/?alarm=1', userIds: await everyone(ctx.env.DB), label: `Emergency alarm · ${firstName(ctx.user.name)}`,
});

function need(ctx) {
  if (!canRun(ctx)) throw new HttpError(403, 'Only A, B and F can do that');
}

async function get(ctx) {
  return { alarm: alarmView(ctx, await currentAlarm(ctx.env.DB)), can_run: canRun(ctx) };
}

async function start(ctx) {
  need(ctx);
  if (ctx.body.confirm !== true) throw new HttpError(400, 'Hold the button to sound the alarm');
  const db = ctx.env.DB;
  const open = await currentAlarm(db);
  if (open) return { id: open.id, already: true };
  const a = await db.prepare('INSERT INTO alarms (started_by, started_at) VALUES (?, ?) RETURNING id').bind(ctx.user.id, now()).first();
  await auditStmt(ctx, { action: 'alarm.start', entity_type: 'alarm', entity_id: a.id, summary: `${firstName(ctx.user.name)} sounded the emergency alarm` }).run();
  const r = await push(ctx, 'Emergency', 'Emergency. Wait for instructions.');
  return { id: a.id, ...r };
}

async function openOne(ctx) {
  const a = await ctx.env.DB.prepare('SELECT * FROM alarms WHERE id = ? AND cleared_at IS NULL').bind(int(ctx.params.id, 'id')).first();
  if (!a) throw new HttpError(404, 'That alarm is already over');
  return a;
}

async function message(ctx) {
  need(ctx);
  const a = await openOne(ctx);
  const text = str(ctx.body.text, 'Message', { min: 2, max: 200 }).trim();
  const db = ctx.env.DB;
  await db.batch([
    db.prepare('UPDATE alarms SET message = ?, message_by = ?, message_at = ? WHERE id = ?').bind(text, ctx.user.id, now(), a.id),
    auditStmt(ctx, { action: 'alarm.message', entity_type: 'alarm', entity_id: a.id, summary: `${firstName(ctx.user.name)} sent an emergency update: "${text}"` }),
  ]);
  return push(ctx, 'Emergency', text);
}

async function clear(ctx) {
  need(ctx);
  const a = await openOne(ctx);
  const db = ctx.env.DB;
  await db.batch([
    db.prepare('UPDATE alarms SET cleared_by = ?, cleared_at = ? WHERE id = ?').bind(ctx.user.id, now(), a.id),
    auditStmt(ctx, { action: 'alarm.clear', entity_type: 'alarm', entity_id: a.id, summary: `${firstName(ctx.user.name)} gave the all clear` }),
  ]);
  return push(ctx, 'All clear', 'The emergency is over.');
}

export const alarmRoutes = [
  ['GET', '/api/alarm', get],
  ['POST', '/api/alarm', start],
  ['POST', '/api/alarm/:id/message', message],
  ['POST', '/api/alarm/:id/clear', clear],
];

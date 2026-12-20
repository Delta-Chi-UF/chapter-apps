// Concerns app (spring update phase 9; its own tile since Dec 2026, when Requests split into Money and Concerns).
// The brotherhood concern form and the exec complaint form go only to the G (whoever holds the G position),
// including complaints about the G himself. The G marks them seen, answers the sender and closes them.
// Choice: these forms are private messages, so they are left out of Edit history (only the sender and the G
// ever see who sent what). Pushes never carry the text, because lock screens show it.
import { HttpError, now, str, int, isLimited, bump, getSetting } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds } from '../../fines.js';

const KINDS = { brotherhood: 'Brotherhood concern', exec: 'Exec complaint' };
const LINK = '/?tab=concerns';
const isG = (ctx) => holds(ctx, 'G');

// Off until an admin turns on Admin › People › Concern forms (the concerns_on setting, Dec 20: the G wasn't ready). Off: the app is hidden and every route refuses.
export async function concernsOpen(db) {
  return (await getSetting(db, 'concerns_on', '0')) === '1';
}
async function needOpen(ctx) {
  if (!(await concernsOpen(ctx.env.DB))) throw new HttpError(403, 'Concern forms aren\'t open yet.');
}

function push(ctx, userIds, title, body) {
  const ids = [...new Set(userIds)].filter((id) => id !== ctx.user.id);
  if (!ids.length) return;
  ctx.waitUntil(sendSystemNotification(ctx.env, { title, body, link: LINK, userIds: ids, label: 'The G' }).catch((e) => console.error('concern push', e)));
}

const out = (c, withName) => ({
  id: c.id, kind: c.kind, kind_label: KINDS[c.kind], about: c.about, body: c.body, status: c.status, reply: c.reply,
  created_at: c.created_at, seen_at: c.seen_at, closed_at: c.closed_at, replied_at: c.replied_at,
  ...(withName ? { user_id: c.user_id, user_name: c.user_name } : {}),
});

async function list(ctx) {
  await needOpen(ctx);
  const db = ctx.env.DB, g = isG(ctx);
  const [{ results: mine }, inbox, gs] = await Promise.all([
    db.prepare('SELECT * FROM concerns WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(ctx.user.id).all(),
    g ? db.prepare(`SELECT c.*, u.name AS user_name FROM concerns c JOIN users u ON u.id = c.user_id
      WHERE c.status != 'closed' OR c.closed_at > ? ORDER BY (c.status = 'closed'), c.created_at DESC LIMIT 300`)
      .bind(new Date(Date.now() - 120 * 86400000).toISOString()).all() : { results: [] },
    holderIds(db, 'G'),
  ]);
  return { kinds: KINDS, is_g: g, has_g: gs.length > 0, mine: mine.map((c) => out(c, false)), inbox: inbox.results.map((c) => out(c, true)) };
}

async function create(ctx) {
  await needOpen(ctx);
  const db = ctx.env.DB, b = ctx.body;
  if (!KINDS[b.kind]) throw new HttpError(400, 'Pick which form');
  const about = b.about ? str(b.about, 'Who or what it is about', { max: 120 }) : null;
  const body = str(b.body, 'What happened', { min: 10, max: 4000 });
  const gs = await holderIds(db, 'G');
  if (!gs.length) throw new HttpError(409, 'Nobody holds the G position right now, so nobody would read this. Talk to A in person.');
  const key = `concern:${ctx.user.id}`;
  if (await isLimited(db, key, 5, 3600)) throw new HttpError(429, 'You sent several already. Try again in an hour.');
  const r = await db.prepare('INSERT INTO concerns (kind, user_id, about, body, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(b.kind, ctx.user.id, about, body, now()).first();
  await bump(db, key, 3600);
  push(ctx, gs, `New ${KINDS[b.kind].toLowerCase()}`, 'A brother sent you a form. Open Concerns to read it.');
  return { id: r.id };
}

async function find(ctx) {
  await needOpen(ctx);
  if (!isG(ctx)) throw new HttpError(403, 'Only the G reads these forms');
  const c = await ctx.env.DB.prepare('SELECT * FROM concerns WHERE id = ?').bind(int(ctx.params.id, 'Form')).first();
  if (!c) throw new HttpError(404, 'That form is gone');
  return c;
}

async function seen(ctx) {
  const c = await find(ctx);
  if (c.status === 'new') await ctx.env.DB.prepare("UPDATE concerns SET status = 'seen', seen_at = ?, seen_by = ? WHERE id = ? AND status = 'new'").bind(now(), ctx.user.id, c.id).run();
  return { ok: true };
}

async function reply(ctx) {
  const c = await find(ctx);
  const text = str(ctx.body.reply, 'Your answer', { min: 2, max: 1000 });
  const t = now();
  await ctx.env.DB.prepare(`UPDATE concerns SET reply = ?, replied_at = ?, replied_by = ?, status = CASE WHEN status = 'new' THEN 'seen' ELSE status END,
    seen_at = COALESCE(seen_at, ?), seen_by = COALESCE(seen_by, ?) WHERE id = ?`).bind(text, t, ctx.user.id, t, ctx.user.id, c.id).run();
  push(ctx, [c.user_id], 'The G answered your form', 'Open Concerns to read it.');
  return { ok: true };
}

async function close(ctx) {
  const c = await find(ctx);
  const open = !!ctx.body.reopen;
  await ctx.env.DB.prepare(open
    ? "UPDATE concerns SET status = 'seen', closed_at = NULL, closed_by = NULL WHERE id = ?"
    : "UPDATE concerns SET status = 'closed', closed_at = ?, closed_by = ? WHERE id = ?").bind(...(open ? [c.id] : [now(), ctx.user.id, c.id])).run();
  return { ok: true };
}

// For /api/me: new forms waiting on the G.
export async function concernsMe(ctx) {
  if (!isG(ctx) || !(await concernsOpen(ctx.env.DB))) return 0;
  return (await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM concerns WHERE status = 'new'").first()).n;
}

export const concernRoutes = [
  ['GET', '/api/concerns', list],
  ['POST', '/api/concerns', create],
  ['POST', '/api/concerns/:id/seen', seen],
  ['POST', '/api/concerns/:id/reply', reply],
  ['POST', '/api/concerns/:id/close', close],
];

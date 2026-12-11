// Late Plate: a brother asks for a plate to be saved from today's lunch or dinner (New York day).
// Anyone who's in the kitchen marks it Saved (he gets a push); he taps Got it when he picks it up. Each day starts empty.
import { HttpError, now, str, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { todayKey } from '../../../shared/time.js';

const MEALS = { lunch: 'Lunch', dinner: 'Dinner' };
const LINK = '/?tab=lateplate';

const mealOf = (v) => {
  if (!MEALS[v]) throw new HttpError(400, 'Pick lunch or dinner');
  return v;
};

async function list(ctx) {
  const db = ctx.env.DB, day = todayKey(), me = ctx.user.id;
  const rows = await db.prepare(
    `SELECT p.id, p.user_id, p.meal, p.note, p.status, p.made_at, p.created_at, u.name, (u.photo IS NOT NULL) AS has_photo, u.photo_version, m.name AS made_by
     FROM late_plates p JOIN users u ON u.id = p.user_id LEFT JOIN users m ON m.id = p.made_by
     WHERE p.day = ? AND p.status != 'picked' ORDER BY p.created_at`
  ).bind(day).all();
  const out = { day, lunch: [], dinner: [] };
  for (const r of rows.results) {
    out[r.meal].push({
      id: r.id, user_id: r.user_id, name: r.name, note: r.note, status: r.status, created_at: r.created_at, made_at: r.made_at,
      made_by: r.made_by ? firstName(r.made_by) : null, mine: r.user_id === me,
      photo_url: r.has_photo ? `/api/users/${r.user_id}/photo?v=${r.photo_version}` : null,
    });
  }
  return out;
}

async function ask(ctx) {
  const db = ctx.env.DB, meal = mealOf(ctx.body.meal), note = str(ctx.body.note, 'Note', { max: 120 }), day = todayKey();
  const key = `lateplate:${ctx.user.id}`;
  if (await isLimited(db, key, 30, 3600)) throw new HttpError(429, 'Too many requests. Try again in a bit.');
  // Asking again for the same meal replaces the note and puts him back on the list.
  await db.batch([
    db.prepare(`INSERT INTO late_plates (user_id, day, meal, note, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, day, meal) DO UPDATE SET note = excluded.note, status = 'waiting', made_by = NULL, made_at = NULL, created_at = excluded.created_at`)
      .bind(ctx.user.id, day, meal, note || '', now()),
    auditStmt(ctx, { action: 'lateplate.ask', entity_type: 'late_plate', summary: `Asked for a late plate (${MEALS[meal].toLowerCase()})${note ? `: ${note}` : ''}` }),
  ]);
  await bump(db, key, 3600);
  return list(ctx);
}

async function load(db, id) {
  const r = await db.prepare('SELECT p.*, u.name FROM late_plates p JOIN users u ON u.id = p.user_id WHERE p.id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'That late plate is gone.');
  return r;
}

async function ready(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE late_plates SET status = 'ready', made_by = ?, made_at = ? WHERE id = ? AND status = 'waiting' RETURNING user_id, meal")
    .bind(ctx.user.id, now(), id).first();
  if (!res) throw new HttpError(409, 'Someone already saved this plate.');
  const r = await load(db, id);
  await auditStmt(ctx, { action: 'lateplate.ready', entity_type: 'late_plate', entity_id: id, summary: `Saved a late plate for ${r.name} (${MEALS[r.meal].toLowerCase()})` }).run();
  if (res.user_id !== ctx.user.id) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: 'Your late plate is saved', body: `${firstName(ctx.user.name)} saved your ${MEALS[res.meal].toLowerCase()} plate.`,
      link: LINK, userIds: [res.user_id], label: 'Him',
    }).catch((e) => console.error('late plate push', e)));
  }
  return list(ctx);
}

// Marked Saved by mistake: back on the list.
async function undoReady(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE late_plates SET status = 'waiting', made_by = NULL, made_at = NULL WHERE id = ? AND status = 'ready' RETURNING id").bind(id).first();
  if (!res) throw new HttpError(409, 'That plate is not marked saved.');
  const r = await load(db, id);
  await auditStmt(ctx, { action: 'lateplate.unready', entity_type: 'late_plate', entity_id: id, summary: `Put ${r.name}'s late plate back on the list` }).run();
  return list(ctx);
}

async function picked(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE late_plates SET status = 'picked' WHERE id = ? AND user_id = ? AND status = 'ready' RETURNING id").bind(id, ctx.user.id).first();
  if (!res) throw new HttpError(409, 'That plate is not yours or not saved yet.');
  return list(ctx);
}

async function cancel(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const r = await load(db, id);
  if (r.user_id !== ctx.user.id) throw new HttpError(403, 'Only he can cancel his own plate.');
  await db.batch([
    db.prepare('DELETE FROM late_plates WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'lateplate.cancel', entity_type: 'late_plate', entity_id: id, summary: `Canceled his late plate (${MEALS[r.meal].toLowerCase()})` }),
  ]);
  return list(ctx);
}

export const lateplateRoutes = [
  ['GET', '/api/lateplates', list],
  ['POST', '/api/lateplates', ask],
  ['POST', '/api/lateplates/:id/ready', ready],
  ['POST', '/api/lateplates/:id/unready', undoReady],
  ['POST', '/api/lateplates/:id/picked', picked],
  ['DELETE', '/api/lateplates/:id', cancel],
];

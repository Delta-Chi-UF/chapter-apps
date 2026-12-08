// Housing app › Repairs.
// Anyone reports what broke (pending). The housing team (H, Internal H, External H, committee, A) approves or
// denies it and presses Done. The H, Internal H and External H also get a push for every new request, assign
// repairs to anyone on the team, and see History (done and denied, last 21 days) where they can bring one back.
// What each person sees is filtered in SQL: brothers only ever get their own pending requests.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { REPAIR_MAX, HISTORY_DAYS, hasFull, onTeam } from '../../../shared/housing.js';
import { level, needFull, needTeam, fullUserIds, levelOf } from './housing.js';

const LINK = '/?tab=housing-repairs';
const short = (s) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);
const since = () => new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString();

const COLS = `r.id, r.body, r.status, r.created_at, r.created_by, r.assigned_to, r.closed_at,
  c.name AS created_name, a.name AS assigned_name, x.name AS closed_name,
  (SELECT GROUP_CONCAT(kind) FROM housing_repair_photos p WHERE p.repair_id = r.id) AS photos`;
const FROM = `FROM housing_repairs r JOIN users c ON c.id = r.created_by
  LEFT JOIN users a ON a.id = r.assigned_to LEFT JOIN users x ON x.id = r.closed_by`;

function push(ctx, userIds, body) {
  const ids = userIds.filter((id) => id !== ctx.user.id);
  if (!ids.length) return;
  ctx.waitUntil(sendSystemNotification(ctx.env, { title: 'Repairs', body, link: LINK, userIds: ids, label: 'Housing' })
    .catch((e) => console.error('repairs push', e)));
}

// Photos (spring update phase 9): one "before" with the request, one "after" when it's done. JPEG data URLs.
function readPhoto(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || v.length > 1400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) throw new HttpError(400, "That photo didn't work. Try another.");
  return v;
}
const photoStmt = (db, ctx, id, kind, photo) => db.prepare('INSERT OR REPLACE INTO housing_repair_photos (repair_id, kind, photo, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
  .bind(id, kind, photo, ctx.user.id, now());

async function photo(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  const kind = ctx.params.kind === 'after' ? 'after' : 'before';
  // Same rule as the list: brothers see open and done repairs, and only their own pending ones.
  if (r.status === 'pending' && r.created_by !== ctx.user.id && !onTeam(await level(ctx))) throw new HttpError(403, 'Not yours');
  const p = await db.prepare('SELECT photo FROM housing_repair_photos WHERE repair_id = ? AND kind = ?').bind(r.id, kind).first();
  if (!p) throw new HttpError(404, 'No photo');
  const [, type, data] = /^data:([^;]+);base64,(.*)$/.exec(p.photo);
  return new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { headers: { 'content-type': type, 'cache-control': 'private, max-age=3600' } });
}

async function find(db, id) {
  const r = await db.prepare('SELECT * FROM housing_repairs WHERE id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'That request is gone');
  return r;
}
const needStatus = (r, ...ok) => {
  if (!ok.includes(r.status)) throw new HttpError(409, 'Someone already changed this request. Pull to refresh.');
};

// One call for the whole tab. Brothers: the repair list plus their own pending requests.
// Team: every pending request. Full access: History too.
async function list(ctx) {
  const db = ctx.env.DB, me = await level(ctx);
  const team = onTeam(me), full = hasFull(me);
  const qs = [
    db.prepare(`SELECT ${COLS} ${FROM} WHERE r.status = 'open' ORDER BY r.approved_at DESC, r.id DESC`),
    team
      ? db.prepare(`SELECT ${COLS} ${FROM} WHERE r.status = 'pending' ORDER BY r.id DESC`)
      : db.prepare(`SELECT ${COLS} ${FROM} WHERE r.status = 'pending' AND r.created_by = ? ORDER BY r.id DESC`).bind(ctx.user.id),
  ];
  if (full) qs.push(db.prepare(`SELECT ${COLS} ${FROM} WHERE r.status IN ('done', 'denied') AND r.closed_at > ? ORDER BY r.closed_at DESC`).bind(since()));
  const [open, pending, history] = await db.batch(qs);
  // Brothers don't need to know who reported each repair.
  const clean = (r) => (team || r.created_by === ctx.user.id ? r : { ...r, created_by: null, created_name: null });
  return {
    me: { id: ctx.user.id, level: me, team, full },
    open: open.results.map(clean),
    pending: pending.results,
    history: history ? history.results : [],
  };
}

async function create(ctx) {
  const db = ctx.env.DB;
  const body = str(ctx.body.body, 'What broke and where', { min: 1, max: REPAIR_MAX });
  const pic = readPhoto(ctx.body.photo);
  const key = `repair:${ctx.user.id}`;
  if (await isLimited(db, key, 20, 3600)) throw new HttpError(429, 'That is a lot of requests. Try again in an hour.');
  const { id } = await db.prepare('INSERT INTO housing_repairs (body, created_by, created_at) VALUES (?, ?, ?) RETURNING id')
    .bind(body, ctx.user.id, now()).first();
  await db.batch([
    ...(pic ? [photoStmt(db, ctx, id, 'before', pic)] : []),
    auditStmt(ctx, { action: 'housing.repair.new', entity_type: 'housing_repair', entity_id: id, summary: `${firstName(ctx.user.name)} reported "${short(body)}"${pic ? ' with a photo' : ''}` }),
  ]);
  await bump(db, key, 3600);
  push(ctx, await fullUserIds(db), `New request from ${firstName(ctx.user.name)}: ${short(body)}`);
  return { ok: true, id };
}

// A brother takes back his own request before anyone approves it.
async function cancel(ctx) {
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  if (r.created_by !== ctx.user.id) throw new HttpError(403, 'You can only cancel your own request');
  needStatus(r, 'pending');
  await db.batch([
    db.prepare('DELETE FROM housing_repair_photos WHERE repair_id = ?').bind(r.id),
    db.prepare("DELETE FROM housing_repairs WHERE id = ? AND status = 'pending'").bind(r.id),
    auditStmt(ctx, { action: 'housing.repair.cancel', entity_type: 'housing_repair', entity_id: r.id, summary: `${firstName(ctx.user.name)} cancelled his request "${short(r.body)}"` }),
  ]);
  return { ok: true };
}

async function approve(ctx) {
  await needTeam(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  needStatus(r, 'pending');
  await db.batch([
    db.prepare("UPDATE housing_repairs SET status = 'open', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'pending'").bind(ctx.user.id, now(), r.id),
    auditStmt(ctx, { action: 'housing.repair.approve', entity_type: 'housing_repair', entity_id: r.id, summary: `${firstName(ctx.user.name)} approved "${short(r.body)}"` }),
  ]);
  return { ok: true };
}

async function deny(ctx) {
  await needTeam(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  needStatus(r, 'pending');
  await db.batch([
    db.prepare("UPDATE housing_repairs SET status = 'denied', closed_by = ?, closed_at = ? WHERE id = ? AND status = 'pending'").bind(ctx.user.id, now(), r.id),
    auditStmt(ctx, { action: 'housing.repair.deny', entity_type: 'housing_repair', entity_id: r.id, summary: `${firstName(ctx.user.name)} denied "${short(r.body)}"` }),
  ]);
  push(ctx, [r.created_by], `Request denied: "${short(r.body)}". Contact ${ctx.user.name} for more info.`);
  return { ok: true };
}

// Full access only. Anyone on the housing team can be assigned, including yourself. user_id null = nobody.
async function assign(ctx) {
  await needFull(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  needStatus(r, 'open');
  const to = ctx.body.user_id == null ? null : int(ctx.body.user_id, 'Brother', { min: 1 });
  let u = null;
  if (to) {
    u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(to).first();
    if (!u) throw new HttpError(404, 'Brother not found');
    if (!onTeam(await levelOf(db, to))) throw new HttpError(400, `${u.name} isn't on the housing team`);
  }
  if ((r.assigned_to || null) === to) return { ok: true };
  await db.batch([
    db.prepare("UPDATE housing_repairs SET assigned_to = ?, assigned_by = ?, assigned_at = ? WHERE id = ? AND status = 'open'")
      .bind(to, to ? ctx.user.id : null, to ? now() : null, r.id),
    auditStmt(ctx, { action: 'housing.repair.assign', entity_type: 'housing_repair', entity_id: r.id,
      summary: u ? `${firstName(ctx.user.name)} assigned "${short(r.body)}" to ${u.name}` : `${firstName(ctx.user.name)} unassigned "${short(r.body)}"` }),
  ]);
  if (u) push(ctx, [u.id], `${firstName(ctx.user.name)} assigned you: ${short(r.body)}`);
  return { ok: true };
}

async function done(ctx) {
  await needTeam(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  needStatus(r, 'open');
  const pic = readPhoto(ctx.body.photo);
  await db.batch([
    db.prepare("UPDATE housing_repairs SET status = 'done', closed_by = ?, closed_at = ? WHERE id = ? AND status = 'open'").bind(ctx.user.id, now(), r.id),
    ...(pic ? [photoStmt(db, ctx, r.id, 'after', pic)] : []),
    auditStmt(ctx, { action: 'housing.repair.done', entity_type: 'housing_repair', entity_id: r.id, summary: `${firstName(ctx.user.name)} finished "${short(r.body)}"${pic ? ' with an after photo' : ''}` }),
  ]);
  push(ctx, [r.created_by], `Fixed: ${short(r.body)}${pic ? ' (see the photo in Repairs)' : ''}`);
  return { ok: true };
}

// Full access only: a done or denied repair from the last 21 days goes straight back on the repair list.
async function restore(ctx) {
  await needFull(ctx);
  const db = ctx.env.DB, r = await find(db, int(ctx.params.id, 'Request'));
  needStatus(r, 'done', 'denied');
  if (r.closed_at <= since()) throw new HttpError(400, `Only repairs from the last ${HISTORY_DAYS} days can come back`);
  const was = r.status === 'done' ? 'finished' : 'denied';
  await db.batch([
    db.prepare(`UPDATE housing_repairs SET status = 'open', closed_by = NULL, closed_at = NULL,
      approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, ?) WHERE id = ? AND status = ?`)
      .bind(ctx.user.id, now(), r.id, r.status),
    auditStmt(ctx, { action: 'housing.repair.restore', entity_type: 'housing_repair', entity_id: r.id,
      summary: `${firstName(ctx.user.name)} put "${short(r.body)}" back on the repair list (was ${was})` }),
  ]);
  return { ok: true };
}

export const repairRoutes = [
  ['GET', '/api/housing/repairs', list],
  ['POST', '/api/housing/repairs', create],
  ['DELETE', '/api/housing/repairs/:id', cancel],
  ['POST', '/api/housing/repairs/:id/approve', approve],
  ['POST', '/api/housing/repairs/:id/deny', deny],
  ['PUT', '/api/housing/repairs/:id/assign', assign],
  ['POST', '/api/housing/repairs/:id/done', done],
  ['POST', '/api/housing/repairs/:id/restore', restore],
  ['GET', '/api/housing/repairs/:id/photo/:kind', photo],
];

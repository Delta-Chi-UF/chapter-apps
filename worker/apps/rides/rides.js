// Rides: anyone asks for a ride on the public form (/ride, no login); brothers take requests and drive.
// Brothers who switch on "Driving" get a push for every new request for the next 8 hours (ride_drivers).
// Late Plate lives in worker/apps/lateplate/.
import { HttpError, now, str, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';

const LINK = '/?tab=rides';
const PARTY = ['1', '2', '3', '4', '5', '6+'];
const WAIT_HOURS = 8; // a waiting request older than this drops off the list
const DRIVE_HOURS = 8; // how long "Driving" stays on
const DONE_HOURS = 12; // dropped-off rides stay in My Car this long
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();

const digits = (v) => String(v || '').replace(/\D/g, '');
function phoneOf(v) {
  const d = digits(v);
  if (!d) return null;
  const p = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  if (p.length !== 10) throw new HttpError(400, 'Phone number should be 10 digits');
  return p;
}

function token() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_');
}

// ---------- public: the request form ----------

async function request(ctx) {
  const db = ctx.env.DB, b = ctx.body;
  // Riders at one party may share wifi, so the limit is per address and generous.
  const key = `ride:${ctx.ip}`;
  if (await isLimited(db, key, 20, 3600)) throw new HttpError(429, 'Too many requests from here. Try again in a bit.');
  const name = str(b.name, 'Name', { min: 2, max: 60 });
  const party = PARTY.includes(String(b.party)) ? String(b.party) : null;
  if (!party) throw new HttpError(400, 'Pick how many people');
  const pickup = str(b.pickup, 'Pickup location', { min: 2, max: 160 });
  const phone = phoneOf(b.phone);
  const t = token();
  const row = await db.prepare('INSERT INTO rides (token, name, party, pickup, phone, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(t, name, party, pickup, phone, now()).first();
  await bump(db, key, 3600);
  const drivers = await db.prepare('SELECT user_id FROM ride_drivers WHERE until > ?').bind(now()).all();
  const ids = drivers.results.map((r) => r.user_id);
  if (ids.length) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: 'Ride needed', body: `${name} (${party === '1' ? '1 person' : `${party} people`}) at ${pickup}`,
      link: LINK, userIds: ids, label: 'Drivers tonight',
    }).catch((e) => console.error('ride push', e)));
  }
  return { token: t, id: row.id };
}

async function status(ctx) {
  const r = await ctx.env.DB.prepare('SELECT r.id, r.name, r.party, r.pickup, r.status, r.created_at, r.taken_at, r.done_at, u.name AS driver FROM rides r LEFT JOIN users u ON u.id = r.driver_id WHERE r.token = ?')
    .bind(String(ctx.params.token)).first();
  if (!r) throw new HttpError(404, 'That ride request is gone.');
  // A request nobody took for WAIT_HOURS has dropped off the drivers' list.
  const stale = r.status === 'waiting' && r.created_at < ago(WAIT_HOURS);
  return { ride: { name: r.name, party: r.party, pickup: r.pickup, status: stale ? 'expired' : r.status, driver: r.driver ? firstName(r.driver) : null, created_at: r.created_at } };
}

async function riderCancel(ctx) {
  const res = await ctx.env.DB.prepare("UPDATE rides SET status = 'canceled', done_at = ? WHERE token = ? AND status IN ('waiting', 'driving') RETURNING driver_id, name")
    .bind(now(), String(ctx.params.token)).first();
  if (res && res.driver_id) {
    ctx.waitUntil(sendSystemNotification(ctx.env, { title: 'Ride canceled', body: `${res.name} canceled their ride.`, link: LINK, userIds: [res.driver_id], label: 'The driver' })
      .catch((e) => console.error('ride push', e)));
  }
  return { ok: true };
}

// ---------- brothers ----------

const out = (r, me) => ({
  id: r.id, name: r.name, party: r.party, pickup: r.pickup, phone: r.phone, status: r.status,
  created_at: r.created_at, taken_at: r.taken_at, done_at: r.done_at,
  driver_id: r.driver_id, driver: r.driver || null, mine: r.driver_id === me,
});

async function list(ctx) {
  const db = ctx.env.DB, me = ctx.user.id;
  const [open, mine, drv, drivers] = await Promise.all([
    db.prepare("SELECT r.*, u.name AS driver FROM rides r LEFT JOIN users u ON u.id = r.driver_id WHERE (r.status = 'waiting' AND r.created_at > ?) OR r.status = 'driving' ORDER BY r.created_at")
      .bind(ago(WAIT_HOURS)).all(),
    db.prepare("SELECT r.*, NULL AS driver FROM rides r WHERE r.driver_id = ? AND r.status = 'done' AND r.done_at > ? ORDER BY r.done_at DESC").bind(me, ago(DONE_HOURS)).all(),
    db.prepare('SELECT until FROM ride_drivers WHERE user_id = ? AND until > ?').bind(me, now()).first(),
    db.prepare('SELECT u.id, u.name FROM ride_drivers d JOIN users u ON u.id = d.user_id WHERE d.until > ? ORDER BY u.name').bind(now()).all(),
  ]);
  const rows = open.results.map((r) => out(r, me));
  return {
    waiting: rows.filter((r) => r.status === 'waiting'),
    driving: rows.filter((r) => r.status === 'driving'),
    done: mine.results.map((r) => out(r, me)),
    me: { driving: !!drv, until: drv ? drv.until : null },
    drivers: drivers.results.map((d) => ({ id: d.id, name: d.name })),
  };
}

async function setDriving(ctx) {
  const db = ctx.env.DB, on = !!ctx.body.on;
  if (on) {
    const until = new Date(Date.now() + DRIVE_HOURS * 3600000).toISOString();
    await db.prepare('INSERT INTO ride_drivers (user_id, until) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET until = excluded.until').bind(ctx.user.id, until).run();
  } else {
    await db.prepare('DELETE FROM ride_drivers WHERE user_id = ?').bind(ctx.user.id).run();
  }
  return list(ctx);
}

async function load(db, id) {
  const r = await db.prepare('SELECT r.*, u.name AS driver FROM rides r LEFT JOIN users u ON u.id = r.driver_id WHERE r.id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'That ride is gone.');
  return r;
}

async function take(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id), t = now();
  const res = await db.prepare("UPDATE rides SET status = 'driving', driver_id = ?, taken_at = ? WHERE id = ? AND status = 'waiting' RETURNING name")
    .bind(ctx.user.id, t, id).first();
  if (!res) {
    const r = await load(db, id);
    if (r.status === 'driving') throw new HttpError(409, `${firstName(r.driver)} already has this ride.`);
    throw new HttpError(409, 'This ride is no longer waiting.');
  }
  await auditStmt(ctx, { action: 'ride.take', entity_type: 'ride', entity_id: id, summary: `Took the ride for ${res.name}` }).run();
  return list(ctx);
}

async function giveBack(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE rides SET status = 'waiting', driver_id = NULL, taken_at = NULL WHERE id = ? AND status = 'driving' AND driver_id = ? RETURNING name")
    .bind(id, ctx.user.id).first();
  if (!res) throw new HttpError(409, 'This ride is not yours.');
  await auditStmt(ctx, { action: 'ride.release', entity_type: 'ride', entity_id: id, summary: `Gave back the ride for ${res.name}` }).run();
  return list(ctx);
}

async function done(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE rides SET status = 'done', done_at = ? WHERE id = ? AND status = 'driving' AND driver_id = ? RETURNING name")
    .bind(now(), id, ctx.user.id).first();
  if (!res) throw new HttpError(409, 'This ride is not yours.');
  await auditStmt(ctx, { action: 'ride.done', entity_type: 'ride', entity_id: id, summary: `Dropped off ${res.name}` }).run();
  return list(ctx);
}

// Any brother can take down a waiting request (a prank, a duplicate, nobody there).
async function remove(ctx) {
  const db = ctx.env.DB, id = Number(ctx.params.id);
  const res = await db.prepare("UPDATE rides SET status = 'canceled', canceled_by = ?, done_at = ? WHERE id = ? AND status = 'waiting' RETURNING name, pickup")
    .bind(ctx.user.id, now(), id).first();
  if (!res) throw new HttpError(409, 'This ride is no longer waiting.');
  await auditStmt(ctx, { action: 'ride.remove', entity_type: 'ride', entity_id: id, summary: `Removed the ride request from ${res.name} at ${res.pickup}` }).run();
  return list(ctx);
}

// Badge on the Rides tile: waiting requests, only for brothers driving right now.
export async function ridesMe(ctx) {
  const db = ctx.env.DB;
  const drv = await db.prepare('SELECT 1 FROM ride_drivers WHERE user_id = ? AND until > ?').bind(ctx.user.id, now()).first();
  if (!drv) return 0;
  const n = await db.prepare("SELECT COUNT(*) AS n FROM rides WHERE status = 'waiting' AND created_at > ?").bind(ago(WAIT_HOURS)).first();
  return n ? n.n : 0;
}

export const rideRoutes = [
  ['POST', '/api/rides/request', request, { public: true }],
  ['GET', '/api/rides/status/:token', status, { public: true }],
  ['POST', '/api/rides/status/:token/cancel', riderCancel, { public: true }],
  ['GET', '/api/rides', list],
  ['PUT', '/api/rides/driving', setDriving],
  ['POST', '/api/rides/:id/take', take],
  ['POST', '/api/rides/:id/give-back', giveBack],
  ['POST', '/api/rides/:id/done', done],
  ['POST', '/api/rides/:id/remove', remove],
];

// Spring update phase 5: attendance.
// Who's expected at an event, in-app check-in (a 4-digit code that changes every 30 seconds, shown as a QR code
// on the runner's phone, plus a location check), check-in runners, and marking brothers present by hand.
import { HttpError, now, int, auditStmt, firstName, getSetting, isLimited, bump, randomToken } from '../../lib.js';
import { holds } from '../../members.js';
import { photoUrl } from '../../auth.js';
import { sendSystemNotification } from '../../notify.js';
import { visFilter } from './events.js';
import { audienceIds } from './extras.js';
import { myExcuse, redraftOne } from '../../fines.js';
import { dateKey, fmtTime, fmtDate } from '../../../shared/time.js';

export const WINDOW_SEC = 30;
const OPEN_BEFORE = 60 * 60000;           // check-in opens an hour before the start
const CLEANING_AFTER = 60 * 60000;        // a cleaning's credit can be scanned until an hour after it ends

async function loadEvent(ctx, id) {
  const v = visFilter(ctx.perms.isExec, ctx.user.id);
  const e = await ctx.env.DB.prepare(`SELECT e.* FROM events e WHERE e.id = ? AND e.deleted_at IS NULL${v.sql}`).bind(int(id, 'id'), ...v.args).first();
  if (!e) throw new HttpError(404, 'Event not found');
  return e;
}

const cleaningDay = (db, eventId) => db.prepare('SELECT * FROM cleaning_days WHERE event_id = ?').bind(eventId).first();
const isRunner = async (db, eventId, userId) => !!(await db.prepare('SELECT 1 FROM event_runners WHERE event_id = ? AND user_id = ?').bind(eventId, userId).first());

// Who's expected: a cleaning = the brothers signed up for that day; otherwise a mandatory event's audience
// (picked people, exec for exec-only events, else every active member). Optional events expect no one.
export async function expectedIds(db, e) {
  const day = await cleaningDay(db, e.id);
  if (day) {
    const { results } = await db.prepare(
      "SELECT s.user_id FROM cleaning_signups s JOIN users u ON u.id = s.user_id WHERE s.day_id = ? AND u.status = 'active' AND u.member = 'active'"
    ).bind(day.id).all();
    return results.map((r) => r.user_id);
  }
  return e.mandatory ? audienceIds(db, e) : [];
}

// Run check-in (code screen, mark by hand, set the spot): A, B, C, D, the brother who made the event, its runners.
async function access(ctx, e) {
  const runner = await isRunner(ctx.env.DB, e.id, ctx.user.id);
  const owner = e.created_by === ctx.user.id;
  const run = runner || owner || holds(ctx, 'A', 'B', 'C', 'D');
  return { run, assign: owner || holds(ctx, 'A', 'B', 'C', 'D'), see: run || holds(ctx, 'D', 'F'), runner };
}

export function windowOf(e, day) {
  const from = Date.parse(e.start_at) - OPEN_BEFORE;
  const to = Date.parse(e.end_at) + (day ? CLEANING_AFTER : 0);
  return { from, to };
}

// ---------- the changing code ----------

async function codeFor(secret, eventId, win) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${eventId}:${win}`)));
  const n = ((sig[0] << 24) | (sig[1] << 16) | (sig[2] << 8) | sig[3]) >>> 0;
  return String(n % 10000).padStart(4, '0');
}
const currentWindow = (t = Date.now()) => Math.floor(t / (WINDOW_SEC * 1000));

async function secretOf(db, e) {
  if (e.checkin_secret) return e.checkin_secret;
  const s = randomToken(16);
  await db.prepare('UPDATE events SET checkin_secret = COALESCE(checkin_secret, ?) WHERE id = ?').bind(s, e.id).run();
  return (await db.prepare('SELECT checkin_secret FROM events WHERE id = ?').bind(e.id).first()).checkin_secret;
}

async function code(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  if (!e.checkin) throw new HttpError(400, "Check-in isn't on for this event. Edit the event to turn it on.");
  if (!(await access(ctx, e)).run) throw new HttpError(403, "Only A, B, C, D, the event's owner and its check-in runners can run check-in");
  const win = currentWindow();
  const c = await codeFor(await secretOf(db, e), e.id, win);
  const ms = (win + 1) * WINDOW_SEC * 1000 - Date.now();
  return { code: c, url: `${ctx.url.origin}/?checkin=${e.id}-${c}`, expires_in: Math.max(1, Math.ceil(ms / 1000)) };
}

// ---------- location ----------

function distanceM(a, b) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function spotFor(db, e) {
  if (e.checkin_lat != null) return { lat: e.checkin_lat, lng: e.checkin_lng, where: 'event' };
  const h = await getSetting(db, 'house_location', '');
  if (!h) return null;
  const [lat, lng] = h.split(',').map(Number);
  return { lat, lng, where: 'house' };
}

const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

// ---------- check in ----------

async function checkin(ctx) {
  const db = ctx.env.DB;
  const b = ctx.body;
  const key = `checkin:${ctx.user.id}`;
  if (await isLimited(db, key, 30, 600)) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
  await bump(db, key, 600);
  if (ctx.user.member !== 'active') throw new HttpError(403, 'Only active members check in');
  const typed = String(b.code || '').replace(/\D/g, '');
  if (typed.length !== 4) throw new HttpError(400, 'Scan the code on the runner\'s phone, or type its 4 digits');
  const t = Date.now();
  const win = currentWindow(t);
  const matches = async (ev) => {
    const secret = await secretOf(db, ev);
    return (await codeFor(secret, ev.id, win)) === typed || (await codeFor(secret, ev.id, win - 1)) === typed;
  };
  // Typed digits alone: find the open event whose code it is.
  let e = null, okCode = true;
  if (b.event_id) {
    e = await loadEvent(ctx, b.event_id);
  } else {
    const v = visFilter(ctx.perms.isExec, ctx.user.id);
    const { results } = await db.prepare(
      `SELECT e.* FROM events e WHERE e.deleted_at IS NULL AND e.checkin = 1 AND e.start_at <= ? AND e.end_at >= ?${v.sql} ORDER BY e.start_at LIMIT 20`
    ).bind(new Date(t + OPEN_BEFORE).toISOString(), new Date(t - CLEANING_AFTER).toISOString(), ...v.args).all();
    for (const ev of results) if (await matches(ev)) { e = ev; break; }
    if (!e) throw new HttpError(400, results.length ? "That code didn't match. Type the 4 digits on the runner's screen right now." : 'No event is open for check-in right now.');
  }
  if (!e.checkin) throw new HttpError(400, "This event doesn't use check-in");
  const day = await cleaningDay(db, e.id);
  const w = windowOf(e, day);
  if (t < w.from) throw new HttpError(400, `Check-in opens at ${fmtTime(new Date(w.from).toISOString())}`);
  if (t > w.to) throw new HttpError(400, 'Check-in for this event is closed. Ask the runner to mark you by hand.');
  if (b.event_id) okCode = await matches(e);

  const existing = await db.prepare('SELECT * FROM attendance WHERE event_id = ? AND user_id = ?').bind(e.id, ctx.user.id).first();
  if (existing) return { ok: true, already: true, status: existing.status, minutes_late: existing.minutes_late, title: e.title, event_id: e.id };
  if (!okCode) throw new HttpError(400, 'That code changed. Scan the runner\'s screen again.');

  // Location: the phone must be near the event's spot (or the house).
  const spot = await spotFor(db, e);
  let dist = null;
  if (spot) {
    const lat = num(b.lat, -90, 90), lng = num(b.lng, -180, 180);
    if (lat == null || lng == null) throw new HttpError(400, 'Turn on Location for this app to check in.');
    const acc = Math.min(num(b.accuracy, 0, 100000) ?? 50, 75);
    const radius = Number(await getSetting(db, 'checkin_radius', '150')) || 150;
    dist = Math.round(distanceM(spot, { lat, lng }));
    if (dist - acc > radius) {
      throw new HttpError(403, `Your phone says you're about ${dist < 1000 ? `${dist} m` : `${(dist / 1609).toFixed(1)} miles`} away. Check in at ${spot.where === 'house' ? 'the house' : 'the event'}.`);
    }
  }

  const minutes = day ? 0 : Math.max(0, Math.ceil((t - Date.parse(e.start_at)) / 60000));
  const status = minutes > 0 ? 'late' : 'present';
  const how = b.how === 'scan' ? 'scan' : 'code';
  const at = new Date(t).toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO attendance (event_id, user_id, status, checked_in_at, minutes_late, how, distance_m) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(e.id, ctx.user.id, status, at, minutes, how, dist),
    auditStmt(ctx, {
      action: 'checkin', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      summary: `${firstName(ctx.user.name)} checked in to ${e.title}${minutes ? ` (${minutes} min late)` : ''}`,
    }),
  ]);
  return { ok: true, status, minutes_late: minutes, title: e.title, event_id: e.id };
}

// ---------- the event's attendance ----------

async function attendanceView(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  const a = await access(ctx, e);
  const day = await cleaningDay(db, e.id);
  const ids = await expectedIds(db, e);
  const [{ results: rows }, { results: runners }, spot, { results: excusedRows }, excuse] = await Promise.all([
    db.prepare('SELECT a.*, m.name AS marked_name FROM attendance a LEFT JOIN users m ON m.id = a.marked_by WHERE a.event_id = ?').bind(e.id).all(),
    db.prepare('SELECT r.user_id, u.name FROM event_runners r JOIN users u ON u.id = r.user_id WHERE r.event_id = ? ORDER BY u.name COLLATE NOCASE').bind(e.id).all(),
    spotFor(db, e),
    db.prepare("SELECT user_id FROM excuses WHERE event_id = ? AND status = 'approved'").bind(e.id).all(),
    myExcuse(db, e.id, ctx.user.id),
  ]);
  const excused = new Set(excusedRows.map((x) => x.user_id));
  const byUser = new Map(rows.map((r) => [r.user_id, r]));
  const allIds = [...new Set([...ids, ...(a.see ? rows.map((r) => r.user_id) : [])])];
  const { results: users } = allIds.length
    ? await db.prepare('SELECT id, name, email, photo_version, (photo IS NOT NULL) AS has_photo FROM users WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(allIds)).all()
    : { results: [] };
  const expected = new Set(ids);
  const ended = Date.now() > Date.parse(e.end_at) + (day ? CLEANING_AFTER : 0);
  const me = ctx.user.id;
  const people = users.map((u) => {
    const r = byUser.get(u.id);
    const showStatus = a.see || u.id === me;
    return {
      id: u.id, name: u.name || u.email.split('@')[0], photo_url: photoUrl(u), expected: expected.has(u.id),
      ...(showStatus ? {
        status: r ? r.status : excused.has(u.id) ? 'excused' : expected.has(u.id) && ended ? 'missed' : null,
        checked_in_at: r ? r.checked_in_at : null, minutes_late: r ? r.minutes_late : 0, how: r ? r.how : null,
        marked_by: r && r.marked_name ? firstName(r.marked_name) : null,
      } : {}),
    };
  }).sort((x, y) => (y.id === me) - (x.id === me) || x.name.localeCompare(y.name));
  const w = windowOf(e, day);
  const mine = byUser.get(me);
  return {
    checkin: !!e.checkin, cleaning: !!day, people,
    expected_count: ids.length, in_count: rows.filter((r) => expected.has(r.user_id)).length, extra_count: rows.filter((r) => !expected.has(r.user_id)).length,
    me: { expected: expected.has(me), status: mine ? mine.status : null, minutes_late: mine ? mine.minutes_late : 0, checked_in_at: mine ? mine.checked_in_at : null,
      excuse, can_excuse: expected.has(me) && (!!e.mandatory || !!day) && Date.now() < Date.parse(e.start_at) },
    excused_count: a.see ? ids.filter((i) => excused.has(i) && !byUser.has(i)).length : undefined,
    open: !!e.checkin && Date.now() >= w.from && Date.now() <= w.to, opens_at: new Date(w.from).toISOString(), ended,
    can_run: a.run, can_assign: a.assign, can_see: a.see, is_runner: a.runner,
    can_set_house: holds(ctx, 'A', 'B'),
    runners: a.see ? runners.map((r) => ({ id: r.user_id, name: r.name })) : undefined,
    spot: a.run ? (spot ? { where: spot.where } : null) : undefined,
  };
}

// Mark a brother present or late by hand (no camera or no phone), or take a check-in away.
async function mark(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  if (!(await access(ctx, e)).run) throw new HttpError(403, "Only A, B, C, D, the event's owner and its runners can mark attendance");
  const userId = int(ctx.params.user, 'user');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const s = ctx.body.status;
  if (s !== null && s !== 'present' && s !== 'late') throw new HttpError(400, 'Status must be present, late or none');
  const before = await db.prepare('SELECT * FROM attendance WHERE event_id = ? AND user_id = ?').bind(e.id, userId).first();
  const t = now();
  const minutes = s === 'late' ? Math.max(1, int(ctx.body.minutes_late ?? Math.ceil((Date.now() - Date.parse(e.start_at)) / 60000), 'Minutes late', { min: 1, max: 1440 })) : 0;
  const after = s ? { event_id: e.id, user_id: userId, status: s, checked_in_at: before ? before.checked_in_at : t, minutes_late: minutes, how: 'hand', distance_m: null, marked_by: ctx.user.id } : null;
  const what = s === 'present' ? 'present' : s === 'late' ? `late (${minutes} min)` : 'not checked in';
  await db.batch([
    s ? db.prepare(`INSERT INTO attendance (event_id, user_id, status, checked_in_at, minutes_late, how, marked_by) VALUES (?, ?, ?, ?, ?, 'hand', ?)
          ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status, minutes_late = excluded.minutes_late, how = 'hand', marked_by = excluded.marked_by`)
      .bind(e.id, userId, s, after.checked_in_at, minutes, ctx.user.id)
      : db.prepare('DELETE FROM attendance WHERE event_id = ? AND user_id = ?').bind(e.id, userId),
    auditStmt(ctx, {
      action: 'attendance.mark', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      before: [{ t: 'attendance', k: { event_id: e.id, user_id: userId }, r: before || null }],
      after: [{ t: 'attendance', k: { event_id: e.id, user_id: userId }, r: after }],
      summary: `${firstName(ctx.user.name)} marked ${u.name} ${what} at ${e.title}`, undoable: true,
    }),
  ]);
  await redraftOne(db, e, userId);
  return { ok: true };
}

async function putRunners(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  if (!(await access(ctx, e)).assign) throw new HttpError(403, "Only A, B, C, D and the event's owner pick check-in runners");
  const raw = Array.isArray(ctx.body.user_ids) ? ctx.body.user_ids : [];
  if (raw.length > 10) throw new HttpError(400, 'At most 10 runners');
  const ids = [...new Set(raw.map((v) => int(v, 'Person')))];
  const { results: valid } = ids.length
    ? await db.prepare("SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?)) AND status = 'active' AND member = 'active'").bind(JSON.stringify(ids)).all()
    : { results: [] };
  if (valid.length !== ids.length) throw new HttpError(400, 'Runners must be active members');
  const { results: old } = await db.prepare('SELECT * FROM event_runners WHERE event_id = ?').bind(e.id).all();
  const oldIds = new Set(old.map((r) => r.user_id));
  const added = valid.filter((u) => !oldIds.has(u.id));
  const removed = old.filter((r) => !ids.includes(r.user_id));
  if (!added.length && !removed.length) return { ok: true };
  const t = now();
  await db.batch([
    ...removed.map((r) => db.prepare('DELETE FROM event_runners WHERE event_id = ? AND user_id = ?').bind(e.id, r.user_id)),
    ...added.map((u) => db.prepare('INSERT INTO event_runners (event_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?)').bind(e.id, u.id, ctx.user.id, t)),
    auditStmt(ctx, {
      action: 'event.runners', entity_type: 'event', entity_id: e.id, category_id: e.category_id,
      before: old.map((r) => ({ t: 'event_runners', k: { event_id: e.id, user_id: r.user_id }, r })),
      after: [...old.filter((r) => ids.includes(r.user_id)).map((r) => ({ t: 'event_runners', k: { event_id: e.id, user_id: r.user_id }, r })),
        ...added.map((u) => ({ t: 'event_runners', k: { event_id: e.id, user_id: u.id }, r: { event_id: e.id, user_id: u.id, added_by: ctx.user.id, added_at: t } })),
        ...removed.map((r) => ({ t: 'event_runners', k: { event_id: e.id, user_id: r.user_id }, r: null }))],
      summary: `${firstName(ctx.user.name)} set the check-in runners for ${e.title}: ${valid.map((u) => firstName(u.name)).join(', ') || 'none'}`,
      undoable: true,
    }),
  ]);
  if (added.length && Date.parse(e.end_at) > Date.now()) {
    ctx.waitUntil(sendSystemNotification(ctx.env, {
      title: "You're running check-in", body: `${e.title} · ${fmtDate(dateKey(e.start_at))} ${e.all_day ? '' : fmtTime(e.start_at)}. Open the event and tap Run check-in.`,
      link: `/?event=${e.id}`, userIds: added.map((u) => u.id), label: `Check-in runners · ${firstName(ctx.user.name)}`,
    }).catch((err) => console.error('runner push', err)));
  }
  return { ok: true };
}

// Where check-in counts: "here" (the runner's phone, for events away from the house), back to the house,
// or (A and B) save this spot as the house for every event.
async function setSpot(ctx) {
  const db = ctx.env.DB;
  const e = await loadEvent(ctx, ctx.params.id);
  if (!(await access(ctx, e)).run) throw new HttpError(403, 'Only people running check-in can set its spot');
  const b = ctx.body;
  if (b.where === 'house') {
    await db.batch([
      db.prepare('UPDATE events SET checkin_lat = NULL, checkin_lng = NULL WHERE id = ?').bind(e.id),
      auditStmt(ctx, { action: 'checkin.spot', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} set ${e.title}'s check-in spot to the house` }),
    ]);
    return { ok: true };
  }
  const lat = num(b.lat, -90, 90), lng = num(b.lng, -180, 180);
  if (lat == null || lng == null) throw new HttpError(400, 'Location is missing. Turn on Location for this app.');
  if (b.where === 'save_house') {
    if (!holds(ctx, 'A', 'B')) throw new HttpError(403, 'Only A and B set where the house is');
    const old = await getSetting(db, 'house_location', '');
    const val = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    await db.batch([
      db.prepare("INSERT INTO settings (key, value) VALUES ('house_location', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(val),
      db.prepare('UPDATE events SET checkin_lat = NULL, checkin_lng = NULL WHERE id = ?').bind(e.id),
      auditStmt(ctx, {
        action: 'checkin.house', entity_type: 'setting', entity_id: 'house_location',
        before: [{ t: 'settings', k: { key: 'house_location' }, r: { key: 'house_location', value: old } }],
        after: [{ t: 'settings', k: { key: 'house_location' }, r: { key: 'house_location', value: val } }],
        summary: `${firstName(ctx.user.name)} saved the house's location for check-in`, undoable: true,
      }),
    ]);
    return { ok: true };
  }
  await db.batch([
    db.prepare('UPDATE events SET checkin_lat = ?, checkin_lng = ? WHERE id = ?').bind(lat, lng, e.id),
    auditStmt(ctx, { action: 'checkin.spot', entity_type: 'event', entity_id: e.id, category_id: e.category_id, summary: `${firstName(ctx.user.name)} set ${e.title}'s check-in spot to where he was standing` }),
  ]);
  return { ok: true };
}

// Events he's running check-in for (today and upcoming), for the Scan screen's "Run check-in" shortcut.
async function myRuns(ctx) {
  const db = ctx.env.DB;
  const t = Date.now();
  const { results } = await db.prepare(
    `SELECT e.id, e.title, e.start_at, e.end_at, e.created_by FROM events e
     WHERE e.deleted_at IS NULL AND e.checkin = 1 AND e.end_at > ? AND e.start_at < ?
       AND (e.created_by = ? OR EXISTS (SELECT 1 FROM event_runners r WHERE r.event_id = e.id AND r.user_id = ?)${holds(ctx, 'A', 'B', 'C', 'D') ? ' OR 1' : ''})
     ORDER BY e.start_at LIMIT 10`
  ).bind(new Date(t - CLEANING_AFTER).toISOString(), new Date(t + 12 * 3600000).toISOString(), ctx.user.id, ctx.user.id).all();
  return results.map((e) => ({ id: e.id, title: e.title, start_at: e.start_at }));
}

export const attendanceRoutes = [
  ['POST', '/api/checkin', checkin],
  ['GET', '/api/checkin/runs', myRuns],
  ['GET', '/api/events/:id/attendance', attendanceView],
  ['GET', '/api/events/:id/checkin/code', code],
  ['PUT', '/api/events/:id/attendance/:user', mark],
  ['PUT', '/api/events/:id/runners', putRunners],
  ['PUT', '/api/events/:id/checkin/spot', setSpot],
];

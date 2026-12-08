// Calendar subscription feed (iCalendar / .ics) so brothers can see chapter events in Google or iPhone Calendar.
// Calendar apps can't send our login cookie, so each brother gets a secret link instead. The feed shows exactly
// what he'd see in the app (exec-only events only for exec) and dies the moment he is deactivated or resets it.
import { HttpError, now, randomToken, bool } from '../../lib.js';
import { loadPerms } from '../../auth.js';
import { visFilter } from './events.js';
import { mineSql } from './extras.js';
import { localToIso, dateKey, addDays, todayKey } from '../../../shared/time.js';

const FEED_PATH = '/api/calendar-feed/';

async function token(db, userId, reset) {
  if (!reset) {
    const row = await db.prepare('SELECT token FROM calendar_feeds WHERE user_id = ?').bind(userId).first();
    if (row) return row.token;
  }
  const t = randomToken(24);
  await db.prepare(
    `INSERT INTO calendar_feeds (user_id, token, created_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at, last_fetched_at = NULL`
  ).bind(userId, t, now()).run();
  return t;
}

const links = (ctx, t) => {
  const url = `${ctx.url.origin}${FEED_PATH}${t}.ics`;
  return { url, webcal: url.replace(/^https?:/, 'webcal:') };
};

async function options(db, userId) {
  const r = await db.prepare('SELECT mine_only, alert_min FROM calendar_feeds WHERE user_id = ?').bind(userId).first();
  return { mine_only: !!(r && r.mine_only), alert_min: r ? r.alert_min : null };
}

async function getLink(ctx) {
  const t = await token(ctx.env.DB, ctx.user.id, false);
  return { ...links(ctx, t), ...(await options(ctx.env.DB, ctx.user.id)) };
}

// "My events only" and an alert before each event. Calendar apps pick it up at their next refresh.
export const ALERTS = [15, 30, 60, 120, 1440];
async function setOptions(ctx) {
  const db = ctx.env.DB;
  const t = await token(db, ctx.user.id, false);
  const a = ctx.body.alert_min;
  const alert = a == null || a === '' ? null : ALERTS.includes(Number(a)) ? Number(a) : null;
  await db.prepare('UPDATE calendar_feeds SET mine_only = ?, alert_min = ? WHERE user_id = ?').bind(bool(ctx.body.mine_only), alert, ctx.user.id).run();
  return { ...links(ctx, t), ...(await options(db, ctx.user.id)) };
}

async function resetLink(ctx) {
  return links(ctx, await token(ctx.env.DB, ctx.user.id, true));
}

async function feed(ctx) {
  const t = ctx.params.token.replace(/\.ics$/, '');
  const db = ctx.env.DB;
  const row = await feedOwner(db, t);
  const perms = await loadPerms(db, row.user_id);
  const v = visFilter(perms.isExec, row.user_id);
  const m = row.mine_only ? mineSql(row.user_id) : { sql: '1', args: [] };
  const today = todayKey();
  const { results } = await db.prepare(
    `SELECT e.*, c.name AS category FROM events e JOIN categories c ON c.id = e.category_id
     WHERE e.deleted_at IS NULL AND e.end_at > ? AND e.start_at < ? AND (${m.sql})${v.sql}
     ORDER BY e.start_at LIMIT 3000`
  ).bind(localToIso(`${addDays(today, -60)}T00:00`), localToIso(`${addDays(today, 400)}T00:00`), ...m.args, ...v.args).all();

  // Note when the link was last used (at most hourly) so a reset can be judged later.
  if (!row.last_fetched_at || Date.now() - Date.parse(row.last_fetched_at) > 3600 * 1000) {
    ctx.waitUntil(db.prepare('UPDATE calendar_feeds SET last_fetched_at = ? WHERE token = ?').bind(now(), t).run());
  }

  return new Response(toIcs(ctx.url.origin, results, row.alert_min), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="delta-chi.ics"',
      'cache-control': 'private, max-age=300',
    },
  });
}

async function feedOwner(db, t) {
  const row = await db.prepare(
    `SELECT f.user_id, f.last_fetched_at, f.mine_only, f.alert_min FROM calendar_feeds f JOIN users u ON u.id = f.user_id
     WHERE f.token = ? AND u.status = 'active' AND u.member = 'active'`
  ).bind(t).first();
  if (!row) throw new HttpError(404, 'Not found');
  return row;
}

// "Add to my calendar" for one event: the phone opens this (no login cookie there either, so it uses his link).
async function oneEvent(ctx) {
  const db = ctx.env.DB;
  const row = await feedOwner(db, ctx.params.token);
  const perms = await loadPerms(db, row.user_id);
  const v = visFilter(perms.isExec, row.user_id);
  const e = await db.prepare(
    `SELECT e.*, c.name AS category FROM events e JOIN categories c ON c.id = e.category_id WHERE e.id = ? AND e.deleted_at IS NULL${v.sql}`
  ).bind(Number(ctx.params.id), ...v.args).first();
  if (!e) throw new HttpError(404, 'Event not found');
  return new Response(toIcs(ctx.url.origin, [e], e.reminder_min || 60, true), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `inline; filename="event-${e.id}.ics"`,
      'cache-control': 'private, no-store',
    },
  });
}

// ---- iCalendar formatting (RFC 5545) ----

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utc = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const day = (key) => key.replace(/-/g, '');

// Lines longer than 75 bytes must be folded onto continuation lines that start with a space.
const enc = new TextEncoder();
function fold(line) {
  let out = '', cur = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 74) { out += cur + '\r\n '; cur = ''; n = 1; }
    cur += ch;
    n += b;
  }
  return out + cur;
}

function vevent(origin, e, alertMin) {
  const lines = ['BEGIN:VEVENT', `UID:event-${e.id}@deltachi`, `DTSTAMP:${utc(e.updated_at || e.created_at)}`];
  if (e.all_day) {
    const start = dateKey(e.start_at);
    let end = dateKey(e.end_at);
    if (end <= start) end = addDays(start, 1);
    lines.push(`DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(end)}`);
  } else {
    lines.push(`DTSTART:${utc(e.start_at)}`, `DTEND:${utc(e.end_at)}`);
  }
  lines.push(`SUMMARY:${esc((e.is_deadline ? 'Deadline: ' : '') + e.title)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  const about = [
    e.category,
    e.mandatory ? `Mandatory${e.fine_amount ? ` · $${e.fine_amount} fine` : ''}` : 'Optional',
    e.visibility === 'exec' ? 'Exec only' : e.people ? 'Specific people' : null,
  ].filter(Boolean).join(' · ');
  lines.push(`DESCRIPTION:${esc([about, e.description].filter(Boolean).join('\n\n'))}`);
  lines.push(`CATEGORIES:${esc(e.category)}`, `URL:${origin}/calendar?event=${e.id}`);
  if (alertMin && !e.all_day) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${alertMin}M`, 'END:VALARM');
  lines.push('END:VEVENT');
  return lines;
}

function toIcs(origin, events, alertMin, single) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Delta Chi Florida//Chapter Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(single ? [] : ['X-WR-CALNAME:Delta Chi', 'X-WR-CALDESC:Florida Chapter of Delta Chi', 'X-WR-TIMEZONE:America/New_York',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H']),
    ...events.flatMap((e) => vevent(origin, e, alertMin)),
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export const feedRoutes = [
  ['GET', '/api/me/calendar-link', getLink],
  ['POST', '/api/me/calendar-link/reset', resetLink],
  ['PUT', '/api/me/calendar-link', setOptions],
  ['GET', '/api/calendar-feed/:token/event/:id', oneEvent, { public: true }],
  ['GET', '/api/calendar-feed/:token', feed, { public: true }],
];

// Calendar subscription feed (iCalendar / .ics) so brothers can see chapter events in Google or iPhone Calendar.
// Calendar apps can't send our login cookie, so each brother gets a secret link instead. The feed shows exactly
// what he'd see in the app (exec-only events only for exec) and dies the moment he is deactivated or resets it.
import { HttpError, now, randomToken } from '../../lib.js';
import { loadPerms } from '../../auth.js';
import { visFilter } from './events.js';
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

async function getLink(ctx) {
  return links(ctx, await token(ctx.env.DB, ctx.user.id, false));
}

async function resetLink(ctx) {
  return links(ctx, await token(ctx.env.DB, ctx.user.id, true));
}

async function feed(ctx) {
  const t = ctx.params.token.replace(/\.ics$/, '');
  const db = ctx.env.DB;
  const row = await db.prepare(
    `SELECT f.user_id, f.last_fetched_at FROM calendar_feeds f JOIN users u ON u.id = f.user_id
     WHERE f.token = ? AND u.status = 'active' AND u.member = 'active'`
  ).bind(t).first();
  if (!row) throw new HttpError(404, 'Not found');

  const perms = await loadPerms(db, row.user_id);
  const v = visFilter(perms.isExec, row.user_id);
  const today = todayKey();
  const { results } = await db.prepare(
    `SELECT e.*, c.name AS category FROM events e JOIN categories c ON c.id = e.category_id
     WHERE e.deleted_at IS NULL AND e.end_at > ? AND e.start_at < ?${v.sql}
     ORDER BY e.start_at LIMIT 3000`
  ).bind(localToIso(`${addDays(today, -60)}T00:00`), localToIso(`${addDays(today, 400)}T00:00`), ...v.args).all();

  // Note when the link was last used (at most hourly) so a reset can be judged later.
  if (!row.last_fetched_at || Date.now() - Date.parse(row.last_fetched_at) > 3600 * 1000) {
    ctx.waitUntil(db.prepare('UPDATE calendar_feeds SET last_fetched_at = ? WHERE token = ?').bind(now(), t).run());
  }

  return new Response(toIcs(ctx.url.origin, results), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="delta-chi.ics"',
      'cache-control': 'private, max-age=300',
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

function vevent(origin, e) {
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
  lines.push(`CATEGORIES:${esc(e.category)}`, `URL:${origin}/calendar?event=${e.id}`, 'END:VEVENT');
  return lines;
}

function toIcs(origin, events) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Delta Chi Florida//Chapter Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Delta Chi', 'X-WR-CALDESC:Florida Chapter of Delta Chi', 'X-WR-TIMEZONE:America/New_York',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ...events.flatMap((e) => vevent(origin, e)),
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export const feedRoutes = [
  ['GET', '/api/me/calendar-link', getLink],
  ['POST', '/api/me/calendar-link/reset', resetLink],
  ['GET', '/api/calendar-feed/:token', feed, { public: true }],
];

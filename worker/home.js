import { now, firstName } from './lib.js';
import { myEvents, cleaningFor } from './apps/calendar/extras.js';
import { openPollCount } from './apps/calendar/polls.js';
import { announceBadges } from './apps/announce/announce.js';
import { finesDue } from './money.js';
import { todayKey, startOfWeek, addDays, localToIso } from '../shared/time.js';

// Data for the main app's Home: the announcements area and the Your week card.
// The week of events comes from /api/events (cached on the phone so Home works without signal).

// Your week: what this brother has to do this week (Monday to Sunday). Later phases add cleaning sign-ups,
// expected events and fines here. Events = mandatory ones meant for him, ones he was picked for, sober monitor shifts and Yes answers.
export async function weekData(ctx) {
  const db = ctx.env.DB, u = ctx.user;
  const from = startOfWeek(todayKey());
  const to = addDays(from, 7);
  const [events, cleaning, waiting, repairs, fines] = await Promise.all([
    myEvents(db, ctx.perms, u.id, now(), localToIso(`${to}T00:00`), 50),
    cleaningFor(ctx),
    openPollCount(db, u.id),
    db.prepare("SELECT id, body FROM housing_repairs WHERE status = 'open' AND assigned_to = ? ORDER BY created_at").bind(u.id).all(),
    finesDue(db, u.id),
  ]);
  return { from, to, events, cleaning, waiting, repairs: repairs.results, fines };
}

async function week(ctx) {
  if (ctx.user.member !== 'active') return null;
  return weekData(ctx);
}

async function home(ctx) {
  if (ctx.user.member !== 'active') return { important: [], bulletin: null, week: null };
  const db = ctx.env.DB, u = ctx.user;
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const role = '(SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = p.created_by ORDER BY r.sort LIMIT 1)';
  const [imp, bul, badges, wk] = await Promise.all([
    db.prepare(
      `SELECT p.id, p.title, p.body, p.ack, p.created_at, p.created_by, a.name AS author, ${role} AS role,
              s.seen_at, s.acked_at
       FROM posts p LEFT JOIN users a ON a.id = p.created_by LEFT JOIN post_seen s ON s.post_id = p.id AND s.user_id = ?
       WHERE p.board = 'important' AND p.deleted_at IS NULL AND p.created_at > ? ORDER BY p.created_at DESC LIMIT 10`
    ).bind(u.id, since).all(),
    db.prepare(
      `SELECT p.id, p.title, p.created_at, p.pinned_at, a.name AS author, ${role} AS role
       FROM posts p LEFT JOIN users a ON a.id = p.created_by
       WHERE p.board = 'bulletin' AND p.deleted_at IS NULL ORDER BY (p.pinned_at IS NULL), p.pinned_at DESC, p.created_at DESC LIMIT 6`
    ).all(),
    announceBadges(db, u),
    weekData(ctx),
  ]);
  // The newest Important post always shows; older ones only while he hasn't seen them (3 at most).
  const important = imp.results.filter((p, i) => i === 0 || (!p.seen_at && p.created_by !== u.id)).slice(0, 3).map((p) => ({
    id: p.id, title: p.title, body: p.body, ack: !!p.ack, my_ack: !!p.acked_at, seen: !!p.seen_at || p.created_by === u.id,
    created_at: p.created_at, author: p.author ? firstName(p.author) : null, role: p.role,
  }));
  // Bulletin row: pinned posts, then the newest post that isn't pinned.
  const pinned = bul.results.filter((p) => p.pinned_at);
  const latest = bul.results.find((p) => !p.pinned_at);
  const items = [...pinned, ...(latest ? [latest] : [])].map((p) => ({
    id: p.id, title: p.title, pinned: !!p.pinned_at, created_at: p.created_at, author: p.author ? firstName(p.author) : null, role: p.role,
  }));
  return { important, bulletin: { items, new: badges.bulletin }, week: wk };
}

export const homeRoutes = [
  ['GET', '/api/home', home],
  ['GET', '/api/me/week', week],
];

import { HttpError, now, str, int, bool, auditStmt, firstName, getSetting, isLimited, bump } from '../../lib.js';
import { photoUrl } from '../../auth.js';
import { holds } from '../../members.js';
import { insertPoll, pollViews } from '../calendar/polls.js';
import { sendSystemNotification } from '../../notify.js';
import { todayKey, dateKey } from '../../../shared/time.js';

// Announcements: two boards.
// - Important: only whoever holds A or B posts; every post pushes every active brother. Optional Got it, and a seen count for A and B.
// - Bulletin: anyone holding a position, plus brothers A or B add, posts freely. No pushes, except one reminder
//   when a brother leaves 3+ posts unseen for `bulletin_nudge_hours` (cron below).
// A and B edit, delete and pin anything (3 pins per board); posters edit and delete their own.

const BOARDS = ['important', 'bulletin'];
const MAX_PINS = 3;
const BULLETIN_DAYS = 14;
const LINK_RE = /^https?:\/\/[^\s]+$|^\/[^\s]*$/;

const isAB = (ctx) => holds(ctx, 'A', 'B');

export async function canBulletin(ctx) {
  if (isAB(ctx) || ctx.perms.pos.size > 0) return true;
  return !!(await ctx.env.DB.prepare('SELECT 1 FROM bulletin_posters WHERE user_id = ?').bind(ctx.user.id).first());
}

async function canPost(ctx, board) {
  return board === 'important' ? isAB(ctx) : canBulletin(ctx);
}

const board = (v) => {
  if (!BOARDS.includes(v)) throw new HttpError(400, 'Unknown board');
  return v;
};

// Unseen counts for the badges in /api/me.
export async function announceBadges(db, u) {
  const since = new Date(Date.now() - BULLETIN_DAYS * 86400000).toISOString();
  const r = await db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM posts p WHERE p.board = 'important' AND p.deleted_at IS NULL AND p.created_at > ?1 AND p.created_by IS NOT ?2
          AND NOT EXISTS (SELECT 1 FROM post_seen s WHERE s.post_id = p.id AND s.user_id = ?2)) AS important,
       (SELECT COUNT(*) FROM posts p WHERE p.board = 'bulletin' AND p.deleted_at IS NULL AND p.created_by IS NOT ?2
          AND p.created_at > MAX(?3, COALESCE(?4, ''))) AS bulletin`
  ).bind(since, u.id, u.created_at, u.bulletin_seen_at || null).first();
  return { important: r.important, bulletin: r.bulletin };
}

async function shape(ctx, rows) {
  if (!rows.length) return [];
  const db = ctx.env.DB;
  const ab = isAB(ctx);
  const ids = rows.map((p) => p.id);
  const authors = [...new Set(rows.map((p) => p.created_by).filter(Boolean))];
  const pollIds = rows.map((p) => p.poll_id).filter(Boolean);
  // One JSON value per list: D1 allows at most 100 bound values in a query.
  const IN = '(SELECT value FROM json_each(?))', js = (a) => JSON.stringify(a);
  const [users, roles, seen, polls, total] = await Promise.all([
    authors.length ? db.prepare(`SELECT id, name, photo_version, (photo IS NOT NULL) AS has_photo FROM users WHERE id IN ${IN}`).bind(js(authors)).all() : { results: [] },
    authors.length ? db.prepare(`SELECT ur.user_id, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id IN ${IN} ORDER BY r.sort`).bind(js(authors)).all() : { results: [] },
    db.prepare(`SELECT post_id, user_id, acked_at, answer FROM post_seen WHERE post_id IN ${IN}`).bind(js(ids)).all(),
    pollIds.length ? pollViews(ctx, `p.id IN ${IN} AND p.deleted_at IS NULL`, [js(pollIds)]) : [],
    ab ? db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active' AND member = 'active'").first() : null,
  ]);
  const today = todayKey();
  // Bulletin "new" = posted since he last opened it.
  const bulletinBase = [ctx.user.created_at, ctx.user.bulletin_seen_at || ''].sort().pop();
  return rows.map((p) => {
    const u = users.results.find((x) => x.id === p.created_by);
    const role = roles.results.find((x) => x.user_id === p.created_by);
    const ps = seen.results.filter((s) => s.post_id === p.id);
    const mine = ps.find((s) => s.user_id === ctx.user.id);
    const own = p.created_by === ctx.user.id;
    return {
      id: p.id, board: p.board, title: p.title, body: p.body, link: p.link,
      photo_url: p.has_photo ? `/api/posts/${p.id}/photo?v=${p.photo_version}` : null,
      poll: p.poll_id ? polls.find((x) => x.id === p.poll_id) || null : null,
      ack: !!p.ack, rsvp: !!p.rsvp, my_answer: mine ? mine.answer || null : null, newsletter: !!p.newsletter, today_newsletter: !!p.newsletter && dateKey(p.created_at) === today,
      pinned: !!p.pinned_at, created_at: p.created_at, edited_at: p.edited_at,
      author: u ? { id: u.id, name: u.name, photo_url: photoUrl(u), role: role ? role.name : null } : null,
      my_ack: !!(mine && mine.acked_at), seen: own || (p.board === 'bulletin' ? p.created_at <= bulletinBase : !!mine),
      can_edit: own || ab, can_pin: ab,
      // Only A and B see how many brothers saw an Important post and tapped Got it.
      stats: ab && p.board === 'important' ? {
        seen: ps.length, acked: ps.filter((s) => s.acked_at).length, total: total.n,
        yes: ps.filter((s) => s.answer === 'yes').length, no: ps.filter((s) => s.answer === 'no').length,
      } : undefined,
    };
  });
}

async function list(ctx) {
  const db = ctx.env.DB;
  const b = board(ctx.url.searchParams.get('board'));
  const before = ctx.url.searchParams.get('before');
  let rows;
  let more = false;
  if (b === 'important') {
    rows = (await db.prepare("SELECT * FROM posts WHERE board = 'important' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60").all()).results;
  } else if (before) {
    // Load more: the next 20 older posts.
    if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(before)) throw new HttpError(400, 'Bad date');
    rows = (await db.prepare("SELECT * FROM posts WHERE board = 'bulletin' AND deleted_at IS NULL AND pinned_at IS NULL AND created_at < ? ORDER BY created_at DESC LIMIT 21")
      .bind(before).all()).results;
    more = rows.length > 20;
    rows = rows.slice(0, 20);
  } else {
    const since = new Date(Date.now() - BULLETIN_DAYS * 86400000).toISOString();
    rows = (await db.prepare("SELECT * FROM posts WHERE board = 'bulletin' AND deleted_at IS NULL AND (pinned_at IS NOT NULL OR created_at > ?) ORDER BY created_at DESC LIMIT 200")
      .bind(since).all()).results;
    const older = await db.prepare("SELECT 1 FROM posts WHERE board = 'bulletin' AND deleted_at IS NULL AND pinned_at IS NULL AND created_at <= ? LIMIT 1").bind(since).first();
    more = !!older;
  }
  const posts = await shape(ctx, rows);
  // Pinned first (newest pin on top), then today's Monday newsletter, then newest first.
  posts.sort((x, y) => (y.pinned - x.pinned) || (y.today_newsletter - x.today_newsletter) || y.created_at.localeCompare(x.created_at));
  return { posts, more, can_post: await canPost(ctx, b), can_manage: isAB(ctx) };
}

async function readPost(ctx, existing) {
  const b = ctx.body;
  const title = str(b.title, 'Title', { min: 2, max: 120 });
  const body = str(b.body ?? '', 'Message', { max: 4000 });
  const link = b.link ? str(b.link, 'Link', { max: 500 }).trim() : null;
  if (link && !LINK_RE.test(link)) throw new HttpError(400, 'The link must start with https://');
  let photo;
  if (b.photo === null) photo = null;
  else if (b.photo !== undefined) {
    if (typeof b.photo !== 'string' || b.photo.length > 700000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.photo)) {
      throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP under 500 KB');
    }
    photo = b.photo;
  }
  const brd = existing ? existing.board : board(b.board);
  return {
    board: brd, title, body, link, photo,
    ack: brd === 'important' ? bool(b.ack) : 0,
    rsvp: brd === 'important' ? bool(b.rsvp) : 0,
    newsletter: brd === 'important' ? bool(b.newsletter) : 0,
  };
}

async function create(ctx) {
  const db = ctx.env.DB;
  const f = await readPost(ctx);
  if (!(await canPost(ctx, f.board))) {
    throw new HttpError(403, f.board === 'important' ? 'Only A and B post Important announcements' : "You can't post on the Bulletin yet. Ask A or B.");
  }
  const key = `post:${ctx.user.id}`;
  if (await isLimited(db, key, 30, 3600)) throw new HttpError(429, 'Too many posts. Try again in a bit.');
  // Optional poll, attached to this post (polls move here from the Calendar).
  const pollId = ctx.body.poll ? await insertPoll(ctx, ctx.body.poll) : null;
  const t = now();
  const p = await db.prepare(
    `INSERT INTO posts (board, title, body, link, poll_id, has_photo, photo_version, ack, rsvp, newsletter, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(f.board, f.title, f.body, f.link, pollId, f.photo ? 1 : 0, f.photo ? 1 : 0, f.ack, f.rsvp, f.newsletter, ctx.user.id, t).first();
  await db.batch([
    ...(f.photo ? [db.prepare('INSERT INTO post_photos (post_id, data) VALUES (?, ?)').bind(p.id, f.photo)] : []),
    auditStmt(ctx, {
      action: 'post.create', entity_type: 'post', entity_id: p.id, undoable: true,
      before: [{ t: 'posts', k: { id: p.id }, r: null }], after: [{ t: 'posts', k: { id: p.id }, r: p }],
      summary: `${firstName(ctx.user.name)} posted "${f.title}" on ${f.board === 'important' ? 'Important' : 'the Bulletin'}`,
    }),
  ]);
  await bump(db, key, 3600);
  if (f.board === 'important') {
    const { results } = await db.prepare("SELECT id FROM users WHERE status = 'active' AND member = 'active' AND id != ?").bind(ctx.user.id).all();
    const send = sendSystemNotification(ctx.env, {
      title: f.title, body: f.body.slice(0, 180) || 'Tap to read.', link: `/?post=${p.id}`, userIds: results.map((r) => r.id), label: 'Everyone',
    });
    if (ctx.waitUntil) ctx.waitUntil(send); else await send;
  }
  return { id: p.id };
}

async function loadPost(ctx) {
  const p = await ctx.env.DB.prepare('SELECT * FROM posts WHERE id = ? AND deleted_at IS NULL').bind(int(ctx.params.id, 'id')).first();
  if (!p) throw new HttpError(404, 'That post was removed');
  return p;
}

async function update(ctx) {
  const db = ctx.env.DB;
  const p = await loadPost(ctx);
  if (p.created_by !== ctx.user.id && !isAB(ctx)) throw new HttpError(403, 'Only the poster, A and B can edit this');
  const f = await readPost(ctx, p);
  const photoChange = f.photo !== undefined;
  const after = {
    ...p, title: f.title, body: f.body, link: f.link, ack: f.ack, rsvp: f.rsvp, newsletter: f.newsletter, edited_at: now(),
    has_photo: photoChange ? (f.photo ? 1 : 0) : p.has_photo, photo_version: p.photo_version + (photoChange ? 1 : 0),
  };
  await db.batch([
    db.prepare('UPDATE posts SET title = ?, body = ?, link = ?, ack = ?, rsvp = ?, newsletter = ?, edited_at = ?, has_photo = ?, photo_version = ? WHERE id = ?')
      .bind(after.title, after.body, after.link, after.ack, after.rsvp, after.newsletter, after.edited_at, after.has_photo, after.photo_version, p.id),
    ...(photoChange ? [db.prepare('DELETE FROM post_photos WHERE post_id = ?').bind(p.id)] : []),
    ...(f.photo ? [db.prepare('INSERT INTO post_photos (post_id, data) VALUES (?, ?)').bind(p.id, f.photo)] : []),
    auditStmt(ctx, {
      action: 'post.edit', entity_type: 'post', entity_id: p.id, undoable: !photoChange,
      before: [{ t: 'posts', k: { id: p.id }, r: p }], after: [{ t: 'posts', k: { id: p.id }, r: after }],
      summary: `${firstName(ctx.user.name)} edited the post "${f.title}"`,
    }),
  ]);
  return { ok: true };
}

async function remove(ctx) {
  const db = ctx.env.DB;
  const p = await loadPost(ctx);
  if (p.created_by !== ctx.user.id && !isAB(ctx)) throw new HttpError(403, 'Only the poster, A and B can delete this');
  const t = now();
  await db.batch([
    db.prepare('UPDATE posts SET deleted_at = ?, pinned_at = NULL WHERE id = ?').bind(t, p.id),
    auditStmt(ctx, {
      action: 'post.delete', entity_type: 'post', entity_id: p.id, undoable: true,
      before: [{ t: 'posts', k: { id: p.id }, r: p }], after: [{ t: 'posts', k: { id: p.id }, r: { ...p, deleted_at: t, pinned_at: null } }],
      summary: `${firstName(ctx.user.name)} deleted the post "${p.title}"`,
    }),
  ]);
  return { ok: true };
}

async function pin(ctx) {
  if (!isAB(ctx)) throw new HttpError(403, 'Only A and B pin posts');
  const db = ctx.env.DB;
  const p = await loadPost(ctx);
  const on = !!ctx.body.on;
  if (on && !p.pinned_at) {
    const n = await db.prepare('SELECT COUNT(*) AS n FROM posts WHERE board = ? AND pinned_at IS NOT NULL AND deleted_at IS NULL').bind(p.board).first();
    if (n.n >= MAX_PINS) throw new HttpError(400, `Only ${MAX_PINS} posts can be pinned. Unpin one first.`);
  }
  const val = on ? now() : null;
  await db.batch([
    db.prepare('UPDATE posts SET pinned_at = ? WHERE id = ?').bind(val, p.id),
    auditStmt(ctx, {
      action: on ? 'post.pin' : 'post.unpin', entity_type: 'post', entity_id: p.id, undoable: true,
      before: [{ t: 'posts', k: { id: p.id }, r: p }], after: [{ t: 'posts', k: { id: p.id }, r: { ...p, pinned_at: val } }],
      summary: `${firstName(ctx.user.name)} ${on ? 'pinned' : 'unpinned'} "${p.title}"`,
    }),
  ]);
  return { ok: true };
}

async function ack(ctx) {
  const p = await loadPost(ctx);
  const t = now();
  await ctx.env.DB.prepare(
    `INSERT INTO post_seen (post_id, user_id, seen_at, acked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET acked_at = COALESCE(acked_at, excluded.acked_at)`
  ).bind(p.id, ctx.user.id, t, t).run();
  return { ok: true };
}

// "Can you make it?" on an Important post.
async function answer(ctx) {
  const p = await loadPost(ctx);
  if (!p.rsvp) throw new HttpError(400, "This post isn't asking");
  const a = ctx.body.answer === 'yes' || ctx.body.answer === 'no' ? ctx.body.answer : null;
  if (!a) throw new HttpError(400, 'Answer yes or no');
  const t = now();
  await ctx.env.DB.prepare(
    `INSERT INTO post_seen (post_id, user_id, seen_at, answer) VALUES (?, ?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET answer = excluded.answer`
  ).bind(p.id, ctx.user.id, t, a).run();
  return { ok: true, answer: a };
}

// A and B: who said yes, who said no, and who hasn't answered.
async function waiting(ctx) {
  if (!isAB(ctx)) throw new HttpError(403, 'Only A and B see this');
  const p = await loadPost(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.name, s.answer FROM users u LEFT JOIN post_seen s ON s.post_id = ? AND s.user_id = u.id
     WHERE u.status = 'active' AND u.member = 'active' ORDER BY u.name COLLATE NOCASE`
  ).bind(p.id).all();
  const pick = (f) => results.filter(f).map((u) => u.name || 'Someone');
  return { yes: pick((u) => u.answer === 'yes'), no: pick((u) => u.answer === 'no'), waiting: pick((u) => !u.answer) };
}

// Opening a board: Important marks its recent posts seen; Bulletin stamps when he last opened it (clears the reminder).
async function seen(ctx) {
  const db = ctx.env.DB;
  const b = board(ctx.body.board);
  const t = now();
  if (b === 'important') {
    const since = new Date(Date.now() - BULLETIN_DAYS * 86400000).toISOString();
    await db.prepare(
      `INSERT OR IGNORE INTO post_seen (post_id, user_id, seen_at)
       SELECT id, ?, ? FROM posts WHERE board = 'important' AND deleted_at IS NULL AND created_at > ?`
    ).bind(ctx.user.id, t, since).run();
  } else {
    await db.prepare('UPDATE users SET bulletin_seen_at = ? WHERE id = ?').bind(t, ctx.user.id).run();
  }
  return { ok: true };
}

async function photo(ctx) {
  const row = await ctx.env.DB.prepare('SELECT d.data FROM post_photos d JOIN posts p ON p.id = d.post_id WHERE d.post_id = ? AND p.deleted_at IS NULL')
    .bind(int(ctx.params.id, 'id')).first();
  if (!row) throw new HttpError(404, 'No photo');
  const [, type, b64] = row.data.match(/^data:([^;]+);base64,(.*)$/);
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' } });
}

// ---------- who can post on the Bulletin ----------

async function posters(ctx) {
  if (!isAB(ctx)) throw new HttpError(403, 'Only A and B manage this');
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.name, u.photo_version, (u.photo IS NOT NULL) AS has_photo, b.added_at FROM bulletin_posters b JOIN users u ON u.id = b.user_id
     WHERE u.status = 'active' ORDER BY u.name`
  ).all();
  return results.map((u) => ({ id: u.id, name: u.name, photo_url: photoUrl(u), added_at: u.added_at }));
}

async function setPoster(ctx) {
  if (!isAB(ctx)) throw new HttpError(403, 'Only A and B manage this');
  const db = ctx.env.DB;
  const userId = int(ctx.body.user_id, 'Brother');
  const on = !!ctx.body.on;
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const before = await db.prepare('SELECT * FROM bulletin_posters WHERE user_id = ?').bind(userId).first();
  const row = on ? before || { user_id: userId, added_by: ctx.user.id, added_at: now() } : null;
  await db.batch([
    on ? db.prepare('INSERT OR IGNORE INTO bulletin_posters (user_id, added_by, added_at) VALUES (?, ?, ?)').bind(userId, row.added_by, row.added_at)
      : db.prepare('DELETE FROM bulletin_posters WHERE user_id = ?').bind(userId),
    auditStmt(ctx, {
      action: on ? 'bulletin.allow' : 'bulletin.disallow', entity_type: 'user', entity_id: userId, undoable: true,
      before: [{ t: 'bulletin_posters', k: { user_id: userId }, r: before || null }], after: [{ t: 'bulletin_posters', k: { user_id: userId }, r: row }],
      summary: `${firstName(ctx.user.name)} ${on ? 'let' : 'stopped'} ${u.name} ${on ? 'post' : 'posting'} on the Bulletin`,
    }),
  ]);
  return { ok: true };
}

// ---------- cron: the Bulletin reminder ----------

// Once a brother has 3+ unseen Bulletin posts, a timer starts at the third one. If he still hasn't opened the
// Bulletin when it runs out, he gets one push. Opening the Bulletin clears it; a push restarts the timer.
export async function bulletinCron(env) {
  const db = env.DB;
  const hours = Number(await getSetting(db, 'bulletin_nudge_hours', '48')) || 48;
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ results: posts }, { results: users }] = await db.batch([
    db.prepare("SELECT created_by, created_at FROM posts WHERE board = 'bulletin' AND deleted_at IS NULL AND created_at > ? ORDER BY created_at").bind(since),
    db.prepare("SELECT id, created_at, bulletin_seen_at, bulletin_nudged_at FROM users WHERE status = 'active' AND member = 'active'"),
  ]);
  if (posts.length < 3) return;
  const t = Date.now();
  const due = [];
  for (const u of users) {
    const base = [u.created_at, u.bulletin_seen_at || ''].sort().pop();
    const unseen = posts.filter((p) => p.created_at > base && p.created_by !== u.id);
    if (unseen.length < 3) continue;
    let start = unseen[2].created_at;
    if (u.bulletin_nudged_at && u.bulletin_nudged_at > start) start = u.bulletin_nudged_at;
    if (t - Date.parse(start) >= hours * 3600000) due.push({ id: u.id, n: unseen.length });
  }
  if (!due.length) return;
  const stamp = now();
  for (let i = 0; i < due.length; i += 90) {
    const chunk = due.slice(i, i + 90).map((d) => d.id);
    await db.prepare(`UPDATE users SET bulletin_nudged_at = ? WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(stamp, ...chunk).run();
  }
  // One notification per count, so "5 new" and "3 new" read right.
  const byN = {};
  due.forEach((d) => { (byN[d.n] = byN[d.n] || []).push(d.id); });
  for (const [n, ids] of Object.entries(byN)) {
    await sendSystemNotification(env, { title: `${n} new on the bulletin`, body: 'Open Announcements to catch up.', link: '/?tab=bulletin', userIds: ids, label: 'Bulletin reminder' });
  }
}

export const announceRoutes = [
  ['GET', '/api/posts', list],
  ['POST', '/api/posts', create],
  ['POST', '/api/posts/seen', seen],
  ['PUT', '/api/posts/:id', update],
  ['DELETE', '/api/posts/:id', remove],
  ['POST', '/api/posts/:id/pin', pin],
  ['POST', '/api/posts/:id/ack', ack],
  ['POST', '/api/posts/:id/answer', answer],
  ['GET', '/api/posts/:id/waiting', waiting],
  ['GET', '/api/posts/:id/photo', photo],
  ['GET', '/api/bulletin/posters', posters],
  ['PUT', '/api/bulletin/posters', setPoster],
];

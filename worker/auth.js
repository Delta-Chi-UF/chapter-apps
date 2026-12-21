import {
  HttpError, now, str, int, email as emailOf, checkPasswordStrength, hashPassword, verifyPassword, DUMMY_HASH,
  randomToken, sha256Hex, isLimited, bump, clearLimit, auditStmt, getSetting,
} from './lib.js';
import { rushRole } from './apps/rush/rush.js';
import { housingLevel } from './apps/housing/housing.js';
import { sendSystemNotification, adminUserIds } from './notify.js';
import { openPollCount } from './apps/calendar/polls.js';
import { deltadieBadge } from './apps/deltadie/deltadie.js';
import { setupState, profileFields } from './members.js';
import { announceBadges, canBulletin } from './apps/announce/announce.js';
import { currentAlarm, alarmView } from './alarm.js';
import { bannersFor } from './apps/calendar/extras.js';
import { moneyMe, holderIds } from './fines.js';
import { requestsMe } from './apps/requests/requests.js';
import { concernsMe, concernsOpen } from './apps/requests/concerns.js';
import { treeMe } from './apps/tree/tree.js';
import { ridesMe } from './apps/rides/rides.js';

const COOKIE = '__Secure-dc_session';
const YEAR = 365 * 24 * 3600;
const RENEW_AFTER_MS = 60 * 60 * 1000;
const RESET_TTL_DAYS = 7;

export function sessionCookie(env, token, maxAge = YEAR) {
  const domain = env.COOKIE_DOMAIN ? `; Domain=${env.COOKIE_DOMAIN}` : '';
  return `${COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax${domain}`;
}

function readCookie(req) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Secure-dc_session=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

const USER_COLS = 'u.id, u.email, u.name, u.photo_version, (u.photo IS NOT NULL) AS has_photo, u.grad_year, u.pledge_class, u.pledge_class_id, u.phone, u.status, u.member, u.setup_round, u.notify_enabled, u.created_at, u.bulletin_seen_at';

export async function loadPerms(db, userId) {
  const { results } = await db.prepare(
    `SELECT r.id, r.key, r.name, r.is_admin, r.can_poll, r.enabled, r.is_exec,
            (SELECT group_concat(category_id) FROM role_categories rc WHERE rc.role_id = r.id) AS cats
     FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.sort`
  ).bind(userId).all();
  const editCats = new Set();
  for (const r of results) if (r.enabled && r.cats) r.cats.split(',').forEach((c) => editCats.add(Number(c)));
  // The F (Risk Manager) can edit any event. It's his own right, separate from his Calendar category switch.
  if (results.some((r) => r.key === 'F')) {
    (await db.prepare('SELECT id FROM categories').all()).results.forEach((c) => editCats.add(c.id));
  }
  return {
    roles: results.map((r) => ({ id: r.id, key: r.key, name: r.name, enabled: !!r.enabled })),
    // Positions held, whatever their Calendar edit switch says. Rights tied to a position (A and B set member status,
    // F edits any event, C runs fines, D sees budgets) check this, like Pool moderators do.
    pos: new Set(results.map((r) => r.key)),
    isExec: results.some((r) => r.is_exec),
    admin: results.some((r) => r.is_admin && r.enabled),
    canPoll: results.some((r) => r.can_poll && r.enabled),
    editCats,
  };
}

export async function loadSession(ctx) {
  const token = readCookie(ctx.req);
  if (!token) return;
  const id = await sha256Hex(token);
  const db = ctx.env.DB;
  const row = await db.prepare(
    `SELECT s.last_seen_at, ${USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ? AND u.status = 'active'`
  ).bind(id, now()).first();
  if (!row) {
    ctx.setCookie = sessionCookie(ctx.env, '', 0);
    return;
  }
  ctx.sessionId = id;
  const { last_seen_at, ...user } = row;
  ctx.user = user;
  ctx.perms = await loadPerms(db, user.id);
  // On the old calendar address: note that he's still here (at most once an hour), so Admin can see who has to move.
  if (ctx.env.LEGACY === '1') {
    await db.prepare('UPDATE users SET legacy_seen_at = ? WHERE id = ? AND (legacy_seen_at IS NULL OR legacy_seen_at < ?)')
      .bind(now(), user.id, new Date(Date.now() - 3600000).toISOString()).run();
  }
  // Sliding expiry: every time the app is opened the year restarts.
  if (Date.now() - Date.parse(last_seen_at) > RENEW_AFTER_MS) {
    const expires = new Date(Date.now() + YEAR * 1000).toISOString();
    await db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').bind(now(), expires, id).run();
    ctx.setCookie = sessionCookie(ctx.env, token);
  }
}

async function createSession(ctx, userId, deviceLabel) {
  const token = randomToken();
  const t = now();
  await ctx.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, device_label) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(await sha256Hex(token), userId, t, t, new Date(Date.now() + YEAR * 1000).toISOString(),
    (deviceLabel || '').slice(0, 120) || null).run();
  ctx.setCookie = sessionCookie(ctx.env, token);
}

const deviceLabel = (ctx) => (ctx.req.headers.get('user-agent') || '').slice(0, 120);

// ---------- routes ----------

async function login(ctx) {
  const db = ctx.env.DB;
  const e = String(ctx.body.email || '').trim().toLowerCase();
  const pw = String(ctx.body.password || '');
  const ek = `login:e:${e}`, ik = `login:ip:${ctx.ip}`;
  // Only failed logins count. Everyone at the house shares one Wi-Fi address, so that cap is high.
  if (await isLimited(db, ek, 5, 900) || await isLimited(db, ik, 100, 900)) {
    throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.');
  }
  const user = e ? await db.prepare('SELECT id, password_hash, status FROM users WHERE email = ?').bind(e).first() : null;
  const ok = (await verifyPassword(pw, user ? user.password_hash : DUMMY_HASH)) && user && user.status === 'active';
  if (!ok) {
    await Promise.all([bump(db, ek, 900), bump(db, ik, 900)]);
    // Someone who asked to join gets a clear answer, but only with the password they picked.
    if (!user && e) {
      const req = await db.prepare("SELECT password_hash FROM join_requests WHERE email = ? AND status = 'pending'").bind(e).first();
      if (req && await verifyPassword(pw, req.password_hash)) {
        throw new HttpError(403, "Exec hasn't approved your request yet. You'll be able to log in once A, B or C does.");
      }
    }
    throw new HttpError(401, 'Email or password is incorrect.');
  }
  await clearLimit(db, ek);
  await createSession(ctx, user.id, deviceLabel(ctx));
  return { ok: true };
}

async function signup(ctx) {
  const db = ctx.env.DB;
  const ik = `signup:ip:${ctx.ip}`;
  if (await isLimited(db, ik, 40, 3600)) throw new HttpError(429, 'Too many attempts. Wait a bit and try again.');
  await bump(db, ik, 3600);
  const e = emailOf(ctx.body.email);
  checkPasswordStrength(ctx.body.password);
  if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(e).first()) {
    throw new HttpError(400, 'That email already has an account. Log in instead.');
  }
  // An email invite from exec is already approved, so the account is made right away.
  const invite = await db.prepare('SELECT * FROM invites WHERE email = ? AND used_at IS NULL').bind(e).first();
  if (invite) {
    await createAccount(ctx, { email: e, name: '', invite, summary: `${e} created an account` });
    return { ok: true };
  }
  const name = str(ctx.body.name, 'Name', { min: 2, max: 80 });
  // Approval is a switch in Admin › People (off while the chapter signs up). Off: the account is made right away.
  if (await getSetting(db, 'signup_needs_approval', '0') !== '1') {
    await createAccount(ctx, { email: e, name, invite: null, summary: `${name} created an account` });
    return { ok: true };
  }
  // On: they ask to join. Nothing is created until A, B or C approves.
  if (await db.prepare("SELECT id FROM join_requests WHERE email = ? AND status = 'pending'").bind(e).first()) {
    throw new HttpError(400, 'A request for that email is already waiting for exec. You can log in once they approve it.');
  }
  const req = await db.prepare('INSERT INTO join_requests (email, name, password_hash, created_at) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(e, name, await hashPassword(ctx.body.password), now()).first();
  await auditStmt({ env: ctx.env, user: null }, {
    action: 'join.request', entity_type: 'join_request', entity_id: req.id, summary: `${name} (${e}) asked to join`,
  }).run();
  ctx.waitUntil(adminUserIds(db).then((ids) => sendSystemNotification(ctx.env, {
    title: `${name} wants to join`,
    body: 'Approve or deny it in Admin › People & invites.',
    link: '/?admin=people',
    userIds: ids,
  })));
  return { ok: true, pending: true };
}

// Creates the user, applies any email invite's pre-approved roles, logs it and signs them in.
async function createAccount(ctx, { email: e, name, invite, summary, extra = () => [] }) {
  const db = ctx.env.DB;
  const t = now();
  const hash = await hashPassword(ctx.body.password);
  const user = await db.prepare('INSERT INTO users (email, password_hash, name, created_at) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(e, hash, name, t).first();
  const stmts = [];
  let roleIds = [];
  if (invite) {
    stmts.push(db.prepare('UPDATE invites SET used_at = ? WHERE email = ?').bind(t, e));
    try { roleIds = JSON.parse(invite.role_ids || '[]'); } catch {}
    for (const rid of roleIds) {
      stmts.push(db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id, assigned_by, assigned_at) SELECT ?, id, ?, ? FROM roles WHERE id = ?')
        .bind(user.id, invite.invited_by, t, rid));
    }
  }
  stmts.push(...extra(user.id, roleIds, t));
  stmts.push(auditStmt({ env: ctx.env, user: { id: user.id } }, { action: 'user.signup', entity_type: 'user', entity_id: user.id, summary }));
  await db.batch(stmts);
  await createSession(ctx, user.id, deviceLabel(ctx));
  return user.id;
}

// ---------- shareable join links ----------

export async function joinType(db, token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const row = await db.prepare("SELECT key FROM settings WHERE key IN ('join_brother', 'join_exec') AND value = ?").bind(token).first();
  return row ? row.key.slice(5) : null;
}

async function joinInfo(ctx) {
  const db = ctx.env.DB;
  const type = await joinType(db, ctx.params.token);
  if (!type) throw new HttpError(404, 'This invite link is no longer active. Ask exec for a new one.');
  if (type === 'brother') return { type };
  const { results } = await db.prepare('SELECT id, name FROM roles WHERE is_exec = 1 ORDER BY sort').all();
  return { type, roles: results };
}

async function join(ctx) {
  const db = ctx.env.DB;
  const ik = `signup:ip:${ctx.ip}`;
  if (await isLimited(db, ik, 40, 3600)) throw new HttpError(429, 'Too many attempts. Wait a bit and try again.');
  await bump(db, ik, 3600);
  const type = await joinType(db, ctx.body.token);
  if (!type) throw new HttpError(404, 'This invite link is no longer active. Ask exec for a new one.');
  const name = str(ctx.body.name, 'Name', { min: 2, max: 80 });
  const e = emailOf(ctx.body.email);
  checkPasswordStrength(ctx.body.password);
  let role = null;
  if (type === 'exec') {
    role = await db.prepare('SELECT id, name FROM roles WHERE id = ? AND is_exec = 1').bind(int(ctx.body.role_id, 'Position')).first();
    if (!role) throw new HttpError(400, 'Pick your position');
  }
  if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(e).first()) {
    throw new HttpError(400, 'That email already has an account. Log in instead.');
  }
  const invite = await db.prepare('SELECT * FROM invites WHERE email = ? AND used_at IS NULL').bind(e).first();
  let requested = false;
  await createAccount(ctx, {
    email: e, name, invite,
    summary: `${name} joined with the ${type} link${role ? ` and asked to be ${role.name}` : ''}`,
    // A position picked through the exec link waits for A, B or C, unless an email invite already granted it.
    extra: (userId, granted, t) => {
      if (!role || granted.includes(role.id)) return [];
      requested = true;
      return [db.prepare('INSERT INTO role_requests (user_id, role_id, created_at) VALUES (?, ?, ?)').bind(userId, role.id, t)];
    },
  });
  if (requested) {
    ctx.waitUntil(adminUserIds(db).then((ids) => sendSystemNotification(ctx.env, {
      title: `${name} wants to join as ${role.name}`,
      body: 'Approve or deny it in Admin › People & invites.',
      link: '/?admin=people',
      userIds: ids,
    })));
  }
  return { ok: true, pendingRole: requested ? role.name : null };
}

async function logout(ctx) {
  if (ctx.sessionId) await ctx.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(ctx.sessionId).run();
  ctx.setCookie = sessionCookie(ctx.env, '', 0);
  return { ok: true };
}

// Forgot password creates a pending request. Nothing changes until the A approves (only the A since Dec 20, Zack's call).
async function forgot(ctx) {
  const db = ctx.env.DB;
  const e = String(ctx.body.email || '').trim().toLowerCase();
  checkPasswordStrength(ctx.body.password);
  const device = String(ctx.body.device_id || '').slice(0, 64) || 'none';
  const keys = [[`reset:e:${e}`, 3], [`reset:ip:${ctx.ip}`, 10], [`reset:d:${device}`, 3]];
  for (const [k, limit] of keys) {
    if (await isLimited(db, k, limit, 86400)) throw new HttpError(429, 'Too many reset requests today. Ask an exec for help.');
  }
  await Promise.all(keys.map(([k]) => bump(db, k, 86400)));

  const user = await db.prepare("SELECT id, name, email FROM users WHERE email = ? AND status = 'active'").bind(e).first();
  if (user) {
    await expireResets(db);
    const open = await db.prepare("SELECT id FROM reset_requests WHERE user_id = ? AND status = 'pending'").bind(user.id).first();
    if (!open) {
      const hash = await hashPassword(ctx.body.password);
      const req = await db.prepare('INSERT INTO reset_requests (user_id, new_password_hash, created_at) VALUES (?, ?, ?) RETURNING id')
        .bind(user.id, hash, now()).first();
      const who = user.name || user.email;
      await auditStmt({ env: ctx.env, user: { id: user.id } }, {
        action: 'reset.request', entity_type: 'reset_request', entity_id: req.id, summary: `${who} requested a password reset`,
      }).run();
      ctx.waitUntil(holderIds(db, 'A').then((ids) => sendSystemNotification(ctx.env, {
        title: `${who} wants back in.`,
        body: 'Confirm it is really them, then approve or deny in the Admin tab.',
        link: '/?admin=resets',
        userIds: ids,
      })));
    }
  }
  // Same answer whether or not the email has an account.
  return { ok: true };
}

export async function expireResets(db) {
  const cutoff = new Date(Date.now() - RESET_TTL_DAYS * 86400000).toISOString();
  await db.prepare("UPDATE reset_requests SET status = 'expired', decided_at = ? WHERE status = 'pending' AND created_at < ?")
    .bind(now(), cutoff).run();
}

export function photoUrl(u) {
  return u.has_photo ? `/api/users/${u.id}/photo?v=${u.photo_version}` : null;
}

async function me(ctx) {
  const db = ctx.env.DB;
  const u = ctx.user, p = ctx.perms;
  const [cats, unread, resets, availSetting, pollCount, roleReqs, joinReqs, approveSetting, dieCount, rush, housing, setup, linkReqs, announce, bulletinPoster, alarm, banners, money, reqs, concerns, tree, rides, concernsOn] = await Promise.all([
    db.prepare('SELECT id, key, name, color_hex, default_visibility FROM categories ORDER BY sort').all(),
    db.prepare('SELECT COUNT(*) AS n FROM notification_recipients WHERE user_id = ? AND read_at IS NULL').bind(u.id).first(),
    p.pos.has('A') ? db.prepare("SELECT COUNT(*) AS n FROM reset_requests WHERE status = 'pending' AND created_at > ?")
      .bind(new Date(Date.now() - RESET_TTL_DAYS * 86400000).toISOString()).first() : null,
    getSetting(db, 'exec_can_start_availability', '0'),
    openPollCount(db, u.id),
    p.admin ? db.prepare("SELECT COUNT(*) AS n FROM role_requests WHERE status = 'pending'").first() : null,
    p.admin ? db.prepare("SELECT COUNT(*) AS n FROM join_requests WHERE status = 'pending'").first() : null,
    getSetting(db, 'signup_needs_approval', '0'),
    deltadieBadge(db, u.id),
    rushRole(db, u, p),
    housingLevel(db, u, p),
    setupState(db, u),
    p.admin ? db.prepare("SELECT COUNT(*) AS n FROM link_requests WHERE status = 'pending'").first() : null,
    u.member === 'active' ? announceBadges(db, u) : { important: 0, bulletin: 0 },
    u.member === 'active' ? canBulletin(ctx) : false,
    currentAlarm(db),
    bannersFor(ctx),
    moneyMe(ctx),
    requestsMe(ctx),
    concernsMe(ctx),
    treeMe(ctx),
    u.member === 'active' ? ridesMe(ctx) : 0,
    concernsOpen(db),
  ]);
  return {
    user: {
      id: u.id, email: u.email, name: u.name, photo_url: photoUrl(u), grad_year: u.grad_year,
      pledge_class: u.pledge_class, pledge_class_id: u.pledge_class_id, phone: u.phone, member: u.member, created_at: u.created_at,
    },
    setup,
    // receipts = purchases waiting on his approval, plus reimbursements to pay and bank discrepancies (D); concerns = new forms for the G; tree = family tree changes for A/B/C/D to review; rides = waiting ride requests while he is driving.
    badges: { polls: pollCount, deltadie: dieCount, important: announce.important, bulletin: announce.bulletin, receipts: reqs.todo, bank: reqs.bank, concerns, tree, rides },
    perms: {
      roles: p.roles, pos: [...p.pos], isExec: p.isExec, admin: p.admin, canPoll: p.canPoll, editCats: [...p.editCats],
      canAvail: canStartAvailability(p, availSetting),
      canBulletin: bulletinPoster,
    },
    rush,
    // An emergency alarm in progress: every screen shows a red banner.
    alarm: alarmView(ctx, alarm),
    canAlarm: p.pos.has('A') || p.pos.has('B') || p.pos.has('F'),
    // Today's event-day banners (the app shows each from its time until the event starts).
    banners,
    housing: { level: housing },
    // Fines and dues: what he owes, the manage page (A, B, C, D, Finance Committee) and its to-do count.
    money,
    categories: cats.results,
    settings: { exec_can_start_availability: availSetting === '1', signup_needs_approval: approveSetting === '1', concerns_on: concernsOn },
    vapidPublicKey: ctx.env.VAPID_PUBLIC_KEY || null,
    // Set on the old calendar address only: the app shows a "Move to the new app" banner.
    legacy: ctx.env.LEGACY === '1' ? { mainUrl: ctx.env.MAIN_URL || null } : null,
    unread: unread.n,
    pendingResets: resets ? resets.n : 0,
    pendingRoles: (roleReqs ? roleReqs.n : 0) + (joinReqs ? joinReqs.n : 0) + (linkReqs ? linkReqs.n : 0),
  };
}

export function canStartAvailability(perms, setting) {
  return perms.admin || (setting === '1' && perms.editCats.size > 0);
}

// Profile edits. Phone, grad year and pledge class (from the official list) are required.
async function updateMe(ctx) {
  const db = ctx.env.DB;
  const f = profileFields(ctx.body);
  const cls = await db.prepare('SELECT id, name FROM pledge_classes WHERE id = ?').bind(f.classId).first();
  if (!cls) throw new HttpError(400, 'Pick your pledge class');
  // Notifications are required for every brother, so there is no opt-out here.
  await db.prepare('UPDATE users SET name = ?, grad_year = ?, pledge_class = ?, pledge_class_id = ?, phone = ? WHERE id = ?')
    .bind(f.name, f.grad, cls.name, cls.id, f.phone, ctx.user.id).run();
  return { ok: true };
}

async function updatePhoto(ctx) {
  const data = ctx.body.data;
  if (data === null) {
    await ctx.env.DB.prepare('UPDATE users SET photo = NULL, photo_version = photo_version + 1 WHERE id = ?').bind(ctx.user.id).run();
    return { ok: true };
  }
  if (typeof data !== 'string' || data.length > 400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) {
    throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP under 300 KB');
  }
  await ctx.env.DB.prepare('UPDATE users SET photo = ?, photo_version = photo_version + 1 WHERE id = ?').bind(data, ctx.user.id).run();
  return { ok: true };
}

async function photo(ctx) {
  const row = await ctx.env.DB.prepare('SELECT photo FROM users WHERE id = ?').bind(ctx.params.id).first();
  if (!row || !row.photo) throw new HttpError(404, 'No photo');
  const [, type, b64] = row.photo.match(/^data:([^;]+);base64,(.*)$/);
  return new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), {
    headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' },
  });
}

async function changePassword(ctx) {
  const db = ctx.env.DB;
  const k = `pw:u:${ctx.user.id}`;
  if (await isLimited(db, k, 10, 3600)) throw new HttpError(429, 'Too many attempts. Try again later.');
  await bump(db, k, 3600);
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(ctx.user.id).first();
  if (!(await verifyPassword(String(ctx.body.current || ''), row.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  checkPasswordStrength(ctx.body.password);
  await db.batch([
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(ctx.body.password), ctx.user.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(ctx.user.id, ctx.sessionId),
  ]);
  return { ok: true };
}

// Directory of active brothers. Phone numbers only go to exec; emails only to admins.
async function directory(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT ${USER_COLS}, (SELECT group_concat(r.name, '|') FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS role_names
     FROM users u WHERE u.status = 'active' ORDER BY u.name COLLATE NOCASE`
  ).all();
  return results.map((u) => ({
    id: u.id, name: u.name || u.email.split('@')[0], photo_url: photoUrl(u), grad_year: u.grad_year,
    pledge_class: u.pledge_class, roles: u.role_names ? u.role_names.split('|') : [], member: u.member,
    // Inactive and alumni brothers see the member list without phone numbers.
    phone: ctx.perms.isExec && ctx.user.member === 'active' ? u.phone : undefined,
    email: ctx.perms.admin ? u.email : undefined,
  }));
}

export const authRoutes = [
  ['POST', '/api/auth/login', login, { public: true }],
  ['POST', '/api/auth/signup', signup, { public: true }],
  ['GET', '/api/auth/join/:token', joinInfo, { public: true }],
  ['POST', '/api/auth/join', join, { public: true }],
  ['POST', '/api/auth/forgot', forgot, { public: true }],
  ['POST', '/api/auth/logout', logout, { public: true }],
  ['GET', '/api/me', me],
  ['PUT', '/api/me', updateMe],
  ['PUT', '/api/me/photo', updatePhoto],
  ['POST', '/api/me/password', changePassword],
  ['GET', '/api/users', directory],
  ['GET', '/api/users/:id/photo', photo],
];

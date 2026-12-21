import { HttpError, now, str, int, email as emailOf, dateStr, auditStmt, firstName, randomToken } from './lib.js';
import { expireResets, photoUrl } from './auth.js';
import { holds } from './members.js';
import { addDays, daysBetween, fmtDate } from '../shared/time.js';

const who = (ctx) => firstName(ctx.user.name);

async function userName(db, id) {
  const u = await db.prepare('SELECT name, email FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(404, 'User not found');
  return u.name || u.email;
}

// Never let the chapter lock itself out: at least one active user must keep an enabled A/B/C role.
async function adminsLeft(db, { userId = -1, roleId = -1, userRole = [-1, -1] } = {}) {
  const r = await db.prepare(
    `SELECT COUNT(DISTINCT ur.user_id) AS n FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
     WHERE r.is_admin = 1 AND r.enabled = 1 AND u.status = 'active'
       AND ur.user_id != ? AND r.id != ? AND NOT (ur.user_id = ? AND ur.role_id = ?)`
  ).bind(userId, roleId, userRole[0], userRole[1]).first();
  return r.n;
}

// ---------- invites ----------

async function listInvites(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT i.email, i.role_ids, i.created_at, u.name AS invited_by_name FROM invites i
     LEFT JOIN users u ON u.id = i.invited_by WHERE i.used_at IS NULL ORDER BY i.created_at DESC`
  ).all();
  return results.map((i) => ({ ...i, role_ids: JSON.parse(i.role_ids || '[]') }));
}

async function createInvite(ctx) {
  const db = ctx.env.DB;
  const e = emailOf(ctx.body.email);
  const roleIds = Array.isArray(ctx.body.role_ids) ? ctx.body.role_ids.map((r) => int(r, 'Role')) : [];
  if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(e).first()) throw new HttpError(400, 'That email already has an account');
  const before = await db.prepare('SELECT * FROM invites WHERE email = ?').bind(e).first();
  const row = { email: e, invited_by: ctx.user.id, role_ids: JSON.stringify(roleIds), created_at: now(), used_at: null };
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO invites (email, invited_by, role_ids, created_at, used_at) VALUES (?, ?, ?, ?, NULL)')
      .bind(row.email, row.invited_by, row.role_ids, row.created_at),
    auditStmt(ctx, {
      action: 'invite.create', entity_type: 'invite', entity_id: e,
      before: [{ t: 'invites', k: { email: e }, r: before || null }], after: [{ t: 'invites', k: { email: e }, r: row }],
      summary: `${who(ctx)} invited ${e}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

async function deleteInvite(ctx) {
  const db = ctx.env.DB;
  const e = decodeURIComponent(ctx.params.email).toLowerCase();
  const before = await db.prepare('SELECT * FROM invites WHERE email = ? AND used_at IS NULL').bind(e).first();
  if (!before) throw new HttpError(404, 'Invite not found');
  await db.batch([
    db.prepare('DELETE FROM invites WHERE email = ?').bind(e),
    auditStmt(ctx, {
      action: 'invite.revoke', entity_type: 'invite', entity_id: e,
      before: [{ t: 'invites', k: { email: e }, r: before }], after: [{ t: 'invites', k: { email: e }, r: null }],
      summary: `${who(ctx)} cancelled the invite for ${e}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

// ---------- users & roles ----------

async function listUsers(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.status, u.member, u.setup_round, u.grad_year, u.pledge_class, u.pledge_class_id, u.phone, u.photo_version, (u.photo IS NOT NULL) AS has_photo, u.created_at,
            (SELECT group_concat(role_id) FROM user_roles WHERE user_id = u.id) AS role_ids,
            (SELECT MAX(last_seen_at) FROM sessions WHERE user_id = u.id) AS last_seen_at,
            (SELECT COUNT(*) FROM push_subscriptions WHERE user_id = u.id) AS push_devices
     FROM users u ORDER BY u.status, u.name COLLATE NOCASE`
  ).all();
  return results.map((u) => ({
    ...u, photo_url: photoUrl(u), role_ids: u.role_ids ? u.role_ids.split(',').map(Number) : [],
  }));
}

async function setRole(ctx) {
  const db = ctx.env.DB;
  const userId = int(ctx.params.id, 'id');
  const roleId = int(ctx.body.role_id, 'Role');
  const on = !!ctx.body.on;
  const role = await db.prepare('SELECT * FROM roles WHERE id = ?').bind(roleId).first();
  if (!role) throw new HttpError(404, 'Role not found');
  const name = await userName(db, userId);
  const existing = await db.prepare('SELECT * FROM user_roles WHERE user_id = ? AND role_id = ?').bind(userId, roleId).first();
  if (on === !!existing) return { ok: true };
  if (!on && role.is_admin && (await adminsLeft(db, { userRole: [userId, roleId] })) === 0) {
    throw new HttpError(400, 'At least one active brother must keep an A, B or C role with edit rights on.');
  }
  const k = { user_id: userId, role_id: roleId };
  const row = on ? { ...k, assigned_by: ctx.user.id, assigned_at: now() } : null;
  await db.batch([
    on
      ? db.prepare('INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)').bind(userId, roleId, row.assigned_by, row.assigned_at)
      : db.prepare('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?').bind(userId, roleId),
    auditStmt(ctx, {
      action: on ? 'role.assign' : 'role.remove', entity_type: 'user', entity_id: userId,
      before: [{ t: 'user_roles', k, r: existing || null }], after: [{ t: 'user_roles', k, r: row }],
      summary: on ? `${who(ctx)} made ${name} ${role.name}` : `${who(ctx)} removed ${name} as ${role.name}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

async function setStatus(ctx) {
  const db = ctx.env.DB;
  const userId = int(ctx.params.id, 'id');
  const status = ctx.body.status === 'deactivated' ? 'deactivated' : 'active';
  if (userId === ctx.user.id && status === 'deactivated') throw new HttpError(400, "You can't deactivate yourself");
  const u = await db.prepare('SELECT id, name, email, status FROM users WHERE id = ?').bind(userId).first();
  if (!u) throw new HttpError(404, 'User not found');
  if (u.status === status) return { ok: true };
  if (status === 'deactivated' && (await adminsLeft(db, { userId })) === 0) {
    throw new HttpError(400, 'That would leave nobody with admin rights.');
  }
  const stmts = [db.prepare('UPDATE users SET status = ? WHERE id = ?').bind(status, userId)];
  // Deactivation signs him out everywhere immediately; his history stays.
  if (status === 'deactivated') stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId));
  stmts.push(auditStmt(ctx, {
    action: status === 'deactivated' ? 'user.deactivate' : 'user.reactivate', entity_type: 'user', entity_id: userId,
    before: [{ t: 'users', k: { id: userId }, r: { status: u.status } }], after: [{ t: 'users', k: { id: userId }, r: { status } }],
    summary: `${who(ctx)} ${status === 'deactivated' ? 'deactivated' : 'reactivated'} ${u.name || u.email}`, undoable: true,
  }));
  await db.batch(stmts);
  return { ok: true };
}

async function listRoles(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT r.*, (SELECT group_concat(category_id) FROM role_categories WHERE role_id = r.id) AS cats,
            (SELECT COUNT(*) FROM user_roles WHERE role_id = r.id) AS holders
     FROM roles r ORDER BY r.sort`
  ).all();
  return results.map((r) => ({ ...r, enabled: !!r.enabled, is_admin: !!r.is_admin, can_poll: !!r.can_poll, is_exec: !!r.is_exec, cats: r.cats ? r.cats.split(',').map(Number) : [] }));
}

async function setRoleEnabled(ctx) {
  const db = ctx.env.DB;
  const roleId = int(ctx.params.id, 'id');
  const enabled = ctx.body.enabled ? 1 : 0;
  const role = await db.prepare('SELECT * FROM roles WHERE id = ?').bind(roleId).first();
  if (!role) throw new HttpError(404, 'Role not found');
  if (role.enabled === enabled) return { ok: true };
  if (!enabled && role.is_admin && (await adminsLeft(db, { roleId })) === 0) {
    throw new HttpError(400, 'That would leave nobody with admin rights.');
  }
  await db.batch([
    db.prepare('UPDATE roles SET enabled = ? WHERE id = ?').bind(enabled, roleId),
    auditStmt(ctx, {
      action: 'role.toggle', entity_type: 'role', entity_id: roleId,
      before: [{ t: 'roles', k: { id: roleId }, r: { enabled: role.enabled } }], after: [{ t: 'roles', k: { id: roleId }, r: { enabled } }],
      summary: `${who(ctx)} turned ${enabled ? 'on' : 'off'} edit rights for ${role.name}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

// ---------- password resets ----------

// Only the brother holding A sees and decides password resets (Zack, Dec 20).
const needA = (ctx) => { if (!holds(ctx, 'A')) throw new HttpError(403, 'Only the A handles password resets'); };

async function listResets(ctx) {
  needA(ctx);
  const db = ctx.env.DB;
  await expireResets(db);
  const { results } = await db.prepare(
    `SELECT r.id, r.status, r.created_at, r.decided_at, u.id AS user_id, u.name, u.email, u.phone, d.name AS decided_by_name
     FROM reset_requests r JOIN users u ON u.id = r.user_id LEFT JOIN users d ON d.id = r.decided_by
     WHERE r.status = 'pending' OR r.created_at > ? ORDER BY r.status = 'pending' DESC, r.id DESC LIMIT 50`
  ).bind(new Date(Date.now() - 30 * 86400000).toISOString()).all();
  return results;
}

async function decideReset(ctx) {
  needA(ctx);
  const db = ctx.env.DB;
  await expireResets(db);
  const id = int(ctx.params.id, 'id');
  const approve = ctx.body.decision === 'approve';
  const r = await db.prepare(
    "SELECT r.*, u.name, u.email FROM reset_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ? AND r.status = 'pending'"
  ).bind(id).first();
  if (!r) throw new HttpError(404, 'That request is no longer pending');
  const t = now();
  const name = r.name || r.email;
  const stmts = [
    db.prepare("UPDATE reset_requests SET status = ?, decided_by = ?, decided_at = ?, new_password_hash = '' WHERE id = ?")
      .bind(approve ? 'approved' : 'denied', ctx.user.id, t, id),
  ];
  if (approve) {
    // New password takes effect and every existing session ends. Profile, votes and history are untouched.
    stmts.push(db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(r.new_password_hash, r.user_id));
    stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(r.user_id));
  }
  stmts.push(auditStmt(ctx, {
    action: approve ? 'reset.approve' : 'reset.deny', entity_type: 'reset_request', entity_id: id,
    summary: `${who(ctx)} ${approve ? 'approved' : 'denied'} the password reset for ${name}`,
  }));
  await db.batch(stmts);
  return { ok: true };
}

// ---------- groups ----------

async function listGroups(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT g.id, g.name, (SELECT group_concat(user_id) FROM group_members WHERE group_id = g.id) AS members FROM groups g ORDER BY g.name`
  ).all();
  return results.map((g) => ({ id: g.id, name: g.name, members: g.members ? g.members.split(',').map(Number) : [] }));
}

async function createGroup(ctx) {
  const name = str(ctx.body.name, 'Name', { min: 1, max: 60 });
  const db = ctx.env.DB;
  if (await db.prepare('SELECT id FROM groups WHERE name = ?').bind(name).first()) throw new HttpError(400, 'A group with that name exists');
  const g = await db.prepare('INSERT INTO groups (name, created_by, created_at) VALUES (?, ?, ?) RETURNING id').bind(name, ctx.user.id, now()).first();
  await auditStmt(ctx, { action: 'group.create', entity_type: 'group', entity_id: g.id, summary: `${who(ctx)} created the group ${name}` }).run();
  return { id: g.id };
}

async function renameGroup(ctx) {
  const name = str(ctx.body.name, 'Name', { min: 1, max: 60 });
  const id = int(ctx.params.id, 'id');
  const g = await ctx.env.DB.prepare('SELECT name FROM groups WHERE id = ?').bind(id).first();
  if (!g) throw new HttpError(404, 'Group not found');
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, id),
    auditStmt(ctx, { action: 'group.rename', entity_type: 'group', entity_id: id, summary: `${who(ctx)} renamed group ${g.name} to ${name}` }),
  ]);
  return { ok: true };
}

async function deleteGroup(ctx) {
  const id = int(ctx.params.id, 'id');
  const db = ctx.env.DB;
  const g = await db.prepare('SELECT name FROM groups WHERE id = ?').bind(id).first();
  if (!g) throw new HttpError(404, 'Group not found');
  await db.batch([
    db.prepare('DELETE FROM group_members WHERE group_id = ?').bind(id),
    db.prepare('DELETE FROM groups WHERE id = ?').bind(id),
    auditStmt(ctx, { action: 'group.delete', entity_type: 'group', entity_id: id, summary: `${who(ctx)} deleted the group ${g.name}` }),
  ]);
  return { ok: true };
}

async function setGroupMember(ctx) {
  const db = ctx.env.DB;
  const groupId = int(ctx.params.id, 'id');
  const userId = int(ctx.body.user_id, 'Brother');
  const on = !!ctx.body.on;
  const g = await db.prepare('SELECT name FROM groups WHERE id = ?').bind(groupId).first();
  if (!g) throw new HttpError(404, 'Group not found');
  const name = await userName(db, userId);
  const k = { group_id: groupId, user_id: userId };
  const existing = await db.prepare('SELECT * FROM group_members WHERE group_id = ? AND user_id = ?').bind(groupId, userId).first();
  if (on === !!existing) return { ok: true };
  await db.batch([
    on ? db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').bind(groupId, userId)
      : db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').bind(groupId, userId),
    auditStmt(ctx, {
      action: on ? 'group.add' : 'group.remove', entity_type: 'group', entity_id: groupId,
      before: [{ t: 'group_members', k, r: existing || null }], after: [{ t: 'group_members', k, r: on ? k : null }],
      summary: on ? `${who(ctx)} added ${name} to ${g.name}` : `${who(ctx)} removed ${name} from ${g.name}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

// ---------- school calendar ----------

const SCHOOL_KINDS = { no_class: 'No class', reading: 'Reading day', finals: 'Finals' };

async function setSchoolDays(ctx) {
  const db = ctx.env.DB;
  const start = dateStr(ctx.body.start_date, 'Start date');
  const end = dateStr(ctx.body.end_date || start, 'End date');
  const clear = ctx.body.kind === 'clear';
  if (!clear && !SCHOOL_KINDS[ctx.body.kind]) throw new HttpError(400, 'Pick a type');
  const n = daysBetween(start, end);
  if (n < 0 || n > 31) throw new HttpError(400, 'Pick a range of up to a month');
  const label = clear ? null : str(ctx.body.label, 'Label', { max: 60, optional: true });
  const { results: existing } = await db.prepare('SELECT * FROM school_days WHERE date >= ? AND date <= ?').bind(start, end).all();
  const byDate = new Map(existing.map((r) => [r.date, r]));
  const before = [], after = [], stmts = [];
  for (let i = 0; i <= n; i++) {
    const date = addDays(start, i);
    const row = clear ? null : { date, kind: ctx.body.kind, label };
    if (clear && !byDate.has(date)) continue;
    before.push({ t: 'school_days', k: { date }, r: byDate.get(date) || null });
    after.push({ t: 'school_days', k: { date }, r: row });
    stmts.push(clear ? db.prepare('DELETE FROM school_days WHERE date = ?').bind(date)
      : db.prepare('INSERT OR REPLACE INTO school_days (date, kind, label) VALUES (?, ?, ?)').bind(date, row.kind, label));
  }
  if (!stmts.length) return { ok: true };
  const range = n ? `${fmtDate(start, { dow: false })} – ${fmtDate(end, { dow: false })}` : fmtDate(start, { dow: false });
  stmts.push(auditStmt(ctx, {
    action: 'school.update', entity_type: 'school_days', entity_id: start, before, after, undoable: true,
    summary: clear ? `${who(ctx)} cleared school calendar marks for ${range}` : `${who(ctx)} marked ${range} as ${SCHOOL_KINDS[ctx.body.kind]}`,
  }));
  await db.batch(stmts);
  return { ok: true };
}

// ---------- settings ----------

// On/off switches stored in settings, with the history line for each.
const SWITCHES = {
  exec_can_start_availability: (on) => `${on ? 'let' : 'stopped'} exec editors ${on ? '' : 'from '}start${on ? '' : 'ing'} availability requests`,
  signup_needs_approval: (on) => on ? 'turned on approval for new sign-ups' : 'let new sign-ups in without approval',
  legacy_redirect: (on) => on ? 'started sending the old calendar address to the main app' : 'stopped sending the old calendar address to the main app',
  concerns_on: (on) => on ? 'turned on the Concerns app' : 'hid the Concerns app',
};

// ---------- the old calendar address ----------

// Who opened the app on the old address in the last 14 days, and whether it already sends everyone to the new one.
async function legacyStatus(ctx) {
  const db = ctx.env.DB;
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [{ results }, redirect] = await Promise.all([
    db.prepare("SELECT id, name, email, legacy_seen_at FROM users WHERE status = 'active' AND legacy_seen_at > ? ORDER BY legacy_seen_at DESC").bind(since).all(),
    db.prepare("SELECT value FROM settings WHERE key = 'legacy_redirect'").first(),
  ]);
  return { people: results, redirect: !!redirect && redirect.value === '1' };
}

async function setSettings(ctx) {
  const db = ctx.env.DB;
  for (const [key, summary] of Object.entries(SWITCHES)) {
    if (!(key in ctx.body)) continue;
    const value = ctx.body[key] ? '1' : '0';
    const before = await db.prepare('SELECT * FROM settings WHERE key = ?').bind(key).first();
    const row = { key, value };
    await db.batch([
      db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(key, value),
      auditStmt(ctx, {
        action: 'settings.update', entity_type: 'settings', entity_id: key, undoable: true,
        before: [{ t: 'settings', k: { key }, r: before || null }], after: [{ t: 'settings', k: { key }, r: row }],
        summary: `${who(ctx)} ${summary(value === '1')}`,
      }),
    ]);
  }
  return { ok: true };
}

// ---------- shareable join links + position approvals ----------

async function getJoinLinks(ctx) {
  const { results } = await ctx.env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('join_brother', 'join_exec')").all();
  const m = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const url = (t) => (t ? `${ctx.url.origin}/?join=${t}` : null);
  return { brother: url(m.join_brother), exec: url(m.join_exec) };
}

async function setJoinLink(ctx) {
  const db = ctx.env.DB;
  const type = ctx.body.type === 'exec' ? 'exec' : 'brother';
  const off = ctx.body.action === 'off';
  const key = `join_${type}`;
  await db.batch([
    off ? db.prepare('DELETE FROM settings WHERE key = ?').bind(key)
      : db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(key, randomToken(18)),
    auditStmt(ctx, {
      action: off ? 'join.off' : 'join.new', entity_type: 'settings', entity_id: key,
      summary: `${who(ctx)} ${off ? 'turned off' : 'made a new'} ${type} invite link`,
    }),
  ]);
  return getJoinLinks(ctx);
}

async function listRoleRequests(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT q.id, q.role_id, q.created_at, r.name AS role_name, u.id AS user_id, u.name, u.email, u.phone
     FROM role_requests q JOIN users u ON u.id = q.user_id JOIN roles r ON r.id = q.role_id
     WHERE q.status = 'pending' AND u.status = 'active' ORDER BY q.id`
  ).all();
  return results;
}

async function decideRoleRequest(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const approve = ctx.body.decision === 'approve';
  const q = await db.prepare(
    `SELECT q.*, r.name AS role_name, u.name, u.email FROM role_requests q JOIN roles r ON r.id = q.role_id JOIN users u ON u.id = q.user_id
     WHERE q.id = ? AND q.status = 'pending'`
  ).bind(id).first();
  if (!q) throw new HttpError(404, 'That request is no longer pending');
  const t = now();
  const name = q.name || q.email;
  const stmts = [db.prepare('UPDATE role_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(approve ? 'approved' : 'denied', ctx.user.id, t, id)];
  if (approve) {
    const k = { user_id: q.user_id, role_id: q.role_id };
    const existing = await db.prepare('SELECT * FROM user_roles WHERE user_id = ? AND role_id = ?').bind(q.user_id, q.role_id).first();
    const row = existing || { ...k, assigned_by: ctx.user.id, assigned_at: t };
    if (!existing) stmts.push(db.prepare('INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)').bind(q.user_id, q.role_id, ctx.user.id, t));
    stmts.push(auditStmt(ctx, {
      action: 'role.assign', entity_type: 'user', entity_id: q.user_id,
      before: [{ t: 'user_roles', k, r: existing || null }], after: [{ t: 'user_roles', k, r: row }],
      summary: `${who(ctx)} approved ${name} as ${q.role_name}`, undoable: true,
    }));
  } else {
    stmts.push(auditStmt(ctx, { action: 'role.deny', entity_type: 'user', entity_id: q.user_id, summary: `${who(ctx)} denied ${name}'s request to be ${q.role_name}` }));
  }
  await db.batch(stmts);
  return { ok: true };
}

// ---------- requests to join (from "Create your account" without an invite) ----------

async function listJoinRequests(ctx) {
  const { results } = await ctx.env.DB.prepare(
    "SELECT id, email, name, created_at FROM join_requests WHERE status = 'pending' ORDER BY id"
  ).all();
  return results;
}

async function decideJoinRequest(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const approve = ctx.body.decision === 'approve';
  // Approving also sets his member status (Active unless A, B or C picks Inactive or Alumni).
  const member = ['active', 'inactive', 'alumni'].includes(ctx.body.member) ? ctx.body.member : 'active';
  const q = await db.prepare("SELECT * FROM join_requests WHERE id = ? AND status = 'pending'").bind(id).first();
  if (!q) throw new HttpError(404, 'That request is no longer pending');
  const t = now();
  const done = db.prepare("UPDATE join_requests SET status = ?, decided_by = ?, decided_at = ?, password_hash = '' WHERE id = ?");
  if (!approve) {
    await db.batch([
      done.bind('denied', ctx.user.id, t, id),
      auditStmt(ctx, { action: 'join.deny', entity_type: 'join_request', entity_id: id, summary: `${who(ctx)} denied ${q.name}'s request to join (${q.email})` }),
    ]);
    return { ok: true };
  }
  if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(q.email).first()) {
    await done.bind('denied', ctx.user.id, t, id).run();
    throw new HttpError(400, `${q.email} already has an account, so this request was cleared.`);
  }
  // Claim the request first so two admins tapping Approve at once can't both create the account.
  const claim = await db.prepare("UPDATE join_requests SET status = 'approved', decided_by = ?, decided_at = ?, password_hash = '' WHERE id = ? AND status = 'pending'")
    .bind(ctx.user.id, t, id).run();
  if (!claim.meta.changes) throw new HttpError(404, 'That request is no longer pending');
  const user = await db.prepare('INSERT INTO users (email, password_hash, name, member, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(q.email, q.password_hash, q.name, member, t).first();
  const label = { active: 'Active', inactive: 'Inactive', alumni: 'Alumni' }[member];
  await auditStmt(ctx, { action: 'join.approve', entity_type: 'user', entity_id: user.id, summary: `${who(ctx)} approved ${q.name} (${q.email}) to join as ${label}` }).run();
  return { ok: true };
}

const A = { admin: true };
export const adminRoutes = [
  ['GET', '/api/admin/join-links', getJoinLinks, A],
  ['POST', '/api/admin/join-links', setJoinLink, A],
  ['GET', '/api/admin/role-requests', listRoleRequests, A],
  ['POST', '/api/admin/role-requests/:id', decideRoleRequest, A],
  ['GET', '/api/admin/join-requests', listJoinRequests, A],
  ['POST', '/api/admin/join-requests/:id', decideJoinRequest, A],
  ['GET', '/api/admin/invites', listInvites, A],
  ['POST', '/api/admin/invites', createInvite, A],
  ['DELETE', '/api/admin/invites/:email', deleteInvite, A],
  ['GET', '/api/admin/users', listUsers, A],
  ['POST', '/api/admin/users/:id/roles', setRole, A],
  ['POST', '/api/admin/users/:id/status', setStatus, A],
  ['GET', '/api/admin/roles', listRoles, A],
  ['PUT', '/api/admin/roles/:id', setRoleEnabled, A],
  ['GET', '/api/admin/resets', listResets, A],
  ['POST', '/api/admin/resets/:id', decideReset, A],
  ['GET', '/api/admin/groups', listGroups, A],
  ['POST', '/api/admin/groups', createGroup, A],
  ['PUT', '/api/admin/groups/:id', renameGroup, A],
  ['DELETE', '/api/admin/groups/:id', deleteGroup, A],
  ['POST', '/api/admin/groups/:id/members', setGroupMember, A],
  ['PUT', '/api/admin/school-days', setSchoolDays, A],
  ['PUT', '/api/admin/settings', setSettings, A],
  ['GET', '/api/admin/legacy', legacyStatus, A],
];

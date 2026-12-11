// Member status (Active, Inactive, Alumni), the official pledge class list, fresh setup, and linking an old account.
import { HttpError, now, str, int, auditStmt, firstName, getSetting, verifyPassword, DUMMY_HASH, isLimited, bump, clearLimit } from './lib.js';
import { sendSystemNotification, adminUserIds } from './notify.js';
import { photoUrl } from './auth.js';

export const MEMBER = { active: 'Active', inactive: 'Inactive', alumni: 'Alumni' };
const who = (ctx) => firstName(ctx.user.name);

// Rights that follow the chapter position itself, whatever its Calendar edit switch says (like Pool moderators).
export const holds = (ctx, ...keys) => keys.some((k) => ctx.perms.pos.has(k));
function needAB(ctx) {
  if (!holds(ctx, 'A', 'B')) throw new HttpError(403, 'Only A and B can do that');
}

// ---------- pledge classes ----------

async function listClasses(ctx) {
  const { results } = await ctx.env.DB.prepare(
    `SELECT p.id, p.name, p.sort, (SELECT COUNT(*) FROM users u WHERE u.pledge_class_id = p.id AND u.status = 'active') AS members
     FROM pledge_classes p ORDER BY p.sort DESC, p.name`
  ).all();
  return results;
}

async function addClass(ctx) {
  const db = ctx.env.DB;
  const name = str(ctx.body.name, 'Name', { min: 2, max: 40 });
  if (await db.prepare('SELECT id FROM pledge_classes WHERE name = ?').bind(name).first()) throw new HttpError(400, 'That class is already on the list');
  // "Older" goes below the oldest; otherwise it's the newest class.
  const edge = await db.prepare(`SELECT ${ctx.body.older ? 'MIN' : 'MAX'}(sort) AS s FROM pledge_classes`).first();
  const sort = (edge.s ?? 0) + (ctx.body.older ? -10 : 10);
  const row = await db.prepare('INSERT INTO pledge_classes (name, sort, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING *')
    .bind(name, sort, ctx.user.id, now()).first();
  await auditStmt(ctx, {
    action: 'pledge.add', entity_type: 'pledge_class', entity_id: row.id,
    before: [{ t: 'pledge_classes', k: { id: row.id }, r: null }], after: [{ t: 'pledge_classes', k: { id: row.id }, r: row }],
    summary: `${who(ctx)} added the pledge class ${name}`, undoable: true,
  }).run();
  return row;
}

async function removeClass(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const row = await db.prepare('SELECT * FROM pledge_classes WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'Class not found');
  const used = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE pledge_class_id = ?').bind(id).first();
  if (used.n) throw new HttpError(400, `${used.n} ${used.n === 1 ? 'brother is' : 'brothers are'} in ${row.name}. Move them first.`);
  await db.batch([
    db.prepare('DELETE FROM pledge_classes WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'pledge.remove', entity_type: 'pledge_class', entity_id: id,
      before: [{ t: 'pledge_classes', k: { id }, r: row }], after: [{ t: 'pledge_classes', k: { id }, r: null }],
      summary: `${who(ctx)} removed the pledge class ${row.name}`, undoable: true,
    }),
  ]);
  return { ok: true };
}

// What brothers typed before the official list, with a best guess. "sure" guesses are spelling only (AI, ΑΗ, alpha theta);
// a bare letter like "Nu" is only a hint, since it could mean an old class or Alpha Nu.
const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega' };
const LATIN = { a: 'alpha', b: 'beta', g: 'gamma', d: 'delta', e: 'epsilon', z: 'zeta', h: 'eta', i: 'iota', k: 'kappa', l: 'lambda', m: 'mu', n: 'nu', x: 'xi', o: 'omicron', p: 'pi', r: 'rho', s: 'sigma', t: 'tau', u: 'upsilon', f: 'phi', c: 'chi', w: 'omega' };
export function guessClass(typed, classes) {
  const raw = String(typed || '').trim();
  let t = raw.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  t = [...t].map((ch) => (GREEK[ch] ? ` ${GREEK[ch]} ` : ch)).join('').replace(/\s+/g, ' ').trim();
  if (/^[a-z]{2}$/.test(t) && LATIN[t[0]] && LATIN[t[1]]) t = `${LATIN[t[0]]} ${LATIN[t[1]]}`;
  const by = new Map(classes.map((c) => [c.name.toLowerCase(), c]));
  if (by.has(t)) return { id: by.get(t).id, sure: true };
  if (by.has(`alpha ${t}`)) return { id: by.get(`alpha ${t}`).id, sure: false };
  return null;
}

async function matchList(ctx) {
  const db = ctx.env.DB;
  const [{ results: classes }, { results: typed }] = await db.batch([
    db.prepare('SELECT id, name FROM pledge_classes ORDER BY sort DESC'),
    db.prepare(`SELECT pledge_class AS typed, COUNT(*) AS n, group_concat(name, ', ') AS names FROM users
                WHERE status = 'active' AND pledge_class_id IS NULL AND TRIM(COALESCE(pledge_class, '')) != ''
                GROUP BY pledge_class ORDER BY n DESC`),
  ]);
  return typed.map((r) => ({ ...r, guess: guessClass(r.typed, classes) }));
}

async function applyMatch(ctx) {
  const db = ctx.env.DB;
  const typed = str(ctx.body.typed, 'Typed class', { min: 1, max: 60 });
  const cls = await db.prepare('SELECT * FROM pledge_classes WHERE id = ?').bind(int(ctx.body.class_id, 'Class')).first();
  if (!cls) throw new HttpError(404, 'Class not found');
  const { results } = await db.prepare("SELECT id, pledge_class, pledge_class_id FROM users WHERE pledge_class = ? AND pledge_class_id IS NULL AND status = 'active'").bind(typed).all();
  if (!results.length) return { ok: true, n: 0 };
  await db.batch([
    db.prepare('UPDATE users SET pledge_class_id = ?, pledge_class = ? WHERE pledge_class = ? AND pledge_class_id IS NULL AND status = ?').bind(cls.id, cls.name, typed, 'active'),
    auditStmt(ctx, {
      action: 'pledge.match', entity_type: 'pledge_class', entity_id: cls.id, undoable: true,
      before: results.map((u) => ({ t: 'users', k: { id: u.id }, r: { pledge_class: u.pledge_class, pledge_class_id: null } })),
      after: results.map((u) => ({ t: 'users', k: { id: u.id }, r: { pledge_class: cls.name, pledge_class_id: cls.id } })),
      summary: `${who(ctx)} matched "${typed}" (${results.length} ${results.length === 1 ? 'brother' : 'brothers'}) to ${cls.name}`,
    }),
  ]);
  return { ok: true, n: results.length };
}

// ---------- member status (A and B) ----------

async function setMember(ctx) {
  needAB(ctx);
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const member = ctx.body.member;
  if (!MEMBER[member]) throw new HttpError(400, 'Pick Active, Inactive or Alumni');
  const u = await db.prepare('SELECT id, name, email, member FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(404, 'User not found');
  if (u.member === member) return { ok: true };
  await db.batch([
    db.prepare('UPDATE users SET member = ? WHERE id = ?').bind(member, id),
    auditStmt(ctx, {
      action: 'member.status', entity_type: 'user', entity_id: id, undoable: true,
      before: [{ t: 'users', k: { id }, r: { member: u.member } }], after: [{ t: 'users', k: { id }, r: { member } }],
      summary: `${who(ctx)} set ${u.name || u.email} to ${MEMBER[member]}`,
    }),
  ]);
  return { ok: true };
}

// ---------- A, B, C and D edit a brother's profile (round 2) ----------
// Name, photo, pledge class (from the list), grad year, phone. Logged and undoable; no push to him.
// Email, password and member status are not here. Blank grad year, phone or pledge class are allowed
// (A may not know them); his own profile screen still asks him for them.
async function editProfile(ctx) {
  if (!holds(ctx, 'A', 'B', 'C', 'D')) throw new HttpError(403, "Only A, B, C and D edit brothers' profiles");
  const db = ctx.env.DB, b = ctx.body;
  const id = int(ctx.params.id, 'id');
  const u = await db.prepare('SELECT id, email, name, grad_year, phone, pledge_class, pledge_class_id, photo FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(404, 'User not found');
  const name = str(b.name, 'Name', { min: 2, max: 80 });
  const phone = str(b.phone, 'Phone', { max: 30, required: false }) || null;
  if (phone && !/^[0-9+()\-.\s]{7,30}$/.test(phone)) throw new HttpError(400, 'Phone number looks wrong');
  const grad = b.grad_year === '' || b.grad_year == null ? null : int(b.grad_year, 'Grad year', { min: 1950, max: 2100 });
  let cls = { id: null, name: null };
  if (b.pledge_class_id !== '' && b.pledge_class_id != null) {
    cls = await db.prepare('SELECT id, name FROM pledge_classes WHERE id = ?').bind(int(b.pledge_class_id, 'Pledge class')).first();
    if (!cls) throw new HttpError(400, 'Pick a pledge class from the list');
  } else if (u.pledge_class && !u.pledge_class_id) cls = { id: null, name: u.pledge_class }; // keep a typed one he had
  const next = { name, grad_year: grad, phone, pledge_class: cls.name, pledge_class_id: cls.id };
  // photo: undefined = keep, null = remove, a data URL = new (made on the phone like his own).
  if (b.photo !== undefined) {
    if (b.photo !== null && (typeof b.photo !== 'string' || b.photo.length > 400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.photo))) {
      throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP under 300 KB');
    }
    next.photo = b.photo;
  }
  const keys = Object.keys(next).filter((k) => (next[k] ?? null) !== (u[k] ?? null));
  if (!keys.length) return { ok: true, changed: [] };
  const before = Object.fromEntries(keys.map((k) => [k, u[k] ?? null]));
  const after = Object.fromEntries(keys.map((k) => [k, next[k] ?? null]));
  const LABEL = { name: 'name', grad_year: 'grad year', phone: 'phone', pledge_class: 'pledge class', photo: 'photo' };
  const what = [...new Set(keys.map((k) => LABEL[k] || 'pledge class'))];
  const sets = keys.map((k) => `${k} = ?`).join(', ') + ('photo' in after ? ', photo_version = photo_version + 1' : '');
  await db.batch([
    db.prepare(`UPDATE users SET ${sets} WHERE id = ?`).bind(...keys.map((k) => after[k]), id),
    auditStmt(ctx, {
      action: 'user.profile', entity_type: 'user', entity_id: id, undoable: true,
      before: [{ t: 'users', k: { id }, r: before }], after: [{ t: 'users', k: { id }, r: after }],
      summary: `${who(ctx)} edited ${u.name || u.email}'s profile: ${what.join(', ')}`,
    }),
  ]);
  return { ok: true, changed: keys };
}

// The May class moves to Alumni in one step: every active member with that grad year.
async function graduate(ctx) {
  needAB(ctx);
  const db = ctx.env.DB;
  const year = int(ctx.body.grad_year, 'Grad year', { min: 1950, max: 2100 });
  const { results } = await db.prepare("SELECT id, member FROM users WHERE status = 'active' AND member != 'alumni' AND grad_year = ?").bind(year).all();
  if (ctx.body.preview) return { n: results.length };
  if (!results.length) throw new HttpError(400, `Nobody with grad year ${year} is left to move`);
  await db.batch([
    db.prepare("UPDATE users SET member = 'alumni' WHERE status = 'active' AND member != 'alumni' AND grad_year = ?").bind(year),
    auditStmt(ctx, {
      action: 'member.graduate', entity_type: 'user', entity_id: year, undoable: true,
      before: results.map((u) => ({ t: 'users', k: { id: u.id }, r: { member: u.member } })),
      after: results.map((u) => ({ t: 'users', k: { id: u.id }, r: { member: 'alumni' } })),
      summary: `${who(ctx)} moved the class of ${year} (${results.length} ${results.length === 1 ? 'brother' : 'brothers'}) to Alumni`,
    }),
  ]);
  return { ok: true, n: results.length };
}

// ---------- fresh setup ----------

export async function setupState(db, u) {
  const round = Number(await getSetting(db, 'setup_round', '0'));
  const missing = [];
  if (!u.name) missing.push('name');
  if (!u.phone) missing.push('phone');
  if (!u.grad_year) missing.push('grad_year');
  if (!u.pledge_class_id) missing.push('pledge_class');
  return { needed: (u.setup_round || 0) < round || missing.length > 0, round, missing };
}

export function profileFields(b) {
  const name = str(b.name, 'Name', { min: 2, max: 80 });
  const phone = str(b.phone, 'Phone', { max: 30 });
  if (!/^[0-9+()\-.\s]{7,30}$/.test(phone)) throw new HttpError(400, 'Phone number looks wrong');
  const grad = int(b.grad_year, 'Grad year', { min: 1950, max: 2100 });
  const classId = int(b.pledge_class_id, 'Pledge class');
  return { name, phone, grad, classId };
}

async function finishSetup(ctx) {
  const db = ctx.env.DB;
  const f = profileFields(ctx.body);
  const cls = await db.prepare('SELECT id, name FROM pledge_classes WHERE id = ?').bind(f.classId).first();
  if (!cls) throw new HttpError(400, 'Pick your pledge class');
  const round = Number(await getSetting(db, 'setup_round', '0'));
  await db.batch([
    db.prepare('UPDATE users SET name = ?, phone = ?, grad_year = ?, pledge_class_id = ?, pledge_class = ?, setup_round = ? WHERE id = ?')
      .bind(f.name, f.phone, f.grad, cls.id, cls.name, round, ctx.user.id),
    auditStmt(ctx, { action: 'user.setup', entity_type: 'user', entity_id: ctx.user.id, summary: `${f.name} finished setting up his profile` }),
  ]);
  return { ok: true };
}

// ---------- linking an old account ----------

// Every column that points at a user. PK columns can collide when both accounts have a row (e.g. both voted
// in one poll): the old account's row wins and the new one's is dropped.
const USER_REFS = [
  ['invites', 'invited_by'], ['user_roles', 'user_id', 1], ['user_roles', 'assigned_by'], ['sessions', 'user_id'],
  ['reset_requests', 'user_id'], ['reset_requests', 'decided_by'], ['event_series', 'created_by'], ['events', 'created_by'], ['events', 'updated_by'],
  ['groups', 'created_by'], ['group_members', 'user_id', 1], ['polls', 'created_by'], ['poll_votes', 'user_id', 1],
  ['availability_requests', 'created_by'], ['availability_slots', 'user_id', 1], ['availability_responses', 'user_id', 1],
  ['notifications', 'sent_by'], ['notification_recipients', 'user_id', 1], ['push_subscriptions', 'user_id'], ['audit_log', 'actor_id'],
  ['role_requests', 'user_id'], ['role_requests', 'decided_by'], ['calendar_feeds', 'user_id', 1], ['join_requests', 'decided_by'],
  ['resources_items', 'created_by'], ['resources_items', 'updated_by'], ['resources_members', 'user_id'],
  ['dodgebeer_players', 'user_id'], ['dodgebeer_players', 'created_by'], ['dodgebeer_games', 'created_by'], ['dodgebeer_games', 'updated_by'], ['dodgebeer_feats', 'created_by'],
  ['deltadie_players', 'user_id'], ['rush_pnms', 'status_by'], ['rush_pnms', 'flag_by'], ['rush_ratings', 'user_id', 1], ['rush_comments', 'user_id', 1],
  ['rush_looks', 'user_id', 1], ['rush_roles', 'user_id', 1], ['rush_roles', 'updated_by'], ['rush_queue', 'added_by'], ['rush_interview_ratings', 'user_id', 1],
  ['rush_assignments', 'user_id', 1], ['rush_assignments', 'assigned_by'], ['rush_presence', 'user_id', 1], ['rush_pre_ratings', 'user_id', 1], ['rush_actions', 'user_id'], ['rush_actions', 'undone_by'], ['rush_pnms', 'contact_id'], ['housing_roles', 'user_id', 1], ['housing_roles', 'assigned_by'],
  ['housing_repairs', 'created_by'], ['housing_repairs', 'approved_by'], ['housing_repairs', 'assigned_by'], ['housing_repairs', 'closed_by'],
  ['housing_classes', 'created_by'], ['housing_rooms', 'created_by'], ['housing_postings', 'posted_by'],
  ['pool_players', 'created_by'], ['pool_matches', 'logged_by'], ['pool_matches', 'updated_by'], ['pledge_classes', 'created_by'],
  ['posts', 'created_by'], ['post_seen', 'user_id', 1], ['bulletin_posters', 'user_id', 1], ['bulletin_posters', 'added_by'],
  ['alarms', 'started_by'], ['alarms', 'message_by'], ['alarms', 'cleared_by'],
  ['event_types', 'created_by'], ['event_types', 'updated_by'], ['event_checklist', 'done_by'], ['event_checklist', 'created_by'],
  ['event_sober', 'user_id', 1], ['event_sober', 'added_by'], ['event_rsvps', 'user_id', 1], ['event_photos', 'created_by'],
  ['event_runners', 'user_id', 1], ['event_runners', 'added_by'], ['attendance', 'user_id', 1], ['attendance', 'marked_by'],
  ['cleaning_months', 'posted_by'], ['cleaning_days', 'leader_id'], ['cleaning_days', 'created_by'], ['cleaning_signups', 'user_id', 1],
  ['class_schedules', 'user_id'], ['linked_calendars', 'user_id'], ['busy_blocks', 'user_id'], ['exams', 'user_id'],
  ['fines', 'user_id'], ['fines', 'created_by'], ['fines', 'posted_by'], ['fines', 'paid_by'], ['fines', 'void_by'], ['fines', 'updated_by'],
  ['fine_batches', 'posted_by'], ['excuses', 'user_id', 1], ['excuses', 'decided_by'], ['fine_appeals', 'user_id'], ['fine_appeals', 'decided_by'],
  ['money_reports', 'uploaded_by'], ['money_payments', 'user_id'], ['money_balances', 'user_id', 1], ['money_extensions', 'user_id', 1],
  ['money_extensions', 'granted_by'], ['money_deadlines', 'created_by'],
  ['rides', 'driver_id'], ['rides', 'canceled_by'], ['ride_drivers', 'user_id', 1], ['late_plates', 'user_id', 1], ['late_plates', 'made_by'],
  ['budgets', 'created_by'], ['budgets', 'updated_by'], ['receipts', 'user_id'], ['receipts', 'paid_by'], ['receipts', 'bank_ok_by'], ['receipt_approvals', 'user_id'],
  ['budget_approvers', 'user_id', 1], ['budget_approvers', 'added_by'], ['bank_txns', 'resolved_by'], ['bank_rules', 'created_by'],
  ['concerns', 'user_id'], ['concerns', 'seen_by'], ['concerns', 'closed_by'], ['concerns', 'replied_by'], ['housing_repair_photos', 'created_by'],
  ['tree_people', 'user_id'], ['tree_people', 'created_by'], ['tree_changes', 'user_id'], ['tree_changes', 'decided_by'],
  ['frat_families', 'patriarch_id'], ['frat_family_photos', 'created_by'], ['tree_layout', 'updated_by'],
  ['rush_outreach_team', 'user_id', 1], ['rush_outreach_team', 'added_by'], ['rush_leads', 'owner_id'], ['rush_leads', 'added_by'], ['rush_leads', 'updated_by'],
];

// Moves everything from the new account (fromId) onto the old one (intoId), which keeps its history.
// He keeps logging in with the new account's email and password; the new account is closed.
export async function mergeAccounts(ctx, fromId, intoId, how) {
  const db = ctx.env.DB;
  if (fromId === intoId) throw new HttpError(400, "That's the account you're already using");
  const [from, into] = await Promise.all([
    db.prepare('SELECT * FROM users WHERE id = ?').bind(fromId).first(),
    db.prepare('SELECT * FROM users WHERE id = ?').bind(intoId).first(),
  ]);
  if (!from || !into || from.status !== 'active' || into.status !== 'active') throw new HttpError(400, 'One of those accounts is closed');
  const stmts = [];
  for (const [t, c, pk] of USER_REFS) {
    stmts.push(db.prepare(`UPDATE OR IGNORE ${t} SET ${c} = ? WHERE ${c} = ?`).bind(intoId, fromId));
    if (pk) stmts.push(db.prepare(`DELETE FROM ${t} WHERE ${c} = ?`).bind(fromId));
  }
  // Pool keeps players as 'user-<id>' text inside its own tables.
  const pf = `user-${fromId}`, pi = `user-${intoId}`;
  stmts.push(
    db.prepare("UPDATE pool_matches SET side_a = REPLACE(side_a, ?, ?), side_b = REPLACE(side_b, ?, ?)").bind(`"${pf}"`, `"${pi}"`, `"${pf}"`, `"${pi}"`),
    db.prepare('DELETE FROM pool_players WHERE id = ? AND EXISTS (SELECT 1 FROM pool_players WHERE id = ?)').bind(pf, pi),
    db.prepare('UPDATE pool_players SET id = ?, user_id = ? WHERE id = ?').bind(pi, intoId, pf),
    // The family tree drawing keeps people as 'u:<id>'.
    db.prepare('UPDATE OR IGNORE tree_layout SET key = ? WHERE key = ?').bind(`u:${intoId}`, `u:${fromId}`),
    db.prepare('DELETE FROM tree_layout WHERE key = ?').bind(`u:${fromId}`),
  );
  // Newer profile details win where he filled them in; the old account takes the new login.
  const pick = (k) => (from[k] != null && from[k] !== '' ? from[k] : into[k]);
  const closedEmail = `closed-${fromId}-${Date.now()}@linked.invalid`;
  stmts.push(
    db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(closedEmail, fromId),
    db.prepare(`UPDATE users SET email = ?, password_hash = ?, name = ?, grad_year = ?, pledge_class = ?, pledge_class_id = ?, phone = ?,
                photo = COALESCE(?, photo), photo_version = photo_version + 1, setup_round = MAX(setup_round, ?) WHERE id = ?`)
      .bind(from.email, from.password_hash, pick('name'), pick('grad_year'), pick('pledge_class'), pick('pledge_class_id'), pick('phone'),
        from.photo, from.setup_round, intoId),
    db.prepare("UPDATE users SET status = 'deactivated', password_hash = '' WHERE id = ?").bind(fromId),
    db.prepare("UPDATE link_requests SET status = 'denied', decided_at = ? WHERE status = 'pending' AND (from_user = ? OR into_user = ?)").bind(now(), fromId, fromId),
    auditStmt({ env: ctx.env, user: ctx.user }, {
      action: 'user.link', entity_type: 'user', entity_id: intoId,
      summary: `${how}: ${from.name || from.email}'s new account (${from.email}) was linked to his old account (${into.email}). He logs in with ${from.email}.`,
    }),
  );
  await db.batch(stmts);
}

async function linkWithPassword(ctx) {
  const db = ctx.env.DB;
  const k = `link:u:${ctx.user.id}`;
  if (await isLimited(db, k, 5, 900)) throw new HttpError(429, 'Too many tries. Wait a few minutes, or ask A, B or C to approve the link instead.');
  const e = String(ctx.body.email || '').trim().toLowerCase();
  const old = e ? await db.prepare("SELECT id, password_hash, status FROM users WHERE email = ?").bind(e).first() : null;
  const ok = (await verifyPassword(String(ctx.body.password || ''), old ? old.password_hash : DUMMY_HASH)) && old && old.status === 'active';
  if (!ok) {
    await bump(db, k, 900);
    throw new HttpError(400, "That email and password don't match an account.");
  }
  await clearLimit(db, k);
  await mergeAccounts(ctx, ctx.user.id, old.id, `${firstName(ctx.user.name || ctx.user.email)} linked with the old password`);
  return { ok: true };
}

async function linkRequest(ctx) {
  const db = ctx.env.DB;
  const intoId = int(ctx.body.user_id, 'Account');
  const into = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(intoId).first();
  if (!into || intoId === ctx.user.id) throw new HttpError(400, 'Pick your old account');
  if (await db.prepare("SELECT id FROM link_requests WHERE from_user = ? AND status = 'pending'").bind(ctx.user.id).first()) {
    throw new HttpError(400, 'You already asked. A, B or C will approve it.');
  }
  const r = await db.prepare('INSERT INTO link_requests (from_user, into_user, created_at) VALUES (?, ?, ?) RETURNING id').bind(ctx.user.id, intoId, now()).first();
  const me = ctx.user.name || ctx.user.email;
  await auditStmt(ctx, { action: 'link.request', entity_type: 'link_request', entity_id: r.id, summary: `${me} asked to link his new account to ${into.name}'s` }).run();
  ctx.waitUntil(adminUserIds(db).then((ids) => sendSystemNotification(ctx.env, {
    title: `${me} wants his old account back`, body: 'Check it is really him, then approve the link in Admin › People.', link: '/?admin=people', userIds: ids,
  })));
  return { ok: true };
}

async function myLinkRequest(ctx) {
  return await ctx.env.DB.prepare(
    "SELECT l.id, l.created_at, u.name AS into_name FROM link_requests l JOIN users u ON u.id = l.into_user WHERE l.from_user = ? AND l.status = 'pending'"
  ).bind(ctx.user.id).first() || null;
}

const side = (p) => ({ id: p.id, name: p.name, email: p.email, photo_url: photoUrl(p), created_at: p.created_at, grad_year: p.grad_year, pledge_class: p.pledge_class, last_seen_at: p.last_seen_at });
async function listLinkRequests(ctx) {
  const db = ctx.env.DB;
  const cols = "id, name, email, photo_version, (photo IS NOT NULL) AS has_photo, created_at, grad_year, pledge_class, (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = users.id) AS last_seen_at";
  const { results } = await db.prepare("SELECT * FROM link_requests WHERE status = 'pending' ORDER BY id").all();
  const out = [];
  for (const r of results) {
    const [a, b] = await Promise.all([r.from_user, r.into_user].map((id) => db.prepare(`SELECT ${cols} FROM users WHERE id = ?`).bind(id).first()));
    if (a && b) out.push({ id: r.id, created_at: r.created_at, from: side(a), into: side(b) });
  }
  return out;
}

async function decideLink(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const r = await db.prepare("SELECT * FROM link_requests WHERE id = ? AND status = 'pending'").bind(id).first();
  if (!r) throw new HttpError(404, 'That request is no longer pending');
  if (ctx.body.decision !== 'approve') {
    await db.batch([
      db.prepare("UPDATE link_requests SET status = 'denied', decided_by = ?, decided_at = ? WHERE id = ?").bind(ctx.user.id, now(), id),
      auditStmt(ctx, { action: 'link.deny', entity_type: 'link_request', entity_id: id, summary: `${who(ctx)} denied an account link request` }),
    ]);
    return { ok: true };
  }
  const claim = await db.prepare("UPDATE link_requests SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(ctx.user.id, now(), id).run();
  if (!claim.meta.changes) throw new HttpError(404, 'That request is no longer pending');
  await mergeAccounts(ctx, r.from_user, r.into_user, `${who(ctx)} approved an account link`);
  return { ok: true };
}

const A = { admin: true };
export const memberRoutes = [
  ['GET', '/api/pledge-classes', listClasses],
  ['POST', '/api/admin/pledge-classes', addClass, A],
  ['DELETE', '/api/admin/pledge-classes/:id', removeClass, A],
  ['GET', '/api/admin/pledge-classes/match', matchList, A],
  ['POST', '/api/admin/pledge-classes/match', applyMatch, A],
  ['POST', '/api/admin/users/:id/member', setMember, A],
  ['PUT', '/api/admin/users/:id/profile', editProfile],
  ['POST', '/api/admin/members/graduate', graduate, A],
  ['POST', '/api/me/setup', finishSetup],
  ['POST', '/api/me/link', linkWithPassword],
  ['POST', '/api/me/link-request', linkRequest],
  ['GET', '/api/me/link-request', myLinkRequest],
  ['GET', '/api/admin/link-requests', listLinkRequests, A],
  ['POST', '/api/admin/link-requests/:id', decideLink, A],
];

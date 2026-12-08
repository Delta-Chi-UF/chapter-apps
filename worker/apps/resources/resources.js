// Resources app: exec positions, committees, forms and chapter info. Everyone reads; only A, B and C change things.
// Search runs in the browser (web/src/apps/resources/search.js), so this file only stores and serves the list.
import { HttpError, now, str, int, bool, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { photoUrl } from '../../auth.js';

const KINDS = ['people', 'form', 'info'];

// Committees are people entries in a section named like "Committees". Every member is a brother's account.
export const isCommittee = (item) => item && item.kind === 'people' && /committee/i.test(item.section || '');
// A committee's chair: a member labeled Chair / Chairman / presides / lead, or labeled with a position he holds ("H").
export function isChairOf(ctx, members) {
  const mine = members.find((m) => m.user_id === ctx.user.id);
  if (!mine) return false;
  const label = String(mine.label || '').trim();
  return /chair|presid|\blead/i.test(label) || ctx.perms.pos.has(label.toUpperCase()) || ctx.perms.pos.has(label);
}
const KIND_NAME = { people: 'people entry', form: 'form', info: 'info entry' };

// Members are hidden with their item (one query with a join: D1 allows at most 100 bound values per query),
// and brothers who were deactivated drop off the list.
async function loadMembers(db, isExec) {
  const { results } = await db.prepare(
    `SELECT m.id, m.item_id, m.user_id, m.label, m.sort_order,
            COALESCE(NULLIF(TRIM(m.name), ''), u.name) AS name, u.name AS account_name, u.id AS uid, u.photo_version, (u.photo IS NOT NULL) AS has_photo
     FROM resources_members m JOIN resources_items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.user_id
     WHERE (i.exec_only = 0 OR ?) AND (m.user_id IS NULL OR u.status = 'active')
     ORDER BY m.sort_order, m.id`
  ).bind(isExec ? 1 : 0).all();
  const out = new Map();
  for (const m of results) {
    if (!out.has(m.item_id)) out.set(m.item_id, []);
    out.get(m.item_id).push({
      id: m.id, user_id: m.user_id, name: m.name || 'Brother', account_name: m.uid ? m.account_name : null, label: m.label,
      photo_url: m.uid ? photoUrl({ id: m.uid, has_photo: m.has_photo, photo_version: m.photo_version }) : null,
    });
  }
  return out;
}

async function list(ctx) {
  const db = ctx.env.DB;
  const { results } = await db.prepare(
    `SELECT id, kind, section, title, body, url, keywords, exec_only, sort_order, updated_at
     FROM resources_items WHERE (exec_only = 0 OR ?) ORDER BY sort_order, title COLLATE NOCASE`
  ).bind(ctx.perms.isExec ? 1 : 0).all();
  const members = await loadMembers(db, ctx.perms.isExec);
  return results.map((r) => {
    const m = members.get(r.id) || [];
    return { ...r, members: m, committee: isCommittee(r), can_edit_members: isCommittee(r) && (ctx.perms.admin || isChairOf(ctx, m)) };
  });
}

// ---------- editing (A, B, C) ----------

function cleanUrl(v) {
  const s = str(v, 'Link', { max: 1000, optional: true });
  if (!s) return null;
  let u;
  try { u = new URL(/^[a-z]+:/i.test(s) ? s : `https://${s}`); } catch { throw new HttpError(400, 'That link doesn\'t look right'); }
  if (!['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol)) throw new HttpError(400, 'Links must start with https://');
  return u.toString();
}

async function readItem(ctx) {
  const b = ctx.body;
  if (!KINDS.includes(b.kind)) throw new HttpError(400, 'Pick a type');
  const item = {
    kind: b.kind,
    section: str(b.section, 'Section', { max: 60 }),
    title: str(b.title, 'Title', { min: 1, max: 120 }),
    body: str(b.body, 'Details', { max: 10000 }),
    url: cleanUrl(b.url),
    keywords: str(b.keywords, 'Search words', { max: 3000 }),
    exec_only: bool(b.exec_only),
    sort_order: int(b.sort_order ?? 0, 'Order', { min: -9999, max: 9999 }),
  };
  const raw = Array.isArray(b.members) ? b.members : [];
  if (raw.length > 80) throw new HttpError(400, 'Too many people (max 80)');
  const members = raw.map((m, i) => ({
    user_id: m.user_id ? int(m.user_id, 'Brother', { min: 1 }) : null,
    name: str(m.name, 'Name', { max: 80 }) || null, // for a linked brother, an optional full name to show instead of his account name
    label: str(m.label, 'Label', { max: 60 }),
    sort_order: i,
  })).filter((m) => m.user_id || m.name);
  if (isCommittee(item) && members.some((m) => !m.user_id)) throw new HttpError(400, 'Committee members must be brothers with accounts. Use Add brothers.');
  const ids = [...new Set(members.filter((m) => m.user_id).map((m) => m.user_id))];
  if (ids.length) {
    const { results } = await ctx.env.DB.prepare(
      `SELECT id FROM users WHERE status = 'active' AND id IN (${ids.map(() => '?').join(',')})`
    ).bind(...ids).all();
    if (results.length !== ids.length) throw new HttpError(400, 'One of those brothers is no longer active');
  }
  return { item, members };
}

// The full stored state of one item (row + member rows), for the edit history and undo.
async function snapshot(db, id) {
  const item = await db.prepare('SELECT * FROM resources_items WHERE id = ?').bind(id).first();
  const { results } = await db.prepare('SELECT * FROM resources_members WHERE item_id = ? ORDER BY id').bind(id).all();
  return { item, members: results };
}

// Lines up before/after rows by key so undo knows what to restore or remove.
function changes(id, before, after) {
  const b = [{ t: 'resources_items', k: { id }, r: before.item }];
  const a = [{ t: 'resources_items', k: { id }, r: after.item }];
  const ids = new Set([...before.members.map((m) => m.id), ...after.members.map((m) => m.id)]);
  for (const mid of ids) {
    b.push({ t: 'resources_members', k: { id: mid }, r: before.members.find((m) => m.id === mid) || null });
    a.push({ t: 'resources_members', k: { id: mid }, r: after.members.find((m) => m.id === mid) || null });
  }
  return { before: b, after: a };
}

const memberStmts = (db, id, members) => members.map((m) => db.prepare(
  'INSERT INTO resources_members (item_id, user_id, name, label, sort_order) VALUES (?, ?, ?, ?, ?)'
).bind(id, m.user_id, m.name, m.label, m.sort_order));

async function create(ctx) {
  const db = ctx.env.DB;
  const { item, members } = await readItem(ctx);
  const t = now();
  const row = await db.prepare(
    `INSERT INTO resources_items (kind, section, title, body, url, keywords, exec_only, sort_order, created_by, created_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
  ).bind(item.kind, item.section, item.title, item.body, item.url, item.keywords, item.exec_only, item.sort_order, ctx.user.id, t, ctx.user.id, t).first();
  if (members.length) await db.batch(memberStmts(db, row.id, members));
  const ch = changes(row.id, { item: null, members: [] }, await snapshot(db, row.id));
  await auditStmt(ctx, {
    action: 'resources.create', entity_type: 'resource', entity_id: row.id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} added the ${KIND_NAME[item.kind]} "${item.title}" to Resources`,
  }).run();
  return { id: row.id };
}

async function update(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await snapshot(db, id);
  if (!before.item) throw new HttpError(404, 'That entry was deleted');
  const { item, members } = await readItem(ctx);
  await db.batch([
    db.prepare(
      `UPDATE resources_items SET kind = ?, section = ?, title = ?, body = ?, url = ?, keywords = ?, exec_only = ?, sort_order = ?,
         updated_by = ?, updated_at = ? WHERE id = ?`
    ).bind(item.kind, item.section, item.title, item.body, item.url, item.keywords, item.exec_only, item.sort_order, ctx.user.id, now(), id),
    db.prepare('DELETE FROM resources_members WHERE item_id = ?').bind(id),
    ...memberStmts(db, id, members),
  ]);
  const ch = changes(id, before, await snapshot(db, id));
  await auditStmt(ctx, {
    action: 'resources.update', entity_type: 'resource', entity_id: id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} edited "${item.title}" in Resources`,
  }).run();
  return { id };
}

async function remove(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await snapshot(db, id);
  if (!before.item) throw new HttpError(404, 'That entry was already deleted');
  const ch = changes(id, before, { item: null, members: [] });
  await db.batch([
    db.prepare('DELETE FROM resources_members WHERE item_id = ?').bind(id),
    db.prepare('DELETE FROM resources_items WHERE id = ?').bind(id),
    auditStmt(ctx, {
      action: 'resources.delete', entity_type: 'resource', entity_id: id, before: ch.before, after: ch.after, undoable: true,
      summary: `${firstName(ctx.user.name)} deleted "${before.item.title}" from Resources`,
    }),
  ]);
  return { ok: true };
}

// ---------- committee members (A, B, C, or that committee's chair) ----------

// Search, tap to add, drag to reorder. Labels (Chair, …) stay as A, B or C set them; new members get none.
async function setCommitteeMembers(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const before = await snapshot(db, id);
  if (!before.item || !isCommittee(before.item)) throw new HttpError(404, 'That committee was removed');
  const withUser = before.members.map((m) => ({ ...m }));
  const admin = ctx.perms.admin;
  if (!admin && !isChairOf(ctx, withUser)) throw new HttpError(403, "Only the committee's chair, A, B and C can change its members");
  const raw = Array.isArray(ctx.body.members) ? ctx.body.members : [];
  if (raw.length > 80) throw new HttpError(400, 'Too many people (max 80)');
  const ids = [...new Set(raw.map((m) => int(m.user_id ?? m, 'Brother', { min: 1 })))];
  if (!admin && !ids.includes(ctx.user.id)) throw new HttpError(400, "You can't take yourself off your own committee. Ask A or B.");
  if (ids.length) {
    const { results } = await db.prepare(`SELECT id FROM users WHERE status = 'active' AND id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
    if (results.length !== ids.length) throw new HttpError(400, 'One of those brothers is no longer active');
  }
  const old = new Map(before.members.filter((m) => m.user_id).map((m) => [m.user_id, m]));
  const members = ids.map((uid, i) => ({ user_id: uid, name: old.has(uid) ? old.get(uid).name : null, label: old.has(uid) ? old.get(uid).label : '', sort_order: i }));
  await db.batch([
    db.prepare('DELETE FROM resources_members WHERE item_id = ?').bind(id),
    ...memberStmts(db, id, members),
    db.prepare('UPDATE resources_items SET updated_by = ?, updated_at = ? WHERE id = ?').bind(ctx.user.id, now(), id),
  ]);
  const ch = changes(id, before, await snapshot(db, id));
  const added = ids.filter((u) => !old.has(u)).length, removed = [...old.keys()].filter((u) => !ids.includes(u)).length;
  const what = [added && `added ${added}`, removed && `removed ${removed}`].filter(Boolean).join(' and ') || 'reordered the members';
  await auditStmt(ctx, {
    action: 'committee.members', entity_type: 'resource', entity_id: id, before: ch.before, after: ch.after, undoable: true,
    summary: `${firstName(ctx.user.name)} ${what}${added || removed ? ` ${added + removed === 1 ? 'brother' : 'brothers'}` : ''} on ${before.item.title}`,
  }).run();
  return { ok: true };
}

// One-time cleanup: committee members typed as names, with the account that looks like them.
async function unlinked(ctx) {
  const db = ctx.env.DB;
  const [{ results: rows }, { results: users }] = await db.batch([
    db.prepare(`SELECT m.id, m.name, m.label, i.id AS item_id, i.title, i.section, i.kind FROM resources_members m JOIN resources_items i ON i.id = m.item_id
                WHERE m.user_id IS NULL ORDER BY i.sort_order, m.sort_order`),
    db.prepare("SELECT id, name FROM users WHERE status = 'active' AND name != ''"),
  ]);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  return rows.filter((r) => isCommittee(r)).map((r) => {
    const n = norm(r.name), [first, ...rest] = n.split(' '), last = rest.pop();
    const exact = users.filter((u) => norm(u.name) === n);
    const close = exact.length ? exact : !(first && last) ? [] : users.filter((u) => { const p = norm(u.name).split(' '); return p.length > 1 && p[p.length - 1] === last && p[0][0] === first[0]; });
    return { id: r.id, name: r.name, label: r.label, committee: r.title, guess: close.length === 1 ? { id: close[0].id, name: close[0].name } : null };
  });
}

async function linkMember(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.body.member_id, 'Member');
  const userId = int(ctx.body.user_id, 'Brother');
  const row = await db.prepare('SELECT * FROM resources_members WHERE id = ? AND user_id IS NULL').bind(id).first();
  if (!row) throw new HttpError(404, 'That name is already linked or was removed');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(400, 'Pick an active brother');
  if (await db.prepare('SELECT 1 FROM resources_members WHERE item_id = ? AND user_id = ?').bind(row.item_id, userId).first()) {
    throw new HttpError(409, `${u.name} is already on this committee. Remove the typed name instead.`);
  }
  const after = { ...row, user_id: userId, name: null };
  await db.batch([
    db.prepare('UPDATE resources_members SET user_id = ?, name = NULL WHERE id = ?').bind(userId, id),
    auditStmt(ctx, {
      action: 'committee.link', entity_type: 'resource', entity_id: row.item_id, undoable: true,
      before: [{ t: 'resources_members', k: { id }, r: row }], after: [{ t: 'resources_members', k: { id }, r: after }],
      summary: `${firstName(ctx.user.name)} linked "${row.name}" to ${u.name}'s account`,
    }),
  ]);
  return { ok: true };
}

// ---------- searches that found nothing ----------

async function miss(ctx) {
  const q = (typeof ctx.body.q === 'string' ? ctx.body.q : '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 80);
  if (q.length < 3) return { ok: true };
  const db = ctx.env.DB;
  const key = `resmiss:${ctx.user.id}`;
  if (await isLimited(db, key, 30, 3600)) return { ok: true };
  await db.prepare(
    `INSERT INTO resources_misses (q, count, last_at) VALUES (?1, 1, ?2)
     ON CONFLICT(q) DO UPDATE SET count = count + 1, last_at = ?2`
  ).bind(q, now()).run();
  await bump(db, key, 3600);
  return { ok: true };
}

async function misses(ctx) {
  const { results } = await ctx.env.DB.prepare('SELECT q, count, last_at FROM resources_misses ORDER BY last_at DESC LIMIT 60').all();
  return results;
}

async function clearMisses(ctx) {
  const q = str(ctx.body.q, 'Search', { max: 80, optional: true });
  if (q) await ctx.env.DB.prepare('DELETE FROM resources_misses WHERE q = ?').bind(q).run();
  else await ctx.env.DB.prepare('DELETE FROM resources_misses').run();
  return { ok: true };
}

export const resourceRoutes = [
  ['GET', '/api/resources', list],
  ['POST', '/api/resources', create, { admin: true }],
  ['PUT', '/api/resources/:id', update, { admin: true }],
  ['DELETE', '/api/resources/:id', remove, { admin: true }],
  ['PUT', '/api/resources/:id/members', setCommitteeMembers],
  ['GET', '/api/admin/committees/unlinked', unlinked, { admin: true }],
  ['POST', '/api/admin/committees/link', linkMember, { admin: true }],
  ['POST', '/api/resources/miss', miss],
  ['GET', '/api/resources/misses', misses, { admin: true }],
  ['POST', '/api/resources/misses/clear', clearMisses, { admin: true }],
];

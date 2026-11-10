// Resources app: exec positions, committees, forms and chapter info. Everyone reads; only A, B and C change things.
// Search runs in the browser (web/src/apps/resources/search.js), so this file only stores and serves the list.
import { HttpError, now, str, int, bool, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { photoUrl } from '../../auth.js';

const KINDS = ['people', 'form', 'info'];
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
  return results.map((r) => ({ ...r, members: members.get(r.id) || [] }));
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
  ['POST', '/api/resources/miss', miss],
  ['GET', '/api/resources/misses', misses, { admin: true }],
  ['POST', '/api/resources/misses/clear', clearMisses, { admin: true }],
];

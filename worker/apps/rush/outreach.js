// Rush outreach (spring update phase 12, migration 0031): the summer/fall lists that replace the Google Sheet.
// Committee members (rush_outreach_team) open to their own list and can look at everyone else's. Top admins
// (rush leadership) assign PNMs from the pool, star them, import a list, and pick the committee.
// A duplicate (same Instagram or phone) is refused with whose list he's on; a close name only warns.
// When a PNM later signs in at the house, linkLead() ties him to his lead and makes the list owner his contact.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { rushRole } from './core.js';
import { normPhone, normIg } from '../../../shared/rush.js';

const LEADS = ['', 'hot', 'warm', 'cold'];
const LINK = '/?tab=rush';
const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

// Who may use outreach: the committee and top admins (whether or not Rush is launched to the chapter).
async function who(ctx) {
  const r = ctx.rush || (ctx.rush = await rushRole(ctx.env.DB, ctx.user, ctx.perms));
  const top = (r.real || r.role) === 'top';
  const member = top || !!(await ctx.env.DB.prepare('SELECT 1 FROM rush_outreach_team WHERE user_id = ?').bind(ctx.user.id).first());
  if (!member) throw new HttpError(403, "You're not on the outreach committee");
  return { top };
}
const needTop = (w) => { if (!w.top) throw new HttpError(403, 'Only top admins can do that'); };

const COLS = `l.id, l.name, l.instagram, l.phone, l.hometown, l.high_school, l.followed, l.contacted, l.groupme, l.lead, l.comments,
  l.owner_id, l.starred, l.pnm_id, l.added_by, l.created_at, l.updated_at, o.name AS owner_name, a.name AS added_name`;
const FROM = 'FROM rush_leads l LEFT JOIN users o ON o.id = l.owner_id LEFT JOIN users a ON a.id = l.added_by';
const out = (l) => ({ ...l, followed: !!l.followed, contacted: !!l.contacted, groupme: !!l.groupme, starred: !!l.starred });

// Leads that look like the same guy: same Instagram or phone (a real duplicate), or the same name (a warning).
async function matches(db, { name, instagram, phone }, exceptId = 0) {
  const n = normName(name), ig = normIg(instagram), ph = normPhone(phone);
  if (!n && !ig && ph.length !== 10) return [];
  const { results } = await db.prepare(`SELECT ${COLS} ${FROM} WHERE l.deleted_at IS NULL AND l.id != ?
    AND ((? != '' AND l.instagram = ?) OR (length(?) = 10 AND l.phone = ?) OR (? != '' AND lower(l.name) = ?)) LIMIT 10`)
    .bind(exceptId, ig, ig, ph, ph, n, n).all();
  return results.map((l) => ({ id: l.id, name: l.name, instagram: l.instagram, owner_name: l.owner_name || null,
    hard: (!!ig && l.instagram === ig) || (ph.length === 10 && l.phone === ph) }));
}

function fields(b, partial) {
  const f = {};
  if (!partial || b.name !== undefined) f.name = str(b.name, 'Name', { min: 2, max: 60 });
  if (!partial || b.instagram !== undefined) f.instagram = normIg(str(b.instagram, 'Instagram', { max: 80 })) || null;
  if (!partial || b.phone !== undefined) {
    const p = normPhone(str(b.phone, 'Phone', { max: 30 }));
    if (p && p.length !== 10) throw new HttpError(400, 'Phone should be 10 digits');
    f.phone = p || null;
  }
  for (const [k, label] of [['hometown', 'Hometown'], ['high_school', 'High school']]) if (!partial || b[k] !== undefined) f[k] = str(b[k], label, { max: 80 }) || null;
  if (!partial || b.comments !== undefined) f.comments = str(b.comments, 'Comments', { max: 1000 }) || null;
  for (const k of ['followed', 'contacted', 'groupme']) if (!partial || b[k] !== undefined) f[k] = b[k] ? 1 : 0;
  if (!partial || b.lead !== undefined) {
    if (!LEADS.includes(b.lead || '')) throw new HttpError(400, 'Lead quality is hot, warm or cold');
    f.lead = b.lead || '';
  }
  return f;
}

async function list(ctx) {
  const w = await who(ctx), db = ctx.env.DB;
  const which = ctx.url.searchParams.get('list') || 'me';
  let where, bind;
  if (which === 'me') { where = 'l.owner_id = ?'; bind = [ctx.user.id]; }
  else if (which === 'pool') { needTop(w); where = 'l.owner_id IS NULL'; bind = []; }
  else if (which === 'all') { where = '1 = 1'; bind = []; }
  else { where = 'l.owner_id = ?'; bind = [int(which, 'List')]; }
  const [{ results: leads }, { results: team }, pool] = await Promise.all([
    db.prepare(`SELECT ${COLS} ${FROM} WHERE l.deleted_at IS NULL AND ${where} ORDER BY l.starred DESC, l.contacted, l.created_at DESC LIMIT 2000`).bind(...bind).all(),
    db.prepare(`SELECT u.id, u.name, (SELECT COUNT(*) FROM rush_leads l WHERE l.owner_id = u.id AND l.deleted_at IS NULL) AS n,
        (SELECT COUNT(*) FROM rush_leads l WHERE l.owner_id = u.id AND l.deleted_at IS NULL AND l.contacted = 1) AS done,
        EXISTS (SELECT 1 FROM rush_outreach_team t WHERE t.user_id = u.id) AS member
      FROM users u WHERE u.status = 'active' AND (u.id IN (SELECT user_id FROM rush_outreach_team) OR u.id IN (SELECT owner_id FROM rush_leads WHERE deleted_at IS NULL))
      ORDER BY u.name`).all(),
    db.prepare('SELECT COUNT(*) AS n FROM rush_leads WHERE owner_id IS NULL AND deleted_at IS NULL').first(),
  ]);
  return { me: { id: ctx.user.id, top: w.top }, list: which, leads: leads.map(out), team: team.map((t) => ({ ...t, member: !!t.member })), pool: pool.n, leads_options: LEADS.slice(1) };
}

async function check(ctx) {
  await who(ctx);
  const p = ctx.url.searchParams;
  return { matches: await matches(ctx.env.DB, { name: p.get('name'), instagram: p.get('ig'), phone: p.get('phone') }, Number(p.get('except') || 0)) };
}

async function add(ctx) {
  const w = await who(ctx), db = ctx.env.DB;
  const key = `outreach:u:${ctx.user.id}`;
  if (await isLimited(db, key, 200, 3600)) throw new HttpError(429, 'Too many adds this hour');
  const f = fields(ctx.body, false);
  const dupe = (await matches(db, f)).find((m) => m.hard);
  if (dupe) throw new HttpError(409, `${dupe.name} is already on ${dupe.owner_name ? `${dupe.owner_name}'s list` : 'the pool list'}`);
  // Members add to their own list; top admins may add to anyone's list or the pool.
  let owner = ctx.user.id;
  if (w.top && ctx.body.owner_id !== undefined) owner = ctx.body.owner_id == null ? null : int(ctx.body.owner_id, 'List');
  const t = now();
  const r = await db.prepare(`INSERT INTO rush_leads (name, instagram, phone, hometown, high_school, followed, contacted, groupme, lead, comments, owner_id, added_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(f.name, f.instagram, f.phone, f.hometown, f.high_school, f.followed, f.contacted, f.groupme, f.lead, f.comments, owner, ctx.user.id, t, t).first();
  await bump(db, key, 3600);
  await auditStmt(ctx, { action: 'outreach.add', entity_type: 'rush_lead', entity_id: r.id, summary: `${firstName(ctx.user.name)} added ${f.name} to outreach` }).run();
  if (owner && owner !== ctx.user.id) await sendSystemNotification(ctx.env, { title: 'Outreach', body: `${f.name} is on your outreach list.`, link: LINK, userIds: [owner], label: 'Rush outreach' });
  return { id: r.id };
}

async function find(db, id) {
  const l = await db.prepare('SELECT * FROM rush_leads WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!l) throw new HttpError(404, 'That PNM is gone');
  return l;
}

// The list owner and top admins edit a lead.
async function edit(ctx) {
  const w = await who(ctx), db = ctx.env.DB, l = await find(db, int(ctx.params.id, 'PNM'));
  if (!w.top && l.owner_id !== ctx.user.id) throw new HttpError(403, "Only the brother whose list he's on can change him");
  const f = fields(ctx.body, true);
  if (f.instagram !== undefined || f.phone !== undefined) {
    const dupe = (await matches(db, { name: '', instagram: f.instagram ?? l.instagram, phone: f.phone ?? l.phone }, l.id)).find((m) => m.hard);
    if (dupe) throw new HttpError(409, `${dupe.name} already has that ${dupe.instagram && dupe.instagram === (f.instagram ?? l.instagram) ? 'Instagram' : 'phone'} (${dupe.owner_name ? `${dupe.owner_name}'s list` : 'the pool'})`);
  }
  const keys = Object.keys(f);
  if (!keys.length) return { ok: true };
  await db.prepare(`UPDATE rush_leads SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`)
    .bind(...keys.map((k) => f[k]), ctx.user.id, now(), l.id).run();
  return { ok: true };
}

async function remove(ctx) {
  const w = await who(ctx), db = ctx.env.DB, l = await find(db, int(ctx.params.id, 'PNM'));
  if (!w.top && !(l.owner_id === ctx.user.id && l.added_by === ctx.user.id)) throw new HttpError(403, 'Only top admins can remove a PNM someone else added');
  await db.batch([
    db.prepare('UPDATE rush_leads SET deleted_at = ? WHERE id = ?').bind(now(), l.id),
    auditStmt(ctx, { action: 'outreach.remove', entity_type: 'rush_lead', entity_id: l.id, summary: `${firstName(ctx.user.name)} removed ${l.name} from outreach` }),
  ]);
  return { ok: true };
}

// Top admins move one or many PNMs to a member's list (or back to the pool). One push to the member.
async function assign(ctx) {
  const w = await who(ctx); needTop(w);
  const db = ctx.env.DB;
  const ids = (Array.isArray(ctx.body.ids) ? ctx.body.ids : [ctx.params.id]).map((x) => int(x, 'PNM')).slice(0, 500);
  if (!ids.length) throw new HttpError(400, 'Pick at least one PNM');
  const owner = ctx.body.owner_id == null ? null : int(ctx.body.owner_id, 'List');
  let ownerName = 'the pool';
  if (owner) {
    const u = await db.prepare("SELECT name FROM users WHERE id = ? AND status = 'active'").bind(owner).first();
    if (!u) throw new HttpError(400, 'Pick a brother');
    ownerName = u.name;
  }
  const r = await db.batch([
    db.prepare('UPDATE rush_leads SET owner_id = ?, updated_by = ?, updated_at = ? WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))').bind(owner, ctx.user.id, now(), JSON.stringify(ids)),
    auditStmt(ctx, { action: 'outreach.assign', entity_type: 'rush_lead', entity_id: ids[0], summary: `${firstName(ctx.user.name)} gave ${ids.length} PNM${ids.length === 1 ? '' : 's'} to ${ownerName}` }),
  ]);
  const n = r[0].meta.changes;
  if (owner && owner !== ctx.user.id && n) {
    await sendSystemNotification(ctx.env, { title: 'Outreach', body: `${n} new PNM${n === 1 ? ' is' : 's are'} on your outreach list.`, link: LINK, userIds: [owner], label: 'Rush outreach' });
  }
  return { moved: n };
}

async function star(ctx) {
  const w = await who(ctx); needTop(w);
  const db = ctx.env.DB, l = await find(db, int(ctx.params.id, 'PNM'));
  await db.prepare('UPDATE rush_leads SET starred = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(ctx.body.on ? 1 : 0, ctx.user.id, now(), l.id).run();
  return { ok: true };
}

// Top admins load a big list into the pool (the app turns a pasted sheet into rows). Duplicates are skipped.
async function importLeads(ctx) {
  const w = await who(ctx); needTop(w);
  const db = ctx.env.DB;
  const rows = Array.isArray(ctx.body.rows) ? ctx.body.rows.slice(0, 2000) : [];
  if (!rows.length) throw new HttpError(400, 'Nothing to import');
  const { results: have } = await db.prepare('SELECT instagram, phone FROM rush_leads WHERE deleted_at IS NULL').all();
  const igs = new Set(have.map((h) => h.instagram).filter(Boolean)), phones = new Set(have.map((h) => h.phone).filter(Boolean));
  const t = now(), stmts = [], skipped = [];
  for (const raw of rows) {
    let f;
    try { f = fields({ ...raw, lead: LEADS.includes(raw.lead) ? raw.lead : '' }, false); } catch (e) { skipped.push(`${raw.name || '?'}: ${e.message}`); continue; }
    if ((f.instagram && igs.has(f.instagram)) || (f.phone && phones.has(f.phone))) { skipped.push(`${f.name}: already on a list`); continue; }
    if (f.instagram) igs.add(f.instagram);
    if (f.phone) phones.add(f.phone);
    stmts.push(db.prepare(`INSERT INTO rush_leads (name, instagram, phone, hometown, high_school, lead, comments, owner_id, added_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`).bind(f.name, f.instagram, f.phone, f.hometown, f.high_school, f.lead, f.comments, ctx.user.id, t, t));
  }
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
  if (stmts.length) await auditStmt(ctx, { action: 'outreach.import', entity_type: 'rush_lead', summary: `${firstName(ctx.user.name)} imported ${stmts.length} PNMs into the outreach pool` }).run();
  return { added: stmts.length, skipped };
}

// The outreach committee: top admins add and remove brothers.
async function team(ctx) {
  const w = await who(ctx); needTop(w);
  const { results } = await ctx.env.DB.prepare(`SELECT u.id, u.name, u.pledge_class, EXISTS (SELECT 1 FROM rush_outreach_team t WHERE t.user_id = u.id) AS member
    FROM users u WHERE u.status = 'active' AND u.member = 'active' AND u.name IS NOT NULL AND u.name != '' ORDER BY member DESC, u.name`).all();
  return results.map((u) => ({ ...u, member: !!u.member }));
}

async function setTeam(ctx) {
  const w = await who(ctx); needTop(w);
  const db = ctx.env.DB, uid = int(ctx.body.user_id, 'Brother'), on = !!ctx.body.on;
  const u = await db.prepare("SELECT name FROM users WHERE id = ? AND status = 'active'").bind(uid).first();
  if (!u) throw new HttpError(400, 'Pick a brother');
  await db.batch([
    on ? db.prepare('INSERT OR IGNORE INTO rush_outreach_team (user_id, added_by, added_at) VALUES (?, ?, ?)').bind(uid, ctx.user.id, now())
      : db.prepare('DELETE FROM rush_outreach_team WHERE user_id = ?').bind(uid),
    auditStmt(ctx, { action: 'outreach.team', entity_type: 'user', entity_id: uid, summary: `${firstName(ctx.user.name)} ${on ? 'added' : 'removed'} ${u.name} ${on ? 'to' : 'from'} the outreach committee` }),
  ]);
  if (on) await sendSystemNotification(ctx.env, { title: 'Outreach', body: "You're on the rush outreach committee. Open Rush to see your list.", link: LINK, userIds: [uid], label: 'Rush outreach' });
  return { ok: true };
}

// Called by the sign-up desk: a PNM who was on someone's list gets linked, and that brother becomes his contact.
export async function linkLead(db, pnmId, phone, instagram) {
  const ph = normPhone(phone), ig = normIg(instagram);
  if (ph.length !== 10 && !ig) return;
  await db.batch([
    db.prepare(`UPDATE rush_leads SET pnm_id = ? WHERE deleted_at IS NULL AND pnm_id IS NULL
      AND ((length(?) = 10 AND phone = ?) OR (? != '' AND instagram = ?))`).bind(pnmId, ph, ph, ig, ig),
    db.prepare(`UPDATE rush_pnms SET contact_id = (SELECT owner_id FROM rush_leads WHERE pnm_id = ? AND owner_id IS NOT NULL AND deleted_at IS NULL ORDER BY starred DESC, id LIMIT 1)
      WHERE id = ? AND contact_id IS NULL`).bind(pnmId, pnmId),
  ]);
}

export async function isOutreach(db, userId) {
  return !!(await db.prepare('SELECT 1 FROM rush_outreach_team WHERE user_id = ?').bind(userId).first());
}

// Fixed paths first, so "team" is never read as an id.
export const outreachRoutes = [
  ['GET', '/api/rush/outreach', list],
  ['GET', '/api/rush/outreach/check', check],
  ['GET', '/api/rush/outreach/team', team],
  ['PUT', '/api/rush/outreach/team', setTeam],
  ['POST', '/api/rush/outreach', add],
  ['POST', '/api/rush/outreach/assign', assign],
  ['POST', '/api/rush/outreach/import', importLeads],
  ['PUT', '/api/rush/outreach/:id', edit],
  ['DELETE', '/api/rush/outreach/:id', remove],
  ['POST', '/api/rush/outreach/:id/star', star],
];

// Family tree app (spring update phase 10, migration 0030; round 2).
// Big/little lines drawn from tree_people. Anyone may suggest changes: they wait in his draft (the app draws
// it on his own tree as a preview) until he taps Send, then A, B or C approve or deny them. A, B and C tap
// Save to tree instead, which applies their own draft at once. Pushes: sending tells only A, B and C (never
// the sender); a decision tells only the sender. Nothing else in the tree sends a push.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds } from '../../fines.js';
import { REF, applyItems, findLoop, describe } from '../../../shared/tree.js';

const LINK = '/?tab=tree';
const MAX_ITEMS = 1000;         // a whole line at once; no real cap
const SENDS_PER_HOUR = 30;
const canReview = (ctx) => holds(ctx, 'A', 'B', 'C');
const keyOf = (r) => (r.user_id ? `u:${r.user_id}` : `p:${r.id}`);
const photoUrl = (u) => (u.has_photo ? `/api/users/${u.id}/photo?v=${u.photo_version}` : null);

// Everyone who can appear on the tree, the current big of each, and the pledge class order.
async function load(db) {
  const [{ results: users }, { results: rows }, { results: classes }] = await Promise.all([
    db.prepare(`SELECT u.id, u.name, u.photo_version, (u.photo IS NOT NULL) AS has_photo, u.member, COALESCE(pc.name, u.pledge_class) AS pc
      FROM users u LEFT JOIN pledge_classes pc ON pc.id = u.pledge_class_id
      WHERE u.name IS NOT NULL AND u.name != ''
        AND (u.status = 'active' OR u.id IN (SELECT user_id FROM tree_people WHERE user_id IS NOT NULL))`).all(),
    db.prepare('SELECT * FROM tree_people').all(),
    db.prepare('SELECT name FROM pledge_classes ORDER BY sort DESC, id DESC').all(),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rowOfUser = new Map(rows.filter((r) => r.user_id).map((r) => [r.user_id, r]));
  const people = new Map();
  for (const u of users) {
    people.set(`u:${u.id}`, { key: `u:${u.id}`, user_id: u.id, name: u.name, pc: u.pc || '', photo_url: photoUrl(u), member: u.member });
  }
  for (const r of rows) if (!r.user_id) people.set(`p:${r.id}`, { key: `p:${r.id}`, name: r.name, pc: r.pledge_class || '' });
  const bigOf = {};
  for (const k of people.keys()) bigOf[k] = null;
  for (const r of rows) {
    const k = keyOf(r);
    if (!people.has(k)) continue;
    const b = r.big_id && byId.get(r.big_id);
    bigOf[k] = b && people.has(keyOf(b)) ? keyOf(b) : null;
  }
  return { people, bigOf, rows, byId, rowOfUser, classes: classes.map((c) => c.name) };
}

const nameFn = (st) => (k) => (st.people.get(k) || {}).name;

// Checks a draft's items against the tree as it is now. Returns the cleaned list.
function check(items, st) {
  if (!Array.isArray(items)) throw new HttpError(400, 'Nothing to save');
  if (items.length > MAX_ITEMS) throw new HttpError(400, `At most ${MAX_ITEMS} changes at once`);
  const out = [];
  const newRefs = new Set(items.filter((it) => it && it.op === 'new' && /^n:\d{1,9}$/.test(it.ref)).map((it) => it.ref));
  const known = (k) => k && REF.test(k) && (k.startsWith('n:') ? newRefs.has(k) : st.people.has(k));
  for (const it of items) {
    if (!it || typeof it !== 'object') throw new HttpError(400, 'Something in the changes is broken');
    if (it.op === 'new') {
      if (!/^n:\d{1,9}$/.test(it.ref)) throw new HttpError(400, 'Something in the changes is broken');
      out.push({ op: 'new', ref: it.ref, name: str(it.name, 'Name', { min: 2, max: 60 }), pc: str(it.pc, 'Pledge class', { max: 40, required: false }) || '' });
    } else if (it.op === 'big') {
      if (!known(it.who)) throw new HttpError(409, 'Someone in your changes is no longer on the list. Take that change out.');
      if (it.big != null && !known(it.big)) throw new HttpError(409, 'A big in your changes is no longer on the list. Take that change out.');
      if (it.big === it.who) throw new HttpError(400, "He can't be his own big");
      out.push({ op: 'big', who: it.who, big: it.big || null });
    } else if (it.op === 'edit' || it.op === 'delete') {
      if (!/^p:\d{1,9}$/.test(it.who) || !st.people.has(it.who)) throw new HttpError(409, 'Only typed names can be changed or removed, and that one is gone. Take that change out.');
      out.push(it.op === 'edit'
        ? { op: 'edit', who: it.who, name: str(it.name, 'Name', { min: 2, max: 60 }), pc: str(it.pc, 'Pledge class', { max: 40, required: false }) || '' }
        : { op: 'delete', who: it.who });
    } else throw new HttpError(400, 'Something in the changes is broken');
  }
  const { bigOf } = applyItems(st.bigOf, out);
  const loop = findLoop(bigOf);
  if (loop) {
    const { names } = applyItems(st.bigOf, out);
    const n = (names[loop] && names[loop].name) || nameFn(st)(loop) || 'Someone';
    throw new HttpError(409, `That would make ${n} part of his own line (his big's big would be him). Fix that change.`);
  }
  return out;
}

const changeOut = (c, st) => ({
  id: c.id, status: c.status === 'approving' ? 'submitted' : c.status, note: c.note, created_at: c.created_at, submitted_at: c.submitted_at,
  decided_at: c.decided_at, decision_note: c.decision_note, user_name: c.user_name, user_id: c.user_id, own_save: c.decided_by === c.user_id,
  lines: describe(JSON.parse(c.items), nameFn(st), (k) => (st.people.has(k) ? st.bigOf[k] : undefined)),
});

async function home(ctx) {
  const db = ctx.env.DB, st = await load(db), rev = canReview(ctx);
  const [draft, { results: mine }, waiting] = await Promise.all([
    db.prepare("SELECT id, items, updated_at FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first(),
    db.prepare("SELECT * FROM tree_changes WHERE user_id = ? AND status != 'draft' ORDER BY id DESC LIMIT 10").bind(ctx.user.id).all(),
    rev ? db.prepare("SELECT COUNT(*) AS n FROM tree_changes WHERE status IN ('submitted', 'approving')").first() : { n: 0 },
  ]);
  return {
    people: [...st.people.values()].map((p) => ({ ...p, big: st.bigOf[p.key] || null })),
    classes: st.classes,
    me: `u:${ctx.user.id}`,
    draft: draft ? JSON.parse(draft.items) : [],
    mine: mine.map((c) => changeOut(c, st)),
    can_review: rev,
    waiting: waiting.n,
  };
}

// Saves his draft (the whole list each time). An empty list clears it.
async function saveDraft(ctx) {
  const db = ctx.env.DB, st = await load(db);
  const items = check(ctx.body.items, st);
  const t = now();
  const d = await db.prepare("SELECT id FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first();
  if (!items.length) {
    if (d) await db.prepare('DELETE FROM tree_changes WHERE id = ?').bind(d.id).run();
    return { items: [] };
  }
  if (d) await db.prepare('UPDATE tree_changes SET items = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(items), t, d.id).run();
  else await db.prepare("INSERT INTO tree_changes (user_id, status, items, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?)").bind(ctx.user.id, JSON.stringify(items), t, t).run();
  return { items };
}

async function submit(ctx) {
  const db = ctx.env.DB;
  const key = `tree:u:${ctx.user.id}`;
  if (await isLimited(db, key, SENDS_PER_HOUR, 3600)) throw new HttpError(429, 'Too many sends this hour. Try again later.');
  const d = await db.prepare("SELECT * FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first();
  if (!d) throw new HttpError(400, 'You have no changes to send');
  const st = await load(db);
  const items = check(JSON.parse(d.items), st);
  if (!items.length) throw new HttpError(400, 'You have no changes to send');
  const note = str(ctx.body.note, 'Note', { max: 300, required: false }) || null;
  const t = now();
  await db.batch([
    db.prepare("UPDATE tree_changes SET status = 'submitted', items = ?, note = ?, submitted_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'")
      .bind(JSON.stringify(items), note, t, t, d.id),
    auditStmt(ctx, { action: 'tree.submit', entity_type: 'tree_change', entity_id: d.id,
      summary: `${firstName(ctx.user.name)} sent ${items.length} family tree change${items.length === 1 ? '' : 's'} for review` }),
  ]);
  await bump(db, key, 3600);
  const ids = [...new Set([...(await holderIds(db, 'A')), ...(await holderIds(db, 'B')), ...(await holderIds(db, 'C'))])].filter((id) => id !== ctx.user.id);
  if (ids.length) {
    await sendSystemNotification(ctx.env, { title: 'Family tree changes to review', body: `${ctx.user.name || 'A brother'} sent ${items.length} change${items.length === 1 ? '' : 's'}.`, link: LINK, userIds: ids, label: 'Family tree' });
  }
  return { ok: true, id: d.id };
}

// He takes a submitted change back into his draft (only while he has no other draft).
async function takeBack(ctx) {
  const db = ctx.env.DB, id = int(ctx.params.id, 'Change');
  const c = await db.prepare('SELECT * FROM tree_changes WHERE id = ?').bind(id).first();
  if (!c || c.user_id !== ctx.user.id) throw new HttpError(404, 'Not found');
  if (c.status !== 'submitted') throw new HttpError(409, 'Already reviewed');
  const d = await db.prepare("SELECT id FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first();
  if (d) throw new HttpError(409, 'Send or clear the changes you are working on first');
  const r = await db.prepare("UPDATE tree_changes SET status = 'draft', submitted_at = NULL, updated_at = ? WHERE id = ? AND status = 'submitted'").bind(now(), id).run();
  if (!r.meta.changes) throw new HttpError(409, 'Already reviewed');
  return { ok: true };
}

async function review(ctx) {
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B and C review family tree changes');
  const db = ctx.env.DB, st = await load(db);
  const { results } = await db.prepare(`SELECT c.*, u.name AS user_name FROM tree_changes c JOIN users u ON u.id = c.user_id
    WHERE c.status IN ('submitted', 'approving') ORDER BY c.submitted_at LIMIT 100`).all();
  const { results: done } = await db.prepare(`SELECT c.*, u.name AS user_name, d.name AS decided_name FROM tree_changes c JOIN users u ON u.id = c.user_id
    LEFT JOIN users d ON d.id = c.decided_by WHERE c.status IN ('approved', 'denied') ORDER BY c.decided_at DESC LIMIT 20`).all();
  return {
    waiting: results.map((c) => ({ ...changeOut(c, st), own: c.user_id === ctx.user.id })),
    done: done.map((c) => ({ ...changeOut(c, st), decided_name: c.decided_name })),
  };
}

// Puts a change on the tree. The row is already claimed (status 'approving'); on any error `undo` puts it back.
// One undoable Edit history row covers every tree_people row it touched.
async function applyChange(ctx, c, { note, action, summary, undo }) {
  const db = ctx.env.DB, id = c.id, t = now();
  try {
    const st = await load(db);
    const items = check(JSON.parse(c.items), st);
    if (!items.length) throw new HttpError(400, 'There are no changes to save');
    const src = (ref) => `c${id}:${ref}`;
    const uRefs = new Set(), pRefs = new Set(), gone = [];
    for (const it of items) for (const k of [it.who, it.big]) {
      if (!k) continue;
      if (k.startsWith('u:')) uRefs.add(+k.slice(2));
      if (k.startsWith('p:')) pRefs.add(+k.slice(2));
    }
    for (const it of items) if (it.op === 'delete') gone.push(+it.who.slice(2));
    // Rows before, for Edit history and undo.
    const touched = (rows) => rows.filter((r) => (r.user_id && uRefs.has(r.user_id)) || pRefs.has(r.id) || gone.includes(r.big_id));
    const before = touched(st.rows);
    const idExpr = (k) => (k.startsWith('u:') ? ['(SELECT id FROM tree_people WHERE user_id = ?)', +k.slice(2)]
      : k.startsWith('p:') ? ['?', +k.slice(2)] : ['(SELECT id FROM tree_people WHERE src = ?)', src(k)]);
    const stmts = [];
    for (const it of items) if (it.op === 'new') {
      stmts.push(db.prepare('INSERT INTO tree_people (name, pledge_class, src, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(it.name, it.pc || null, src(it.ref), c.user_id, t));
    }
    for (const uid of uRefs) stmts.push(db.prepare('INSERT OR IGNORE INTO tree_people (user_id, created_by, created_at) VALUES (?, ?, ?)').bind(uid, c.user_id, t));
    for (const it of items) {
      if (it.op === 'big') {
        const [w, wv] = idExpr(it.who);
        if (it.big) { const [b, bv] = idExpr(it.big); stmts.push(db.prepare(`UPDATE tree_people SET big_id = ${b} WHERE id = ${w}`).bind(bv, wv)); }
        else stmts.push(db.prepare(`UPDATE tree_people SET big_id = NULL WHERE id = ${w}`).bind(wv));
      } else if (it.op === 'edit') {
        stmts.push(db.prepare('UPDATE tree_people SET name = ?, pledge_class = ? WHERE id = ? AND user_id IS NULL').bind(it.name, it.pc || null, +it.who.slice(2)));
      } else if (it.op === 'delete') {
        const pid = +it.who.slice(2);
        stmts.push(db.prepare('UPDATE tree_people SET big_id = NULL WHERE big_id = ?').bind(pid), db.prepare('DELETE FROM tree_people WHERE id = ? AND user_id IS NULL').bind(pid));
      }
    }
    stmts.push(db.prepare("UPDATE tree_changes SET status = 'approved', items = ?, decided_at = ?, decided_by = ?, decision_note = ? WHERE id = ?").bind(JSON.stringify(items), t, ctx.user.id, note, id));
    await db.batch(stmts);

    // Rows after, then one Edit history entry that undo can reverse.
    const { results: afterRows } = await db.prepare(`SELECT * FROM tree_people WHERE src LIKE ? OR user_id IN (SELECT value FROM json_each(?))
      OR id IN (SELECT value FROM json_each(?))`).bind(`c${id}:%`, JSON.stringify([...uRefs]), JSON.stringify([...pRefs, ...before.map((r) => r.id)])).all();
    const ids = new Set([...before.map((r) => r.id), ...afterRows.map((r) => r.id)]);
    const b = new Map(before.map((r) => [r.id, r])), a = new Map(afterRows.map((r) => [r.id, r]));
    const lines = describe(items, nameFn(st));
    await auditStmt(ctx, {
      action, entity_type: 'tree_change', entity_id: id, undoable: true,
      before: [...ids].map((i) => ({ t: 'tree_people', k: { id: i }, r: b.get(i) || null })),
      after: [...ids].map((i) => ({ t: 'tree_people', k: { id: i }, r: a.get(i) || null })),
      summary: `${summary}: ${lines.join('; ').slice(0, 400)}`,
    }).run();
    return items;
  } catch (e) {
    await undo.run();
    throw e;
  }
}

async function decide(ctx) {
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B and C review family tree changes');
  const db = ctx.env.DB, id = int(ctx.params.id, 'Change');
  const approve = !!ctx.body.approve;
  const note = str(ctx.body.note, 'Reason', { max: 300, required: false }) || null;
  const c = await db.prepare('SELECT * FROM tree_changes WHERE id = ?').bind(id).first();
  if (!c || c.status === 'draft') throw new HttpError(404, 'Not found');
  if (c.status !== 'submitted') throw new HttpError(409, 'Someone already reviewed these changes');
  // A, B and C may decide their own batches too (round 2). Nobody gets a push about his own decision.
  const own = c.user_id === ctx.user.id;
  const t = now();
  const sender = await db.prepare('SELECT name FROM users WHERE id = ?').bind(c.user_id).first();
  const who = own ? 'his own' : `${firstName(sender && sender.name)}'s`;

  if (!approve) {
    const r = await db.batch([
      db.prepare("UPDATE tree_changes SET status = 'denied', decided_at = ?, decided_by = ?, decision_note = ? WHERE id = ? AND status = 'submitted'").bind(t, ctx.user.id, note, id),
      auditStmt(ctx, { action: 'tree.deny', entity_type: 'tree_change', entity_id: id, summary: `${firstName(ctx.user.name)} denied ${who} family tree changes${note ? `: ${note}` : ''}` }),
    ]);
    if (!r[0].meta.changes) throw new HttpError(409, 'Someone already reviewed these changes');
    if (!own) await sendSystemNotification(ctx.env, { title: 'Family tree changes not approved', body: note || 'Open Family tree to see them.', link: LINK, userIds: [c.user_id], label: 'Family tree' });
    return { ok: true };
  }

  // Claim it first so two reviewers can't apply it twice.
  const claim = await db.prepare("UPDATE tree_changes SET status = 'approving' WHERE id = ? AND status = 'submitted'").bind(id).run();
  if (!claim.meta.changes) throw new HttpError(409, 'Someone already reviewed these changes');
  await applyChange(ctx, c, {
    note, action: 'tree.approve', summary: `${firstName(ctx.user.name)} approved ${who} family tree changes`,
    undo: db.prepare("UPDATE tree_changes SET status = 'submitted' WHERE id = ? AND status = 'approving'").bind(id),
  });
  if (!own) await sendSystemNotification(ctx.env, { title: 'Family tree updated', body: 'Your changes were approved and are on the tree.', link: LINK, userIds: [c.user_id], label: 'Family tree' });
  return { ok: true };
}

// A, B and C: Save to tree. His own draft goes straight on the tree, logged and undoable like an approval. No push.
async function saveOwn(ctx) {
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B and C save straight to the tree. Send yours for review.');
  const db = ctx.env.DB;
  const key = `tree:u:${ctx.user.id}`;
  if (await isLimited(db, key, SENDS_PER_HOUR, 3600)) throw new HttpError(429, 'Too many saves this hour. Try again later.');
  const d = await db.prepare("SELECT * FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first();
  if (!d) throw new HttpError(400, 'You have no changes to save');
  const t = now();
  const claim = await db.prepare("UPDATE tree_changes SET status = 'approving', submitted_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'").bind(t, t, d.id).run();
  if (!claim.meta.changes) throw new HttpError(409, 'Those changes were already saved');
  const items = await applyChange(ctx, d, {
    note: null, action: 'tree.save', summary: `${firstName(ctx.user.name)} saved family tree changes`,
    undo: db.prepare("UPDATE tree_changes SET status = 'draft', submitted_at = NULL WHERE id = ? AND status = 'approving'").bind(d.id),
  });
  await bump(db, key, 3600);
  return { ok: true, id: d.id, n: items.length };
}

// For /api/me: changes waiting for A, B or C (not counting his own). Clears for all three once one decides.
export async function treeMe(ctx) {
  if (!canReview(ctx)) return 0;
  const r = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM tree_changes WHERE status = 'submitted' AND user_id != ?").bind(ctx.user.id).first();
  return r.n;
}

export const treeRoutes = [
  ['GET', '/api/tree', home],
  ['PUT', '/api/tree/draft', saveDraft],
  ['POST', '/api/tree/draft/submit', submit],
  ['POST', '/api/tree/draft/save', saveOwn],
  ['POST', '/api/tree/changes/:id/back', takeBack],
  ['GET', '/api/tree/review', review],
  ['POST', '/api/tree/changes/:id/decide', decide],
];

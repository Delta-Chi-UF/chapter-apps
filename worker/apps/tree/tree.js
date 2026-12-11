// Family tree app (spring update phase 10, migration 0030; round 2).
// Big/little lines drawn from tree_people. Anyone may suggest changes: they wait in his draft (the app draws
// it on his own tree as a preview) until he taps Send, then A, B, C or D approve or deny them. A, B, C and D tap
// Save to tree instead, which applies their own draft at once. Pushes: A, B, C and D get ONE push when changes
// start waiting for them (more sends while some still wait add none), then one reminder a day at 10 AM while
// any have waited 20+ hours (treeCron); never about their own. A decision tells only the sender. The only other push: a new frat family patriarch is told.
// Frat families (migration 0032): four fixed families; a line's family sits on its top person
// (tree_people.family_id) and everyone under him inherits it. Patriarch and background change at once, no review.
import { HttpError, now, str, int, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import { holds } from '../../members.js';
import { sendSystemNotification } from '../../notify.js';
import { holderIds } from '../../fines.js';
import { claimSetting } from '../../money.js';
import { nyParts, todayKey } from '../../../shared/time.js';
import { REF, applyItems, findLoop, describe, rootOf } from '../../../shared/tree.js';

const LINK = '/?tab=tree';
const MAX_ITEMS = 1000;         // a whole line at once; no real cap
const SENDS_PER_HOUR = 30;
const canReview = (ctx) => holds(ctx, 'A', 'B', 'C', 'D');
const keyOf = (r) => (r.user_id ? `u:${r.user_id}` : `p:${r.id}`);
const photoUrl = (u) => (u.has_photo ? `/api/users/${u.id}/photo?v=${u.photo_version}` : null);

// Everyone who can appear on the tree, the current big of each, and the pledge class order.
async function load(db) {
  const [{ results: users }, { results: rows }, { results: classes }, { results: families }] = await Promise.all([
    db.prepare(`SELECT u.id, u.name, u.photo_version, (u.photo IS NOT NULL) AS has_photo, u.member, COALESCE(pc.name, u.pledge_class) AS pc
      FROM users u LEFT JOIN pledge_classes pc ON pc.id = u.pledge_class_id
      WHERE u.name IS NOT NULL AND u.name != ''
        AND (u.status = 'active' OR u.id IN (SELECT user_id FROM tree_people WHERE user_id IS NOT NULL))`).all(),
    db.prepare('SELECT * FROM tree_people').all(),
    db.prepare('SELECT name FROM pledge_classes ORDER BY sort DESC, id DESC').all(),
    db.prepare('SELECT f.*, u.name AS patriarch_name FROM frat_families f LEFT JOIN users u ON u.id = f.patriarch_id ORDER BY f.sort, f.id').all(),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rowOfUser = new Map(rows.filter((r) => r.user_id).map((r) => [r.user_id, r]));
  const people = new Map();
  for (const u of users) {
    people.set(`u:${u.id}`, { key: `u:${u.id}`, user_id: u.id, name: u.name, pc: u.pc || '', photo_url: photoUrl(u), member: u.member });
  }
  for (const r of rows) if (!r.user_id) people.set(`p:${r.id}`, { key: `p:${r.id}`, name: r.name, pc: r.pledge_class || '' });
  const bigOf = {}, famOf = {};
  for (const k of people.keys()) bigOf[k] = null;
  for (const r of rows) {
    const k = keyOf(r);
    if (!people.has(k)) continue;
    const b = r.big_id && byId.get(r.big_id);
    bigOf[k] = b && people.has(keyOf(b)) ? keyOf(b) : null;
    if (r.family_id) famOf[k] = r.family_id;
  }
  return { people, bigOf, famOf, rows, byId, rowOfUser, classes: classes.map((c) => c.name), families };
}

const nameFn = (st) => (k) => (st.people.get(k) || {}).name;
const famNameFn = (st) => (id) => (st.families.find((f) => f.id === id) || {}).name || 'a frat family';
// His frat family today: the one on the top of his line.
const familyOf = (st, k) => st.famOf[rootOf(st.bigOf, k)] || null;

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
    } else if (it.op === 'family') {
      if (!known(it.who)) throw new HttpError(409, 'Someone in your changes is no longer on the list. Take that change out.');
      if (it.family != null && !st.families.some((f) => f.id === it.family)) throw new HttpError(400, 'Pick one of the four frat families');
      out.push({ op: 'family', who: it.who, family: it.family || null });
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
  // 'was' only makes sense before it's applied.
  lines: describe(JSON.parse(c.items), nameFn(st), (k) => (['submitted', 'approving'].includes(c.status) && st.people.has(k) ? st.bigOf[k] : undefined), famNameFn(st)),
});

const photoOf = (f) => (f.bg_photo_id ? `/api/tree/family-photos/${f.bg_photo_id}` : null);
const familiesOut = (ctx, st) => st.families.map((f) => ({
  id: f.id, name: f.name, bg_color: f.bg_color, bg_photo: photoOf(f),
  patriarch: f.patriarch_id ? { key: `u:${f.patriarch_id}`, id: f.patriarch_id, name: f.patriarch_name } : null,
  can_edit: canReview(ctx) || f.patriarch_id === ctx.user.id,
}));

async function home(ctx) {
  const db = ctx.env.DB, st = await load(db), rev = canReview(ctx);
  const [draft, { results: mine }, waiting] = await Promise.all([
    db.prepare("SELECT id, items, updated_at FROM tree_changes WHERE user_id = ? AND status = 'draft'").bind(ctx.user.id).first(),
    db.prepare("SELECT * FROM tree_changes WHERE user_id = ? AND status != 'draft' ORDER BY id DESC LIMIT 10").bind(ctx.user.id).all(),
    rev ? db.prepare("SELECT COUNT(*) AS n FROM tree_changes WHERE status IN ('submitted', 'approving')").first() : { n: 0 },
  ]);
  const { results: lay } = await db.prepare('SELECT key, dx, gap, down, ord FROM tree_layout').all();
  return {
    people: [...st.people.values()].map((p) => ({ ...p, big: st.bigOf[p.key] || null, fam: st.famOf[p.key] || null })),
    families: familiesOut(ctx, st),
    classes: st.classes,
    me: `u:${ctx.user.id}`,
    draft: draft ? JSON.parse(draft.items) : [],
    mine: mine.map((c) => changeOut(c, st)),
    can_review: rev,
    waiting: waiting.n,
    // A, B, C and D's hand tuning of the drawing (everyone sees it).
    layout: Object.fromEntries(lay.map((r) => [r.key, { dx: r.dx, gap: r.gap, down: r.down, ord: r.ord }])),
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
  // One push only when nothing from anyone else was already waiting for that reviewer; the daily reminder covers the rest.
  const { results: before } = await db.prepare("SELECT user_id FROM tree_changes WHERE status = 'submitted' AND id != ?").bind(d.id).all();
  const ids = (await reviewerIds(db)).filter((id) => id !== ctx.user.id && !before.some((r) => r.user_id !== id));
  if (ids.length) {
    await sendSystemNotification(ctx.env, { title: 'New family tree changes', body: 'Open Family tree to review them.', link: LINK, userIds: ids, label: 'Family tree' });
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
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B, C and D review family tree changes');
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
        if (it.big) { const [b, bv] = idExpr(it.big); stmts.push(db.prepare(`UPDATE tree_people SET big_id = ${b}, family_id = NULL WHERE id = ${w}`).bind(bv, wv)); }
        else stmts.push(db.prepare(`UPDATE tree_people SET big_id = NULL WHERE id = ${w}`).bind(wv));
      } else if (it.op === 'family') {
        const [w, wv] = idExpr(it.who);
        stmts.push(db.prepare(`UPDATE tree_people SET family_id = ? WHERE id = ${w}`).bind(it.family || null, wv));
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
    const lines = describe(items, nameFn(st), undefined, famNameFn(st));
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
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B, C and D review family tree changes');
  const db = ctx.env.DB, id = int(ctx.params.id, 'Change');
  const approve = !!ctx.body.approve;
  const note = str(ctx.body.note, 'Reason', { max: 300, required: false }) || null;
  const c = await db.prepare('SELECT * FROM tree_changes WHERE id = ?').bind(id).first();
  if (!c || c.status === 'draft') throw new HttpError(404, 'Not found');
  if (c.status !== 'submitted') throw new HttpError(409, 'Someone already reviewed these changes');
  // A, B, C and D may decide their own batches too (round 2). Nobody gets a push about his own decision.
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

// A, B, C and D: Save to tree. His own draft goes straight on the tree, logged and undoable like an approval. No push.
async function saveOwn(ctx) {
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B, C and D save straight to the tree. Send yours for review.');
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

// ---------- frat families: patriarch and background (apply at once, no review) ----------

async function family(db, id) {
  const f = await db.prepare('SELECT * FROM frat_families WHERE id = ?').bind(id).first();
  if (!f) throw new HttpError(404, 'That frat family is gone');
  return f;
}

// A, B, C or D choose the patriarch (any brother with an account). The patriarch passes it down to a brother in
// his family's tree. The new patriarch gets one push; nobody else is told.
async function setPatriarch(ctx) {
  const db = ctx.env.DB, id = int(ctx.params.id, 'Family');
  const f = await family(db, id);
  const admin = canReview(ctx);
  if (!admin && f.patriarch_id !== ctx.user.id) throw new HttpError(403, 'Only the patriarch, A, B, C or D change the patriarch');
  const uid = ctx.body.user_id == null ? null : int(ctx.body.user_id, 'Brother');
  if (uid === null && !admin) throw new HttpError(400, 'Pick who gets it');
  let u = null;
  if (uid !== null) {
    u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active' AND name IS NOT NULL AND name != ''").bind(uid).first();
    if (!u) throw new HttpError(404, 'That brother is not in the app');
    if (!admin) {
      const st = await load(db);
      if (familyOf(st, `u:${uid}`) !== id) throw new HttpError(409, `Pass it to a brother on the ${f.name} tree`);
    }
  }
  if (uid === f.patriarch_id) return { ok: true };
  const t = now();
  await db.batch([
    db.prepare('UPDATE frat_families SET patriarch_id = ?, updated_at = ? WHERE id = ?').bind(uid, t, id),
    auditStmt(ctx, {
      action: 'family.patriarch', entity_type: 'frat_family', entity_id: id, undoable: true,
      before: [{ t: 'frat_families', k: { id }, r: { name: f.name, patriarch_id: f.patriarch_id } }],
      after: [{ t: 'frat_families', k: { id }, r: { name: f.name, patriarch_id: uid } }],
      summary: u ? `${firstName(ctx.user.name)} made ${u.name} the patriarch of ${f.name}` : `${firstName(ctx.user.name)} cleared the patriarch of ${f.name}`,
    }),
  ]);
  if (u && u.id !== ctx.user.id) {
    await sendSystemNotification(ctx.env, { title: 'Family tree', body: `You're now the patriarch of ${f.name}.`, link: LINK, userIds: [u.id], label: 'Family tree' });
  }
  return { ok: true };
}

// The patriarch, A, B, C or D: a photo (square JPEG, made on the phone like a profile photo) or a plain color.
async function setBackground(ctx) {
  const db = ctx.env.DB, id = int(ctx.params.id, 'Family');
  const f = await family(db, id);
  if (!canReview(ctx) && f.patriarch_id !== ctx.user.id) throw new HttpError(403, 'Only the patriarch, A, B, C or D change the background');
  const t = now();
  const stmts = [];
  let after;
  if (ctx.body.photo != null) {
    const data = ctx.body.photo;
    if (typeof data !== 'string' || data.length > 400000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'The photo must be a JPEG under 300 KB');
    const ph = await db.prepare('INSERT INTO frat_family_photos (family_id, photo, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING id').bind(id, data, ctx.user.id, t).first();
    after = { ...f, bg_photo_id: ph.id, updated_at: t };
    stmts.push(db.prepare('UPDATE frat_families SET bg_photo_id = ?, updated_at = ? WHERE id = ?').bind(ph.id, t, id));
  } else {
    const color = str(ctx.body.color, 'Color', { max: 7 });
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new HttpError(400, 'Pick a color');
    after = { ...f, bg_color: color.toLowerCase(), bg_photo_id: null, updated_at: t };
    stmts.push(db.prepare('UPDATE frat_families SET bg_color = ?, bg_photo_id = NULL, updated_at = ? WHERE id = ?').bind(after.bg_color, t, id));
  }
  stmts.push(auditStmt(ctx, {
    action: 'family.background', entity_type: 'frat_family', entity_id: id, undoable: true,
    before: [{ t: 'frat_families', k: { id }, r: { name: f.name, bg_color: f.bg_color, bg_photo_id: f.bg_photo_id } }],
    after: [{ t: 'frat_families', k: { id }, r: { name: f.name, bg_color: after.bg_color, bg_photo_id: after.bg_photo_id } }],
    summary: `${firstName(ctx.user.name)} changed the ${f.name} background to ${ctx.body.photo != null ? 'a photo' : 'a plain color'}`,
  }));
  await db.batch(stmts);
  return { ok: true, bg_photo: photoOf(after), bg_color: after.bg_color };
}

async function familyPhoto(ctx) {
  const row = await ctx.env.DB.prepare('SELECT photo FROM frat_family_photos WHERE id = ?').bind(int(ctx.params.id, 'Photo')).first();
  if (!row) throw new HttpError(404, 'No photo');
  const [, type, b64] = row.photo.match(/^data:([^;]+);base64,(.*)$/);
  return new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), {
    headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' },
  });
}

// For /api/me: changes waiting for A, B, C or D (not counting his own). Clears for all of them once one decides.
// A, B, C or D fine-tune the drawing: move a brother (and his line) sideways, spread his littles, lengthen the lines
// down to them, or change their order. The whole set of changed people comes in one save, one undoable history row.
const LAYOUT_KEY = /^[up]:\d{1,9}$/;
const within = (v, lo, hi, label) => {
  if (v == null) return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, `${label} is out of range`);
  return n;
};
const sameLay = (a, b) => a.dx === b.dx && a.gap === b.gap && a.down === b.down && (a.ord ?? null) === (b.ord ?? null);

async function saveLayout(ctx) {
  if (!canReview(ctx)) throw new HttpError(403, 'Only A, B, C or D arrange the tree');
  const db = ctx.env.DB, rows = ctx.body.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 600) throw new HttpError(400, 'Nothing to save');
  const want = new Map();
  for (const r of rows) {
    if (!r || typeof r.key !== 'string' || !LAYOUT_KEY.test(r.key)) throw new HttpError(400, 'Save the new names to the tree first');
    want.set(r.key, {
      key: r.key, dx: within(r.dx, -5000, 5000, 'Sideways move'), gap: within(r.gap, -10, 1000, 'Space'),
      down: within(r.down, -20, 800, 'Line length'), ord: r.ord == null ? null : within(r.ord, 0, 999, 'Order'),
    });
  }
  const fam = ctx.body.family_id == null ? null : await family(db, int(ctx.body.family_id, 'Family'));
  const { results: old } = await db.prepare('SELECT key, dx, gap, down, ord FROM tree_layout WHERE key IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify([...want.keys()])).all();
  const had = new Map(old.map((r) => [r.key, r]));
  const t = now(), stmts = [], before = [], after = [];
  for (const r of want.values()) {
    const o = had.get(r.key) || null;
    const plain = !r.dx && !r.gap && !r.down && r.ord == null;
    if (o ? sameLay(o, r) : plain) continue;
    if (plain) stmts.push(db.prepare('DELETE FROM tree_layout WHERE key = ?').bind(r.key));
    else stmts.push(db.prepare('INSERT OR REPLACE INTO tree_layout (key, dx, gap, down, ord, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(r.key, r.dx, r.gap, r.down, r.ord, ctx.user.id, t));
    before.push({ t: 'tree_layout', k: { key: r.key }, r: o });
    after.push({ t: 'tree_layout', k: { key: r.key }, r: plain ? null : r });
  }
  if (!stmts.length) return { ok: true, changed: 0 };
  const n = before.length;
  stmts.push(auditStmt(ctx, {
    action: 'tree.layout', entity_type: fam ? 'frat_family' : 'tree', entity_id: fam ? fam.id : null, undoable: true, before, after,
    summary: `${firstName(ctx.user.name)} arranged ${n} ${n === 1 ? 'brother' : 'brothers'} on the ${fam ? fam.name : 'family'} tree`,
  }));
  await db.batch(stmts);
  return { ok: true, changed: n };
}

async function reviewerIds(db) {
  return [...new Set([...(await holderIds(db, 'A')), ...(await holderIds(db, 'B')), ...(await holderIds(db, 'C')), ...(await holderIds(db, 'D'))])];
}

// 10 AM New York, once a day (claimed): each of A, B, C and D with changes from others that have waited 20+ hours
// gets one reminder with how many brothers are waiting. Run from the 15-minute cron.
export async function treeCron(env, at = new Date()) {
  const db = env.DB;
  if (nyParts(at).h !== 10) return;
  const old = new Date(at.getTime() - 20 * 3600e3).toISOString();
  const { results } = await db.prepare("SELECT user_id, submitted_at FROM tree_changes WHERE status = 'submitted'").all();
  if (!results.some((r) => r.submitted_at <= old)) return;
  if (!(await claimSetting(db, 'tree_nudged_day', todayKey()))) return;
  const byCount = new Map();
  for (const id of await reviewerIds(db)) {
    const mine = results.filter((r) => r.user_id !== id);
    if (!mine.some((r) => r.submitted_at <= old)) continue;
    const n = new Set(mine.map((r) => r.user_id)).size;
    if (!byCount.has(n)) byCount.set(n, []);
    byCount.get(n).push(id);
  }
  for (const [n, ids] of byCount) {
    await sendSystemNotification(env, { title: 'Family tree changes waiting', body: `Changes from ${n} brother${n === 1 ? '' : 's'} still need your review.`, link: LINK, userIds: ids, label: 'Family tree' });
  }
}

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
  ['PUT', '/api/tree/families/:id/patriarch', setPatriarch],
  ['PUT', '/api/tree/families/:id/background', setBackground],
  ['GET', '/api/tree/family-photos/:id', familyPhoto],
  ['PUT', '/api/tree/layout', saveLayout],
];

import { HttpError, now, str, int, bool, dateStr, auditStmt, firstName, getSetting } from '../../lib.js';
import { canStartAvailability } from '../../auth.js';
import { localToIso, parseLocal, daysBetween, fmtDate, fmtTime, todayKey } from '../../../shared/time.js';

// Active polls and availability requests this brother hasn't answered yet (drives the Polls tab badge).
export async function openPollCount(db, userId) {
  const r = await db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM polls p WHERE p.deleted_at IS NULL AND p.closed_at IS NULL AND (p.deadline IS NULL OR p.deadline > ?1)
          AND NOT EXISTS (SELECT 1 FROM posts WHERE posts.poll_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = p.id AND v.user_id = ?2))
     + (SELECT COUNT(*) FROM availability_requests a WHERE a.closed_at IS NULL AND a.end_date >= ?3
          AND NOT EXISTS (SELECT 1 FROM availability_responses x WHERE x.request_id = a.id AND x.user_id = ?2)) AS n`
  ).bind(now(), userId, todayKey()).first();
  return r.n;
}

// ---------- polls ----------

// Polls attached to an Announcements post live in that post, not in the Calendar's Polls tab.
const NOT_IN_POST = 'NOT EXISTS (SELECT 1 FROM posts WHERE posts.poll_id = p.id)';

async function listPolls(ctx) {
  return pollViews(ctx, `p.deleted_at IS NULL AND ${NOT_IN_POST}`, []);
}

// Shapes polls for the phone. `where` filters polls p (parameters in `binds`).
export async function pollViews(ctx, where, binds) {
  const db = ctx.env.DB;
  const [polls, options, votes] = await Promise.all([
    db.prepare(`SELECT p.*, u.name AS created_by_name FROM polls p LEFT JOIN users u ON u.id = p.created_by
                WHERE ${where} ORDER BY p.id DESC LIMIT 100`).bind(...binds).all(),
    db.prepare(`SELECT o.* FROM poll_options o JOIN polls p ON p.id = o.poll_id WHERE ${where} ORDER BY o.sort`).bind(...binds).all(),
    db.prepare(`SELECT v.poll_id, v.option_id, v.user_id FROM poll_votes v JOIN polls p ON p.id = v.poll_id WHERE ${where}`).bind(...binds).all(),
  ]);
  const t = now();
  return polls.results.map((p) => {
    const pv = votes.results.filter((v) => v.poll_id === p.id);
    return {
      id: p.id, kind: p.kind, question: p.question, multi_select: !!p.multi_select, anonymous: !!p.anonymous, deadline: p.deadline,
      created_by: p.created_by, created_by_name: p.created_by_name, created_at: p.created_at, closed_at: p.closed_at,
      open: !p.closed_at && !(p.deadline && p.deadline < t),
      can_manage: ctx.perms.admin || p.created_by === ctx.user.id,
      voters: new Set(pv.map((v) => v.user_id)).size,
      my_votes: pv.filter((v) => v.user_id === ctx.user.id).map((v) => v.option_id),
      options: options.results.filter((o) => o.poll_id === p.id).map((o) => {
        const ov = pv.filter((v) => v.option_id === o.id);
        // Anonymous polls never reveal who voted for what.
        return {
          id: o.id, label: o.label, starts_at: o.starts_at, ends_at: o.ends_at, count: ov.length,
          voters: p.anonymous ? undefined : ov.map((v) => v.user_id),
        };
      }),
    };
  });
}

async function createPoll(ctx) {
  if (!ctx.perms.canPoll) throw new HttpError(403, 'Only exec editors can create polls');
  return { id: await insertPoll(ctx, ctx.body) };
}

// Checks and saves a poll; the caller has already checked who may create it (Calendar polls, Announcements posts).
export async function insertPoll(ctx, b) {
  const question = str(b.question, 'Question', { min: 2, max: 200 });
  const kind = b.kind === 'time' ? 'time' : 'question';
  const raw = Array.isArray(b.options) ? b.options : [];
  let opts;
  if (kind === 'time') {
    // Each option is a proposed time slot in NY wall time; the label is built here so it's consistent.
    opts = raw.map((o) => {
      const s = o && o.start, e = o && o.end;
      if (!parseLocal(s) || s.length !== 16) throw new HttpError(400, 'Each time option needs a date and start time');
      if (e && (!parseLocal(e) || e <= s)) throw new HttpError(400, 'An end time is before its start time');
      const startIso = localToIso(s), endIso = e ? localToIso(e) : null;
      const label = `${fmtDate(s.slice(0, 10))} · ${fmtTime(startIso)}${endIso ? `–${fmtTime(endIso)}` : ''}`;
      return { label, starts_at: startIso, ends_at: endIso };
    }).sort((x, y) => x.starts_at.localeCompare(y.starts_at));
    if (opts.length < 1) throw new HttpError(400, 'Add at least one time');
  } else {
    opts = raw.map((o) => String(o || '').trim()).filter(Boolean).map((label) => ({ label: str(label, 'Option', { max: 100 }) }));
    if (opts.length < 2) throw new HttpError(400, 'Add at least two options');
  }
  if (opts.length > 20) throw new HttpError(400, 'At most 20 options');
  let deadline = null;
  if (b.deadline) {
    if (!parseLocal(b.deadline)) throw new HttpError(400, 'Deadline is invalid');
    deadline = localToIso(b.deadline);
  }
  const db = ctx.env.DB;
  const p = await db.prepare('INSERT INTO polls (question, kind, multi_select, anonymous, deadline, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(question, kind, bool(b.multi_select), bool(b.anonymous), deadline, ctx.user.id, now()).first();
  await db.batch([
    ...opts.map((o, i) => db.prepare('INSERT INTO poll_options (poll_id, label, starts_at, ends_at, sort) VALUES (?, ?, ?, ?, ?)')
      .bind(p.id, o.label, o.starts_at || null, o.ends_at || null, i)),
    auditStmt(ctx, { action: 'poll.create', entity_type: 'poll', entity_id: p.id, summary: `${firstName(ctx.user.name)} created the poll "${question}"` }),
  ]);
  return p.id;
}

async function loadPoll(ctx) {
  const p = await ctx.env.DB.prepare('SELECT * FROM polls WHERE id = ? AND deleted_at IS NULL').bind(int(ctx.params.id, 'id')).first();
  if (!p) throw new HttpError(404, 'Poll not found');
  return p;
}

async function vote(ctx) {
  const db = ctx.env.DB;
  const p = await loadPoll(ctx);
  if (p.closed_at || (p.deadline && p.deadline < now())) throw new HttpError(400, 'This poll is closed');
  const ids = [...new Set((Array.isArray(ctx.body.option_ids) ? ctx.body.option_ids : []).map((i) => int(i, 'Option')))];
  if (!p.multi_select && ids.length > 1) throw new HttpError(400, 'Pick one option');
  const { results } = await db.prepare('SELECT id FROM poll_options WHERE poll_id = ?').bind(p.id).all();
  const valid = new Set(results.map((o) => o.id));
  if (ids.some((i) => !valid.has(i))) throw new HttpError(400, 'Unknown option');
  const t = now();
  await db.batch([
    db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').bind(p.id, ctx.user.id),
    ...ids.map((i) => db.prepare('INSERT INTO poll_votes (poll_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)').bind(p.id, i, ctx.user.id, t)),
  ]);
  return { ok: true };
}

async function setPollState(ctx, field, value, action, verb) {
  const p = await loadPoll(ctx);
  if (!ctx.perms.admin && p.created_by !== ctx.user.id) throw new HttpError(403, 'Only the creator or A, B and C can do that');
  const db = ctx.env.DB;
  const k = { id: p.id };
  await db.batch([
    db.prepare(`UPDATE polls SET ${field} = ? WHERE id = ?`).bind(value, p.id),
    auditStmt(ctx, {
      action, entity_type: 'poll', entity_id: p.id, undoable: true,
      before: [{ t: 'polls', k, r: { [field]: p[field] } }], after: [{ t: 'polls', k, r: { [field]: value } }],
      summary: `${firstName(ctx.user.name)} ${verb} the poll "${p.question}"`,
    }),
  ]);
  return { ok: true };
}

const closePoll = (ctx) => (ctx.body.closed === false
  ? setPollState(ctx, 'closed_at', null, 'poll.reopen', 'reopened')
  : setPollState(ctx, 'closed_at', now(), 'poll.close', 'closed'));
const deletePoll = (ctx) => setPollState(ctx, 'deleted_at', now(), 'poll.delete', 'deleted');

// ---------- availability ----------

const STANDING_RE = /^([0-6])-(\d{2}):(\d{2})$/;
const SLOT_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

async function slotCounts(db, requestId) {
  const { results } = await db.prepare('SELECT slot_start, group_concat(user_id) AS users FROM availability_slots WHERE request_id = ? GROUP BY slot_start')
    .bind(requestId).all();
  return Object.fromEntries(results.map((r) => [r.slot_start, r.users.split(',').map(Number)]));
}

async function listAvailability(ctx) {
  const db = ctx.env.DB;
  const { results } = await db.prepare(
    `SELECT a.*, u.name AS created_by_name,
            (SELECT COUNT(*) FROM availability_responses WHERE request_id = a.id) AS responders,
            EXISTS (SELECT 1 FROM availability_responses WHERE request_id = a.id AND user_id = ?) AS responded
     FROM availability_requests a LEFT JOIN users u ON u.id = a.created_by ORDER BY a.closed_at IS NOT NULL, a.id DESC LIMIT 30`
  ).bind(ctx.user.id).all();
  const out = [];
  for (const r of results) {
    out.push({ ...r, responded: !!r.responded, can_manage: ctx.perms.admin || r.created_by === ctx.user.id, slots: await slotCounts(db, r.id) });
  }
  return out;
}

async function getAvailability(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const r = await db.prepare(
    `SELECT a.*, (SELECT COUNT(*) FROM availability_responses WHERE request_id = a.id) AS responders FROM availability_requests a WHERE a.id = ?`
  ).bind(id).first();
  if (!r) throw new HttpError(404, 'Request not found');
  const { results: mine } = await db.prepare('SELECT slot_start FROM availability_slots WHERE request_id = ? AND user_id = ?').bind(id, ctx.user.id).all();
  const { results: resp } = await db.prepare('SELECT user_id FROM availability_responses WHERE request_id = ?').bind(id).all();
  return {
    ...r, can_manage: ctx.perms.admin || r.created_by === ctx.user.id,
    slots: await slotCounts(db, id), mine: mine.map((s) => s.slot_start), responder_ids: resp.map((x) => x.user_id),
  };
}

async function createAvailability(ctx) {
  const db = ctx.env.DB;
  if (!canStartAvailability(ctx.perms, await getSetting(db, 'exec_can_start_availability', '0'))) {
    throw new HttpError(403, "You can't start availability requests");
  }
  const b = ctx.body;
  const title = str(b.title, 'Title', { min: 1, max: 100 });
  const start = dateStr(b.start_date, 'Start date');
  const end = dateStr(b.end_date, 'End date');
  const days = daysBetween(start, end);
  if (days < 0 || days > 13) throw new HttpError(400, 'Pick a range of 1 to 14 days');
  const ds = int(b.day_start, 'Daily start', { min: 0, max: 1410 });
  const de = int(b.day_end, 'Daily end', { min: 30, max: 1440 });
  if (ds % 30 || de % 30 || de <= ds) throw new HttpError(400, 'Daily window must be in 30-minute steps');
  const r = await db.prepare('INSERT INTO availability_requests (title, start_date, end_date, day_start, day_end, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(title, start, end, ds, de, ctx.user.id, now()).first();
  await auditStmt(ctx, {
    action: 'availability.create', entity_type: 'availability', entity_id: r.id,
    summary: `${firstName(ctx.user.name)} asked for availability: ${title} (${fmtDate(start, { dow: false })} – ${fmtDate(end, { dow: false })})`,
  }).run();
  return { id: r.id };
}

async function saveMine(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const r = await db.prepare('SELECT * FROM availability_requests WHERE id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'Request not found');
  if (r.closed_at) throw new HttpError(400, 'This request is closed');
  const slots = [...new Set(Array.isArray(ctx.body.slots) ? ctx.body.slots : [])];
  if (slots.length > 14 * 48) throw new HttpError(400, 'Too many slots');
  for (const s of slots) {
    const m = SLOT_RE.exec(String(s));
    const min = m ? Number(m[2]) * 60 + Number(m[3]) : -1;
    if (!m || m[1] < r.start_date || m[1] > r.end_date || min < r.day_start || min >= r.day_end || min % 30) {
      throw new HttpError(400, 'Slot outside the request');
    }
  }
  await replaceSlots(db, id, ctx.user.id, slots);
  await db.prepare('INSERT OR REPLACE INTO availability_responses (request_id, user_id, updated_at) VALUES (?, ?, ?)').bind(id, ctx.user.id, now()).run();
  return { ok: true };
}

async function replaceSlots(db, requestId, userId, slots) {
  const stmts = [db.prepare('DELETE FROM availability_slots WHERE request_id = ? AND user_id = ?').bind(requestId, userId)];
  for (let i = 0; i < slots.length; i += 50) {
    const chunk = slots.slice(i, i + 50);
    stmts.push(db.prepare(`INSERT INTO availability_slots (request_id, user_id, slot_start) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`)
      .bind(...chunk.flatMap((s) => [requestId, userId, s])));
  }
  await db.batch(stmts);
}

async function closeAvailability(ctx) {
  const db = ctx.env.DB;
  const id = int(ctx.params.id, 'id');
  const r = await db.prepare('SELECT * FROM availability_requests WHERE id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'Request not found');
  if (!ctx.perms.admin && r.created_by !== ctx.user.id) throw new HttpError(403, 'Only the creator or A, B and C can do that');
  const value = ctx.body.closed === false ? null : now();
  const k = { id };
  await db.batch([
    db.prepare('UPDATE availability_requests SET closed_at = ? WHERE id = ?').bind(value, id),
    auditStmt(ctx, {
      action: value ? 'availability.close' : 'availability.reopen', entity_type: 'availability', entity_id: id, undoable: true,
      before: [{ t: 'availability_requests', k, r: { closed_at: r.closed_at } }], after: [{ t: 'availability_requests', k, r: { closed_at: value } }],
      summary: `${firstName(ctx.user.name)} ${value ? 'closed' : 'reopened'} availability: ${r.title}`,
    }),
  ]);
  return { ok: true };
}

async function getStanding(ctx) {
  const db = ctx.env.DB;
  const { results } = await db.prepare('SELECT slot_start FROM availability_slots WHERE request_id = 0 AND user_id = ?').bind(ctx.user.id).all();
  const { results: n } = await db.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM availability_slots WHERE request_id = 0').all();
  return { mine: results.map((r) => r.slot_start), slots: await slotCounts(db, 0), responders: n[0].n };
}

async function saveStanding(ctx) {
  const slots = [...new Set(Array.isArray(ctx.body.slots) ? ctx.body.slots : [])];
  if (slots.length > 7 * 48) throw new HttpError(400, 'Too many slots');
  for (const s of slots) {
    const m = STANDING_RE.exec(String(s));
    if (!m || Number(m[2]) > 23 || !['00', '30'].includes(m[3])) throw new HttpError(400, 'Invalid slot');
  }
  await replaceSlots(ctx.env.DB, 0, ctx.user.id, slots);
  return { ok: true };
}

export const pollRoutes = [
  ['GET', '/api/polls', listPolls],
  ['POST', '/api/polls', createPoll],
  ['POST', '/api/polls/:id/vote', vote],
  ['POST', '/api/polls/:id/close', closePoll],
  ['DELETE', '/api/polls/:id', deletePoll],
  ['GET', '/api/availability', listAvailability],
  ['POST', '/api/availability', createAvailability],
  ['GET', '/api/availability/standing', getStanding],
  ['PUT', '/api/availability/standing', saveStanding],
  ['GET', '/api/availability/:id', getAvailability],
  ['PUT', '/api/availability/:id/mine', saveMine],
  ['POST', '/api/availability/:id/close', closeAvailability],
];

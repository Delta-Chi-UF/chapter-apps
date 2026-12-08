// Rush app. PNMs sign up at the welcome desk (public form), brothers rate them and leave notes,
// top admins queue them for interview rooms, runners bring them in, interviewers rate them,
// and the result becomes an instant bid or a decision for the top admins. A bid ends in the waiting room
// (Accepted at the next bell) or Holding (has his bid, deciding until the end of the week).
// What each person sees depends on his rush role (rush_roles); brothers never get averages, counts or other people's notes.
// The start flow, bells, activity log and undo live in night.js; settings, roles and the clock in core.js.
import { HttpError, now, str, int, bool, auditStmt, firstName, isLimited, bump } from '../../lib.js';
import {
  DEFAULT_CONFIG, ROLES, ROOM_USES, BID_RUNNER, isAdminRole, roleName, normPhone, normIg, normUse, dedupeKey, findExisting,
  instantBid, publicStatus, extractInterests, interviewRooms, roomTitle, setupChecks,
} from '../../../shared/rush.js';
import {
  OPEN_STATES, full, parse, setSetting, loadSettings, mine, realTop, need, idsWith, push, logAction, getPnm, startStmts, tick,
} from './core.js';
import { linkLead } from './outreach.js';

export { rushRole } from './core.js';

// ---------- reading ----------

async function state(ctx) {
  const db = ctx.env.DB, uid = ctx.user.id;
  const me = await mine(ctx), adm = isAdminRole(me.role);
  // Sees ratings, with who gave each (detail): admins and the walk-out committee.
  const seesRatings = adm || me.role === 'walkout';
  const S = await tick(ctx.env, await loadSettings(db), ctx.waitUntil);
  const t = now();
  const stmts = [
    db.prepare(`SELECT id, first_name, last_name, phone, instagram, hometown, high_school, major, grad_year, photo_version, status,
                       status_at, status_by, in_house, interests, interests_hidden, created_at, flag, flag_by, starred, contact_id, bid_in_at
                FROM rush_pnms WHERE deleted_at IS NULL ORDER BY id`),
    db.prepare(`SELECT pnm_id, value FROM ${S.night ? 'rush_ratings' : 'rush_pre_ratings'} WHERE user_id = ?`).bind(uid),
    db.prepare('SELECT pnm_id, body FROM rush_comments WHERE user_id = ?').bind(uid),
    db.prepare('SELECT pnm_id FROM rush_assignments WHERE user_id = ? AND active = 1 ORDER BY assigned_at').bind(uid),
    db.prepare(`SELECT id, pnm_id, room, state, added_at, go_at, started_at, done_at FROM rush_queue WHERE state IN ${OPEN_STATES} ORDER BY id`),
    db.prepare("SELECT r.queue_id, r.user_id FROM rush_interview_ratings r JOIN rush_queue q ON q.id = r.queue_id WHERE q.state = 'rating'"),
    db.prepare(`SELECT r.user_id, r.role, r.room, r.lead, u.name FROM rush_roles r JOIN users u ON u.id = r.user_id WHERE u.status = 'active'`),
    db.prepare("SELECT id, name FROM users WHERE id IN (SELECT contact_id FROM rush_pnms WHERE contact_id IS NOT NULL AND deleted_at IS NULL)"),
    // Marks the brother as "here tonight" (at most one write a minute).
    db.prepare('INSERT INTO rush_presence (user_id, last_seen) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET last_seen = ?2 WHERE last_seen < ?3')
      .bind(uid, t, new Date(Date.now() - 60000).toISOString()),
  ];
  if (seesRatings) stmts.push(
    db.prepare('SELECT pnm_id, count(*) AS n, avg(value) AS a, min(value) AS lo, max(value) AS hi FROM rush_ratings GROUP BY pnm_id'),
    db.prepare('SELECT pnm_id, count(*) AS n, avg(value) AS a FROM rush_pre_ratings GROUP BY pnm_id'),
  );
  if (adm) stmts.push(
    db.prepare('SELECT pnm_id, count(*) AS n, avg(value) AS a FROM rush_looks GROUP BY pnm_id'),
    db.prepare('SELECT pnm_id, value FROM rush_looks WHERE user_id = ?').bind(uid),
    db.prepare("SELECT pnm_id, count(*) AS n FROM rush_comments WHERE body != '' GROUP BY pnm_id"),
    db.prepare("SELECT pnm_id, room, outcome FROM rush_queue WHERE state = 'closed' ORDER BY id"),
    db.prepare('SELECT a.pnm_id, a.user_id, u.name FROM rush_assignments a JOIN users u ON u.id = a.user_id WHERE a.active = 1'),
    db.prepare('SELECT id, at, user_id, pnm_id, kind, summary, undo IS NOT NULL AS can_undo FROM rush_actions WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1'),
  );
  const res = (await db.batch(stmts)).map((r) => r.results);
  const [pnms, myRatings, myNotes, myAssigned, queue, ivRated, roles, contacts] = res;
  const rated = new Map(myRatings.map((r) => [r.pnm_id, r.value]));
  const notes = new Map(myNotes.map((r) => [r.pnm_id, r.body]));
  const byId = (rows) => new Map((rows || []).map((r) => [r.pnm_id, r]));
  const agg = byId(res[9]), pre = byId(res[10]);
  const looks = byId(res[11]), myLooks = byId(res[12]), noteCount = byId(res[13]), lastIv = byId(res[14]);
  const loc = new Map(queue.map((q) => [q.pnm_id, q]));
  const nameOf = new Map([...roles.map((r) => [r.user_id, r.name]), ...contacts.map((c) => [c.id, c.name])]);

  const out = {
    me, open: S.open, open_at: S.openAt, night: S.night, start_at: S.open ? null : S.startAt || null,
    bell: S.open ? S.bell : null, launched: S.launched, map_done: S.mapDone, now: t, config: { bell_min: S.config.bell_min, room_over_min: S.config.room_over_min, bid_wait_min: S.config.bid_wait_min },
    pnms: pnms.map((p) => {
      const hidden = new Set(parse(p.interests_hidden, []));
      const base = {
        id: p.id, first: p.first_name, last: p.last_name, ig: p.instagram, hometown: p.hometown, hs: p.high_school, major: p.major,
        grad: p.grad_year, pv: p.photo_version, house: !!p.in_house, at: p.created_at,
        tags: parse(p.interests, []).filter((x) => !hidden.has(x)),
        st: publicStatus(p.status), mine: rated.get(p.id) || 0, note: notes.get(p.id) || '',
        contact: p.contact_id ? nameOf.get(p.contact_id) || null : null,
      };
      if (!seesRatings) return base;
      const a = agg.get(p.id), pr = pre.get(p.id);
      const rate = { n: a ? a.n : 0, avg: a ? a.a : null, lo: a ? a.lo : null, hi: a ? a.hi : null, pre_n: pr ? pr.n : 0, pre_avg: pr ? pr.a : null };
      if (!adm) return { ...base, ...rate, flag: p.flag === 'walkout' ? 'walkout' : null };
      const l = looks.get(p.id), q = loc.get(p.id), iv = lastIv.get(p.id);
      return {
        ...base, ...rate, st: p.status, st_at: p.status_at, st_by: p.status_by ? firstName(nameOf.get(p.status_by) || '') || null : null,
        phone: p.phone, starred: !!p.starred, contact_id: p.contact_id, bid_in_at: p.bid_in_at,
        looks: l ? l.a : null, looks_n: l ? l.n : 0, my_looks: myLooks.has(p.id) ? myLooks.get(p.id).value : 0,
        notes: noteCount.has(p.id) ? noteCount.get(p.id).n : 0, q: q ? { id: q.id, room: q.room, state: q.state } : null,
        iv: iv ? { room: iv.room, outcome: iv.outcome } : null,
        flag: p.flag || null, flag_by: p.flag ? firstName(nameOf.get(p.flag_by) || 'An admin') : null,
        ready: p.status === 'active' && !q && !!a && a.n >= S.config.min_ratings && a.a >= S.config.min_avg,
      };
    }),
    assigned: myAssigned.map((a) => a.pnm_id),
  };
  if (me.practice) {
    out.practice = { rooms: [...interviewRooms(S.layout).map((r) => ({ id: r.id, name: roomTitle(r) })), { id: BID_RUNNER, name: 'Bid + waiting' }], mine: S.practice.by === uid };
  }
  const ids = (...st) => pnms.filter((p) => st.includes(p.status)).map((p) => p.id);
  if (adm || me.role === 'walkout') out.walkouts = ids('walkout');
  const bidJob = adm || me.role === 'bidder' || (me.role === 'runner' && me.room === BID_RUNNER);
  if (bidJob) {
    out.bids = pnms.filter((p) => p.status === 'bid').map((p) => ({ id: p.id, at: p.status_at, in_at: p.bid_in_at }));
    out.waiting = ids('waiting');
    out.bid_team = roles.filter((r) => r.role === 'bidder' || (r.role === 'runner' && r.room === BID_RUNNER)).map((r) => ({ id: r.user_id, name: r.name, role: r.role }));
    // The bid giver's own last outcome, for "Undo last".
    if (!adm) {
      out.last = await db.prepare("SELECT id, summary FROM rush_actions WHERE user_id = ? AND kind = 'status' AND undone_at IS NULL AND undo IS NOT NULL AND at > ? ORDER BY id DESC LIMIT 1")
        .bind(uid, new Date(Date.now() - 10 * 60000).toISOString()).first();
    }
  }

  const ratedBy = (qid) => ivRated.filter((r) => r.queue_id === qid).map((r) => r.user_id);
  const team = (room) => roles.filter((r) => r.room === room && (r.role === 'interviewer' || r.role === 'runner'))
    .map((r) => ({ id: r.user_id, name: r.name, role: r.role, lead: !!r.lead }));
  if (adm) {
    out.layout = S.layout; out.config = S.config;
    out.queue = queue.map((q) => ({ ...q, rated: ratedBy(q.id).length }));
    out.roles = roles.map((r) => ({ id: r.user_id, name: r.name, role: r.role, room: r.room, lead: !!r.lead }));
    out.assignments = res[15].map((a) => ({ pnm: a.pnm_id, user: a.user_id, name: a.name }));
    const last = res[16][0];
    out.last = last ? { ...last, by: firstName(nameOf.get(last.user_id) || ''), can_undo: !!last.can_undo } : null;
    if (me.role === 'top' || me.real === 'top') out.checks = setupChecks(S.layout, roles, S.config);
  } else if ((me.role === 'interviewer' || me.role === 'runner') && me.room && me.room !== BID_RUNNER) {
    const room = S.layout.find((r) => r.id === me.room);
    out.room = room ? { id: room.id, label: room.label, title: room.title, use: room.use } : null;
    out.team = team(me.room);
    out.queue = queue.filter((q) => q.room === me.room).map((q) => ({ ...q, i_rated: ratedBy(q.id).includes(uid), rated: ratedBy(q.id).length }));
  }
  return out;
}

async function image(ctx, sql) {
  await mine(ctx);
  const row = await ctx.env.DB.prepare(sql).bind(int(ctx.params.id, 'id')).first();
  const m = row && row.d && row.d.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) throw new HttpError(404, 'No photo');
  return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), {
    headers: { 'content-type': m[1], 'cache-control': 'private, max-age=31536000, immutable' },
  });
}
const thumb = (ctx) => image(ctx, 'SELECT thumb AS d FROM rush_pnms WHERE id = ?');
const photo = (ctx) => image(ctx, 'SELECT coalesce((SELECT data FROM rush_photos WHERE pnm_id = p.id), p.thumb) AS d FROM rush_pnms p WHERE p.id = ?');

// Every rating by name. Admins also get notes, looks and interviews; the walk-out committee gets ratings only.
async function detail(ctx) {
  const me = await need(ctx, 'admin', 'walkout');
  const db = ctx.env.DB, id = int(ctx.params.id, 'id');
  const q = [
    db.prepare('SELECT r.user_id, u.name, r.value, r.updated_at FROM rush_ratings r JOIN users u ON u.id = r.user_id WHERE r.pnm_id = ? ORDER BY r.updated_at DESC').bind(id),
    db.prepare('SELECT r.user_id, u.name, r.value, r.updated_at FROM rush_pre_ratings r JOIN users u ON u.id = r.user_id WHERE r.pnm_id = ? ORDER BY r.updated_at DESC').bind(id),
  ];
  if (me.role === 'walkout') {
    const [ratings, pre] = (await db.batch(q)).map((r) => r.results);
    return { ratings, pre, comments: [], looks: [], interviews: [] };
  }
  const [ratings, pre, comments, looks, interviews] = (await db.batch([...q,
    db.prepare("SELECT c.user_id, u.name, c.body FROM rush_comments c JOIN users u ON u.id = c.user_id WHERE c.pnm_id = ? AND c.body != '' ORDER BY c.updated_at DESC").bind(id),
    db.prepare('SELECT l.user_id, u.name, l.value FROM rush_looks l JOIN users u ON u.id = l.user_id WHERE l.pnm_id = ?').bind(id),
    db.prepare(`SELECT q.id, q.room, q.state, q.outcome, q.started_at, q.done_at,
                  (SELECT group_concat(u.name || ': ' || r.value, ' · ') FROM rush_interview_ratings r JOIN users u ON u.id = r.user_id WHERE r.queue_id = q.id) AS votes
                FROM rush_queue q WHERE q.pnm_id = ? AND q.state != 'removed' ORDER BY q.id`).bind(id),
  ])).map((r) => r.results);
  return { ratings, pre, comments, looks, interviews };
}

// How many PNMs each brother has rated tonight; zeros are the ones to call out.
async function brothers(ctx) {
  await need(ctx, 'admin');
  const db = ctx.env.DB, S = await loadSettings(db);
  const since = S.openAt || '0';
  const { results } = await db.prepare(
    `SELECT u.id, u.name, (SELECT count(*) FROM rush_ratings r WHERE r.user_id = u.id AND r.updated_at >= ?1) AS tonight,
            (SELECT count(*) FROM rush_ratings r WHERE r.user_id = u.id) AS total,
            (SELECT last_seen FROM rush_presence p WHERE p.user_id = u.id AND p.last_seen >= ?1) AS seen,
            (SELECT role FROM rush_roles x WHERE x.user_id = u.id) AS role
     FROM users u WHERE u.status = 'active' AND u.name IS NOT NULL ORDER BY tonight, u.name COLLATE NOCASE`
  ).bind(since).all();
  return results;
}

// ---------- brothers: rating and notes ----------

// Before the first rush night only admins rate, and those ratings are kept apart (the profile's pre-rush view).
async function rate(ctx) {
  const me = await mine(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'id'), value = int(ctx.body.value, 'Rating', { min: 1, max: 5 });
  await getPnm(db, id);
  const S = await loadSettings(db);
  const t = now();
  if (!S.night) {
    if (!isAdminRole(me.role)) throw new HttpError(403, 'Rating opens when rush starts');
    await db.prepare('INSERT INTO rush_pre_ratings (pnm_id, user_id, value, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(pnm_id, user_id) DO UPDATE SET value = ?3, updated_at = ?4')
      .bind(id, ctx.user.id, value, t).run();
    return { ok: true, value, pre: true };
  }
  await db.batch([
    db.prepare('INSERT INTO rush_ratings (pnm_id, user_id, value, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(pnm_id, user_id) DO UPDATE SET value = ?3, updated_at = ?4')
      .bind(id, ctx.user.id, value, t),
    db.prepare('INSERT INTO rush_presence (user_id, last_seen, last_rated_at) VALUES (?1, ?2, ?2) ON CONFLICT(user_id) DO UPDATE SET last_seen = ?2, last_rated_at = ?2')
      .bind(ctx.user.id, t),
  ]);
  return { ok: true, value };
}

async function comment(ctx) {
  await mine(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'id'), body = str(ctx.body.body, 'Note', { max: 2000 });
  await getPnm(db, id);
  await db.prepare('INSERT INTO rush_comments (pnm_id, user_id, body, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(pnm_id, user_id) DO UPDATE SET body = ?3, updated_at = ?4')
    .bind(id, ctx.user.id, body, now()).run();
  // Interests are rebuilt from every brother's note, so editing or clearing a note can remove one too.
  const { results } = await db.prepare('SELECT body FROM rush_comments WHERE pnm_id = ?').bind(id).all();
  const tags = [...new Set(results.flatMap((r) => extractInterests(r.body)))];
  await db.prepare('UPDATE rush_pnms SET interests = ? WHERE id = ?').bind(JSON.stringify(tags), id).run();
  return { ok: true, tags };
}

// ---------- admins ----------

async function setLooks(ctx) {
  await need(ctx, 'admin');
  const id = int(ctx.params.id, 'id'), value = int(ctx.body.value, 'Looks', { min: 1, max: 10 });
  await getPnm(ctx.env.DB, id);
  await ctx.env.DB.prepare('INSERT INTO rush_looks (pnm_id, user_id, value, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(pnm_id, user_id) DO UPDATE SET value = ?3, updated_at = ?4')
    .bind(id, ctx.user.id, value, now()).run();
  return { ok: true };
}

async function hideInterest(ctx) {
  await need(ctx, 'admin');
  const db = ctx.env.DB, id = int(ctx.params.id, 'id'), tag = str(ctx.body.tag, 'Interest', { min: 1, max: 40 });
  const p = await db.prepare('SELECT interests_hidden FROM rush_pnms WHERE id = ?').bind(id).first();
  if (!p) throw new HttpError(404, 'That PNM was removed');
  const hidden = [...new Set([...parse(p.interests_hidden, []), tag])];
  await db.prepare('UPDATE rush_pnms SET interests_hidden = ? WHERE id = ?').bind(JSON.stringify(hidden), id).run();
  return { ok: true };
}

const STATUS_WORDS = {
  active: 'sent back to the floor', walkout: 'put on the walk-out list', walked_out: 'walked out', chapter: 'sent to chapter',
  bid: 'given a bid', waiting: 'accepted (waiting room)', holding: 'put on Holding', accepted: 'accepted', declined: 'marked as declined',
  decision: 'sent to the top admins',
};

// One place for every status change, so the rules, the activity log and the pushes can't drift apart.
export async function applyStatus(ctx, p, status, extra = [], words = null) {
  const db = ctx.env.DB, t = now();
  const told = [];
  const tell = async (where, title, body, link) => told.push(...push(ctx, await idsWith(db, where), title, body, link));
  if (status === 'walkout') await tell("r.role = 'walkout'", 'Walk out', `${full(p)} needs to be walked out.`, '/rush?tab=rush');
  if (status === 'bid') {
    await tell(`r.role = 'runner' AND r.room = '${BID_RUNNER}'`, 'Bring him to the bid room', `${full(p)} earned a bid. Find him and walk him to the bid room.`);
    await tell("r.role = 'bidder'", 'Bid coming', `${full(p)} earned a bid. The runner is bringing him.`);
  }
  if (status === 'decision') await tell("r.role = 'top'", 'Decision needed', `${full(p)} finished his interview without an instant bid.`);
  const summary = `${ctx.user ? firstName(ctx.user.name) : 'Rush'}: ${full(p)} ${words || `was ${STATUS_WORDS[status]}`}`;
  const undo = { ids: [p.id], cols: { status: p.status, status_at: p.status_at, status_by: p.status_by, flag: p.flag, flag_by: p.flag_by, bid_in_at: p.bid_in_at }, expect: { status } };
  await db.batch([
    db.prepare('UPDATE rush_pnms SET status = ?, status_at = ?, status_by = ?, updated_at = ?, flag = NULL, flag_by = NULL, bid_in_at = NULL WHERE id = ?')
      .bind(status, t, ctx.user ? ctx.user.id : null, t, p.id),
    ...(status === 'active' ? [] : [db.prepare("UPDATE rush_queue SET state = 'removed', closed_at = ? WHERE pnm_id = ? AND state IN ('queued','fetching')").bind(t, p.id)]),
    ...extra,
    logAction(ctx, { pnm: p.id, kind: 'status', to: status, summary, undo, told }),
    auditStmt(ctx, { action: 'rush.status', entity_type: 'rush_pnm', entity_id: p.id, summary }),
  ]);
}

// Who may move a PNM from where he is to where. `from` (what the phone showed) makes the first of two top admins win.
function allowed(me, cur, to) {
  const top = me.role === 'top';
  if (top) {
    if (to === 'active') return true;
    if (['bid', 'chapter', 'walkout'].includes(to)) return !['bid', 'waiting', 'holding', 'accepted', 'walked_out'].includes(cur);
    if (to === 'walked_out') return cur === 'walkout';
    if (to === 'waiting' || to === 'holding') return cur === 'bid' || (to === 'holding' && cur === 'waiting') || (to === 'waiting' && cur === 'holding');
    if (to === 'accepted' || to === 'declined') return cur === 'holding' || cur === 'waiting';
    return false;
  }
  if (me.role === 'walkout') return to === 'walked_out' && cur === 'walkout';
  if (me.role === 'bidder') return (to === 'waiting' || to === 'holding') && cur === 'bid';
  return false;
}

async function setStatus(ctx) {
  const db = ctx.env.DB, me = await mine(ctx), id = int(ctx.params.id, 'id'), status = String(ctx.body.status || '');
  const p = await getPnm(db, id);
  if (ctx.body.from && ctx.body.from !== p.status) {
    const by = p.status_by && await db.prepare('SELECT name FROM users WHERE id = ?').bind(p.status_by).first();
    throw new HttpError(409, `${by ? firstName(by.name) : 'Someone'} already ${STATUS_WORDS[p.status] ? `moved him: ${STATUS_WORDS[p.status]}` : 'changed him'}.`);
  }
  if (p.status === status) return { ok: true };
  if (!allowed(me, p.status, status)) throw new HttpError(403, "Your rush role can't do that");
  await applyStatus(ctx, p, status);
  return { ok: true };
}

// A suggestion for the top admins: green flag (an interview) or red (walk him out). The walk-out committee suggests walk-outs only.
async function setFlag(ctx) {
  const me = await need(ctx, 'admin', 'walkout');
  const db = ctx.env.DB, id = int(ctx.params.id, 'id');
  const flag = ['interview', 'walkout'].includes(ctx.body.flag) ? ctx.body.flag : null;
  if (me.role === 'walkout' && flag === 'interview') throw new HttpError(403, 'The walk-out committee suggests walk-outs only');
  const p = await getPnm(db, id);
  if (flag && !['active', 'decision', 'chapter'].includes(p.status)) throw new HttpError(400, `${p.first_name} is not on the floor right now`);
  if (flag === p.flag) return { ok: true };
  const who = firstName(ctx.user.name);
  const told = flag ? push(ctx, await idsWith(db, "r.role = 'top'"), flag === 'interview' ? 'Interview suggested' : 'Walk-out suggested',
    `${who} suggests ${flag === 'interview' ? `sending ${full(p)} to an interview` : `walking ${full(p)} out`}.`) : [];
  const summary = flag ? `${who} suggests ${flag === 'interview' ? 'an interview for' : 'walking out'} ${full(p)}` : `${who} cleared the suggestion on ${full(p)}`;
  await db.batch([
    db.prepare('UPDATE rush_pnms SET flag = ?, flag_by = ?, updated_at = ? WHERE id = ?').bind(flag, flag ? ctx.user.id : null, now(), id),
    logAction(ctx, { pnm: id, kind: 'flag', summary, undo: { ids: [id], cols: { flag: p.flag, flag_by: p.flag_by }, expect: { flag } }, told }),
  ]);
  return { ok: true };
}

async function assign(ctx) {
  await need(ctx, 'admin');
  const db = ctx.env.DB, pnmId = int(ctx.body.pnm_id, 'PNM'), userId = int(ctx.body.user_id, 'Brother'), on = ctx.body.active !== false;
  const p = await getPnm(db, pnmId);
  await db.prepare('INSERT INTO rush_assignments (pnm_id, user_id, active, assigned_by, assigned_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(pnm_id, user_id) DO UPDATE SET active = ?3, assigned_by = ?4, assigned_at = ?5')
    .bind(pnmId, userId, bool(on), ctx.user.id, now()).run();
  if (on) {
    const why = [p.hometown, ...parse(p.interests, []).slice(0, 2)].filter(Boolean).join(', ');
    push(ctx, [userId], `Go meet ${p.first_name}`, `${full(p)}${why ? `: ${why}` : ''}. Rate him after you talk.`, '/rush?tab=rush');
  }
  return { ok: true };
}

async function removePnm(ctx) {
  await need(ctx, 'admin');
  const db = ctx.env.DB, id = int(ctx.params.id, 'id');
  const p = await getPnm(db, id);
  await db.batch([
    db.prepare('UPDATE rush_pnms SET deleted_at = ? WHERE id = ?').bind(now(), id),
    db.prepare(`UPDATE rush_queue SET state = 'removed', closed_at = ? WHERE pnm_id = ? AND state IN ${OPEN_STATES}`).bind(now(), id),
    auditStmt(ctx, { action: 'rush.delete', entity_type: 'rush_pnm', entity_id: id, summary: `${firstName(ctx.user.name)} deleted the PNM ${full(p)}` }),
  ]);
  return { ok: true };
}

// ---------- interview rooms ----------

async function roomOf(db, id) {
  const S = await loadSettings(db);
  const room = interviewRooms(S.layout).find((r) => r.id === id);
  if (!room) throw new HttpError(400, 'That is not an interview room on the map');
  return room;
}
async function entry(ctx, states) {
  const q = await ctx.env.DB.prepare('SELECT * FROM rush_queue WHERE id = ?').bind(int(ctx.params.id, 'id')).first();
  if (!q || !states.includes(q.state)) throw new HttpError(409, 'That already changed. Pull down to refresh.');
  return q;
}
// Interviewers and runners act only on their own room; admins on any.
async function inRoom(ctx, q, role) {
  const me = await mine(ctx);
  if (isAdminRole(me.role)) return me;
  if (me.role !== role || me.room !== q.room) throw new HttpError(403, "That's not your room");
  return me;
}

// Top admins only: admins suggest an interview with a flag (setFlag).
async function addQueue(ctx) {
  await need(ctx);
  const db = ctx.env.DB, pnmId = int(ctx.body.pnm_id, 'PNM');
  if (!(await loadSettings(db)).open) throw new HttpError(400, "Rush hasn't started yet");
  const room = await roomOf(db, str(ctx.body.room, 'Room', { min: 1, max: 40 }));
  const p = await getPnm(db, pnmId);
  if (!['active', 'decision', 'chapter'].includes(p.status)) throw new HttpError(400, `${p.first_name} is not waiting for an interview`);
  const open = await db.prepare(`SELECT id, state, room FROM rush_queue WHERE pnm_id = ? AND state IN ${OPEN_STATES}`).bind(pnmId).first();
  if (open && open.state !== 'queued') throw new HttpError(400, `${p.first_name} is already on his way to or in a room`);
  if (open && open.room === room.id) return { ok: true };
  await db.batch([
    open ? db.prepare('UPDATE rush_queue SET room = ?, added_at = ?, added_by = ? WHERE id = ?').bind(room.id, now(), ctx.user.id, open.id)
      : db.prepare('INSERT INTO rush_queue (pnm_id, room, added_by, added_at) VALUES (?, ?, ?, ?)').bind(pnmId, room.id, ctx.user.id, now()),
    db.prepare("UPDATE rush_pnms SET status = 'active', updated_at = ? WHERE id = ? AND status != 'active'").bind(now(), pnmId),
    db.prepare('UPDATE rush_pnms SET flag = NULL, flag_by = NULL WHERE id = ?').bind(pnmId),
    logAction(ctx, { pnm: pnmId, kind: 'queue', summary: `${firstName(ctx.user.name)} sent ${full(p)} to ${room.title || room.label}` }),
  ]);
  push(ctx, await idsWith(db, "r.role = 'runner' AND r.room = ?", room.id), `${roomTitle(room)}: new in your queue`, `${full(p)} was added. Check your queue.`);
  return { ok: true };
}

// The runner brought him into the room: the interview clock starts. Interviewers can still tap Start themselves.
async function runnerIn(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['queued', 'fetching']);
  await inRoom(ctx, q, 'runner');
  if (await db.prepare("SELECT 1 FROM rush_queue WHERE room = ? AND state IN ('active','rating')").bind(q.room).first()) throw new HttpError(409, 'The room is still busy with the last PNM');
  await db.prepare("UPDATE rush_queue SET state = 'active', go_at = coalesce(go_at, ?1), started_at = ?1 WHERE id = ?2").bind(now(), q.id).run();
  return { ok: true };
}

// The runner can't find him: he leaves the queue and goes back on the board for the top admins.
async function skip(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['queued', 'fetching']);
  await inRoom(ctx, q, 'runner');
  const p = await getPnm(db, q.pnm_id);
  const room = await roomOf(db, q.room).catch(() => null);
  const told = push(ctx, await idsWith(db, "r.role = 'top'"), "Runner couldn't find him", `${full(p)} wasn't found for ${roomTitle(room)}. He's back on the board.`);
  await db.batch([
    db.prepare("UPDATE rush_queue SET state = 'removed', outcome = 'Not found', closed_at = ? WHERE id = ?").bind(now(), q.id),
    logAction(ctx, { pnm: p.id, kind: 'queue', summary: `${firstName(ctx.user.name)} couldn't find ${full(p)} for ${room ? room.title || room.label : 'his room'}`, told }),
  ]);
  return { ok: true };
}

// The bid runner (or the bid giver) says he's in the bid room. in: false takes it back.
async function bidIn(ctx) {
  const me = await mine(ctx);
  if (!(me.role === 'top' || me.role === 'bidder' || (me.role === 'runner' && me.room === BID_RUNNER))) throw new HttpError(403, "Your rush role can't do that");
  const db = ctx.env.DB, p = await getPnm(db, int(ctx.params.id, 'id'));
  if (p.status !== 'bid') throw new HttpError(409, `${p.first_name} isn't waiting for a bid anymore`);
  await db.prepare('UPDATE rush_pnms SET bid_in_at = ? WHERE id = ?').bind(ctx.body.in === false ? null : now(), p.id).run();
  return { ok: true };
}

async function removeQueue(ctx) {
  await need(ctx, 'admin');
  const q = await entry(ctx, ['queued', 'fetching']);
  await ctx.env.DB.prepare("UPDATE rush_queue SET state = 'removed', closed_at = ? WHERE id = ?").bind(now(), q.id).run();
  return { ok: true };
}

// Runner tapped a name and "Go": he's off to find him. The room hears about it.
async function go(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['queued']);
  await inRoom(ctx, q, 'runner');
  const p = await getPnm(db, q.pnm_id);
  await db.prepare("UPDATE rush_queue SET state = 'fetching', go_at = ? WHERE id = ? AND state = 'queued'").bind(now(), q.id).run();
  push(ctx, await idsWith(db, "r.role = 'interviewer' AND r.room = ?", q.room), 'Next PNM is coming', `${firstName(ctx.user.name)} is bringing ${full(p)}.`);
  return { ok: true };
}

async function start(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['queued', 'fetching']);
  await inRoom(ctx, q, 'interviewer');
  if (await db.prepare("SELECT 1 FROM rush_queue WHERE room = ? AND state = 'active'").bind(q.room).first()) throw new HttpError(409, 'This room already has an interview going');
  await db.prepare("UPDATE rush_queue SET state = 'active', started_at = ? WHERE id = ?").bind(now(), q.id).run();
  return { ok: true };
}

async function done(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['active']);
  await inRoom(ctx, q, 'interviewer');
  await db.prepare("UPDATE rush_queue SET state = 'rating', done_at = ? WHERE id = ?").bind(now(), q.id).run();
  const next = await db.prepare(
    "SELECT p.first_name, p.last_name FROM rush_queue q JOIN rush_pnms p ON p.id = q.pnm_id WHERE q.room = ? AND q.state = 'queued' ORDER BY q.id LIMIT 1"
  ).bind(q.room).first();
  const room = await roomOf(db, q.room).catch(() => null);
  push(ctx, await idsWith(db, "r.role = 'runner' AND r.room = ?", q.room), `${roomTitle(room)} is done`,
    next ? `Next up: ${full(next)}. Go get him.` : 'The room is free and the queue is empty.');
  return { ok: true };
}

// Screening rooms: each interviewer gives 1–5 stars. When they're all in, it's an instant bid or the top admins decide.
async function rateInterview(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['rating']);
  const me = await inRoom(ctx, q, 'interviewer');
  const room = await roomOf(db, q.room);
  if (room.use === 'tiebreak') throw new HttpError(400, 'The tiebreak room gives a decision, not stars');
  if (ctx.body.value != null) {
    await db.prepare('INSERT INTO rush_interview_ratings (queue_id, user_id, value, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(queue_id, user_id) DO UPDATE SET value = ?3')
      .bind(q.id, ctx.user.id, int(ctx.body.value, 'Rating', { min: 1, max: 5 }), now()).run();
  }
  const [votes, seats] = (await db.batch([
    db.prepare('SELECT user_id, value FROM rush_interview_ratings WHERE queue_id = ?').bind(q.id),
    db.prepare("SELECT r.user_id FROM rush_roles r JOIN users u ON u.id = r.user_id WHERE u.status = 'active' AND r.role = 'interviewer' AND r.room = ?").bind(q.room),
  ])).map((r) => r.results);
  const everyone = seats.length > 0 && seats.every((s) => votes.some((v) => v.user_id === s.user_id));
  const force = ctx.body.close && (me.lead || isAdminRole(me.role)) && votes.length > 0;
  // Practising alone: the second interviewer is pretend and gives the same stars, so 5 is a bid and anything else a decision.
  const solo = me.practice && me.real && votes.length > 0;
  if (!everyone && !force && !solo) return { ok: true, waiting: Math.max(0, seats.length - votes.length) };
  const values = votes.map((v) => v.value);
  if (solo && values.length === 1) values.push(values[0]);
  const status = instantBid(values) ? 'bid' : 'decision';
  const p = await getPnm(db, q.pnm_id);
  await applyStatus(ctx, p, status, [
    db.prepare("UPDATE rush_queue SET state = 'closed', outcome = ?, closed_at = ? WHERE id = ?").bind(values.sort((a, b) => b - a).join(', '), now(), q.id),
  ]);
  return { ok: true, closed: true };
}

// Tiebreak room: its lead decides Bid, Walk out or Chapter decision.
async function verdict(ctx) {
  const db = ctx.env.DB, q = await entry(ctx, ['rating']);
  const me = await inRoom(ctx, q, 'interviewer');
  if (!me.lead && !isAdminRole(me.role)) throw new HttpError(403, 'Only the lead of the room decides');
  const status = { bid: 'bid', walkout: 'walkout', chapter: 'chapter' }[ctx.body.verdict];
  if (!status) throw new HttpError(400, 'Pick Bid, Walk out or Chapter decision');
  const p = await getPnm(db, q.pnm_id);
  await applyStatus(ctx, p, status, [
    db.prepare("UPDATE rush_queue SET state = 'closed', outcome = ?, closed_at = ? WHERE id = ?").bind(`Tiebreak: ${ctx.body.verdict}`, now(), q.id),
  ]);
  return { ok: true };
}

// ---------- top admins: set up and run the night ----------

async function listRoles(ctx) {
  await need(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.name, (u.photo IS NOT NULL) AS has_photo, u.photo_version, r.role, r.room, r.lead
     FROM users u LEFT JOIN rush_roles r ON r.user_id = u.id WHERE u.status = 'active' AND u.name IS NOT NULL ORDER BY u.name COLLATE NOCASE`
  ).all();
  return results.map((u) => ({
    id: u.id, name: u.name, photo_url: u.has_photo ? `/api/users/${u.id}/photo?v=${u.photo_version}` : null,
    role: u.role || 'brother', room: u.room, lead: !!u.lead,
  }));
}

async function setRole(ctx) {
  await need(ctx);
  const db = ctx.env.DB, userId = int(ctx.body.user_id, 'Brother'), role = ctx.body.role;
  if (!ROLES.some(([k]) => k === role)) throw new HttpError(400, 'Pick a role');
  const u = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!u) throw new HttpError(404, 'Brother not found');
  const needsRoom = role === 'interviewer' || role === 'runner';
  const room = needsRoom && ctx.body.room ? (role === 'runner' && ctx.body.room === BID_RUNNER ? BID_RUNNER : (await roomOf(db, String(ctx.body.room))).id) : null;
  const lead = role === 'interviewer' && room ? bool(ctx.body.lead) : 0;
  const cur = await db.prepare('SELECT role FROM rush_roles WHERE user_id = ?').bind(userId).first();
  if (cur && cur.role === 'top' && role !== 'top') {
    const tops = await db.prepare("SELECT count(*) AS n FROM rush_roles WHERE role = 'top'").first();
    if (tops.n <= 1) throw new HttpError(400, 'Make someone else a top admin first, so rush always has one');
  }
  const stmts = [];
  // A room has one lead: making someone lead takes it from whoever had it.
  if (lead) stmts.push(db.prepare('UPDATE rush_roles SET lead = 0 WHERE room = ? AND user_id != ?').bind(room, userId));
  stmts.push(role === 'brother' ? db.prepare('DELETE FROM rush_roles WHERE user_id = ?').bind(userId)
    : db.prepare('INSERT OR REPLACE INTO rush_roles (user_id, role, room, lead, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(userId, role, room, lead, ctx.user.id, now()));
  stmts.push(auditStmt(ctx, { action: 'rush.role', entity_type: 'user', entity_id: userId, summary: `${firstName(ctx.user.name)} set ${u.name}'s rush role to ${roleName(role)}` }));
  await db.batch(stmts);
  return { ok: true };
}

const num = (v, lo, hi, field) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `${field} is invalid`); return Math.round(n); };

async function saveLayout(ctx) {
  await need(ctx);
  const raw = ctx.body.layout;
  if (!Array.isArray(raw) || !raw.length || raw.length > 120) throw new HttpError(400, 'The map needs between 1 and 120 rooms');
  const seen = new Set();
  const layout = raw.map((r) => {
    const id = str(r.id, 'Room id', { min: 1, max: 40 });
    if (seen.has(id)) throw new HttpError(400, 'Two rooms have the same id');
    seen.add(id);
    return {
      id, label: str(r.label, 'Room name', { max: 40 }), title: str(r.title, 'Room job', { max: 40 }),
      x: num(r.x, -200, 1200, 'Position'), y: num(r.y, -200, 1400, 'Position'), w: num(r.w, 16, 1000, 'Size'), h: num(r.h, 16, 1200, 'Size'),
      kind: ['room', 'hall', 'common', 'deck', 'yard'].includes(r.kind) ? r.kind : 'room',
      use: normUse(r.use),
    };
  });
  await ctx.env.DB.batch([
    setSetting(ctx.env.DB, 'rush_layout', JSON.stringify(layout)),
    setSetting(ctx.env.DB, 'rush_map_done', '1'),
    auditStmt(ctx, { action: 'rush.layout', entity_type: 'rush', summary: `${firstName(ctx.user.name)} changed the rush house map` }),
  ]);
  return { ok: true };
}

async function saveConfig(ctx) {
  await need(ctx);
  const b = ctx.body;
  const years = Array.isArray(b.grad_years) ? b.grad_years.map((y) => str(String(y), 'Grad year', { min: 4, max: 4 })).slice(0, 6) : DEFAULT_CONFIG.grad_years;
  const config = {
    min_ratings: int(b.min_ratings, 'Minimum ratings', { min: 1, max: 50 }),
    min_avg: Math.round(Math.min(5, Math.max(1, Number(b.min_avg) || DEFAULT_CONFIG.min_avg)) * 10) / 10,
    nudge_min: int(b.nudge_min, 'Reminder minutes', { min: 10, max: 180 }),
    grad_years: years.length ? years : DEFAULT_CONFIG.grad_years,
    bell_min: int(b.bell_min ?? DEFAULT_CONFIG.bell_min, 'Minutes between bells', { min: 5, max: 90 }),
    room_over_min: int(b.room_over_min ?? DEFAULT_CONFIG.room_over_min, 'Interview length', { min: 2, max: 30 }),
    bid_wait_min: int(b.bid_wait_min ?? DEFAULT_CONFIG.bid_wait_min, 'Bid wait', { min: 2, max: 60 }),
  };
  await setSetting(ctx.env.DB, 'rush_config', JSON.stringify(config)).run();
  return config;
}

// Opens Rush to the whole chapter (or hides it again). Before this, only top admins see the tile.
async function setLaunched(ctx) {
  await need(ctx);
  const on = !!ctx.body.launched;
  if ((await loadSettings(ctx.env.DB)).practice) throw new HttpError(400, 'End practice first');
  await ctx.env.DB.batch([
    setSetting(ctx.env.DB, 'rush_launched', on ? '1' : '0'),
    auditStmt(ctx, { action: 'rush.launch', entity_type: 'rush', summary: `${firstName(ctx.user.name)} ${on ? 'launched Rush to the chapter' : 'hid Rush from the chapter'}` }),
  ]);
  return { ok: true };
}

// Rush starts only through Start rush (night.js): password, setup check, start time. This ends the night.
async function setOpen(ctx) {
  await need(ctx);
  const db = ctx.env.DB, open = !!ctx.body.open;
  if (open) throw new HttpError(400, 'Start rush from the board: Start rush, then set the time');
  const who = firstName(ctx.user.name);
  // Ending the night only empties "In the house". Nobody is deleted and no rating is touched.
  await db.batch([
    setSetting(db, 'rush_open', '0'),
    db.prepare("DELETE FROM settings WHERE key = 'rush_bell'"),
    logAction(ctx, { kind: 'end', summary: `${who} ended rush for the night` }),
    db.prepare('UPDATE rush_pnms SET in_house = 0 WHERE in_house = 1'),
    auditStmt(ctx, { action: 'rush.close', entity_type: 'rush', summary: `${who} ended rush for the night` }),
  ]);
  return { ok: true };
}

// ---------- practice: one top admin runs the whole night alone ----------

const FAKES = [
  ['Jake', 'Morrison', 'Tampa', 'Finance', ['Golf', 'Fishing'], 5], ['Tyler', 'Bennett', 'Orlando', 'Mechanical Engineering', ['Lifting', 'Cars'], 5],
  ['Ryan', 'Castillo', 'Miami', 'Business', ['Soccer', 'Beach'], 4], ['Connor', 'Walsh', 'Jacksonville', 'Computer Science', ['Video games', 'Chess'], 4],
  ['Dylan', 'Price', 'Naples', 'Accounting', ['Boating', 'Golf'], 4], ['Mason', 'Reed', 'Sarasota', 'Biology', ['Surfing', 'Running'], 3],
  ['Ethan', 'Brooks', 'Atlanta', 'Marketing', ['Basketball', 'Music'], 3], ['Luke', 'Hayes', 'Boca Raton', 'Economics', ['Poker', 'Investing'], 3],
  ['Owen', 'Foster', 'Tallahassee', 'Political Science', ['Football', 'Gators'], 2], ['Caleb', 'Turner', 'Chicago', 'Advertising', ['Hockey', 'Movies'], 2],
  ['Noah', 'Sullivan', 'Gainesville', 'Civil Engineering', ['Hunting', 'Outdoors'], 4], ['Max', 'Delgado', 'Weston', 'Pre-med', ['Tennis', 'Travel'], 5],
];
const avatar = (a, b, i) => `data:image/svg+xml;base64,${btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="hsl(${(i * 47) % 360},45%,45%)"/><text x="120" y="152" font-size="96" font-family="Arial,sans-serif" fill="#fff" text-anchor="middle">${a[0]}${b[0]}</text></svg>`)}`;

// Start: hides Rush from the chapter, turns rush on and adds 12 pretend PNMs with pretend ratings.
// End: deletes every PNM added since the start (pretend ones and practice sign-ups) and puts everything back.
async function setPractice(ctx) {
  await realTop(ctx);
  const db = ctx.env.DB, S = await loadSettings(db), on = !!ctx.body.on, who = firstName(ctx.user.name);
  if (on === !!S.practice) return { ok: true };
  if (on) {
    const t = now();
    const prev = { launched: S.raw.rush_launched || '0', open: S.raw.rush_open || '0', open_at: S.raw.rush_open_at || '', night: S.raw.rush_night || '0', bell: S.raw.rush_bell || '' };
    await db.batch([
      ...FAKES.map(([a, b, town, major, tags], i) => db.prepare(
        `INSERT OR REPLACE INTO rush_pnms (first_name, last_name, phone, hometown, major, grad_year, thumb, photo_version, dedupe_key, in_house, interests, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, 1, ?9, ?10, ?10)`
      ).bind(a, b, `55501000${String(i).padStart(2, '0')}`, town, major, S.config.grad_years[i % S.config.grad_years.length], avatar(a, b, i), `practice:${i}`, JSON.stringify(tags), t)),
      setSetting(db, 'rush_practice', JSON.stringify({ by: ctx.user.id, at: t, prev, as: null })),
      ...startStmts(db, S, Date.parse(t)),
      auditStmt(ctx, { action: 'rush.practice', entity_type: 'rush', summary: `${who} started a rush practice run` }),
    ]);
    // Pretend ratings from other brothers so the board's lists have something in them.
    const [pn, us] = (await db.batch([
      db.prepare("SELECT id, dedupe_key FROM rush_pnms WHERE dedupe_key LIKE 'practice:%'"),
      db.prepare("SELECT id FROM users WHERE status = 'active' AND id != ? ORDER BY id LIMIT 8").bind(ctx.user.id),
    ])).map((r) => r.results);
    const rows = [];
    for (const p of pn) {
      const i = Number(p.dedupe_key.split(':')[1]), base = FAKES[i][5];
      us.slice(0, i % 4 === 3 ? 2 : 8).forEach((u, j) => rows.push(`(${p.id}, ${u.id}, ${Math.min(5, Math.max(1, base + ((i + j) % 3) - 1))}, ?1, ?1)`));
    }
    if (rows.length) await db.prepare(`INSERT OR REPLACE INTO rush_ratings (pnm_id, user_id, value, created_at, updated_at) VALUES ${rows.join(', ')}`).bind(t).run();
    return { ok: true };
  }
  const P = S.practice, where = 'pnm_id IN (SELECT id FROM rush_pnms WHERE created_at >= ?1)';
  await db.batch([
    db.prepare(`DELETE FROM rush_interview_ratings WHERE queue_id IN (SELECT id FROM rush_queue WHERE ${where})`).bind(P.at),
    db.prepare('DELETE FROM rush_actions WHERE at >= ?').bind(P.at),
    ...['rush_queue', 'rush_ratings', 'rush_pre_ratings', 'rush_comments', 'rush_looks', 'rush_assignments', 'rush_photos', 'rush_signup_log'].map((tb) => db.prepare(`DELETE FROM ${tb} WHERE ${where}`).bind(P.at)),
    db.prepare('DELETE FROM rush_pnms WHERE created_at >= ?').bind(P.at),
    setSetting(db, 'rush_launched', P.prev.launched), setSetting(db, 'rush_open', P.prev.open), setSetting(db, 'rush_open_at', P.prev.open_at),
    setSetting(db, 'rush_night', P.prev.night || '0'), setSetting(db, 'rush_bell', P.prev.bell || ''),
    db.prepare("DELETE FROM settings WHERE key = 'rush_practice'"),
    auditStmt(ctx, { action: 'rush.practice', entity_type: 'rush', summary: `${who} ended the rush practice run` }),
  ]);
  return { ok: true };
}

// "Act as": the top admin who started practice sees Rush exactly as that role would.
async function practiceAs(ctx) {
  await realTop(ctx);
  const db = ctx.env.DB, S = await loadSettings(db), role = ctx.body.role;
  if (!S.practice || S.practice.by !== ctx.user.id) throw new HttpError(400, 'Start practice first');
  if (!ROLES.some(([k]) => k === role)) throw new HttpError(400, 'Pick a role');
  let as = null;
  if (role !== 'top') {
    const needsRoom = role === 'interviewer' || role === 'runner';
    const rooms = interviewRooms(S.layout);
    const room = role === 'runner' && ctx.body.room === BID_RUNNER ? BID_RUNNER
      : needsRoom ? (rooms.find((r) => r.id === ctx.body.room) || rooms[0] || {}).id || null : null;
    as = { role, room, lead: role === 'interviewer' };
  }
  await setSetting(db, 'rush_practice', JSON.stringify({ ...S.practice, as })).run();
  return { ok: true };
}

async function testPush(ctx) {
  await need(ctx);
  const ids = await idsWith(ctx.env.DB, '1 = 1');
  const r = await sendSystemNotification(ctx.env, { title: 'Rush test', body: 'If you can read this on your lock screen, you are set for rush.', link: '/rush', userIds: ids, label: 'Rush roles' });
  return r;
}

async function deleted(ctx) {
  await need(ctx);
  const { results } = await ctx.env.DB.prepare('SELECT id, first_name, last_name, deleted_at FROM rush_pnms WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all();
  return results;
}

async function restore(ctx) {
  await need(ctx);
  await ctx.env.DB.prepare('UPDATE rush_pnms SET deleted_at = NULL WHERE id = ?').bind(int(ctx.params.id, 'id')).run();
  return { ok: true };
}

// Permanent. Takes his ratings, notes, photos and interview history with him.
async function erase(ctx) {
  await need(ctx);
  const db = ctx.env.DB;
  const where = 'pnm_id IN (SELECT id FROM rush_pnms WHERE deleted_at IS NOT NULL)';
  const res = await db.batch([
    db.prepare(`DELETE FROM rush_interview_ratings WHERE queue_id IN (SELECT id FROM rush_queue WHERE ${where})`),
    ...['rush_queue', 'rush_ratings', 'rush_pre_ratings', 'rush_comments', 'rush_looks', 'rush_assignments', 'rush_photos', 'rush_actions'].map((t) => db.prepare(`DELETE FROM ${t} WHERE ${where}`)),
    db.prepare('DELETE FROM rush_pnms WHERE deleted_at IS NOT NULL'),
    auditStmt(ctx, { action: 'rush.erase', entity_type: 'rush', summary: `${firstName(ctx.user.name)} permanently erased the deleted PNMs` }),
  ]);
  return { erased: res[9].meta.changes };
}

async function exportCsv(ctx) {
  await need(ctx, 'admin');
  const { results } = await ctx.env.DB.prepare(
    `SELECT p.first_name, p.last_name, p.phone, p.instagram, p.hometown, p.high_school, p.major, p.grad_year, p.status, p.in_house, p.interests, p.created_at,
            (SELECT count(*) FROM rush_ratings r WHERE r.pnm_id = p.id) AS ratings,
            (SELECT round(avg(value), 2) FROM rush_ratings r WHERE r.pnm_id = p.id) AS average,
            (SELECT group_concat(q.outcome, ' / ') FROM rush_queue q WHERE q.pnm_id = p.id AND q.state = 'closed') AS interviews,
            (SELECT group_concat(u.name || ': ' || c.body, ' | ') FROM rush_comments c JOIN users u ON u.id = c.user_id WHERE c.pnm_id = p.id AND c.body != '') AS notes
     FROM rush_pnms p WHERE p.deleted_at IS NULL ORDER BY p.last_name COLLATE NOCASE, p.first_name COLLATE NOCASE`
  ).all();
  const cols = ['first_name', 'last_name', 'phone', 'instagram', 'hometown', 'high_school', 'major', 'grad_year', 'status', 'in_house', 'ratings', 'average', 'interviews', 'interests', 'notes', 'created_at'];
  // A leading ' stops a spreadsheet from running a cell that starts with = + - or @ as a formula.
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const csv = [cols.join(','), ...results.map((r) => cols.map((c) => cell(c === 'interests' ? parse(r[c], []).join(', ') : r[c])).join(','))].join('\r\n');
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="rush-pnms.csv"', 'cache-control': 'no-store' } });
}

// ---------- welcome desk (public) ----------

async function deskInfo(ctx) {
  const S = await loadSettings(ctx.env.DB);
  return { grad_years: S.config.grad_years };
}

const dataUrl = (v, field, max) => {
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) throw new HttpError(400, `${field} is missing. Take the photo again.`);
  if (v.length > max) throw new HttpError(400, `${field} is too large. Take the photo again.`);
  return v;
};

async function signup(ctx) {
  const db = ctx.env.DB, b = ctx.body, t = now();
  const log = (name, outcome, id = null) => db.prepare('INSERT INTO rush_signup_log (received_at, name, outcome, pnm_id) VALUES (?, ?, ?, ?)').bind(t, name, outcome, id).run();
  // Everyone at the door shares the house wifi, so the limit is per address and generous.
  const key = `rushdesk:${ctx.ip}`;
  if (await isLimited(db, key, 600, 3600)) throw new HttpError(429, 'Too many sign-ups from here. Find a brother at the desk.');
  let s;
  try {
    const name = (v, f) => { const x = str(v, f, { min: 2, max: 40 }); if (!/^[\p{L}][\p{L} .'-]+$/u.test(x)) throw new HttpError(400, `${f} should be letters only`); return x; };
    s = {
      first_name: name(b.first_name, 'First name'), last_name: name(b.last_name, 'Last name'),
      phone: normPhone(b.phone), instagram: normIg(str(b.instagram, 'Instagram', { max: 60 })),
      hometown: str(b.hometown, 'Hometown', { min: 2, max: 80 }), high_school: str(b.high_school, 'High school', { max: 80 }),
      major: str(b.major, 'Major', { min: 2, max: 80 }), grad_year: str(b.grad_year, 'Grad year', { min: 2, max: 20 }),
      thumb: dataUrl(b.thumb, 'Photo', 61440), photo: dataUrl(b.photo, 'Photo', 900000),
    };
    if (s.phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit phone number');
  } catch (e) {
    if (e instanceof HttpError) await log(`${b.first_name || ''} ${b.last_name || ''}`.trim().slice(0, 80), `rejected: ${e.message}`);
    throw e;
  }
  await bump(db, key, 3600);
  const S = await loadSettings(db);
  const { results } = await db.prepare('SELECT id, first_name, last_name, phone, instagram FROM rush_pnms WHERE deleted_at IS NULL').all();
  const match = findExisting(results, s);
  const house = S.open ? 1 : 0;
  let id, outcome;
  if (match) {
    // A returning PNM keeps his card, ratings and status. A re-submit can only add: blanks never overwrite.
    id = match.id; outcome = 'updated';
    await db.prepare(
      `UPDATE rush_pnms SET first_name = ?1, last_name = ?2, phone = coalesce(nullif(?3, ''), phone), instagram = coalesce(nullif(?4, ''), instagram),
         hometown = ?5, high_school = coalesce(nullif(?6, ''), high_school), major = ?7, grad_year = ?8, thumb = ?9,
         photo_version = photo_version + 1, in_house = max(in_house, ?10), updated_at = ?11 WHERE id = ?12`
    ).bind(s.first_name, s.last_name, s.phone, s.instagram, s.hometown, s.high_school, s.major, s.grad_year, s.thumb, house, t, id).run();
  } else {
    outcome = 'created';
    const row = await db.prepare(
      `INSERT INTO rush_pnms (first_name, last_name, phone, instagram, hometown, high_school, major, grad_year, thumb, photo_version, dedupe_key, in_house, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, ?12, ?12)
       ON CONFLICT(dedupe_key) DO UPDATE SET thumb = ?9, photo_version = photo_version + 1, in_house = max(in_house, ?11), deleted_at = NULL, updated_at = ?12 RETURNING id`
    ).bind(s.first_name, s.last_name, s.phone, s.instagram || null, s.hometown, s.high_school || null, s.major, s.grad_year, s.thumb, dedupeKey(s), house, t).first();
    id = row.id;
  }
  await db.prepare('INSERT OR REPLACE INTO rush_photos (pnm_id, data) VALUES (?, ?)').bind(id, s.photo).run();
  await linkLead(db, id, s.phone, s.instagram);
  await log(full(s), outcome, id);
  return { ok: true, [outcome]: true };
}

// ---------- every minute: remind brothers who are here but haven't rated in a while ----------

export async function rushCron(env) {
  const db = env.DB, S = await tick(env, await loadSettings(db), null);
  if (!S.open || !S.openAt || S.practice) return;
  const cutoff = new Date(Date.now() - S.config.nudge_min * 60000).toISOString();
  if (S.openAt > cutoff) return;
  const { results } = await db.prepare(
    `SELECT p.user_id FROM rush_presence p JOIN users u ON u.id = p.user_id
     WHERE u.status = 'active' AND p.last_seen >= ?1 AND coalesce(p.last_rated_at, '') < ?2 AND coalesce(p.last_nudge_at, '') < ?2
       AND NOT EXISTS (SELECT 1 FROM rush_roles r WHERE r.user_id = p.user_id AND r.role IN ('top','admin','interviewer','runner','bidder')) LIMIT 200`
  ).bind(S.openAt, cutoff).all();
  const ids = results.map((r) => r.user_id);
  if (!ids.length) return;
  // Claim them first: two Workers share this database and only one should send.
  const t = now();
  const claimed = [];
  for (const id of ids) {
    const r = await db.prepare("UPDATE rush_presence SET last_nudge_at = ?1 WHERE user_id = ?2 AND coalesce(last_nudge_at, '') < ?3").bind(t, id, cutoff).run();
    if (r.meta.changes) claimed.push(id);
  }
  if (claimed.length) {
    await sendSystemNotification(env, {
      title: 'Rate who you talked to', body: `You haven't rated a PNM in ${S.config.nudge_min} minutes. Open Rush and rate the guys you've met.`,
      link: '/rush?tab=rush', userIds: claimed, label: 'Brothers at rush',
    });
  }
}

export const rushRoutes = [
  ['GET', '/api/rush/state', state],
  ['GET', '/api/rush/pnms/:id/thumb', thumb],
  ['GET', '/api/rush/pnms/:id/photo', photo],
  ['GET', '/api/rush/pnms/:id', detail],
  ['PUT', '/api/rush/pnms/:id/rating', rate],
  ['PUT', '/api/rush/pnms/:id/comment', comment],
  ['PUT', '/api/rush/pnms/:id/looks', setLooks],
  ['POST', '/api/rush/pnms/:id/status', setStatus],
  ['POST', '/api/rush/pnms/:id/hide-interest', hideInterest],
  ['POST', '/api/rush/pnms/:id/flag', setFlag],
  ['POST', '/api/rush/pnms/:id/restore', restore],
  ['DELETE', '/api/rush/pnms/:id', removePnm],
  ['GET', '/api/rush/brothers', brothers],
  ['POST', '/api/rush/assign', assign],
  ['POST', '/api/rush/queue', addQueue],
  ['DELETE', '/api/rush/queue/:id', removeQueue],
  ['POST', '/api/rush/queue/:id/go', go],
  ['POST', '/api/rush/queue/:id/in', runnerIn],
  ['POST', '/api/rush/queue/:id/skip', skip],
  ['POST', '/api/rush/pnms/:id/bid-in', bidIn],
  ['POST', '/api/rush/queue/:id/start', start],
  ['POST', '/api/rush/queue/:id/done', done],
  ['POST', '/api/rush/queue/:id/rate', rateInterview],
  ['POST', '/api/rush/queue/:id/verdict', verdict],
  ['GET', '/api/rush/roles', listRoles],
  ['PUT', '/api/rush/roles', setRole],
  ['PUT', '/api/rush/layout', saveLayout],
  ['PUT', '/api/rush/config', saveConfig],
  ['POST', '/api/rush/open', setOpen],
  ['POST', '/api/rush/launch', setLaunched],
  ['POST', '/api/rush/practice', setPractice],
  ['POST', '/api/rush/practice/as', practiceAs],
  ['POST', '/api/rush/test-push', testPush],
  ['GET', '/api/rush/deleted', deleted],
  ['POST', '/api/rush/erase', erase],
  ['GET', '/api/rush/export', exportCsv],
  ['GET', '/api/rush/desk', deskInfo, { public: true }],
  ['POST', '/api/rush/signup', signup, { public: true }],
];

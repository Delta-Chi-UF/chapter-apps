// Running rush night, for top admins: start rush (password, setup check, start time; it starts on its own),
// the bell (pause, resume, ring now, set the time, -5/+5), the activity log with Undo, stars, contacts and the recap.
import { HttpError, now, int, auditStmt, firstName, verifyPassword, isLimited, bump } from '../../lib.js';
import { full, parse, setSetting, loadSettings, mine, need, push, logAction, getPnm, startStmts, ringStmts, tick } from './core.js';

const iso = (ms) => new Date(ms).toISOString();
const UNLOCK_MIN = 15;

// Step 1: his own password. Unlocks scheduling for 15 minutes, for him only.
async function unlock(ctx) {
  await need(ctx);
  const db = ctx.env.DB, key = `rushstart:${ctx.user.id}`;
  if (await isLimited(db, key, 8, 3600)) throw new HttpError(429, 'Too many tries. Wait an hour.');
  const u = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(ctx.user.id).first();
  if (!u || !(await verifyPassword(String(ctx.body.password || ''), u.password_hash))) {
    await bump(db, key, 3600);
    throw new HttpError(400, "That's not your password");
  }
  const until = iso(Date.now() + UNLOCK_MIN * 60000);
  await setSetting(db, 'rush_unlock', JSON.stringify({ by: ctx.user.id, until })).run();
  return { ok: true, until };
}

const unlocked = (S, uid) => S.unlock && S.unlock.by === uid && Date.parse(S.unlock.until) > Date.now();

// Step 3: the start time. Can change until rush starts; it starts on its own (core.js tick).
async function schedule(ctx) {
  await need(ctx);
  const db = ctx.env.DB, S = await loadSettings(db);
  if (S.open) throw new HttpError(400, 'Rush is already on');
  if (S.practice) throw new HttpError(400, 'End practice first');
  // Changing the time of a scheduled start doesn't ask for the password again.
  if (!S.startAt && !unlocked(S, ctx.user.id)) throw new HttpError(403, 'Enter your password first');
  const at = Date.parse(String(ctx.body.at || ''));
  if (!Number.isFinite(at)) throw new HttpError(400, 'Pick a start time');
  if (at < Date.now() - 60000) throw new HttpError(400, 'That time has passed. Use Start now instead.');
  if (at > Date.now() + 14 * 86400000) throw new HttpError(400, 'Pick a time in the next two weeks');
  const when = iso(at);
  await db.batch([
    setSetting(db, 'rush_start_at', when), setSetting(db, 'rush_start_by', String(ctx.user.id)),
    db.prepare("DELETE FROM settings WHERE key IN ('rush_unlock', 'rush_warned')"),
    logAction(ctx, { kind: 'schedule', summary: `${firstName(ctx.user.name)} ${S.startAt ? 'moved' : 'scheduled'} rush night ${S.night + 1}` }),
    auditStmt(ctx, { action: 'rush.schedule', entity_type: 'rush', summary: `${firstName(ctx.user.name)} scheduled rush night ${S.night + 1} for ${when}` }),
  ]);
  return { ok: true, start_at: when };
}

async function cancel(ctx) {
  await need(ctx);
  const db = ctx.env.DB, S = await loadSettings(db);
  if (!S.startAt) return { ok: true };
  await db.batch([
    db.prepare("DELETE FROM settings WHERE key IN ('rush_start_at', 'rush_start_by', 'rush_warned', 'rush_unlock')"),
    logAction(ctx, { kind: 'schedule', summary: `${firstName(ctx.user.name)} canceled the scheduled start` }),
    auditStmt(ctx, { action: 'rush.schedule', entity_type: 'rush', summary: `${firstName(ctx.user.name)} canceled the scheduled rush start` }),
  ]);
  return { ok: true };
}

// From the countdown banner: only once a start is scheduled (so the password was already given).
async function startNow(ctx) {
  await need(ctx);
  const db = ctx.env.DB, S = await loadSettings(db);
  if (S.open) return { ok: true };
  if (!S.startAt) throw new HttpError(400, 'Schedule rush first');
  const claim = await db.prepare("UPDATE settings SET value = '' WHERE key = 'rush_start_at' AND value = ?").bind(S.startAt).run();
  if (!claim.meta.changes) return { ok: true };
  const who = firstName(ctx.user.name);
  await db.batch([...startStmts(db, S, Date.now()),
    logAction(ctx, { kind: 'start', summary: `${who} started rush night ${S.night + 1}` }),
    auditStmt(ctx, { action: 'rush.open', entity_type: 'rush', summary: `${who} started rush night ${S.night + 1}` })]);
  return { ok: true };
}

// ---------- the bell ----------

async function bell(ctx) {
  await need(ctx);
  const db = ctx.env.DB, S = await tick(ctx.env, await loadSettings(db), ctx.waitUntil);
  if (!S.open || !S.bell) throw new HttpError(400, "Rush isn't on");
  const t = Date.now(), b = S.bell, step = S.config.bell_min * 60000, what = String(ctx.body.action || '');
  const at = b.at ? Date.parse(b.at) : null;
  let next, summary;
  if (what === 'ring') {
    const r = await ringStmts(ctx, S);
    await db.batch([...r.stmts, setSetting(db, 'rush_bell', JSON.stringify({ at: iso(t + step), left: null }))]);
    return { ok: true, rang: r.ids.length };
  }
  if (what === 'pause') { if (!at) return { ok: true }; next = { at: null, left: Math.max(0, Math.round((at - t) / 1000)) }; summary = 'paused the bell'; }
  else if (what === 'resume') { if (at) return { ok: true }; next = { at: iso(t + (b.left || 0) * 1000), left: null }; summary = 'resumed the bell'; }
  else if (what === 'plus' || what === 'minus') {
    const d = (what === 'plus' ? 5 : -5) * 60000;
    next = at ? { at: iso(Math.max(t + 5000, at + d)), left: null } : { at: null, left: Math.max(5, (b.left || 0) + d / 1000) };
    summary = `moved the bell ${what === 'plus' ? '5 minutes later' : '5 minutes sooner'}`;
  } else if (what === 'set') {
    // A clock time (ISO) or minutes left.
    const ms = ctx.body.at ? Date.parse(String(ctx.body.at)) : t + int(ctx.body.minutes, 'Minutes', { min: 1, max: 180 }) * 60000;
    if (!Number.isFinite(ms) || ms <= t || ms > t + 3 * 3600000) throw new HttpError(400, 'Pick a time in the next 3 hours');
    next = { at: iso(ms), left: null }; summary = 'set the next bell';
  } else throw new HttpError(400, 'Unknown bell action');
  // Compare-and-set: two top admins tapping at once can't both apply.
  const r = await db.prepare("UPDATE settings SET value = ? WHERE key = 'rush_bell' AND value = ?").bind(JSON.stringify(next), S.raw.rush_bell).run();
  if (!r.meta.changes) throw new HttpError(409, 'Someone just changed the bell. Look again.');
  await logAction(ctx, { kind: 'bellset', summary: `${firstName(ctx.user.name)} ${summary}` }).run();
  return { ok: true, bell: next };
}

// ---------- activity log and undo ----------

async function activity(ctx) {
  await need(ctx, 'admin');
  const S = await loadSettings(ctx.env.DB);
  const since = ctx.url.searchParams.get('all') ? '0' : (S.openAt || '0');
  const { results } = await ctx.env.DB.prepare(
    `SELECT a.id, a.at, a.kind, a.pnm_id, a.summary, a.undo IS NOT NULL AS can_undo, a.undone_at, u.name AS by_name, v.name AS undone_name
     FROM rush_actions a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users v ON v.id = a.undone_by
     WHERE a.at >= ? ORDER BY a.id DESC LIMIT 200`
  ).bind(since).all();
  return results.map((r) => ({ ...r, can_undo: !!r.can_undo }));
}

const UNDO_COLS = new Set(['status', 'status_at', 'status_by', 'flag', 'flag_by', 'bid_in_at', 'starred', 'contact_id', 'contact_at']);

// Puts back what the action changed, on the PNMs that still look the way it left them. Whoever was told gets "never mind".
async function undo(ctx) {
  const me = await mine(ctx);
  const db = ctx.env.DB, id = int(ctx.params.id, 'id');
  const a = await db.prepare('SELECT * FROM rush_actions WHERE id = ?').bind(id).first();
  if (!a) throw new HttpError(404, 'That action is gone');
  if (a.undone_at) throw new HttpError(409, 'Already undone');
  const top = me.role === 'top';
  // Anyone else may undo only his own last 10 minutes (the bid giver's "Undo last").
  if (!top && (a.user_id !== ctx.user.id || Date.parse(a.at) < Date.now() - 10 * 60000)) throw new HttpError(403, 'Only a top admin can undo that');
  const u = parse(a.undo, null);
  if (!u || !Array.isArray(u.ids)) throw new HttpError(400, "That one can't be undone");
  const cols = Object.keys(u.cols).filter((c) => UNDO_COLS.has(c));
  const exp = Object.keys(u.expect || {}).filter((c) => UNDO_COLS.has(c));
  const where = exp.map((c) => (u.expect[c] == null ? `${c} IS NULL` : `${c} = ?`)).join(' AND ');
  const binds = exp.filter((c) => u.expect[c] != null).map((c) => u.expect[c]);
  const stmts = u.ids.map((pid) => db.prepare(
    `UPDATE rush_pnms SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND deleted_at IS NULL${where ? ` AND ${where}` : ''}`
  ).bind(...cols.map((c) => u.cols[c] ?? null), now(), pid, ...binds));
  const res = await db.batch(stmts);
  const changed = res.reduce((n, r) => n + r.meta.changes, 0);
  if (!changed) throw new HttpError(409, 'He has moved on since then, so there is nothing to undo');
  const who = firstName(ctx.user.name);
  const told = push(ctx, parse(a.told, []), 'Never mind', `Undone: ${a.summary.replace(/^[^:]+: /, '')}`, '/rush');
  await db.batch([
    db.prepare('UPDATE rush_actions SET undone_at = ?, undone_by = ? WHERE id = ?').bind(now(), ctx.user.id, id),
    logAction(ctx, { pnm: a.pnm_id, kind: 'undo', summary: `${who} undid: ${a.summary}`, told }),
    auditStmt(ctx, { action: 'rush.undo', entity_type: 'rush', entity_id: a.pnm_id, summary: `${who} undid: ${a.summary}` }),
  ]);
  return { ok: true, changed };
}

// ---------- stars and contacts (top admins; contacts send nothing) ----------

async function star(ctx) {
  await need(ctx);
  const db = ctx.env.DB, p = await getPnm(db, int(ctx.params.id, 'id')), on = ctx.body.on ? 1 : 0;
  if (p.starred === on) return { ok: true };
  await db.batch([
    db.prepare('UPDATE rush_pnms SET starred = ?, updated_at = ? WHERE id = ?').bind(on, now(), p.id),
    logAction(ctx, { pnm: p.id, kind: 'star', summary: `${firstName(ctx.user.name)} ${on ? 'starred' : 'unstarred'} ${full(p)}`,
      undo: { ids: [p.id], cols: { starred: p.starred }, expect: { starred: on } } }),
  ]);
  return { ok: true };
}

async function contact(ctx) {
  await need(ctx);
  const db = ctx.env.DB, p = await getPnm(db, int(ctx.params.id, 'id'));
  const uid = ctx.body.user_id == null ? null : int(ctx.body.user_id, 'Brother');
  const u = uid && await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(uid).first();
  if (uid && !u) throw new HttpError(404, 'Brother not found');
  const t = now();
  await db.batch([
    db.prepare('UPDATE rush_pnms SET contact_id = ?, contact_at = ?, updated_at = ? WHERE id = ?').bind(uid, uid ? t : null, t, p.id),
    logAction(ctx, { pnm: p.id, kind: 'contact', summary: `${firstName(ctx.user.name)} ${u ? `made ${u.name} the contact for` : 'removed the contact for'} ${full(p)}`,
      undo: { ids: [p.id], cols: { contact_id: p.contact_id }, expect: { contact_id: uid } } }),
  ]);
  return { ok: true };
}

// ---------- end-of-night recap ----------

async function recap(ctx) {
  await need(ctx, 'admin');
  const db = ctx.env.DB, S = await loadSettings(db);
  const since = String(ctx.url.searchParams.get('since') || S.openAt || '0');
  const [signins, interviews, moves] = (await db.batch([
    db.prepare("SELECT count(DISTINCT pnm_id) AS n, sum(outcome = 'created') AS fresh FROM rush_signup_log WHERE received_at >= ? AND pnm_id IS NOT NULL").bind(since),
    db.prepare("SELECT count(*) AS n FROM rush_queue WHERE started_at >= ? AND state IN ('closed','rating','active')").bind(since),
    db.prepare("SELECT to_status, count(DISTINCT pnm_id) AS n FROM rush_actions WHERE at >= ? AND kind = 'status' AND undone_at IS NULL GROUP BY to_status").bind(since),
  ])).map((r) => r.results);
  const m = Object.fromEntries(moves.map((r) => [r.to_status, r.n]));
  const rung = await db.prepare("SELECT undo FROM rush_actions WHERE at >= ? AND kind = 'bell' AND undone_at IS NULL").bind(since).all();
  const bellIds = new Set(rung.results.flatMap((r) => (parse(r.undo, {}) || {}).ids || []));
  return {
    since, night: S.night, signins: signins[0].n || 0, new_pnms: signins[0].fresh || 0, interviews: interviews[0].n || 0,
    bids: m.bid || 0, accepted: (m.waiting || 0) + (m.accepted || 0), rung: bellIds.size, holding: m.holding || 0, walked_out: m.walked_out || 0,
  };
}

export const nightRoutes = [
  ['POST', '/api/rush/start/unlock', unlock],
  ['POST', '/api/rush/start/schedule', schedule],
  ['POST', '/api/rush/start/cancel', cancel],
  ['POST', '/api/rush/start/now', startNow],
  ['POST', '/api/rush/bell', bell],
  ['GET', '/api/rush/activity', activity],
  ['POST', '/api/rush/actions/:id/undo', undo],
  ['POST', '/api/rush/pnms/:id/star', star],
  ['PUT', '/api/rush/pnms/:id/contact', contact],
  ['GET', '/api/rush/recap', recap],
];

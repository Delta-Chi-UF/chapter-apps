// Shared by the Rush worker files: settings, rush roles, pushes, the activity log, and the clock
// (a scheduled rush starts on its own, and the bell rings at zero). Both run from the cron and from every state read.
import { HttpError, now, firstName, auditStmt } from '../../lib.js';
import { sendSystemNotification } from '../../notify.js';
import { DEFAULT_CONFIG, DEFAULT_LAYOUT, normUse, setupChecks } from '../../../shared/rush.js';

export const OPEN_STATES = "('queued','fetching','active','rating')";
export const full = (p) => `${p.first_name} ${p.last_name}`;
export const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
export const setSetting = (db, k, v) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, v);
const iso = (ms) => new Date(ms).toISOString();

export async function loadSettings(db) {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key LIKE 'rush_%'").all();
  const m = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const practice = parse(m.rush_practice, null);
  const layout = (parse(m.rush_layout, null) || DEFAULT_LAYOUT).map((r) => ({ ...r, use: normUse(r.use) }));
  return {
    layout,
    config: { ...DEFAULT_CONFIG, ...parse(m.rush_config, {}) },
    open: m.rush_open === '1', openAt: m.rush_open_at || null,
    // Practice hides Rush from the chapter the same way "not launched" does.
    launched: m.rush_launched === '1' && !practice, mapDone: m.rush_map_done === '1', practice,
    // Rush nights so far. 0 = pre-rush: only admins rate, into rush_pre_ratings.
    night: Number(m.rush_night || 0),
    startAt: m.rush_start_at || null, startBy: Number(m.rush_start_by || 0) || null, warned: m.rush_warned || '',
    // The next bell as a clock time, so every phone counts down to the same second. left = seconds left while paused.
    bell: parse(m.rush_bell, null), unlock: parse(m.rush_unlock, null), raw: m,
  };
}

// A brother's rush role. Until a top admin exists, A, B and C act as top admins so someone can set it up.
export async function rushRole(db, user, perms) {
  const [r, l, o] = await db.batch([
    db.prepare('SELECT role, room, lead FROM rush_roles WHERE user_id = ?').bind(user.id),
    db.prepare("SELECT key, value FROM settings WHERE key IN ('rush_launched', 'rush_practice', 'rush_open')"),
    db.prepare('SELECT 1 AS x FROM rush_outreach_team WHERE user_id = ?').bind(user.id),
  ]);
  // outreach: on the outreach committee (phase 12); open: a rush night is on.
  const extra = { outreach: o.results.length > 0, open: false };
  const m = Object.fromEntries(l.results.map((x) => [x.key, x.value]));
  const practice = parse(m.rush_practice, null);
  // Until a top admin launches Rush (and during a practice run), only top admins can see or use it.
  const launched = m.rush_launched === '1' && !practice;
  extra.open = m.rush_open === '1';
  const row = r.results[0];
  let base = { role: 'brother', room: null, lead: false };
  if (row) base = { role: row.role, room: row.room, lead: !!row.lead };
  else if (perms.admin && !(await db.prepare("SELECT 1 FROM rush_roles WHERE role = 'top'").first())) base.role = 'top';
  if (practice && base.role === 'top') {
    // In practice, the top admin who started it can act as any role. `real` keeps his way back.
    const as = practice.by === user.id && practice.as;
    return { ...(as || base), launched, practice: true, real: 'top', ...extra };
  }
  return { ...base, launched, ...extra };
}
export async function mine(ctx) {
  if (!ctx.rush) ctx.rush = await rushRole(ctx.env.DB, ctx.user, ctx.perms);
  if (!ctx.rush.launched && ctx.rush.role !== 'top' && ctx.rush.real !== 'top') throw new HttpError(403, "Rush isn't open to the chapter yet");
  return ctx.rush;
}
export async function realTop(ctx) {
  const me = await mine(ctx);
  if ((me.real || me.role) !== 'top') throw new HttpError(403, "Your rush role can't do that");
  return me;
}
export async function need(ctx, ...roles) {
  const me = await mine(ctx);
  if (me.role !== 'top' && !roles.includes(me.role)) throw new HttpError(403, "Your rush role can't do that");
  return me;
}

export async function idsWith(db, where, ...binds) {
  const { results } = await db.prepare(`SELECT r.user_id FROM rush_roles r JOIN users u ON u.id = r.user_id WHERE u.status = 'active' AND ${where}`).bind(...binds).all();
  return results.map((r) => r.user_id);
}

// Sends in the background and returns who it went to, so Undo can tell them "never mind". A practice run never notifies anyone.
export function push(ctx, userIds, title, body, link = '/rush?tab=rush-job') {
  const ids = [...new Set(userIds)].filter((id) => id && id !== (ctx.user && ctx.user.id));
  if (!ids.length || (ctx.rush && ctx.rush.practice)) return [];
  const send = sendSystemNotification(ctx.env, { title, body, link, userIds: ids, label: 'Rush' }).catch((e) => console.error('rush push', e));
  if (ctx.waitUntil) ctx.waitUntil(send);
  return ids;
}

// One line in the activity log. undo = { ids, cols, expect }: put cols back on those PNMs if they still match expect.
export const logAction = (ctx, { pnm = null, kind, to = null, summary, undo = null, told = [] }) => ctx.env.DB.prepare(
  'INSERT INTO rush_actions (at, user_id, pnm_id, kind, to_status, summary, undo, told) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
).bind(now(), ctx.user ? ctx.user.id : null, pnm, kind, to, summary, undo ? JSON.stringify(undo) : null, JSON.stringify(told));

export async function getPnm(db, id) {
  const p = await db.prepare('SELECT id, first_name, last_name, status, status_at, status_by, flag, flag_by, bid_in_at, hometown, interests, starred, contact_id FROM rush_pnms WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!p) throw new HttpError(404, 'That PNM was removed');
  return p;
}

// ---------- the clock ----------

// Starts the night: rush is on, the house list starts fresh, the first bell is bell_min away.
export function startStmts(db, S, atMs) {
  return [
    setSetting(db, 'rush_open', '1'), setSetting(db, 'rush_open_at', iso(atMs)),
    setSetting(db, 'rush_night', String(S.night + 1)),
    setSetting(db, 'rush_bell', JSON.stringify({ at: iso(atMs + S.config.bell_min * 60000), left: null })),
    db.prepare("DELETE FROM settings WHERE key IN ('rush_start_at', 'rush_start_by', 'rush_warned', 'rush_unlock')"),
    db.prepare('DELETE FROM rush_presence'),
  ];
}

// Every PNM in the waiting room becomes Accepted. The bell never touches Holding.
export async function ringStmts(ctx, S) {
  const db = ctx.env.DB;
  const { results } = await db.prepare("SELECT id FROM rush_pnms WHERE status = 'waiting' AND deleted_at IS NULL").all();
  const ids = results.map((r) => r.id);
  const t = now();
  const who = ctx.user ? firstName(ctx.user.name) : 'The bell';
  return {
    ids,
    stmts: [
      db.prepare("UPDATE rush_pnms SET status = 'accepted', status_at = ?1, status_by = ?2, updated_at = ?1 WHERE status = 'waiting' AND deleted_at IS NULL").bind(t, ctx.user ? ctx.user.id : null),
      logAction(ctx, { kind: 'bell', to: 'accepted', summary: `${who} rang the bell${ids.length ? `: ${ids.length} accepted` : ''}`,
        undo: ids.length ? { ids, cols: { status: 'waiting' }, expect: { status: 'accepted' } } : null }),
    ],
  };
}

// Runs the clock. Claiming each step with a compare-and-set means two Workers or two phones never do it twice.
export async function tick(env, S, waitUntil) {
  const db = env.DB, t = Date.now();
  const ctx = { env, user: null, waitUntil, rush: { practice: !!S.practice } };
  const tops = () => idsWith(db, "r.role = 'top'");
  let changed = false;
  if (S.startAt && !S.open && Date.parse(S.startAt) <= t) {
    const claim = await db.prepare("UPDATE settings SET value = '' WHERE key = 'rush_start_at' AND value = ?").bind(S.startAt).run();
    if (claim.meta.changes) {
      await db.batch([...startStmts(db, S, Date.parse(S.startAt)),
        logAction(ctx, { kind: 'start', summary: `Rush night ${S.night + 1} started` }),
        auditStmt(ctx, { action: 'rush.open', entity_type: 'rush', summary: `Rush night ${S.night + 1} started on its own at the scheduled time` })]);
      push(ctx, await tops(), 'Rush started', `Night ${S.night + 1} is on. The first bell is in ${S.config.bell_min} minutes.`);
      changed = true;
    }
  } else if (S.startAt && !S.open && S.warned !== S.startAt && Date.parse(S.startAt) - t <= 30 * 60000) {
    // 30 minutes out: tell the top admins about empty rooms or missing roles.
    const claim = await db.prepare("INSERT INTO settings (key, value) VALUES ('rush_warned', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1 WHERE value != ?1").bind(S.startAt).run();
    if (claim.meta.changes) {
      const { results } = await db.prepare("SELECT r.role, r.room, r.lead, u.name FROM rush_roles r JOIN users u ON u.id = r.user_id WHERE u.status = 'active'").all();
      const bad = setupChecks(S.layout, results, S.config).filter((c) => !c.ok);
      if (bad.length) push(ctx, await tops(), 'Rush starts in 30 minutes', `Still missing: ${bad.map((c) => `${c.label} (${c.detail})`).join('; ')}.`);
    }
  }
  if (S.open && S.bell && S.bell.at && Date.parse(S.bell.at) <= t) {
    // Next bell counts from when this one was due, so a late tick doesn't push the schedule back.
    let next = Date.parse(S.bell.at);
    while (next <= t) next += S.config.bell_min * 60000;
    const value = JSON.stringify({ at: iso(next), left: null });
    const claim = await db.prepare("UPDATE settings SET value = ? WHERE key = 'rush_bell' AND value = ?").bind(value, S.raw.rush_bell).run();
    if (claim.meta.changes) {
      const r = await ringStmts(ctx, S);
      await db.batch(r.stmts);
      push(ctx, await tops(), 'Bell', r.ids.length ? `Ring the bell: ${r.ids.length} in the waiting room are now Accepted.` : 'Bell time. Nobody was in the waiting room.');
      changed = true;
    }
  }
  return changed ? loadSettings(db) : S;
}

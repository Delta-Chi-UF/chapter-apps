import { HttpError, now, int, auditStmt, firstName, dateStr } from './lib.js';
import { snapshot as eventSnapshot } from './apps/calendar/events.js';
import { localToIso, addDays, fmtDate, fmtTime, dateKey } from '../shared/time.js';

// Tables that undo/redo may write, with their keys. `cols` limits a table to those columns
// (so e.g. a users snapshot never holds a password hash). `soft` means a null target soft-deletes.
const TABLES = {
  events: { key: ['id'], soft: true, ignore: ['updated_by', 'updated_at'] },
  user_roles: { key: ['user_id', 'role_id'], ignore: ['assigned_by', 'assigned_at'] },
  users: { key: ['id'], cols: ['status', 'member', 'pledge_class', 'pledge_class_id', 'name', 'grad_year', 'phone', 'photo'] },
  pledge_classes: { key: ['id'] },
  posts: { key: ['id'], soft: true, ignore: ['edited_at'] },
  bulletin_posters: { key: ['user_id'] },
  event_types: { key: ['id'] },
  event_sober: { key: ['event_id', 'user_id'] },
  event_runners: { key: ['event_id', 'user_id'] },
  attendance: { key: ['event_id', 'user_id'] },
  cleaning_months: { key: ['month'] },
  cleaning_signups: { key: ['day_id', 'user_id'] },
  fines: { key: ['id'] },
  money_extensions: { key: ['user_id'] },
  budgets: { key: ['id'], ignore: ['updated_by', 'updated_at'] },
  tree_people: { key: ['id'] },
  frat_families: { key: ['id'], cols: ['name', 'patriarch_id', 'bg_color', 'bg_photo_id'] },
  tree_layout: { key: ['key'], ignore: ['updated_by', 'updated_at'] },
  invites: { key: ['email'], ignore: ['used_at'] },
  roles: { key: ['id'], cols: ['enabled'] },
  school_days: { key: ['date'] },
  polls: { key: ['id'], cols: ['closed_at', 'deleted_at'] },
  availability_requests: { key: ['id'], cols: ['closed_at'] },
  group_members: { key: ['group_id', 'user_id'] },
  settings: { key: ['key'] },
  resources_items: { key: ['id'], ignore: ['updated_by', 'updated_at'] },
  resources_members: { key: ['id'] },
  dodgebeer_players: { key: ['id'] },
  dodgebeer_games: { key: ['id'], ignore: ['updated_by', 'updated_at'] },
  dodgebeer_game_players: { key: ['id'] },
  dodgebeer_feats: { key: ['id'] },
  deltadie_config: { key: ['id'], ignore: ['updated_at'] },
  deltadie_teams: { key: ['id'] },
  deltadie_players: { key: ['id'] },
  deltadie_games: { key: ['id'] },
  deltadie_game_stats: { key: ['game_id', 'player_id'] },
  deltadie_approvals: { key: ['game_id', 'player_id'] },
  deltadie_notes: { key: ['player_id', 'week_start'] },
  deltadie_photos: { key: ['id'] },
  deltadie_history: { key: ['id'] },
};

const COL_RE = /^[a-z_]+$/;

function spec(t) {
  const s = TABLES[t];
  if (!s) throw new HttpError(400, `Changes to ${t} can't be undone`);
  return s;
}

function shape(t, row) {
  if (!row) return null;
  const s = spec(t);
  if (t === 'events') return eventSnapshot(row);
  if (s.cols) return Object.fromEntries(s.cols.map((c) => [c, row[c] ?? null]));
  return { ...row };
}

const absent = (t, row) => !row || (spec(t).soft && row.deleted_at);

function sameRow(t, a, b) {
  const s = spec(t);
  if (absent(t, a) || absent(t, b)) return absent(t, a) && absent(t, b);
  const cols = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const c of cols) {
    if ((s.ignore || []).includes(c) || (s.cols && !s.cols.includes(c))) continue;
    // A snapshot from before a column existed (or that only names some columns) says nothing about the others.
    if (!(c in a) || !(c in b)) continue;
    if ((a[c] ?? null) !== (b[c] ?? null)) return false;
  }
  return true;
}

function keyWhere(t, k) {
  const s = spec(t);
  return { sql: s.key.map((c) => `${c} = ?`).join(' AND '), vals: s.key.map((c) => k[c]) };
}

async function current(db, ch) {
  const w = keyWhere(ch.t, ch.k);
  return shape(ch.t, await db.prepare(`SELECT * FROM ${ch.t} WHERE ${w.sql}`).bind(...w.vals).first());
}

function writeStmts(db, ch, target, actorId) {
  const s = spec(ch.t);
  const w = keyWhere(ch.t, ch.k);
  const t = now();
  const stmts = [];
  if (ch.t === 'events') {
    if (!target) {
      stmts.push(db.prepare('UPDATE events SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(t, actorId, t, ch.k.id));
    } else {
      const row = { ...target, updated_by: actorId, updated_at: t };
      const cols = Object.keys(row).filter((c) => COL_RE.test(c));
      stmts.push(db.prepare(
        `INSERT INTO events (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`
      ).bind(...cols.map((c) => row[c])));
    }
  } else if (s.cols) {
    if (!target) throw new HttpError(400, 'Invalid change');
    const cols = s.cols.filter((c) => c in target);
    stmts.push(db.prepare(`UPDATE ${ch.t} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${w.sql}`)
      .bind(...cols.map((c) => target[c]), ...w.vals));
    if (ch.t === 'users' && 'photo' in target) stmts.push(db.prepare('UPDATE users SET photo_version = photo_version + 1 WHERE id = ?').bind(ch.k.id));
    if (ch.t === 'users' && target.status === 'deactivated') {
      stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(ch.k.id));
    }
  } else if (!target) {
    stmts.push(db.prepare(`DELETE FROM ${ch.t} WHERE ${w.sql}`).bind(...w.vals));
  } else {
    const cols = Object.keys(target).filter((c) => COL_RE.test(c));
    stmts.push(db.prepare(`INSERT OR REPLACE INTO ${ch.t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      .bind(...cols.map((c) => target[c])));
  }
  return stmts;
}

// ---------- human-readable preview ----------

async function lookups(db) {
  const [users, roles, cats, groups] = await Promise.all([
    db.prepare('SELECT id, name, email FROM users').all(),
    db.prepare('SELECT id, name FROM roles').all(),
    db.prepare('SELECT id, name FROM categories').all(),
    db.prepare('SELECT id, name FROM groups').all(),
  ]);
  const m = (r, f = 'name') => new Map(r.results.map((x) => [x.id, x[f] || x.email]));
  return { users: m(users), roles: m(roles), cats: m(cats), groups: m(groups) };
}

const FIELD_NAMES = {
  title: 'Title', category_id: 'Category', start_at: 'Starts', end_at: 'Ends', all_day: 'All day', is_deadline: 'Deadline',
  location: 'Location', description: 'Notes', mandatory: 'Mandatory', fine_amount: 'Fine', visibility: 'Visibility', people: 'For',
  series_id: 'Series', status: 'Status', enabled: 'Edit rights', closed_at: 'Closed', deleted_at: 'Deleted',
  kind: 'Type', label: 'Label', value: 'Value', role_ids: 'Roles on signup',
  section: 'Section', body: 'Details', url: 'Link', keywords: 'Search words', exec_only: 'Exec only', sort_order: 'Order', name: 'Name',
  member: 'Member status', pledge_class: 'Pledge class', pledge_class_id: 'Pledge class (list)', sort: 'Order',
  grad_year: 'Grad year', phone: 'Phone', photo: 'Photo',
  patriarch_id: 'Patriarch', bg_color: 'Background color', bg_photo_id: 'Background photo', big_id: 'Big', family_id: 'Frat family', dx: 'Moved sideways', gap: 'Space between littles', down: 'Line length', ord: 'Order',
};

function fmtVal(field, v, L, row) {
  if (v === null || v === undefined || v === '') return '—';
  if (field === 'category_id') return L.cats.get(v) || v;
  if (field === 'start_at' || field === 'end_at') {
    if (row && row.all_day) return fmtDate(dateKey(field === 'end_at' ? new Date(Date.parse(v) - 1).toISOString() : v), { year: true });
    return `${fmtDate(dateKey(v), { year: true })} ${fmtTime(v)}`;
  }
  if (['all_day', 'is_deadline', 'mandatory', 'enabled', 'exec_only'].includes(field)) return v ? 'Yes' : 'No';
  if (field === 'fine_amount') return `${v}`;
  if (field === 'patriarch_id') return L.users.get(v) || 'someone';
  if (field === 'bg_photo_id' || field === 'photo') return 'Photo';
  if (field === 'people') return JSON.parse(v).map((id) => L.users.get(id) || 'someone').join(', ');
  if (field === 'closed_at' || field === 'deleted_at') return 'Yes';
  return String(v);
}

function labelFor(ch, row, L) {
  const r = row || {};
  switch (ch.t) {
    case 'events': return `${r.title || 'Event'}${r.start_at ? ` · ${fmtDate(dateKey(r.start_at))}` : ''}`;
    case 'user_roles': return `${L.users.get(ch.k.user_id) || 'Brother'} as ${L.roles.get(ch.k.role_id) || 'role'}`;
    case 'users': return L.users.get(ch.k.id) || 'Brother';
    case 'invites': return `Invite for ${ch.k.email}`;
    case 'roles': return `Role ${L.roles.get(ch.k.id) || ''}`;
    case 'school_days': return `School calendar ${fmtDate(ch.k.date)}`;
    case 'pledge_classes': return `Pledge class ${r.name || ''}`;
    case 'frat_families': return `Frat family ${r.name || ''}`;
    case 'tree_layout': return `Family tree drawing: ${(/^u:(\d+)$/.test(ch.k.key) && L.users.get(Number(ch.k.key.slice(2)))) || 'brother'}`;
    case 'tree_people': return `Family tree: ${r.user_id ? L.users.get(r.user_id) || 'brother' : r.name || 'name'}`;
    case 'group_members': return `${L.users.get(ch.k.user_id) || 'Brother'} in ${L.groups.get(ch.k.group_id) || 'group'}`;
    case 'polls': return 'Poll';
    case 'availability_requests': return 'Availability request';
    case 'resources_items': return `Resources: ${r.title || 'entry'}`;
    case 'resources_members': return `Person: ${r.user_id ? L.users.get(r.user_id) || 'Brother' : r.name || 'Brother'}`;
    case 'dodgebeer_players': return `Dodgebeer: ${r.name || 'brother'}`;
    case 'dodgebeer_games': return `Dodgebeer game${r.mode ? ` (${r.mode})` : ''}`;
    case 'dodgebeer_game_players': return 'Dodgebeer player in a game';
    case 'dodgebeer_feats': return `Dodgebeer ${r.type === 'mile' ? 'naked mile' : 'shoey'}`;
    case 'deltadie_config': return `Delta Die season${r.season_name ? `: ${r.season_name}` : ''}`;
    case 'deltadie_teams': return `Delta Die team: ${r.name || 'team'}`;
    case 'deltadie_players': return `Delta Die: ${r.name || 'player'}`;
    case 'deltadie_games': return `Delta Die game${r.week ? ` (week ${r.week})` : r.is_playoff ? ' (playoffs)' : ''}`;
    case 'deltadie_game_stats': return 'Delta Die stat line';
    case 'deltadie_approvals': return 'Delta Die answer to a game time';
    case 'deltadie_notes': return `Delta Die availability, week of ${ch.k.week_start}`;
    case 'deltadie_photos': return 'Delta Die photo';
    case 'deltadie_history': return `Delta Die history${r.season_name ? `: ${r.season_name}` : ''}`;
    default: return ch.t;
  }
}

async function plan(ctx, entry) {
  if (!entry.undoable) throw new HttpError(400, "This change can't be undone");
  const db = ctx.env.DB;
  const befores = JSON.parse(entry.before_json || '[]');
  const afters = JSON.parse(entry.after_json || '[]');
  const L = await lookups(db);
  const items = [];
  const reasons = new Set();
  if (Date.now() - Date.parse(entry.created_at) > 86400000) reasons.add('This change is older than 24 hours');
  for (let i = 0; i < afters.length; i++) {
    const ch = afters[i];
    const expected = ch.r;           // what the entry left behind
    const target = befores[i] ? befores[i].r : null; // what undo restores
    const cur = await current(db, ch);
    const conflict = !sameRow(ch.t, cur, expected);
    const curAbsent = absent(ch.t, cur), tgtAbsent = absent(ch.t, target);
    let effect = 'change';
    if (curAbsent && !tgtAbsent) effect = ch.t === 'events' ? 'restore' : 'add';
    else if (!curAbsent && tgtAbsent) effect = ch.t === 'events' ? 'delete' : 'remove';
    else if (curAbsent && tgtAbsent) effect = 'none';
    const diffs = [];
    if (effect === 'change' || (effect === 'restore' && target)) {
      const fields = new Set([...Object.keys(cur || {}), ...Object.keys(target || {})]);
      for (const f of fields) {
        if (!FIELD_NAMES[f] || f === 'deleted_at' && ch.t === 'events') continue;
        const a = cur ? cur[f] : null, b = target ? target[f] : null;
        if ((a ?? null) === (b ?? null) && effect === 'change') continue;
        if (effect === 'restore' && !['title', 'start_at', 'category_id'].includes(f)) continue;
        diffs.push({ field: FIELD_NAMES[f], from: effect === 'restore' ? null : fmtVal(f, a, L, cur), to: fmtVal(f, b, L, target) });
      }
    }
    if (ch.t === 'events') {
      if (effect === 'restore') reasons.add('This restores a deleted event');
      if ((cur && cur.series_id) || (target && target.series_id)) reasons.add('This touches a repeating series');
    }
    const conflictDiffs = [];
    if (conflict && cur && expected) {
      for (const f of Object.keys(expected)) {
        if (!FIELD_NAMES[f] || (spec(ch.t).ignore || []).includes(f)) continue;
        if ((cur[f] ?? null) !== (expected[f] ?? null)) {
          conflictDiffs.push({ field: FIELD_NAMES[f], expected: fmtVal(f, expected[f], L, expected), now: fmtVal(f, cur[f], L, cur) });
        }
      }
    }
    items.push({ ch, cur, target, conflict, effect, label: labelFor(ch, target || cur || expected, L), diffs, conflictDiffs });
  }
  return { items, reasons: [...reasons] };
}

async function loadEntry(ctx) {
  const e = await ctx.env.DB.prepare(
    'SELECT a.*, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE a.id = ?'
  ).bind(int(ctx.params.id, 'id')).first();
  if (!e) throw new HttpError(404, 'History entry not found');
  return e;
}

const verbFor = (entry) => (entry.action === 'undo' ? 'Redo' : 'Undo');

async function preview(ctx) {
  const entry = await loadEntry(ctx);
  const p = await plan(ctx, entry);
  return {
    entry: { id: entry.id, summary: entry.summary, created_at: entry.created_at, actor_name: entry.actor_name },
    verb: verbFor(entry),
    items: p.items.filter((i) => i.effect !== 'none').map(({ label, effect, diffs, conflict, conflictDiffs }) => ({ label, effect, diffs, conflict, conflictDiffs })),
    conflict: p.items.some((i) => i.conflict),
    strongReasons: p.reasons,
  };
}

async function revert(ctx) {
  const db = ctx.env.DB;
  const entry = await loadEntry(ctx);
  if (!ctx.body.confirm) throw new HttpError(400, 'Confirm the preview first');
  const p = await plan(ctx, entry);
  const conflict = p.items.some((i) => i.conflict);
  if (conflict && !ctx.body.force) throw new HttpError(409, 'This was changed again after that entry. Review the conflict first.');
  if ((p.reasons.length || conflict) && !ctx.body.strong) throw new HttpError(400, 'This change needs the extra hold-to-confirm');

  const stmts = [];
  for (const it of p.items) stmts.push(...writeStmts(db, it.ch, it.target, ctx.user.id));
  if (stmts.length) await db.batch(stmts);

  const after = [];
  for (const it of p.items) after.push({ t: it.ch.t, k: it.ch.k, r: await current(db, it.ch) });
  const verb = verbFor(entry);
  const base = entry.summary.replace(/^\S+ (undid|redid): /, '');
  await auditStmt(ctx, {
    action: verb.toLowerCase(), entity_type: entry.entity_type, entity_id: entry.entity_id, category_id: entry.category_id,
    before: p.items.map((it) => ({ t: it.ch.t, k: it.ch.k, r: it.cur })), after,
    summary: `${firstName(ctx.user.name)} ${verb === 'Undo' ? 'undid' : 'redid'}: ${base}`,
    undoable: true, reverts_id: entry.id,
  }).run();
  return { ok: true };
}

async function list(ctx) {
  const q = ctx.url.searchParams;
  const where = [], vals = [];
  if (q.get('actor')) { where.push('a.actor_id = ?'); vals.push(int(q.get('actor'), 'actor')); }
  if (q.get('category')) { where.push('a.category_id = ?'); vals.push(int(q.get('category'), 'category')); }
  if (q.get('from')) { where.push('a.created_at >= ?'); vals.push(localToIso(dateStr(q.get('from'), 'from'))); }
  if (q.get('to')) { where.push('a.created_at < ?'); vals.push(localToIso(addDays(dateStr(q.get('to'), 'to'), 1))); }
  if (q.get('before')) { where.push('a.id < ?'); vals.push(int(q.get('before'), 'before')); }
  const { results } = await ctx.env.DB.prepare(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.category_id, a.summary, a.undoable, a.reverts_id, a.created_at,
            u.name AS actor_name, (SELECT MAX(b.id) FROM audit_log b WHERE b.reverts_id = a.id) AS reverted_by
     FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 50`
  ).bind(...vals).all();
  return results;
}

export const auditRoutes = [
  ['GET', '/api/admin/audit', list, { admin: true }],
  ['GET', '/api/admin/audit/:id/preview', preview, { admin: true }],
  ['POST', '/api/admin/audit/:id/revert', revert, { admin: true }],
];

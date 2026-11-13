// Loads the old Delta Die site's data (deltadie.netlify.app, Supabase) into the main app database, then checks
// that every row arrived: row counts, score totals and stat totals must match the export exactly, or it says so.
//
// The export is one JSON file { exportedAt, source, tables: { leagues, config, teams, brothers, games, game_stats,
// approvals, votes, avail_notes, availability, avatars } } with every column of every row (read while signed in
// to the old site as a commissioner). The old database also holds a second league (Huck Tuah); its rows are left out.
//
//   node scripts/import-deltadie.mjs --file <export.json> --env local|staging|production [--replace] [--check]
//
// --replace  wipes the deltadie_ tables first (use for the final cutover export). Without it, the import refuses
//            to run if Delta Die already has games, so live data is never overwritten by accident.
// --check    loads nothing; only compares what's in the database with the export.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const file = opt('--file');
const env = opt('--env');
const replace = args.includes('--replace');
const checkOnly = args.includes('--check');
if (!file || !['local', 'staging', 'production'].includes(env)) {
  console.error('Usage: node scripts/import-deltadie.mjs --file <export.json> --env local|staging|production [--replace] [--check]');
  process.exit(1);
}

const LEAGUE = 'delta-die';
const exp = JSON.parse(readFileSync(file, 'utf8'));
const T = exp.tables || {};
for (const t of ['config', 'teams', 'brothers', 'games', 'game_stats', 'approvals', 'votes', 'avail_notes', 'availability', 'avatars']) {
  if (!Array.isArray(T[t])) { console.error(`The export has no ${t} table. Export again.`); process.exit(1); }
}

// ---------- pick out Delta Die's rows ----------
const mine = (r) => (r.league || LEAGUE) === LEAGUE;
const teams = T.teams.filter(mine);
const players = T.brothers.filter(mine);
const games = T.games.filter(mine);
const config = T.config.filter(mine);
const teamIds = new Set(teams.map((r) => r.id));
const playerIds = new Set(players.map((r) => r.id));
const gameIds = new Set(games.map((r) => r.id));
const stats = T.game_stats.filter((r) => gameIds.has(r.game_id));
const approvals = T.approvals.filter((r) => gameIds.has(r.game_id));
const votes = T.votes.filter((r) => playerIds.has(r.voter_id));
const notes = T.avail_notes.filter((r) => mine(r) && playerIds.has(r.brother_id));
const oldAvail = T.availability.filter((r) => playerIds.has(r.brother_id));
const photos = T.avatars.filter((r) => (r.kind === 'brother' || r.kind === 'team' || !r.kind) && (playerIds.has(r.id) || teamIds.has(r.id)));
const history = T.avatars.filter((r) => r.kind === `season:${LEAGUE}`);
if (config.length !== 1) { console.error(`Expected one Delta Die season row, found ${config.length}.`); process.exit(1); }

// Everything not taken must belong to the other league, or be reported.
const otherPlayers = new Set(T.brothers.filter((r) => !mine(r)).map((r) => r.id));
const otherTeams = new Set(T.teams.filter((r) => !mine(r)).map((r) => r.id));
const otherGames = new Set(T.games.filter((r) => !mine(r)).map((r) => r.id));
const leftOver = {
  game_stats: T.game_stats.filter((r) => !gameIds.has(r.game_id) && !otherGames.has(r.game_id)),
  approvals: T.approvals.filter((r) => !gameIds.has(r.game_id) && !otherGames.has(r.game_id)),
  votes: T.votes.filter((r) => !playerIds.has(r.voter_id) && !otherPlayers.has(r.voter_id)),
  avail_notes: T.avail_notes.filter((r) => mine(r) && !playerIds.has(r.brother_id)),
  availability: T.availability.filter((r) => !playerIds.has(r.brother_id) && !otherPlayers.has(r.brother_id)),
  avatars: T.avatars.filter((r) => !photos.includes(r) && !history.includes(r) && !String(r.kind || '').startsWith('season:')
    && !otherPlayers.has(r.id) && !otherTeams.has(r.id)),
};
const orphans = Object.entries(leftOver).filter(([, v]) => v.length);
if (orphans.length) {
  console.error('These rows belong to no team, player or game in either league:');
  for (const [t, v] of orphans) console.error(`  ${t}: ${v.length}`);
  if (!args.includes('--allow-orphans')) { console.error('Nothing was loaded. Look at them, then rerun with --allow-orphans if they are junk.'); process.exit(1); }
}

// ---------- shaping rows ----------
const iso = (v) => (v == null || v === '' ? null : new Date(v).toISOString());
const day = (v) => (v == null || v === '' ? null : String(v).slice(0, 10));
const b = (v) => (v == null ? null : v ? 1 : 0);
const jsonOrNull = (v) => (v == null ? null : JSON.stringify(v));
// Any column the new tables don't name goes into `extra`, so nothing is dropped.
const extra = (row, known) => {
  const rest = Object.fromEntries(Object.entries(row).filter(([k]) => !known.includes(k)));
  return Object.keys(rest).length ? JSON.stringify(rest) : null;
};

const rows = {
  deltadie_config: config.map((r) => ({
    id: 1, season_name: r.season_name, starts_on: day(r.starts_on), weeks: r.weeks ?? 8, current_week: r.current_week ?? 1,
    playoff_teams: r.playoff_teams ?? 8, divisions: JSON.stringify(r.divisions || []), locations: JSON.stringify(r.locations || []),
    bracket_locked: b(r.bracket_locked) || 0, bracket_seeds: jsonOrNull(r.bracket_seeds), share_url: r.share_url ?? null,
    scorer_sheet_url: r.scorer_sheet_url ?? null, league_day: day(r.league_day), commish_contacts: r.commish_contacts ?? null,
    stats_from: day(r.stats_from), updated_at: iso(r.updated_at),
    extra: extra(r, ['id', 'league', 'season_name', 'starts_on', 'weeks', 'current_week', 'playoff_teams', 'divisions', 'locations', 'bracket_locked',
      'bracket_seeds', 'share_url', 'scorer_sheet_url', 'league_day', 'commish_contacts', 'stats_from', 'updated_at']),
  })),
  deltadie_teams: teams.map((r) => ({
    id: r.id, name: r.name, division: r.division ?? null, color: r.color ?? null, color2: r.color2 ?? null, captain_id: r.captain_id ?? null,
    created_at: iso(r.created_at) || exp.exportedAt, extra: extra(r, ['id', 'name', 'division', 'color', 'color2', 'captain_id', 'created_at', 'league']),
  })),
  deltadie_players: players.map((r) => ({
    id: r.id, name: r.name, email: r.email ? String(r.email).trim().toLowerCase() : null, role: r.role === 'admin' ? 'admin' : 'member',
    active: r.active === false ? 0 : 1, team_id: r.team_id ?? null, old_auth_id: r.auth_id ?? null, created_at: iso(r.created_at) || exp.exportedAt,
    extra: extra(r, ['id', 'name', 'email', 'role', 'active', 'team_id', 'auth_id', 'created_at', 'league']),
  })),
  deltadie_games: games.map((r) => ({
    id: r.id, week: r.week ?? null, home_id: r.home_id, away_id: r.away_id, status: r.status || 'assigned',
    proposed_time: iso(r.proposed_time), confirmed_time: iso(r.confirmed_time), location: r.location ?? null, play_by: day(r.play_by),
    home_score: r.home_score ?? null, away_score: r.away_score ?? null, winner_team_id: r.winner_team_id ?? null, is_playoff: b(r.is_playoff) || 0,
    round: r.round ?? null, slot: r.slot ?? null, proposed_home: r.proposed_home ?? null, proposed_away: r.proposed_away ?? null,
    proposed_by: r.proposed_by ?? null, proposed_at: iso(r.proposed_at), entered_by: r.entered_by ?? null, entered_at: iso(r.entered_at),
    notes: r.notes ?? null, created_at: iso(r.created_at) || exp.exportedAt,
    extra: extra(r, ['id', 'week', 'home_id', 'away_id', 'status', 'proposed_time', 'confirmed_time', 'location', 'play_by', 'home_score', 'away_score',
      'winner_team_id', 'is_playoff', 'round', 'slot', 'proposed_home', 'proposed_away', 'proposed_by', 'proposed_at', 'entered_by', 'entered_at',
      'notes', 'created_at', 'league']),
  })),
  // The old app showed points as sinks×3 + cup hits×2 + plinks when the points column was 0, and errors and FIFAs
  // the same way from older columns. Those fallbacks are applied here once, and the raw old columns kept in legacy.
  deltadie_game_stats: stats.map((r) => {
    const n = (k) => Number(r[k]) || 0;
    return {
      game_id: r.game_id, player_id: r.brother_id,
      points: n('points') || n('sinks') * 3 + n('cup_hits') * 2 + n('plinks'),
      assists: n('assists'),
      errors: n('errors') || n('drop_should') + n('bad_taps'),
      fifas: n('fifas') || n('fifa_hit'),
      legacy: extra(r, ['game_id', 'brother_id']),
    };
  }),
  deltadie_approvals: approvals.map((r) => ({
    game_id: r.game_id, player_id: r.brother_id, approved: b(r.approved), responded_at: iso(r.responded_at), counter_time: iso(r.counter_time),
  })),
  deltadie_notes: notes.map((r) => ({
    player_id: r.brother_id, week_start: day(r.week_start), body: r.body || '', by_admin: b(r.by_admin) || 0, updated_at: iso(r.updated_at),
  })),
  deltadie_photos: photos.map((r) => ({ id: r.id, kind: r.kind || 'brother', data: r.data, updated_at: iso(r.updated_at) })),
  deltadie_history: history.map((r) => {
    let name = null; try { name = JSON.parse(r.data).seasonName || null; } catch { /* kept as is */ }
    return { id: r.id, season_name: name, data: r.data, archived_at: iso(r.updated_at) };
  }),
  deltadie_votes: votes.map((r) => ({ voter_id: r.voter_id, week: r.week ?? null, players: jsonOrNull(r.players), teams: jsonOrNull(r.teams), updated_at: iso(r.updated_at) })),
  deltadie_old_availability: oldAvail.map((r) => ({
    player_id: r.brother_id, free: jsonOrNull(r.free), ex: jsonOrNull(r.ex), confirmed_week: day(r.confirmed_week), updated_at: iso(r.updated_at),
  })),
};

// ---------- talking to D1 ----------
const where = env === 'local' ? ['--env', 'staging', '--local'] : ['--env', env, '--remote'];
// Runs wrangler's own script with this Node, so no shell gets to split the SQL apart (Windows).
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
function d1(sqlOrFile, isFile = false) {
  const out = execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'DB', ...where, '--json', isFile ? '--file' : '--command', sqlOrFile],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const start = out.indexOf('[');
  return JSON.parse(out.slice(start));
}
const query = (sql) => d1(sql)[0].results;

const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const insert = (t, r) => `INSERT INTO ${t} (${Object.keys(r).join(', ')}) VALUES (${Object.values(r).map(q).join(', ')});`;

const TABLES = Object.keys(rows);

if (!checkOnly) {
  const [{ n }] = query('SELECT count(*) AS n FROM deltadie_games');
  if (n > 0 && !replace) {
    console.error(`Delta Die already has ${n} games in ${env}. Rerun with --replace to wipe them and load this export.`);
    process.exit(1);
  }
  const sql = [];
  if (replace) for (const t of TABLES) sql.push(`DELETE FROM ${t};`);
  for (const t of TABLES) for (const r of rows[t]) sql.push(insert(t, r));
  // Link roster names to main app accounts: same email first, then exactly one account with the same name.
  sql.push(`UPDATE deltadie_players SET user_id = (SELECT u.id FROM users u WHERE u.status = 'active' AND u.email = deltadie_players.email COLLATE NOCASE)
    WHERE user_id IS NULL AND email IS NOT NULL
      AND (SELECT count(*) FROM deltadie_players p2 WHERE p2.email = deltadie_players.email COLLATE NOCASE) = 1;`);
  sql.push(`UPDATE deltadie_players SET user_id = (SELECT u.id FROM users u WHERE u.status = 'active' AND lower(trim(u.name)) = lower(trim(deltadie_players.name)))
    WHERE user_id IS NULL
      AND (SELECT count(*) FROM users u WHERE u.status = 'active' AND lower(trim(u.name)) = lower(trim(deltadie_players.name))) = 1
      AND (SELECT count(*) FROM deltadie_players p2 WHERE lower(trim(p2.name)) = lower(trim(deltadie_players.name))) = 1
      AND NOT EXISTS (SELECT 1 FROM deltadie_players p3 WHERE p3.user_id = (SELECT u.id FROM users u WHERE u.status = 'active' AND lower(trim(u.name)) = lower(trim(deltadie_players.name))));`);
  const dir = mkdtempSync(join(tmpdir(), 'deltadie-'));
  const f = join(dir, 'import.sql');
  writeFileSync(f, sql.join('\n'));
  console.log(`Loading ${sql.length} statements into ${env}…`);
  d1(f, true);
}

// ---------- check ----------
const sum = (a, f) => a.reduce((s, r) => s + (Number(f(r)) || 0), 0);
const expect = {
  ...Object.fromEntries(TABLES.map((t) => [`${t} rows`, rows[t].length])),
  'total of all scores': sum(rows.deltadie_games, (r) => (r.home_score || 0) + (r.away_score || 0)),
  'played or forfeit games': rows.deltadie_games.filter((r) => r.status === 'played' || r.status === 'forfeit').length,
  'playoff games': rows.deltadie_games.filter((r) => r.is_playoff).length,
  'total points': sum(rows.deltadie_game_stats, (r) => r.points),
  'total assists': sum(rows.deltadie_game_stats, (r) => r.assists),
  'total errors': sum(rows.deltadie_game_stats, (r) => r.errors),
  'total FIFAs': sum(rows.deltadie_game_stats, (r) => r.fifas),
  'yes answers': rows.deltadie_approvals.filter((r) => r.approved === 1).length,
  'photo bytes': sum(rows.deltadie_photos, (r) => r.data.length),
  'bracket seeds': rows.deltadie_config[0].bracket_seeds || '',
};
const [got] = query(`SELECT
  ${TABLES.map((t) => `(SELECT count(*) FROM ${t}) AS "${t} rows"`).join(',\n  ')},
  (SELECT coalesce(sum(coalesce(home_score,0) + coalesce(away_score,0)),0) FROM deltadie_games) AS "total of all scores",
  (SELECT count(*) FROM deltadie_games WHERE status IN ('played','forfeit')) AS "played or forfeit games",
  (SELECT count(*) FROM deltadie_games WHERE is_playoff = 1) AS "playoff games",
  (SELECT coalesce(sum(points),0) FROM deltadie_game_stats) AS "total points",
  (SELECT coalesce(sum(assists),0) FROM deltadie_game_stats) AS "total assists",
  (SELECT coalesce(sum(errors),0) FROM deltadie_game_stats) AS "total errors",
  (SELECT coalesce(sum(fifas),0) FROM deltadie_game_stats) AS "total FIFAs",
  (SELECT count(*) FROM deltadie_approvals WHERE approved = 1) AS "yes answers",
  (SELECT coalesce(sum(length(data)),0) FROM deltadie_photos) AS "photo bytes",
  (SELECT coalesce(bracket_seeds,'') FROM deltadie_config WHERE id = 1) AS "bracket seeds"`);
let bad = 0;
console.log(`\n${'What'.padEnd(34)}${'Export'.padStart(10)}${env.padStart(12)}`);
for (const [k, v] of Object.entries(expect)) {
  const ok = String(got[k]) === String(v);
  if (!ok) bad++;
  const show = (x) => (k === 'bracket seeds' ? (x ? `${JSON.parse(x).length} seeds` : 'none') : String(x));
  console.log(`${(ok ? '  ' : '✗ ') + k.padEnd(32)}${show(v).padStart(10)}${show(got[k]).padStart(12)}`);
}
const [links] = query("SELECT count(*) AS linked, (SELECT count(*) FROM deltadie_players) AS total FROM deltadie_players WHERE user_id IS NOT NULL");
console.log(`\nLinked to a main app account: ${links.linked} of ${links.total} players (the rest can tap "This is me" later).`);
console.log(`Left out (the other league): ${T.brothers.length - players.length} players, ${T.teams.length - teams.length} teams, ${T.games.length - games.length} games, ${T.config.length - config.length} season rows.`);
if (bad) { console.error(`\n${bad} check(s) did not match. Do not switch over.`); process.exit(1); }
console.log('\nEvery check matches.');

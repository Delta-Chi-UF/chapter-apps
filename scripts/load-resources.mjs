// Bulk-loads Resources entries from a JSON file (used for the first 2027 list; after that, edit in the app).
// Usage: node scripts/load-resources.mjs <file.json> <local|staging|production> [--replace]
// Each entry: { kind, section, title, body, url, keywords, exec_only, sort_order, members: [{ name, label, account }] }.
// A member is linked to the brother whose app name matches `account` exactly (ignoring case). `name` (the full name) is what Resources shows.
// Refuses to run if Resources already has entries, unless --replace (which deletes every entry first).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [file, env, flag] = process.argv.slice(2);
if (!file || !['local', 'staging', 'production'].includes(env)) {
  console.error('Usage: node scripts/load-resources.mjs <file.json> <local|staging|production> [--replace]');
  process.exit(1);
}
const where = env === 'local' ? ['--local', '--env', 'staging'] : ['--remote', '--env', env];

function d1(args) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', ...where, ...args], { encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
}
function query(sql) {
  const out = d1(['--json', '--command', `"${sql}"`]);
  return JSON.parse(out.slice(out.indexOf('[')))[0].results;
}

const items = JSON.parse(readFileSync(file, 'utf8'));
const [{ n, maxId }] = query('SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS maxId FROM resources_items');
if (n > 0 && flag !== '--replace') {
  console.error(`Resources already has ${n} entries on ${env}. Add --replace to delete them and load this file instead.`);
  process.exit(1);
}
const users = query("SELECT id, name FROM users WHERE status = 'active'");
const byName = new Map();
for (const u of users) {
  const k = (u.name || '').trim().toLowerCase();
  byName.set(k, byName.has(k) ? null : u.id); // null = two brothers share the name, so don't guess
}

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const now = new Date().toISOString();
const sql = [];
if (n > 0) sql.push('DELETE FROM resources_members;', 'DELETE FROM resources_items;');
const unlinked = new Set();
let id = maxId, members = 0;
for (const it of items) {
  id++;
  sql.push(`INSERT INTO resources_items (id, kind, section, title, body, url, keywords, exec_only, sort_order, created_at, updated_at) VALUES (${[
    id, it.kind, it.section || '', it.title, it.body || '', it.url || null, it.keywords || '', it.exec_only ? 1 : 0, it.sort_order || 0, now, now,
  ].map(q).join(', ')});`);
  (it.members || []).forEach((m, i) => {
    const uid = byName.get((m.account || m.name).trim().toLowerCase()) || null;
    if (!uid) unlinked.add(m.name);
    sql.push(`INSERT INTO resources_members (item_id, user_id, name, label, sort_order) VALUES (${[id, uid, m.name, m.label || '', i].map(q).join(', ')});`);
    members++;
  });
}
sql.push(`INSERT INTO audit_log (actor_id, action, entity_type, summary, undoable, created_at) VALUES (NULL, 'resources.import', 'resource', ${q(`Loaded ${items.length} entries into Resources`)}, 0, ${q(now)});`);

const tmp = join(tmpdir(), `dc-resources-${Date.now()}.sql`);
writeFileSync(tmp, sql.join('\n'));
try {
  d1(['--file', `"${tmp}"`, ...(env === 'local' ? ['-y'] : [])]);
} finally {
  unlinkSync(tmp);
}
console.log(`Loaded ${items.length} entries and ${members} people into ${env}.`);
if (unlinked.size) console.log(`Shown as typed names (no matching account): ${[...unlinked].join(', ')}`);

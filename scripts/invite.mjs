// Bootstrap invite from the command line (for the very first admin, before anyone can use the admin panel).
// Usage: npm run invite -- <email> <roleKey,roleKey> <staging|production|local>
// Example: npm run invite -- someone@ufl.edu A production
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [email, roleKeys = '', env = 'staging'] = process.argv.slice(2);
if (!email || !/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) {
  console.error('Usage: npm run invite -- <email> <roleKeys> <staging|production|local>');
  process.exit(1);
}
const keys = roleKeys.split(',').map((k) => k.trim().toUpperCase()).filter((k) => /^[A-Z]+$/.test(k));
const roleSql = keys.length
  ? `(SELECT json_group_array(id) FROM roles WHERE key IN (${keys.map((k) => `'${k}'`).join(',')}))`
  : "'[]'";
const sql = `INSERT OR REPLACE INTO invites (email, invited_by, role_ids, created_at, used_at) VALUES ('${email.toLowerCase()}', NULL, ${roleSql}, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL);`;
const file = join(tmpdir(), `dc-invite-${Date.now()}.sql`);
writeFileSync(file, sql);
const args = ['wrangler', 'd1', 'execute', 'DB', '--file', `"${file}"`, '--env', env === 'local' ? 'staging' : env, env === 'local' ? '--local' : '--remote', '-y'];
try {
  execFileSync('npx', args, { stdio: 'inherit', shell: true });
} finally {
  unlinkSync(file);
}
console.log(`Invited ${email} with roles [${keys.join(', ')}] on ${env}.`);

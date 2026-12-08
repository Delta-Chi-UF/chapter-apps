// Launch-night load test (plan section on the load test): acts like N brothers on the house Wi-Fi logging in
// and checking in to one event with the same code within about a minute. Staging only.
//
//   node scripts/load.mjs                (150 brothers against staging)
//   N=50 SPREAD=30 node scripts/load.mjs
//
// It makes N throwaway accounts and one hidden check-in event straight in the staging database (no pushes),
// runs the test, prints the timings, then deletes everything it made.
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webcrypto as crypto, randomBytes } from 'node:crypto';

const BASE = 'https://deltachi-staging.delta-chi-calendar.workers.dev';
const N = Number(process.env.N || 150);
const SPREAD = Number(process.env.SPREAD || 60) * 1000;
const run = Date.now().toString(36);
const PW = `Load-${run}-Horse-42`;
const SPOT = { lat: 29.6465, lng: -82.3533 };
const tag = `loadtest-${run}`;

// Writes go through a file (many statements); a read is one statement through --command, which prints clean JSON.
function d1(sql, json = false) {
  const opts = { shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  const base = ['wrangler', 'd1', 'execute', 'DB', '--remote', '--env', 'staging'];
  if (json) return JSON.parse(execFileSync('npx', [...base, '--json', '--command', `"${sql.replace(/"/g, '\\"')}"`], opts));
  const file = join(tmpdir(), `dc-load-${run}.sql`);
  writeFileSync(file, sql);
  try { return execFileSync('npx', [...base, '--file', `"${file}"`], opts); } finally { unlinkSync(file); }
}

const b64url = (u8) => Buffer.from(u8).toString('base64url');
async function hash(password) {
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
  return `pbkdf2$100000$${b64url(salt)}$${b64url(bits)}`;
}
async function codeFor(secret, eventId, t = Date.now()) {
  const win = Math.floor(t / 30000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${eventId}:${win}`)));
  return String((((sig[0] << 24) | (sig[1] << 16) | (sig[2] << 8) | sig[3]) >>> 0) % 10000).padStart(4, '0');
}

async function call(method, path, body, cookie = '') {
  const t0 = performance.now();
  try {
    const r = await fetch(BASE + path, {
      method, headers: { 'content-type': 'application/json', 'x-dc-csrf': '1', origin: BASE, cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get('set-cookie');
    const data = await r.json().catch(() => null);
    return { status: r.status, ms: performance.now() - t0, cookie: set ? set.split(';')[0] : cookie, data };
  } catch (e) {
    return { status: 0, ms: performance.now() - t0, error: String(e.message || e) };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (p) => Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] || 0);
  return `p50 ${at(50)} ms · p95 ${at(95)} ms · max ${Math.round(s[s.length - 1] || 0)} ms`;
};

async function main() {
  console.log(`Setting up ${N} test accounts and one check-in event on staging (${tag})…`);
  const h = await hash(PW);
  const secret = randomBytes(16).toString('hex');
  const t = new Date().toISOString();
  const start = new Date(Date.now() + 5 * 60000).toISOString(), end = new Date(Date.now() + 2 * 3600000).toISOString();
  const users = Array.from({ length: N }, (_, i) => `('${tag}-${i}@loadtest.invalid', '${h}', 'Load Test ${i + 1}', 'active', 'active', 2028, '3520000000', (SELECT CAST(COALESCE((SELECT value FROM settings WHERE key = 'setup_round'), '0') AS INTEGER)), '${t}')`);
  d1(`INSERT INTO users (email, password_hash, name, status, member, grad_year, phone, setup_round, created_at) VALUES ${users.join(',\n')};
INSERT INTO events (title, category_id, start_at, end_at, mandatory, visibility, created_at, checkin, checkin_secret, checkin_lat, checkin_lng, people)
  VALUES ('Load test ${run}', (SELECT MIN(id) FROM categories), '${start}', '${end}', 0, 'everyone', '${t}', 1, '${secret}', ${SPOT.lat}, ${SPOT.lng},
  (SELECT json_group_array(id) FROM users WHERE email LIKE '${tag}-%'));`);
  const ev = d1(`SELECT id FROM events WHERE title = 'Load test ${run}';`, true)[0].results[0].id;

  const results = [];
  console.log(`Running: ${N} brothers log in and check in over ${SPREAD / 1000} s…`);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: N }, async (_, i) => {
    await sleep(Math.random() * SPREAD);
    const r = { i };
    const login = await call('POST', '/api/auth/login', { email: `${tag}-${i}@loadtest.invalid`, password: PW });
    r.login = login;
    if (login.status === 200) {
      r.me = await call('GET', '/api/me', null, login.cookie);
      r.checkin = await call('POST', '/api/checkin', { code: await codeFor(secret, ev), lat: SPOT.lat, lng: SPOT.lng, accuracy: 20, how: 'scan' }, login.cookie);
    }
    results.push(r);
  }));
  const took = ((Date.now() - t0) / 1000).toFixed(1);

  const count = (k) => results.reduce((m, r) => { const s = r[k] ? r[k].status : 'skipped'; m[s] = (m[s] || 0) + 1; return m; }, {});
  const ms = (k) => results.filter((r) => r[k] && r[k].status === 200).map((r) => r[k].ms);
  const checked = d1(`SELECT COUNT(*) AS n FROM attendance WHERE event_id = ${ev};`, true)[0].results[0].n;
  console.log(`\nDone in ${took} s.`);
  console.log(`Log in:   ${JSON.stringify(count('login'))}  ${stats(ms('login'))}`);
  console.log(`Open app: ${JSON.stringify(count('me'))}  ${stats(ms('me'))}`);
  console.log(`Check in: ${JSON.stringify(count('checkin'))}  ${stats(ms('checkin'))}`);
  console.log(`Attendance rows saved: ${checked} of ${N}`);
  const errs = results.flatMap((r) => ['login', 'me', 'checkin'].filter((k) => r[k] && r[k].status !== 200).map((k) => `${k} ${r[k].status} ${r[k].error || (r[k].data && r[k].data.error) || ''}`));
  if (errs.length) console.log('First errors:\n  ' + [...new Set(errs)].slice(0, 10).join('\n  '));

  console.log('\nCleaning up…');
  d1(`DELETE FROM attendance WHERE event_id = ${ev};
DELETE FROM audit_log WHERE actor_id IN (SELECT id FROM users WHERE email LIKE '${tag}-%');
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE '${tag}-%');
DELETE FROM events WHERE id = ${ev};
DELETE FROM users WHERE email LIKE '${tag}-%';
DELETE FROM rate_limits WHERE key LIKE 'checkin:%' OR key LIKE 'login:e:${tag}%';`);
  const left = d1(`SELECT COUNT(*) AS n FROM users WHERE email LIKE '${tag}-%';`, true)[0].results[0].n;
  console.log(left ? `Cleanup left ${left} accounts: check by hand.` : 'Cleaned up.');
  process.exit(errs.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

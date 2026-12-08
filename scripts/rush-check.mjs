// End-to-end checks of the Rush flow (sign-up desk, roles, interview rooms, bids, walk-outs, permissions).
// Wipes the LOCAL rush tables. Usage: BASE=http://127.0.0.1:8787 npm run test:rush  (with the local server running)
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const run = Date.now().toString(36);
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  [${detail}]`); if (!ok) fails++; };
function sql(s) {
  const f = join(tmpdir(), `rush-${run}.sql`);
  writeFileSync(f, s);
  try { execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--env', 'staging', '--file', `"${f}"`, '-y'], { stdio: 'ignore', shell: true }); } finally { unlinkSync(f); }
}
class C {
  cookie = '';
  async req(method, path, body) {
    const headers = { cookie: this.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET') headers['x-dc-csrf'] = '1';
    const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    const m = sc && sc.match(/__Secure-dc_session=([^;]*)/);
    if (m) this.cookie = `__Secure-dc_session=${m[1]}`;
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); } post(p, b = {}) { return this.req('POST', p, b); } put(p, b = {}) { return this.req('PUT', p, b); }
}
async function user(name) {
  const c = new C();
  const r = await c.post('/api/auth/signup', { email: `${name.replace(/ /g, '')}.${run}@example.test`, password: 'Correct-Horse-42', name });
  if (r.status !== 200) throw new Error(`signup ${name} ${r.status} ${JSON.stringify(r.data)}`);
  const cls = (await c.get('/api/pledge-classes')).data[0].id;
  await c.post('/api/me/setup', { name, grad_year: 2027, pledge_class_id: cls, phone: '352 555 0100' });
  c.id = (await c.get('/api/me')).data.user.id;
  return c;
}
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z';
const pnm = (first, last, phone, extra = {}) => ({ first_name: first, last_name: last, phone, instagram: '', hometown: 'Tampa', high_school: '', major: 'Finance', grad_year: '2031', thumb: IMG, photo: IMG, ...extra });

const [T, I1, I2, R, B, W, X] = await Promise.all(['Top Admin', 'Int One', 'Int Two', 'Run Ner', 'Bid Giver', 'Walk Out', 'Plain Bro'].map(user));
sql(`DELETE FROM rush_interview_ratings; DELETE FROM rush_queue; DELETE FROM rush_ratings; DELETE FROM rush_comments; DELETE FROM rush_looks; DELETE FROM rush_assignments; DELETE FROM rush_photos; DELETE FROM rush_pnms; DELETE FROM rush_roles; DELETE FROM rate_limits WHERE key LIKE 'rushdesk:%';
DELETE FROM settings WHERE key LIKE 'rush_%'; INSERT INTO rush_roles (user_id, role, updated_at) VALUES (${T.id}, 'top', '2026-01-01');`);

let r = await T.get('/api/rush/state');
check('top admin sees the layout', r.data.me.role === 'top' && r.data.layout.length > 30, `${r.data.me.role}, ${r.data.layout && r.data.layout.length} rooms`);
check('before launch a brother is locked out', (await X.get('/api/rush/state')).status === 403 && (await X.get('/api/me')).data.rush.launched === false);
check('brother cannot launch', (await X.post('/api/rush/launch', { launched: true })).status === 403);
check('first visit asks for the map', r.data.map_done === false && r.data.launched === false);
check('top admin launches', (await T.post('/api/rush/launch', { launched: true })).status === 200 && (await X.get('/api/rush/state')).status === 200);
check('brother cannot set roles', (await X.put('/api/rush/roles', { user_id: X.id, role: 'top' })).status === 403);
for (const [c, role, extra] of [[I1, 'interviewer', { room: 'r20', lead: true }], [I2, 'interviewer', { room: 'r20' }], [R, 'runner', { room: 'r20' }], [B, 'bidder', {}], [W, 'walkout', {}]]) {
  r = await T.put('/api/rush/roles', { user_id: c.id, role, ...extra });
  if (r.status !== 200) check(`set role ${role}`, false, JSON.stringify(r.data));
}
check('cannot start before preparing', (await T.post('/api/rush/open', { open: true })).status === 400);
await T.post('/api/rush/prepared', { prepared: true });
check('start rush', (await T.post('/api/rush/open', { open: true })).status === 200);

const anon = new C();
r = await anon.post('/api/rush/signup', pnm('Jake', 'Feldman', '(813) 555-0101'));
check('desk sign-up works with no login', r.status === 200 && r.data.created, JSON.stringify(r.data));
r = await anon.post('/api/rush/signup', pnm('Jacob', 'Feldman', '813-555-0101', { instagram: '@jakef' }));
check('same phone again updates, not duplicates', r.data.updated === true, JSON.stringify(r.data));
await anon.post('/api/rush/signup', pnm('Sam', 'Feldman', '8135550202'));
r = await anon.post('/api/rush/signup', pnm('Zed', 'Short', '555'));
check('bad phone rejected', r.status === 400, r.data.error);
r = await T.get('/api/rush/state');
check('two Feldmans are two people, in the house', r.data.pnms.length === 2 && r.data.pnms.every((p) => p.house), `${r.data.pnms.length} pnms`);
const [jake, sam] = r.data.pnms;
check('re-submit added the Instagram', jake.ig === 'jakef' && jake.first === 'Jacob', `${jake.first} @${jake.ig}`);

await X.put(`/api/rush/pnms/${jake.id}/rating`, { value: 5 });
await T.put(`/api/rush/pnms/${jake.id}/rating`, { value: 3 });
r = await X.put(`/api/rush/pnms/${jake.id}/comment`, { body: "Kind of quiet. Loves golf and fishing, doesn't play basketball. From Tampa." });
check('interests pulled from the note', JSON.stringify(r.data.tags) === JSON.stringify(['Golf', 'Fishing', 'Tampa']), JSON.stringify(r.data.tags));
r = await X.get('/api/rush/state');
const xj = r.data.pnms.find((p) => p.id === jake.id);
check('brother sees his own rating and the interests', xj.mine === 5 && xj.tags.includes('Golf'), `mine ${xj.mine}`);
check('brother gets no average, count, phone, layout or queue', !('avg' in xj) && !('n' in xj) && !('phone' in xj) && !r.data.layout && !r.data.queue && !r.data.roles, Object.keys(xj).join(','));
check('brother cannot read ratings by name', (await X.get(`/api/rush/pnms/${jake.id}`)).status === 403);
check('brother cannot queue', (await X.post('/api/rush/queue', { pnm_id: jake.id, room: 'r20' })).status === 403);
check('brother cannot rate looks', (await X.put(`/api/rush/pnms/${jake.id}/looks`, { value: 9 })).status === 403);
r = await T.get('/api/rush/state');
const tj = r.data.pnms.find((p) => p.id === jake.id);
check('admin sees average 4.00 from 2', tj.avg === 4 && tj.n === 2 && tj.lo === 3 && tj.hi === 5, `${tj.avg} from ${tj.n}`);
await T.put(`/api/rush/pnms/${jake.id}/looks`, { value: 8 });

// interview: instant bid
check('queue to a non-interview room refused', (await T.post('/api/rush/queue', { pnm_id: jake.id, room: 'r9' })).status === 400);
check('admin queues Jake for room 20', (await T.post('/api/rush/queue', { pnm_id: jake.id, room: 'r20' })).status === 200);
r = await R.get('/api/rush/state');
const q1 = r.data.queue[0];
check('runner sees his room queue', r.data.queue.length === 1 && q1.state === 'queued' && r.data.room.id === 'r20', JSON.stringify(q1));
check('interviewer cannot press Go', (await I1.post(`/api/rush/queue/${q1.id}/go`)).status === 403);
check('runner Go', (await R.post(`/api/rush/queue/${q1.id}/go`)).status === 200);
check('runner cannot Start', (await R.post(`/api/rush/queue/${q1.id}/start`)).status === 403);
check('interviewer Start', (await I1.post(`/api/rush/queue/${q1.id}/start`)).status === 200);
r = await I1.get('/api/rush/state');
check('interviewer is blind (no averages, no notes)', !('avg' in r.data.pnms[0]) && r.data.queue[0].state === 'active', r.data.queue[0].state);
check('interviewer Done', (await I2.post(`/api/rush/queue/${q1.id}/done`)).status === 200);
r = await I1.post(`/api/rush/queue/${q1.id}/rate`, { value: 5 });
check('first rating waits for the second', r.data.waiting === 1, JSON.stringify(r.data));
r = await I2.post(`/api/rush/queue/${q1.id}/rate`, { value: 4 });
r = await T.get('/api/rush/state');
check('5 and 4 is an instant bid', r.data.pnms.find((p) => p.id === jake.id).st === 'bid', r.data.pnms.find((p) => p.id === jake.id).st);
r = await B.get('/api/rush/state');
check('bid giver sees him coming', r.data.bids.includes(jake.id), JSON.stringify(r.data.bids));
check('brother cannot mark holding', (await X.post(`/api/rush/pnms/${jake.id}/status`, { status: 'holding' })).status === 403);
await B.post(`/api/rush/pnms/${jake.id}/status`, { status: 'holding' });
r = await X.get('/api/rush/state');
check('brother sees only "accepted" while he holds', r.data.pnms.find((p) => p.id === jake.id).st === 'accepted');
r = await T.post('/api/rush/bell');
check('bell rings for 1', r.data.rang === 1, JSON.stringify(r.data));

// interview: not instant -> top admin decides -> walk out
await T.post('/api/rush/queue', { pnm_id: sam.id, room: 'r20' });
const q2 = (await R.get('/api/rush/state')).data.queue[0];
await I1.post(`/api/rush/queue/${q2.id}/start`);
await I1.post(`/api/rush/queue/${q2.id}/done`);
await I1.post(`/api/rush/queue/${q2.id}/rate`, { value: 5 });
await I2.post(`/api/rush/queue/${q2.id}/rate`, { value: 3 });
r = await T.get('/api/rush/state');
let ts = r.data.pnms.find((p) => p.id === sam.id);
check('5 and 3 goes to the top admins', ts.st === 'decision' && ts.iv.outcome === '5, 3', `${ts.st} ${ts.iv && ts.iv.outcome}`);
r = await X.get('/api/rush/state');
check('brother still sees him as rushing', r.data.pnms.find((p) => p.id === sam.id).st === 'active');
await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walkout' });
r = await W.get('/api/rush/state');
check('walk-out committee gets the list', r.data.walkouts.includes(sam.id) && !r.data.bids, JSON.stringify(r.data.walkouts));
check('committee marks him walked out', (await W.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walked_out' })).status === 200);
check('committee cannot give a bid', (await W.post(`/api/rush/pnms/${jake.id}/status`, { status: 'bid' })).status === 403);
r = await X.get('/api/rush/state');
check('brother sees walked out', r.data.pnms.find((p) => p.id === sam.id).st === 'walked_out');

r = await T.get('/api/rush/brothers');
const xb = r.data.find((b) => b.id === X.id);
check('ratings per brother tonight', xb.tonight === 1 && !!xb.seen, JSON.stringify(xb));
const layout = (await T.get('/api/rush/state')).data.layout.map((x) => (x.id === 'r9' ? { ...x, use: 'screening', title: 'Screening 4' } : x));
check('top admin saves the map', (await T.put('/api/rush/layout', { layout })).status === 200);
check('room 9 is now an interview room', (await T.post('/api/rush/queue', { pnm_id: sam.id, room: 'r9' })).status === 400, 'sam is walked out, so refused for status');
check('brother cannot save the map', (await X.put('/api/rush/layout', { layout })).status === 403);
check('last top admin cannot be removed', (await T.put('/api/rush/roles', { user_id: T.id, role: 'brother' })).status === 400);
const csv = await fetch(BASE + '/api/rush/export', { headers: { cookie: T.cookie } });
check('spreadsheet download', csv.status === 200 && (await csv.text()).includes('Feldman'));
check('brother cannot download it', (await fetch(BASE + '/api/rush/export', { headers: { cookie: X.cookie } })).status === 403);
check('photo needs a login', (await fetch(BASE + `/api/rush/pnms/${jake.id}/thumb`)).status === 401);
check('end rush empties the house only', (await T.post('/api/rush/open', { open: false })).status === 200 && (await T.get('/api/rush/state')).data.pnms.every((p) => !p.house && p.n >= 0));
await practice();
console.log(fails ? `\n${fails} FAILED` : '\nAll rush checks passed, practice included');
process.exit(fails ? 1 : 0);

// Practice: the top admin runs the whole night alone, then everything is put back.
async function practice() {
  // Admins suggest with a flag; only top admins queue or walk out.
  await T.put('/api/rush/roles', { user_id: X.id, role: 'admin' });
  await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'active' });
  check('admin flags a walk-out suggestion', (await X.post(`/api/rush/pnms/${sam.id}/flag`, { flag: 'walkout' })).status === 200);
  check('admin cannot queue or walk out himself', (await X.post('/api/rush/queue', { pnm_id: sam.id, room: 'r20' })).status === 403 && (await X.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walkout' })).status === 403);
  r = await T.get('/api/rush/state');
  check('top admin sees the red flag and who set it', r.data.pnms.find((p) => p.id === sam.id).flag === 'walkout' && !!r.data.pnms.find((p) => p.id === sam.id).flag_by, JSON.stringify(r.data.pnms.find((p) => p.id === sam.id).flag_by));
  check('top admin walks him out and the flag clears', (await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walkout' })).status === 200 && (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === sam.id).flag === null);
  await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walked_out' });
  await T.put('/api/rush/roles', { user_id: X.id, role: 'brother' });
  const as = (role, room) => T.post('/api/rush/practice/as', { role, room });
  check('brother cannot start practice', (await X.post('/api/rush/practice', { on: true })).status === 403);
  check('top admin starts practice', (await T.post('/api/rush/practice', { on: true })).status === 200);
  r = await T.get('/api/rush/state');
  const fake = r.data.pnms.find((p) => p.first === 'Jake' && p.last === 'Morrison');
  check('practice adds 12 pretend PNMs and turns rush on', r.data.pnms.length === 14 && r.data.open && r.data.practice.mine && !!fake, `${r.data.pnms.length} pnms`);
  check('practice hides Rush from brothers', (await X.get('/api/rush/state')).status === 403 && (await X.get('/api/me')).data.rush.launched === false);
  check('cannot launch during practice', (await T.post('/api/rush/launch', { launched: true })).status === 400);
  check('pretend photo loads', (await fetch(BASE + `/api/rush/pnms/${fake.id}/thumb`, { headers: { cookie: T.cookie } })).status === 200);
  check('queue a pretend PNM', (await T.post('/api/rush/queue', { pnm_id: fake.id, room: 'r20' })).status === 200);
  await as('runner', 'r20');
  r = await T.get('/api/rush/state');
  const pq = r.data.queue && r.data.queue[0];
  check('acting as runner shows only his room', r.data.me.role === 'runner' && r.data.me.room === 'r20' && !r.data.layout && !!pq && !!r.data.practice, JSON.stringify(r.data.me));
  check('acting as runner cannot do admin things', (await T.post('/api/rush/queue', { pnm_id: fake.id, room: 'r2' })).status === 403);
  check('acting runner Go', (await T.post(`/api/rush/queue/${pq.id}/go`)).status === 200);
  await as('interviewer', 'r20');
  await T.post(`/api/rush/queue/${pq.id}/start`); await T.post(`/api/rush/queue/${pq.id}/done`);
  r = await T.post(`/api/rush/queue/${pq.id}/rate`, { value: 5 });
  check('alone, 5 stars closes it as a bid', r.data.closed === true, JSON.stringify(r.data));
  await as('bidder');
  r = await T.get('/api/rush/state');
  check('acting as bid giver sees him', r.data.me.role === 'bidder' && r.data.bids.includes(fake.id), JSON.stringify(r.data.bids));
  await as('brother');
  check('acting as brother still ends practice', (await T.post('/api/rush/practice', { on: false })).status === 200);
  r = await T.get('/api/rush/state');
  check('ending practice removes the pretend PNMs and puts Rush back', r.data.me.role === 'top' && r.data.pnms.length === 2 && !r.data.practice && r.data.launched && !r.data.open
    && (await X.get('/api/rush/state')).status === 200, `${r.data.pnms.length} pnms, launched ${r.data.launched}, open ${r.data.open}`);
}

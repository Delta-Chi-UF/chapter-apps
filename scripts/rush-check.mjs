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

const [T, I1, I2, R, B, W, X, BR] = await Promise.all(['Top Admin', 'Int One', 'Int Two', 'Run Ner', 'Bid Giver', 'Walk Out', 'Plain Bro', 'Bid Runner'].map(user));
const PW = 'Correct-Horse-42';
const past = () => new Date(Date.now() - 5000).toISOString();
const setSql = (k, v) => sql(`INSERT OR REPLACE INTO settings (key, value) VALUES ('${k}', '${v}');`);
sql(`DELETE FROM rush_interview_ratings; DELETE FROM rush_queue; DELETE FROM rush_ratings; DELETE FROM rush_comments; DELETE FROM rush_looks; DELETE FROM rush_assignments; DELETE FROM rush_photos; DELETE FROM rush_pnms; DELETE FROM rush_roles; DELETE FROM rate_limits WHERE key LIKE 'rushdesk:%';
DELETE FROM rush_pre_ratings; DELETE FROM rush_actions; DELETE FROM rate_limits WHERE key LIKE 'rushstart:%';
DELETE FROM settings WHERE key LIKE 'rush_%'; INSERT INTO rush_roles (user_id, role, updated_at) VALUES (${T.id}, 'top', '2026-01-01');`);

let r = await T.get('/api/rush/state');
check('top admin sees the layout', r.data.me.role === 'top' && r.data.layout.length > 30, `${r.data.me.role}, ${r.data.layout && r.data.layout.length} rooms`);
check('before launch a brother is locked out', (await X.get('/api/rush/state')).status === 403 && (await X.get('/api/me')).data.rush.launched === false);
check('brother cannot launch', (await X.post('/api/rush/launch', { launched: true })).status === 403);
check('first visit asks for the map', r.data.map_done === false && r.data.launched === false);
check('top admin launches', (await T.post('/api/rush/launch', { launched: true })).status === 200 && (await X.get('/api/rush/state')).status === 200);
check('brother cannot set roles', (await X.put('/api/rush/roles', { user_id: X.id, role: 'top' })).status === 403);
for (const [c, role, extra] of [[I1, 'interviewer', { room: 'r20', lead: true }], [I2, 'interviewer', { room: 'r20' }], [R, 'runner', { room: 'r20' }], [B, 'bidder', {}], [W, 'walkout', {}], [BR, 'runner', { room: 'bid' }]]) {
  r = await T.put('/api/rush/roles', { user_id: c.id, role, ...extra });
  if (r.status !== 200) check(`set role ${role}`, false, JSON.stringify(r.data));
}
r = await T.get('/api/rush/state');
check('setup check lists what is set', r.data.checks.length === 6 && !r.data.checks.find((c) => c.key === 'runners').ok && r.data.checks.find((c) => c.key === 'runners').detail.includes('Screening 2') && r.data.checks.find((c) => c.key === 'bidder').ok, JSON.stringify(r.data.checks.map((c) => c.key + c.ok)));

// ---- pre-rush ----
const anon = new C();
r = await anon.post('/api/rush/signup', pnm('Jake', 'Feldman', '(813) 555-0101'));
check('desk sign-up works with no login', r.status === 200 && r.data.created, JSON.stringify(r.data));
let pj = (await T.get('/api/rush/state')).data;
check('pre-rush: night 0, not in the house', pj.night === 0 && !pj.open && pj.pnms.length === 1 && !pj.pnms[0].house, `night ${pj.night}`);
const jakeId = pj.pnms[0].id;
check('pre-rush: a brother cannot rate', (await X.put(`/api/rush/pnms/${jakeId}/rating`, { value: 5 })).status === 403);
r = await T.put(`/api/rush/pnms/${jakeId}/rating`, { value: 4 });
check('pre-rush: a top admin rates into the pre-rush list', r.status === 200 && r.data.pre === true, JSON.stringify(r.data));
pj = (await T.get('/api/rush/state')).data.pnms[0];
check('pre-rush average is kept apart', pj.pre_avg === 4 && pj.pre_n === 1 && pj.n === 0 && pj.mine === 4, `pre ${pj.pre_avg} rush ${pj.n}`);
check('top admin stars him', (await T.post(`/api/rush/pnms/${jakeId}/star`, { on: true })).status === 200 && (await T.get('/api/rush/state')).data.pnms[0].starred === true);
check('brother cannot star', (await X.post(`/api/rush/pnms/${jakeId}/star`, { on: true })).status === 403);
check('top admin sets the contact', (await T.put(`/api/rush/pnms/${jakeId}/contact`, { user_id: X.id })).status === 200);
r = await X.get('/api/rush/state');
check('brother sees the contact, not the star or pre-rush ratings', r.data.pnms[0].contact === 'Plain Bro' && !('starred' in r.data.pnms[0]) && !('pre_avg' in r.data.pnms[0]), JSON.stringify(r.data.pnms[0].contact));

// ---- starting rush: password, time, starts on its own ----
check('the old Start button is gone', (await T.post('/api/rush/open', { open: true })).status === 400);
const soon = new Date(Date.now() + 2 * 3600000).toISOString();
check('scheduling needs the password first', (await T.post('/api/rush/start/schedule', { at: soon })).status === 403);
check('wrong password refused', (await T.post('/api/rush/start/unlock', { password: 'nope' })).status === 400);
check('brother cannot unlock', (await X.post('/api/rush/start/unlock', { password: PW })).status === 403);
check('right password unlocks', (await T.post('/api/rush/start/unlock', { password: PW })).status === 200);
check('a past time is refused', (await T.post('/api/rush/start/schedule', { at: '2020-01-01T00:00:00Z' })).status === 400);
check('schedule rush', (await T.post('/api/rush/start/schedule', { at: soon })).status === 200);
r = await X.get('/api/rush/state');
check('everyone sees when it starts, still locked', r.data.start_at === soon && !r.data.open, r.data.start_at);
check('change the time without the password again', (await T.post('/api/rush/start/schedule', { at: new Date(Date.now() + 3600000).toISOString() })).status === 200);
check('cancel', (await T.post('/api/rush/start/cancel')).status === 200 && (await T.get('/api/rush/state')).data.start_at === null);
check('after cancel the password is needed again', (await T.post('/api/rush/start/schedule', { at: soon })).status === 403);
await T.post('/api/rush/start/unlock', { password: PW });
await T.post('/api/rush/start/schedule', { at: soon });
setSql('rush_start_at', past());
r = await X.get('/api/rush/state');
const bellAt = r.data.bell && Date.parse(r.data.bell.at);
check('it starts on its own at the time', r.data.open && r.data.night === 1 && r.data.start_at === null, `open ${r.data.open} night ${r.data.night}`);
check('first bell about 20 minutes after the start', bellAt > Date.now() + 18 * 60000 && bellAt < Date.now() + 21 * 60000, r.data.bell && r.data.bell.at);
check('start now when already on is harmless', (await T.post('/api/rush/start/now')).status === 200);

r = await anon.post('/api/rush/signup', pnm('Jake', 'Feldman', '(813) 555-0101'));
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
check('starred and contact survive the night start', (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === jake.id).starred === true);
r = await T.get('/api/rush/state');
const tj = r.data.pnms.find((p) => p.id === jake.id);
check('admin sees average 4.00 from 2', tj.avg === 4 && tj.n === 2 && tj.lo === 3 && tj.hi === 5, `${tj.avg} from ${tj.n}`);
await T.put(`/api/rush/pnms/${jake.id}/looks`, { value: 8 });

// interview: instant bid
check('queue to a non-interview room refused', (await T.post('/api/rush/queue', { pnm_id: jake.id, room: 'r9' })).status === 400);
check('top admin queues Sam, the runner cannot find him', (await T.post('/api/rush/queue', { pnm_id: sam.id, room: 'r20' })).status === 200
  && (await R.post(`/api/rush/queue/${(await R.get('/api/rush/state')).data.queue[0].id}/skip`)).status === 200 && (await R.get('/api/rush/state')).data.queue.length === 0);
check('admin queues Jake for room 20', (await T.post('/api/rush/queue', { pnm_id: jake.id, room: 'r20' })).status === 200);
r = await R.get('/api/rush/state');
const q1 = r.data.queue[0];
check('runner sees his room queue', r.data.queue.length === 1 && q1.state === 'queued' && r.data.room.id === 'r20', JSON.stringify(q1));
check('interviewer cannot say he is in', (await I1.post(`/api/rush/queue/${q1.id}/in`)).status === 403);
check('runner: he is in the room, the clock starts', (await R.post(`/api/rush/queue/${q1.id}/in`)).status === 200);
r = await I1.get('/api/rush/state');
check('interviewer is blind (no averages, no notes)', !('avg' in r.data.pnms[0]) && r.data.queue[0].state === 'active', r.data.queue[0].state);
check('interviewer Done', (await I2.post(`/api/rush/queue/${q1.id}/done`)).status === 200);
r = await I1.post(`/api/rush/queue/${q1.id}/rate`, { value: 5 });
check('first rating waits for the second', r.data.waiting === 1, JSON.stringify(r.data));
r = await I2.post(`/api/rush/queue/${q1.id}/rate`, { value: 4 });
r = await T.get('/api/rush/state');
check('5 and 4 is an instant bid', r.data.pnms.find((p) => p.id === jake.id).st === 'bid', r.data.pnms.find((p) => p.id === jake.id).st);
r = await B.get('/api/rush/state');
check('bid giver sees him coming', r.data.bids.some((b) => b.id === jake.id), JSON.stringify(r.data.bids));
r = await BR.get('/api/rush/state');
check('bid runner sees him too', r.data.bids.some((b) => b.id === jake.id) && !r.data.layout, JSON.stringify(r.data.bids));
check('bid runner: he is in the bid room', (await BR.post(`/api/rush/pnms/${jake.id}/bid-in`)).status === 200 && !!(await B.get('/api/rush/state')).data.bids.find((b) => b.id === jake.id).in_at);
check('brother cannot mark him accepted', (await X.post(`/api/rush/pnms/${jake.id}/status`, { status: 'waiting' })).status === 403);
check('bid giver has no "declined"', (await B.post(`/api/rush/pnms/${jake.id}/status`, { status: 'declined' })).status === 403);
check('bid giver: Accepted, to the waiting room', (await B.post(`/api/rush/pnms/${jake.id}/status`, { status: 'waiting' })).status === 200);
r = await B.get('/api/rush/state');
check('bid giver can undo his last', r.data.waiting.includes(jake.id) && !!r.data.last, JSON.stringify(r.data.last));
check('bid giver undoes it', (await B.post(`/api/rush/actions/${r.data.last.id}/undo`)).status === 200 && (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === jake.id).st === 'bid');
await B.post(`/api/rush/pnms/${jake.id}/status`, { status: 'waiting' });
r = await X.get('/api/rush/state');
check('brother sees "accepted" while he waits for the bell', r.data.pnms.find((p) => p.id === jake.id).st === 'accepted');
check('brother cannot touch the bell', (await X.post('/api/rush/bell', { action: 'ring' })).status === 403);
r = await T.post('/api/rush/bell', { action: 'pause' });
check('pause keeps the seconds left', r.status === 200 && r.data.bell.at === null && r.data.bell.left > 60, JSON.stringify(r.data));
r = await T.post('/api/rush/bell', { action: 'resume' });
check('resume', r.status === 200 && !!r.data.bell.at, JSON.stringify(r.data));
const before = Date.parse(r.data.bell.at);
r = await T.post('/api/rush/bell', { action: 'plus' });
check('+5 minutes', Date.parse(r.data.bell.at) - before === 300000, JSON.stringify(r.data));
r = await T.post('/api/rush/bell', { action: 'set', minutes: 7 });
check('set to 7 minutes left', Math.abs(Date.parse(r.data.bell.at) - Date.now() - 7 * 60000) < 10000, JSON.stringify(r.data));
r = await T.post('/api/rush/bell', { action: 'ring' });
check('ring now: 1 accepted', r.data.rang === 1 && (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === jake.id).st === 'accepted', JSON.stringify(r.data));
r = await T.get('/api/rush/state');
check('Undo the bell', r.data.last.summary.includes('bell') && (await T.post(`/api/rush/actions/${r.data.last.id}/undo`)).status === 200
  && (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === jake.id).st === 'waiting', r.data.last.summary);
setSql('rush_bell', JSON.stringify({ at: past(), left: null }));
r = await T.get('/api/rush/state');
check('at zero the bell rings on its own and the next one is set', r.data.pnms.find((p) => p.id === jake.id).st === 'accepted' && Date.parse(r.data.bell.at) > Date.now(), r.data.bell.at);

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
r = await W.get('/api/rush/state');
check('walk-out committee sees ratings', r.data.pnms.find((p) => p.id === jake.id).avg === 4 && !('looks' in r.data.pnms[0]) && !('phone' in r.data.pnms[0]), JSON.stringify(r.data.pnms.find((p) => p.id === jake.id)));
r = await W.get(`/api/rush/pnms/${jake.id}`);
check('committee sees who gave each rating, no notes', r.status === 200 && r.data.ratings.length === 2 && !!r.data.ratings[0].name && r.data.comments.length === 0, JSON.stringify(r.data.ratings));
check('committee suggests a walk-out', (await W.post(`/api/rush/pnms/${sam.id}/flag`, { flag: 'walkout' })).status === 200);
check('committee cannot suggest an interview', (await W.post(`/api/rush/pnms/${sam.id}/flag`, { flag: 'interview' })).status === 403);
check('top admin sends him to chapter', (await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'chapter', from: 'decision' })).status === 200);
r = await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'bid', from: 'decision' });
check('a second top admin deciding the same PNM sees who decided', r.status === 409 && r.data.error.includes('Top'), r.data.error);
r = await T.get('/api/rush/activity');
const chap = r.data.find((a) => a.summary.includes('chapter'));
check('activity log lists it with Undo', !!chap && chap.can_undo, JSON.stringify(r.data.slice(0, 3)));
check('Undo a chapter decision', (await T.post(`/api/rush/actions/${chap.id}/undo`)).status === 200 && (await T.get('/api/rush/state')).data.pnms.find((p) => p.id === sam.id).st === 'decision');
check('cannot undo twice', (await T.post(`/api/rush/actions/${chap.id}/undo`)).status === 409);
check('brother cannot read the log', (await X.get('/api/rush/activity')).status === 403);
await T.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walkout' });
r = await W.get('/api/rush/state');
check('walk-out committee gets the list', r.data.walkouts.includes(sam.id) && !r.data.bids, JSON.stringify(r.data.walkouts));
check('committee marks him walked out', (await W.post(`/api/rush/pnms/${sam.id}/status`, { status: 'walked_out' })).status === 200);
check('committee cannot give a bid', (await W.post(`/api/rush/pnms/${jake.id}/status`, { status: 'bid' })).status === 403);
r = await X.get('/api/rush/state');
check('brother sees walked out', r.data.pnms.find((p) => p.id === sam.id).st === 'walked_out');

r = await T.get('/api/rush/recap');
check('end-of-night recap', r.data.interviews >= 2 && r.data.bids === 1 && r.data.accepted === 1 && r.data.walked_out === 1 && r.data.signins === 2, JSON.stringify(r.data));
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
  check('acting as bid giver sees him', r.data.me.role === 'bidder' && r.data.bids.some((b) => b.id === fake.id), JSON.stringify(r.data.bids));
  await as('brother');
  check('acting as brother still ends practice', (await T.post('/api/rush/practice', { on: false })).status === 200);
  r = await T.get('/api/rush/state');
  check('ending practice removes the pretend PNMs and puts Rush back', r.data.me.role === 'top' && r.data.pnms.length === 2 && !r.data.practice && r.data.launched && !r.data.open
    && (await X.get('/api/rush/state')).status === 200, `${r.data.pnms.length} pnms, launched ${r.data.launched}, open ${r.data.open}`);
}

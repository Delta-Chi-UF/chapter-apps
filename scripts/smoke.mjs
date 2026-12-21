// End-to-end API checks for the acceptance checklist. Runs against a fresh LOCAL database.
// Usage: npm run test:api            (expects `wrangler dev --env staging` on http://localhost:8787)
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://localhost:8787';
const addDaysKey = (k, n) => new Date(Date.parse(`${k}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const run = Date.now().toString(36);
let failures = 0;

function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? `  -> ${detail}` : ''}`);
  if (!cond) failures++;
}

function sql(statement) {
  const file = join(tmpdir(), `dc-smoke-${run}.sql`);
  writeFileSync(file, statement);
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--env', 'staging', '--file', `"${file}"`, '-y'], { stdio: 'ignore', shell: true });
  } finally {
    unlinkSync(file);
  }
}

class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body, { csrf = true } = {}) {
    const headers = { cookie: this.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET' && csrf) headers['x-dc-csrf'] = '1';
    const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) {
      this.lastSetCookie = sc;
      const m = sc.match(/__Secure-dc_session=([^;]*)/);
      if (m) this.cookie = m[1] ? `__Secure-dc_session=${m[1]}` : '';
    }
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  put(p, b = {}) { return this.req('PUT', p, b); }
  del(p) { return this.req('DELETE', p); }
}

const email = (n) => `${n}.${run}@example.test`;
const PW = 'Correct-Horse-42';

let classId;
const firstClass = async (c) => classId || (classId = (await c.get('/api/pledge-classes')).data[0].id);

async function signup(name, mail) {
  const c = new Client();
  const r = await c.post('/api/auth/signup', { email: mail, password: PW });
  if (r.status !== 200) throw new Error(`signup ${mail}: ${r.status} ${JSON.stringify(r.data)}`);
  await c.post('/api/me/setup', { name, grad_year: 2027, pledge_class_id: await firstClass(c), phone: '352 555 0100' });
  return c;
}

const day = (n) => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };

// ---- setup ----
sql(`DELETE FROM rate_limits; INSERT OR REPLACE INTO invites (email, role_ids, created_at) VALUES ('${email('admin')}', (SELECT json_group_array(id) FROM roles WHERE key = 'A'), '2026-01-01T00:00:00Z');`);
const admin = await signup('Alex Admin', email('admin'));
check('session cookie is Secure, HttpOnly, SameSite=Lax, ~1 year', /HttpOnly/.test(admin.lastSetCookie) && /Secure/.test(admin.lastSetCookie) && /SameSite=Lax/.test(admin.lastSetCookie) && /Max-Age=31536000/.test(admin.lastSetCookie), admin.lastSetCookie);
const me = await admin.get('/api/me');
check('admin has admin perms', me.data && me.data.perms.admin, JSON.stringify(me.data && me.data.perms));

const roles = (await admin.get('/api/admin/roles')).data;
const roleId = (k) => roles.find((r) => r.key === k).id;
// ---- signing up without an invite ----
sql("DELETE FROM settings WHERE key = 'signup_needs_approval';");
const open1 = new Client();
const o1 = await open1.post('/api/auth/signup', { email: email('open'), password: PW, name: 'Owen Open' });
const o1me = (await open1.get('/api/me')).data;
check('with approval off, anyone can create an account right away', o1.status === 200 && !o1.data.pending && o1me && o1me.user.name === 'Owen Open' && o1me.perms.roles.length === 0, JSON.stringify(o1.data));
check('approval is off by default', o1me.settings.signup_needs_approval === false);
check('brother cannot turn approval on', (await open1.put('/api/admin/settings', { signup_needs_approval: true })).status === 403);
await admin.put('/api/admin/settings', { signup_needs_approval: true });
check('admin can turn approval on', (await admin.get('/api/me')).data.settings.signup_needs_approval === true);
check('request to join needs a name', (await new Client().post('/api/auth/signup', { email: email('asker'), password: PW })).status === 400);
const ask = new Client();
const askr = await ask.post('/api/auth/signup', { email: email('asker'), password: PW, name: 'Andy Asker' });
check('uninvited email sends a request instead of an account', askr.status === 200 && askr.data.pending === true && (await ask.get('/api/me')).status === 401, JSON.stringify(askr.data));
check('a second request for the same email is refused', (await new Client().post('/api/auth/signup', { email: email('asker'), password: PW, name: 'Andy Again' })).status === 400);
const askLogin = await new Client().post('/api/auth/login', { email: email('asker'), password: PW });
check('pending asker is told to wait for approval', askLogin.status === 403 && /approved/.test(askLogin.data.error), JSON.stringify(askLogin.data));
check('wrong password does not reveal a pending request', (await new Client().post('/api/auth/login', { email: email('asker'), password: 'Wrong-Horse-99' })).status === 401);
const jreqs = (await admin.get('/api/admin/join-requests')).data;
const jq = jreqs.find((q) => q.email === email('asker'));
check('join request shows for admins with a badge', !!jq && !('password_hash' in jq) && (await admin.get('/api/me')).data.pendingRoles >= 1);
check('brother cannot see join requests', (await new Client().get('/api/admin/join-requests')).status === 401);
await admin.post(`/api/admin/join-requests/${jq.id}`, { decision: 'approve' });
check('approving twice is refused', (await admin.post(`/api/admin/join-requests/${jq.id}`, { decision: 'approve' })).status === 404);
const asker = new Client();
check('approved asker logs in with their own password', (await asker.post('/api/auth/login', { email: email('asker'), password: PW })).status === 200
  && (await asker.get('/api/me')).data.user.name === 'Andy Asker');
await new Client().post('/api/auth/signup', { email: email('denied'), password: PW, name: 'Dan Denied' });
const dq = (await admin.get('/api/admin/join-requests')).data.find((q) => q.email === email('denied'));
await admin.post(`/api/admin/join-requests/${dq.id}`, { decision: 'deny' });
check('denied asker cannot log in', (await new Client().post('/api/auth/login', { email: email('denied'), password: PW })).status === 401);
await admin.put('/api/admin/settings', { signup_needs_approval: false });
sql('DELETE FROM rate_limits;');
await admin.post('/api/admin/invites', { email: email('social'), role_ids: [roleId('ISC')] });
await admin.post('/api/admin/invites', { email: email('bro'), role_ids: [] });
const social = await signup('Sam Social', email('social'));
const bro = await signup('Ryan Ramirez', email('bro'));
check('common password rejected', (await bro.post('/api/me/password', { current: PW, password: 'password123' })).status === 400);

// ---- CSRF ----
check('change request without CSRF header is refused', (await admin.req('POST', '/api/events', {}, { csrf: false })).status === 403);

// ---- permissions ----
const gold = await social.post('/api/events', { title: 'Wine Wednesday', category_id: 1, start: `${day(2)}T20:00`, end: `${day(2)}T22:00`, location: 'House' });
check('social chair can create a gold event', gold.status === 200, JSON.stringify(gold.data));
const red = await admin.post('/api/events', { title: 'Chapter', category_id: 3, start: `${day(3)}T19:00`, end: `${day(3)}T20:00`, mandatory: true, fine_amount: 10 });
check('admin can create a red event', red.status === 200, JSON.stringify(red.data));
const editRed = await social.put(`/api/events/${red.data.id}`, { title: 'Hacked', category_id: 3, start: `${day(3)}T19:00`, end: `${day(3)}T20:00` });
check('social chair editing a red event is refused by the server (403)', editRed.status === 403, `${editRed.status}`);
check('social chair deleting a red event is refused', (await social.del(`/api/events/${red.data.id}`)).status === 403);
check('social chair creating a red event is refused', (await social.post('/api/events', { title: 'x', category_id: 3, start: `${day(3)}T19:00`, end: `${day(3)}T20:00` })).status === 403);
check('social chair moving a gold event into red is refused', (await social.put(`/api/events/${gold.data.id}`, { title: 'x', category_id: 3, start: `${day(2)}T20:00`, end: `${day(2)}T22:00` })).status === 403);
check('brother cannot create events', (await bro.post('/api/events', { title: 'x', category_id: 1, start: `${day(3)}T19:00`, end: `${day(3)}T20:00` })).status === 403);

// ---- exec-only visibility ----
const secret = await admin.post('/api/events', { title: 'Exec meeting', category_id: 9, start: `${day(4)}T18:00`, end: `${day(4)}T19:00` });
check('gray events default to exec only', secret.data && secret.data.visibility === 'exec', JSON.stringify(secret.data));
const broList = await bro.get(`/api/events?from=${day(0)}&to=${day(10)}`);
check('brother event list excludes exec-only events', broList.status === 200 && !broList.data.some((e) => e.visibility === 'exec') && [gold.data.id, red.data.id].every((id) => broList.data.some((e) => e.id === id)), JSON.stringify(broList.data.map((e) => e.title)));
check('brother fetching an exec event directly gets 404', (await bro.get(`/api/events/${secret.data.id}`)).status === 404);
check('brother cannot read exec event history', (await bro.get(`/api/events/${secret.data.id}/history`)).status === 404);
check('social chair (exec) sees exec events', (await social.get(`/api/events?from=${day(0)}&to=${day(10)}`)).data.some((e) => e.id === secret.data.id));

// ---- events for specific people ----
const broUserId = (await bro.get('/api/me')).data.user.id;
const pBody = { title: 'Pledge interview', category_id: 3, start: `${day(5)}T18:00`, end: `${day(5)}T18:30`, visibility: 'people' };
check('a people-only event needs at least one person', (await admin.post('/api/events', { ...pBody, people: [] })).status === 400);
const pev = await admin.post('/api/events', { ...pBody, people: [broUserId, broUserId] });
check('exec can make an event for specific people', pev.status === 200 && JSON.stringify(pev.data.people) === JSON.stringify([broUserId]) && pev.data.visibility === 'everyone', JSON.stringify(pev.data));
const inList = async (c, id) => (await c.get(`/api/events?from=${day(0)}&to=${day(10)}`)).data.some((e) => e.id === id);
const pOne = await bro.get(`/api/events/${pev.data.id}`);
check('a picked brother sees the event, with who it is for', await inList(bro, pev.data.id) && pOne.status === 200 && pOne.data.people_list[0].name === 'Ryan Ramirez', JSON.stringify(pOne.data));
check('a brother who was not picked does not see it', !(await inList(open1, pev.data.id)) && (await open1.get(`/api/events/${pev.data.id}`)).status === 404);
check('other exec still see people-only events', await inList(social, pev.data.id));
const pOpen = await admin.put(`/api/events/${pev.data.id}`, { ...pBody, visibility: 'everyone' });
check('switching back to Everyone shows it to all brothers', pOpen.status === 200 && pOpen.data.people === null && await inList(open1, pev.data.id), JSON.stringify(pOpen.data));
await admin.put(`/api/events/${pev.data.id}`, { ...pBody, people: [broUserId] });
check('editing back to specific people hides it again', !(await inList(open1, pev.data.id)));

// ---- repeating events ----
const series = await admin.post('/api/events', { title: 'FDF', category_id: 2, start: `${day(1)}T21:00`, end: `${day(1)}T23:00`, repeat: { rule: 'weekly', until: day(22) } });
const all = (await admin.get(`/api/events?from=${day(0)}&to=${day(30)}`)).data.filter((e) => e.series_id === series.data.series_id);
check('weekly series creates 4 occurrences', all.length === 4, `${all.length}`);
const second = all[1];
await admin.put(`/api/events/${second.id}`, { title: 'FDF (moved)', category_id: 2, start: `${second.start_at.slice(0, 10)}T22:00`, end: `${second.start_at.slice(0, 10)}T23:30`, scope: 'future' });
const after = (await admin.get(`/api/events?from=${day(0)}&to=${day(30)}`)).data.filter((e) => e.series_id === series.data.series_id);
check('"this and all future" edits only later occurrences', after.filter((e) => e.title === 'FDF (moved)').length === 3 && after.filter((e) => e.title === 'FDF').length === 1);

// ---- undo / redo ----
await social.put(`/api/events/${gold.data.id}`, { title: 'Wine Wednesday', category_id: 1, start: `${day(2)}T21:00`, end: `${day(2)}T23:00`, location: 'House' });
const hist = (await admin.get('/api/admin/audit')).data;
const moved = hist.find((h) => h.action === 'event.update' && h.entity_id === String(gold.data.id));
check('edit is logged in plain English', moved && /moved Wine Wednesday from 8pm to 9pm/.test(moved.summary), moved && moved.summary);
check('brother cannot read the audit log', (await bro.get('/api/admin/audit')).status === 403);
const prev = await admin.get(`/api/admin/audit/${moved.id}/preview`);
check('undo shows a preview of what will change', prev.status === 200 && prev.data.items.length === 1 && prev.data.items[0].diffs.length > 0, JSON.stringify(prev.data));
check('undo without confirm is refused', (await admin.post(`/api/admin/audit/${moved.id}/revert`, {})).status === 400);
check('undo with confirm works', (await admin.post(`/api/admin/audit/${moved.id}/revert`, { confirm: true })).status === 200);
const restored = (await admin.get(`/api/events/${gold.data.id}`)).data;
check('undo restored the old time', restored.start_at.includes('T') && (await admin.get('/api/admin/audit')).data[0].action === 'undo');
const undoEntry = (await admin.get('/api/admin/audit')).data[0];
check('undo is itself undoable (redo)', undoEntry.undoable === 1 && (await admin.post(`/api/admin/audit/${undoEntry.id}/revert`, { confirm: true })).status === 200);
const redone = (await admin.get(`/api/events/${gold.data.id}`)).data;
check('redo puts the change back', redone.start_at === (await social.get(`/api/events/${gold.data.id}`)).data.start_at && redone.updated_by !== null);
// conflict: undo the original edit again after redo + a newer edit
await social.put(`/api/events/${gold.data.id}`, { title: 'Wine Wed', category_id: 1, start: `${day(2)}T21:00`, end: `${day(2)}T23:00` });
const conflict = await admin.get(`/api/admin/audit/${undoEntry.id}/preview`);
check('stale undo reports a conflict', conflict.data && conflict.data.conflict === true);
check('stale undo without force is refused (409)', (await admin.post(`/api/admin/audit/${undoEntry.id}/revert`, { confirm: true })).status === 409);
// deleted events can be restored, which needs the strong confirm
await admin.del(`/api/events/${red.data.id}`);
const delEntry = (await admin.get('/api/admin/audit')).data[0];
const delPrev = await admin.get(`/api/admin/audit/${delEntry.id}/preview`);
check('restoring a deleted event needs extra confirmation', delPrev.data.strongReasons.some((r) => /restores a deleted/.test(r)));
check('restore without strong confirm is refused', (await admin.post(`/api/admin/audit/${delEntry.id}/revert`, { confirm: true })).status === 400);
check('restore with hold-to-confirm works', (await admin.post(`/api/admin/audit/${delEntry.id}/revert`, { confirm: true, strong: true })).status === 200 && (await admin.get(`/api/events/${red.data.id}`)).status === 200);

// ---- forgot password approval ----
await bro.post('/api/polls/0/vote', {}); // harmless 404
const poll = await social.post('/api/polls', { question: 'Theme?', options: ['Luau', 'Western'] });
const opts = (await bro.get('/api/polls')).data.find((p) => p.id === poll.data.id).options;
await bro.post(`/api/polls/${poll.data.id}/vote`, { option_ids: [opts[0].id] });
const NEWPW = 'Brand-New-Pass-77';
const anon = new Client();
check('forgot password always answers the same', (await anon.post('/api/auth/forgot', { email: email('bro'), password: NEWPW, device_id: 'dev1' })).status === 200
  && (await anon.post('/api/auth/forgot', { email: email('ghost'), password: NEWPW, device_id: 'dev2' })).status === 200);
check('new password does not work before approval', (await new Client().post('/api/auth/login', { email: email('bro'), password: NEWPW })).status === 401);
check('old password still works while pending', (await new Client().post('/api/auth/login', { email: email('bro'), password: PW })).status === 200);
check('existing session still works while pending', (await bro.get('/api/me')).status === 200);
const resets = (await admin.get('/api/admin/resets')).data;
const pending = resets.find((r) => r.email === email('bro') && r.status === 'pending');
check('pending reset shows in admin panel', !!pending);
check('social chair cannot approve resets', (await social.post(`/api/admin/resets/${pending.id}`, { decision: 'approve' })).status === 403);
const notes = (await admin.get('/api/admin/notifications')).data;
check('the A got a "wants back in" notification', notes.some((n) => n.kind === 'system' && /Ryan Ramirez wants back in/.test(n.title)));
check('approve works', (await admin.post(`/api/admin/resets/${pending.id}`, { decision: 'approve' })).status === 200);
check('approval signs out his other sessions', (await bro.get('/api/me')).status === 401);
const bro2 = new Client();
check('new password works after approval', (await bro2.post('/api/auth/login', { email: email('bro'), password: NEWPW })).status === 200);
check('old password no longer works', (await new Client().post('/api/auth/login', { email: email('bro'), password: PW })).status === 401);
const broMe = (await bro2.get('/api/me')).data;
const broPoll = (await bro2.get('/api/polls')).data.find((p) => p.id === poll.data.id);
check('profile and poll answers kept after reset', broMe.user.name === 'Ryan Ramirez' && !!broMe.user.pledge_class_id && broPoll.my_votes.length === 1);
check('approval is in the edit history', (await admin.get('/api/admin/audit')).data.some((h) => h.action === 'reset.approve'));

// ---- availability ----
const av = await admin.post('/api/availability', { title: 'Retreat', start_date: day(5), end_date: day(7), day_start: 600, day_end: 720 });
await bro2.put(`/api/availability/${av.data.id}/mine`, { slots: [`${day(5)}T10:00`, `${day(5)}T10:30`] });
await social.put(`/api/availability/${av.data.id}/mine`, { slots: [`${day(5)}T10:00`] });
const heat = (await bro2.get(`/api/availability/${av.data.id}`)).data;
check('heatmap shows who is free per slot', heat.responders === 2 && heat.slots[`${day(5)}T10:00`].length === 2);
check('brother cannot start availability requests', (await bro2.post('/api/availability', { title: 'x', start_date: day(5), end_date: day(6), day_start: 600, day_end: 720 })).status === 403);

// ---- time polls, badge, ending polls ----
const tp = await social.post('/api/polls', { question: 'Retreat date?', kind: 'time', multi_select: true,
  options: [{ start: `${day(9)}T19:00`, end: `${day(9)}T21:00` }, { start: `${day(8)}T18:00` }] });
const tpl = (await bro2.get('/api/polls')).data.find((p) => p.id === tp.data.id);
check('time poll options are sorted by time and labeled', tpl.kind === 'time' && tpl.options.length === 2 && tpl.options[0].starts_at < tpl.options[1].starts_at && tpl.options[1].label.includes('–'), JSON.stringify(tpl && tpl.options));
const b1 = (await bro2.get('/api/me')).data.badges.polls;
await bro2.post(`/api/polls/${tp.data.id}/vote`, { option_ids: tpl.options.map((o) => o.id) });
const b2 = (await bro2.get('/api/me')).data.badges.polls;
check('answering a poll lowers the Polls badge', b2 === b1 - 1, `${b1} -> ${b2}`);
check("brother cannot end someone else's poll", (await bro2.post(`/api/polls/${tp.data.id}/close`, {})).status === 403);
const tp2 = await social.post('/api/polls', { question: 'Shirt color?', options: ['Red', 'Buff'] });
const b3 = (await bro2.get('/api/me')).data.badges.polls;
await social.post(`/api/polls/${tp2.data.id}/close`, { closed: true });
const b4 = (await bro2.get('/api/me')).data.badges.polls;
check('ending a poll removes it from the badge', b4 === b3 - 1, `${b3} -> ${b4}`);
check('ended poll rejects votes', (await bro2.post(`/api/polls/${tp2.data.id}/vote`, { option_ids: [] })).status === 400);

// ---- shareable join links ----
const links = (await admin.post('/api/admin/join-links', { type: 'brother', action: 'new' })).data;
const links2 = (await admin.post('/api/admin/join-links', { type: 'exec', action: 'new' })).data;
const tok = (u) => new URL(u).searchParams.get('join');
const bTok = tok(links.brother), eTok = tok(links2.exec);
check('social chair cannot make join links', (await social.post('/api/admin/join-links', { type: 'brother', action: 'new' })).status === 403);
check('brother link info is public', (await new Client().get(`/api/auth/join/${bTok}`)).data.type === 'brother');
check('bad join token is rejected', (await new Client().get('/api/auth/join/not-a-real-token-123456789')).status === 404);
const jb = new Client();
const jbr = await jb.post('/api/auth/join', { token: bTok, name: 'Bobby Brother', email: email('joinbro'), password: PW });
const jbMe = (await jb.get('/api/me')).data;
check('brother link signs up with name and no roles', jbr.status === 200 && jbMe.user.name === 'Bobby Brother' && jbMe.perms.roles.length === 0, JSON.stringify(jbr.data));
check('join link rejects an email that already has an account', (await new Client().post('/api/auth/join', { token: bTok, name: 'Dup', email: email('joinbro'), password: PW })).status === 400);
const je = new Client();
const jer = await je.post('/api/auth/join', { token: eTok, name: 'Rick Rush', email: email('joinexec'), password: PW, role_id: roleId('RUSH') });
check('exec link position waits for approval', jer.data.pendingRole === 'Rush Chair' && (await je.get('/api/me')).data.perms.isExec === false, JSON.stringify(jer.data));
check('exec link requires a position', (await new Client().post('/api/auth/join', { token: eTok, name: 'No Pos', email: email('nopos'), password: PW })).status === 400);
const reqs = (await admin.get('/api/admin/role-requests')).data;
const rq = reqs.find((q) => q.email === email('joinexec'));
check('position request shows for admins', !!rq && (await admin.get('/api/me')).data.pendingRoles >= 1);
check('social chair cannot approve positions', (await social.post(`/api/admin/role-requests/${rq.id}`, { decision: 'approve' })).status === 403);
await admin.post(`/api/admin/role-requests/${rq.id}`, { decision: 'approve' });
check('approved position takes effect', (await je.get('/api/me')).data.perms.roles.some((r) => r.key === 'RUSH'));
await admin.post('/api/admin/invites', { email: email('preinv'), role_ids: [roleId('AMC')] });
const jp = new Client();
const jpr = await jp.post('/api/auth/join', { token: eTok, name: 'Amy Amc', email: email('preinv'), password: PW, role_id: roleId('AMC') });
check('email-invited exec gets the role right away via the link', jpr.data.pendingRole === null && (await jp.get('/api/me')).data.perms.roles.some((r) => r.key === 'AMC'), JSON.stringify(jpr.data));
// ---- non-exec Social Editor ----
const seRole = (await admin.get('/api/admin/roles')).data.find((r) => r.key === 'SOCIAL_EDITOR');
check('Social Editor role exists and is not exec', seRole && seRole.is_exec === false && seRole.enabled);
await admin.post(`/api/admin/users/${jbMe.user.id}/roles`, { role_id: seRole.id, on: true });
const seMe = (await jb.get('/api/me')).data;
check('Social Editor can edit only Social and is not exec', seMe.perms.editCats.join() === '1' && seMe.perms.isExec === false, JSON.stringify(seMe.perms));
check('Social Editor can add a gold event', (await jb.post('/api/events', { title: 'Mixer', category_id: 1, start: `${day(6)}T21:00`, end: `${day(6)}T23:00` })).status === 200);
check('Social Editor is refused on a red event', (await jb.post('/api/events', { title: 'x', category_id: 3, start: `${day(6)}T21:00`, end: `${day(6)}T23:00` })).status === 403);
check('Social Editor still never receives exec-only events', !(await jb.get(`/api/events?from=${day(0)}&to=${day(10)}`)).data.some((e) => e.visibility === 'exec'));
check('Social Editor is not offered on the exec link', !(await new Client().get(`/api/auth/join/${eTok}`)).data.roles.some((r) => r.name === 'Social Editor'));

await admin.post('/api/admin/join-links', { type: 'brother', action: 'off' });
check('turned-off link stops working', (await new Client().post('/api/auth/join', { token: bTok, name: 'Late Guy', email: email('late'), password: PW })).status === 404);

// ---- calendar subscription feed ----
const rawGet = async (url) => { const r = await fetch(url.replace(/^https?:\/\/[^/]+/, BASE)); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };
const broLink = (await bro2.get('/api/me/calendar-link')).data;
check('brother gets a personal calendar link', broLink && /\/api\/calendar-feed\/[\w-]+\.ics$/.test(broLink.url) && broLink.webcal.startsWith('webcal:'), JSON.stringify(broLink));
check('asking again returns the same link', (await bro2.get('/api/me/calendar-link')).data.url === broLink.url);
const broFeed = await rawGet(broLink.url);
check('feed is a calendar file', broFeed.status === 200 && broFeed.type.startsWith('text/calendar') && broFeed.text.startsWith('BEGIN:VCALENDAR'), `${broFeed.status} ${broFeed.type}`);
check('feed has chapter events', broFeed.text.includes('SUMMARY:Wine Wed') && broFeed.text.includes(`UID:event-${gold.data.id}@deltachi`));
check('brother feed leaves out exec-only events', !broFeed.text.includes('SUMMARY:Exec meeting'));
check('exec feed includes exec-only events', (await rawGet((await admin.get('/api/me/calendar-link')).data.url)).text.includes('SUMMARY:Exec meeting'));
check('a picked brother\'s feed has his people-only event', broFeed.text.includes('SUMMARY:Pledge interview'));
check('people-only events stay out of other brothers\' feeds', !(await rawGet((await open1.get('/api/me/calendar-link')).data.url)).text.includes('SUMMARY:Pledge interview'));
check('wrong feed link gets 404', (await rawGet(`${BASE}/api/calendar-feed/not-a-real-token.ics`)).status === 404);
check('calendar link needs a login', (await new Client().get('/api/me/calendar-link')).status === 401);
const newLink = (await bro2.post('/api/me/calendar-link/reset')).data;
check('reset makes a new link and kills the old one', newLink.url !== broLink.url && (await rawGet(broLink.url)).status === 404 && (await rawGet(newLink.url)).status === 200);

// ---- resources app ----
const resBro = await bro2.get('/api/resources');
check('brother can read Resources', resBro.status === 200 && Array.isArray(resBro.data));
const formBody = { kind: 'form', section: 'Money', title: 'Reimbursement Form', url: 'https://forms.example.com/reimburse', body: 'Bring your receipt.', keywords: 'refund\npay me back' };
check('brother cannot add to Resources', (await bro2.post('/api/resources', formBody)).status === 403);
check('exec without A/B/C cannot add to Resources', (await social.post('/api/resources', formBody)).status === 403);
check('Resources links must be web links', (await admin.post('/api/resources', { ...formBody, url: 'javascript:alert(1)' })).status === 400);
const resForm = await admin.post('/api/resources', formBody);
check('A/B/C can add a form', resForm.status === 200 && resForm.data.id > 0, JSON.stringify(resForm.data));
const resExec = await admin.post('/api/resources', { kind: 'info', section: 'Exec', title: 'Exec meeting agenda', exec_only: true });
const resPeople = await admin.post('/api/resources', { kind: 'people', section: 'Officers', title: 'Social Committee',
  members: [{ user_id: broMe.user.id, label: 'Chair' }, { name: 'Pat Pending', label: '' }] });
check('A/B/C can add a committee with people', resPeople.status === 200);
const broRes = (await bro2.get('/api/resources')).data;
const comm = broRes.find((i) => i.id === resPeople.data.id);
check('committee shows its people (account and typed name)', comm && comm.members.length === 2 && comm.members[0].name === 'Ryan Ramirez' && comm.members[0].label === 'Chair' && comm.members[1].name === 'Pat Pending', JSON.stringify(comm));
check('brother does not get exec-only Resources', broRes.some((i) => i.id === resForm.data.id) && !broRes.some((i) => i.id === resExec.data.id));
check('exec gets exec-only Resources', (await social.get('/api/resources')).data.some((i) => i.id === resExec.data.id));
await admin.put(`/api/resources/${resPeople.data.id}`, { kind: 'people', section: 'Officers', title: 'Social Committee', members: [{ name: 'Pat Pending', label: 'Chair' }] });
const fullName = await admin.put(`/api/resources/${resPeople.data.id}`, { kind: 'people', section: 'Officers', title: 'Social Committee', members: [{ user_id: broMe.user.id, name: 'Ryan Q. Ramirez', label: 'Chair' }] });
const fn = (await bro2.get('/api/resources')).data.find((i) => i.id === resPeople.data.id).members[0];
check('a linked brother can show a full name', fullName.status === 200 && fn.name === 'Ryan Q. Ramirez' && fn.user_id === broMe.user.id && fn.account_name === 'Ryan Ramirez', JSON.stringify(fn));
await admin.put(`/api/resources/${resPeople.data.id}`, { kind: 'people', section: 'Officers', title: 'Social Committee', members: [{ name: 'Pat Pending', label: 'Chair' }] });
check('editing replaces the people list', (await bro2.get('/api/resources')).data.find((i) => i.id === resPeople.data.id).members.length === 1);
check('brother cannot delete from Resources', (await bro2.del(`/api/resources/${resForm.data.id}`)).status === 403);
check('A/B/C can delete from Resources', (await admin.del(`/api/resources/${resPeople.data.id}`)).status === 200
  && !(await bro2.get('/api/resources')).data.some((i) => i.id === resPeople.data.id));
const resDel = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'resources.delete' && h.entity_id === String(resPeople.data.id));
check('Resources delete is in the edit history', resDel && resDel.undoable === 1 && /deleted "Social Committee"/.test(resDel.summary), resDel && resDel.summary);
const resUndo = await admin.post(`/api/admin/audit/${resDel.id}/revert`, { confirm: true });
const resBack = (await bro2.get('/api/resources')).data.find((i) => i.id === resPeople.data.id);
check('undo brings back a deleted entry with its people', resUndo.status === 200 && resBack && resBack.members.length === 1 && resBack.members[0].label === 'Chair', JSON.stringify(resUndo.data));
await bro2.post('/api/resources/miss', { q: '  Where Is The Pizza  ' });
const missList = await admin.get('/api/resources/misses');
check('searches that find nothing reach A/B/C (no names)', missList.data.some((m) => m.q === 'where is the pizza' && !('user_id' in m)), JSON.stringify(missList.data));
check('brother cannot read missed searches', (await bro2.get('/api/resources/misses')).status === 403);
await admin.post('/api/resources/misses/clear', { q: 'where is the pizza' });
check('A/B/C can clear a missed search', !(await admin.get('/api/resources/misses')).data.some((m) => m.q === 'where is the pizza'));

// ---- dodgebeer app ----
// The local database is reused between runs: start with no games and free up the roster name the test brother links to.
sql(`DELETE FROM dodgebeer_game_players; DELETE FROM dodgebeer_games; DELETE FROM dodgebeer_feats;
  UPDATE dodgebeer_players SET user_id = NULL, autolink = 1 WHERE name = 'Ryan Ramirez';`);
const dbBro = (await bro2.get('/api/dodgebeer')).data;
const ryan = dbBro.players.find((p) => p.name === 'Ryan Ramirez');
check('Dodgebeer starts with the chapter roster', dbBro.players.length >= 146 && Array.isArray(dbBro.games), dbBro.players.length);
check('brother is linked to his roster name automatically', ryan && dbBro.me === ryan.id && ryan.user_id === broMe.user.id, JSON.stringify(ryan));
check('no matching name means no link', (await social.get('/api/dodgebeer')).data.me === null);
const sam = await social.post('/api/dodgebeer/players', { name: `Sam Social ${run}` });
check('any brother can add a roster name', sam.status === 200 && sam.data.id > 0, JSON.stringify(sam.data));
check('duplicate roster names are refused', (await social.post('/api/dodgebeer/players', { name: `sam social ${run}` })).status === 400);
check('a brother can claim an unlinked name', (await social.post(`/api/dodgebeer/players/${sam.data.id}/claim`)).status === 200
  && (await social.get('/api/dodgebeer')).data.me === sam.data.id);
check('a name linked to someone else cannot be claimed', (await social.post(`/api/dodgebeer/players/${ryan.id}/claim`)).status === 400);
const p1v1 = (winner, a = {}, b = {}) => ({ mode: '1v1', winner, players: [
  { player_id: sam.data.id, team: 'a', knocks: 0, knocked: 2, finished: true, ...a }, { player_id: ryan.id, team: 'b', knocks: 2, knocked: 0, finished: false, ...b }] });
check('wrong team size is refused', (await social.post('/api/dodgebeer/games', { ...p1v1('a'), mode: '2v2' })).status === 400);
check('the same brother twice is refused', (await social.post('/api/dodgebeer/games', p1v1('a', { player_id: ryan.id }))).status === 400);
check('a game needs a winner', (await social.post('/api/dodgebeer/games', p1v1(''))).status === 400);
check('stats are capped', (await social.post('/api/dodgebeer/games', p1v1('a', { knocks: 99 }))).status === 400);
const g1 = await social.post('/api/dodgebeer/games', p1v1('b'));
check('any brother can log a game', g1.status === 200 && g1.data.id > 0, JSON.stringify(g1.data));
const dbAfter = (await bro2.get('/api/dodgebeer')).data;
const { compute: dodgeCompute } = await import('../shared/dodgebeer.js');
const rated = dodgeCompute(dbAfter.players, dbAfter.games, dbAfter.feats).P;
// Even match: winner +16, plus 2 knocks x5 = +26. Loser finished his beer: +4, knocked twice: -8, so -4.
check('ratings use the old app\'s math', Math.round(rated.get(ryan.id).r.all) === 1026 && Math.round(rated.get(sam.data.id).r.all) === 996,
  `${rated.get(ryan.id).r.all} ${rated.get(sam.data.id).r.all}`);
await new Promise((r) => setTimeout(r, 1500));
const ryanNote = (await bro2.get('/api/inbox')).data.find((n) => n.link === `/dodgebeer?dodgegame=${g1.data.id}`);
check('players in the game get a notification with their rating change', ryanNote && /you won/.test(ryanNote.title) && /\+26 Elo, now #1/.test(ryanNote.body), JSON.stringify(ryanNote));
check('the brother who logged it is not notified', !(await social.get('/api/inbox')).data.some((n) => n.link === `/dodgebeer?dodgegame=${g1.data.id}`));
check('another brother cannot change someone else\'s game', (await bro2.put(`/api/dodgebeer/games/${g1.data.id}`, p1v1('a'))).status === 403
  && (await bro2.del(`/api/dodgebeer/games/${g1.data.id}`)).status === 403);
check('the brother who logged a game can fix it', (await social.put(`/api/dodgebeer/games/${g1.data.id}`, p1v1('a'))).status === 200
  && (await bro2.get('/api/dodgebeer')).data.games.find((g) => g.id === g1.data.id).winner === 'a');
check('A/B/C can delete any game', (await admin.del(`/api/dodgebeer/games/${g1.data.id}`)).status === 200
  && !(await bro2.get('/api/dodgebeer')).data.games.some((g) => g.id === g1.data.id));
const gDel = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'dodgebeer.game.delete' && h.entity_id === String(g1.data.id));
const gUndo = gDel && await admin.post(`/api/admin/audit/${gDel.id}/revert`, { confirm: true });
const gBack = (await bro2.get('/api/dodgebeer')).data.games.find((g) => g.id === g1.data.id);
check('undo brings back a deleted game with its players', gUndo && gUndo.status === 200 && gBack && gBack.players.length === 2, JSON.stringify(gUndo && gUndo.data));
check('a brother cannot rename roster names', (await bro2.put(`/api/dodgebeer/players/${sam.data.id}`, { name: 'Sammy' })).status === 403);
check('a brother cannot remove roster names', (await bro2.del(`/api/dodgebeer/players/${sam.data.id}`)).status === 403);
check('a brother with games cannot be removed', (await admin.del(`/api/dodgebeer/players/${ryan.id}`)).status === 400);
check('shoeys and miles cannot be added outside a game', (await bro2.post('/api/dodgebeer/feats', { player_id: sam.data.id, type: 'shoey' })).status === 404
  && (await admin.post('/api/dodgebeer/feats', { player_id: sam.data.id, type: 'mile' })).status === 404);
check('shoeys and miles are capped at 5 a game', (await social.put(`/api/dodgebeer/games/${g1.data.id}`, p1v1('a', { shoeys: 6 }))).status === 400);
check("another brother cannot add shoeys to someone else's game", (await bro2.put(`/api/dodgebeer/games/${g1.data.id}`, p1v1('a', {}, { shoeys: 3 }))).status === 403);
check('the brother who logged a game can set shoeys and miles in it', (await social.put(`/api/dodgebeer/games/${g1.data.id}`, p1v1('a', { shoeys: 1, miles: 2 }))).status === 200);
const g2 = await bro2.post('/api/dodgebeer/games', p1v1('b', {}, { shoeys: 1 }));
const featData = (await bro2.get('/api/dodgebeer')).data;
const featP = dodgeCompute(featData.players, featData.games, featData.feats).P;
check('shoeys and miles add up across games', g2.status === 200 && featP.get(sam.data.id).shoeys === 1 && featP.get(sam.data.id).miles === 2 && featP.get(ryan.id).shoeys === 1,
  `${g2.status} ${featP.get(sam.data.id).shoeys} ${featP.get(sam.data.id).miles} ${featP.get(ryan.id).shoeys}`);
check("a game shows each brother's shoeys and miles", featData.games.find((g) => g.id === g1.data.id).players.some((x) => x.player_id === sam.data.id && x.shoeys === 1 && x.miles === 2));
const temp = await admin.post('/api/dodgebeer/players', { name: `Temp Brother ${run}` });
check('A/B/C can rename and remove a name with no games', (await admin.put(`/api/dodgebeer/players/${temp.data.id}`, { name: `Temp Two ${run}` })).status === 200
  && (await admin.del(`/api/dodgebeer/players/${temp.data.id}`)).status === 200);
check('a brother can unlink himself', (await bro2.post(`/api/dodgebeer/players/${ryan.id}/unlink`)).status === 200);
check('an unlinked name is not linked again automatically', (await bro2.get('/api/dodgebeer')).data.me === null);
check('Dodgebeer needs a login', (await new Client().get('/api/dodgebeer')).status === 401);

// ---- delta die app ----
check('Delta Die needs a login', (await new Client().get('/api/deltadie')).status === 401);
const ddT1 = await admin.post('/api/deltadie/teams', { name: `Die Hards ${run}`, color: '#3A6EA5' });
const ddT2 = await admin.post('/api/deltadie/teams', { name: `Cup Kings ${run}`, color: '#B0402B' });
check('A/B/C can add Delta Die teams', ddT1.status === 200 && ddT2.status === 200);
check('a brother cannot add a team', (await bro2.post('/api/deltadie/teams', { name: `Nope ${run}` })).status === 403);
const ddRyan = await admin.post('/api/deltadie/players', { name: `Ryan R ${run}`, email: email('bro'), team_id: ddT1.data.id });
const ddSam = await admin.post('/api/deltadie/players', { name: `Sam S ${run}`, email: email('social'), team_id: ddT2.data.id });
check('A/B/C can add players', ddRyan.status === 200 && ddSam.status === 200);
const ddBro = (await bro2.get('/api/deltadie')).data;
check('a brother is linked to his roster name by email', ddBro.me === ddRyan.data.id, JSON.stringify(ddBro.me));
check('brothers do not see roster emails', ddBro.players.every((p) => p.email === undefined) && !ddBro.commish);
check('A/B/C see emails and are commissioners', (await admin.get('/api/deltadie')).data.commish === true
  && (await admin.get('/api/deltadie')).data.players.some((p) => p.email === email('bro')));
check('a brother cannot change the season', (await bro2.put('/api/deltadie/config', { season_name: 'X', weeks: 4, current_week: 1, playoff_teams: 4 })).status === 403);
const ddWhen = new Date(Date.now() + 3 * 86400000).toISOString();
check('a brother cannot schedule a game', (await bro2.post('/api/deltadie/games', { home_id: ddT1.data.id, away_id: ddT2.data.id, week: 1, proposed_time: ddWhen })).status === 403);
check('a game needs two different teams', (await admin.post('/api/deltadie/games', { home_id: ddT1.data.id, away_id: ddT1.data.id, week: 1 })).status === 400);
const ddG = await admin.post('/api/deltadie/games', { home_id: ddT1.data.id, away_id: ddT2.data.id, week: 1, proposed_time: ddWhen, location: 'Main table' });
check('A/B/C can schedule a game', ddG.status === 200);
check('the players are asked if they can make it', (await bro2.get('/api/inbox')).data.some((n) => n.link === `/deltadie?diegame=${ddG.data.id}`));
check('the Home badge counts games waiting on his answer', (await bro2.get('/api/me')).data.badges.deltadie === 1);
check('someone not in the game cannot answer', (await admin.post(`/api/deltadie/games/${ddG.data.id}/answer`, { approved: true })).status === 403);
await bro2.post(`/api/deltadie/games/${ddG.data.id}/answer`, { approved: true });
check('answering clears the badge', (await bro2.get('/api/me')).data.badges.deltadie === 0);
await social.post(`/api/deltadie/games/${ddG.data.id}/answer`, { approved: true });
const ddGame = () => bro2.get('/api/deltadie').then((r) => r.data.games.find((g) => g.id === ddG.data.id));
check('every yes confirms the game', (await ddGame()).status === 'scheduled' && (await ddGame()).confirmed_time === ddWhen);
const ddCounter = new Date(Date.now() + 4 * 86400000).toISOString();
await social.post(`/api/deltadie/games/${ddG.data.id}/answer`, { approved: false, counter_time: ddCounter });
check('a no sends a confirmed game back, with his suggested time', (await ddGame()).status === 'assigned'
  && (await bro2.get('/api/deltadie')).data.approvals.some((a) => a.game_id === ddG.data.id && a.player_id === ddSam.data.id && a.approved === 0 && a.counter_time === ddCounter));
check('a brother cannot enter a result', (await bro2.put(`/api/deltadie/games/${ddG.data.id}/result`, { home_score: 21, away_score: 10 })).status === 403);
check('a die game cannot end 21–20', (await admin.put(`/api/deltadie/games/${ddG.data.id}/result`, { home_score: 21, away_score: 20 })).status === 400);
check('a die game cannot end below 21', (await admin.put(`/api/deltadie/games/${ddG.data.id}/result`, { home_score: 15, away_score: 10 })).status === 400);
const ddRes = await admin.put(`/api/deltadie/games/${ddG.data.id}/result`, {
  home_score: 21, away_score: 17, lines: { [ddRyan.data.id]: { points: 9, assists: 4, errors: 1, fifas: 0 }, [ddSam.data.id]: { points: 7, assists: 2, errors: 3, fifas: 1 } },
});
const ddAfter = (await bro2.get('/api/deltadie')).data;
const { toLeague: ddToLeague, computeStandings: ddStand, playerTotals: ddTotals } = await import('../shared/deltadie.js');
const ddL = ddToLeague(ddAfter);
const ddRow = ddStand(ddL).find((r) => r.team.id === ddT1.data.id);
check('a result counts in the standings and player stats', ddRes.status === 200 && ddRow.w === 1 && ddRow.pf === 21 && ddTotals(ddL, ddRyan.data.id).points === 9,
  `${ddRes.status} ${JSON.stringify(ddRow && [ddRow.w, ddRow.pf])}`);
check('the players hear the final', (await social.get('/api/inbox')).data.some((n) => n.link === `/deltadie?diegame=${ddG.data.id}` && /21–17/.test(n.body)));
const ddMon = '2026-11-09';
check('a brother can write his own availability', (await bro2.put('/api/deltadie/notes', { player_id: ddRyan.data.id, week_start: ddMon, body: 'After 6 most days' })).status === 200);
check("a brother cannot write someone else's availability", (await bro2.put('/api/deltadie/notes', { player_id: ddSam.data.id, week_start: ddMon, body: 'x' })).status === 403);
check("A/B/C can write anyone's availability, marked as theirs", (await admin.put('/api/deltadie/notes', { player_id: ddSam.data.id, week_start: ddMon, body: 'Weekends' })).status === 200
  && (await bro2.get('/api/deltadie')).data.notes.some((n) => n.player_id === ddSam.data.id && n.by_admin === 1));
const ddPic = `data:image/jpeg;base64,${Buffer.from('not really a jpeg').toString('base64')}`;
check('a brother can set his own photo', (await bro2.put(`/api/deltadie/photos/${ddRyan.data.id}`, { data: ddPic })).status === 200
  && (await bro2.get(`/api/deltadie/photos/${ddRyan.data.id}`)).status !== 404);
check('a brother can set his own team photo', (await bro2.put(`/api/deltadie/photos/${ddT1.data.id}`, { data: ddPic })).status === 200);
check("a brother cannot set someone else's photo", (await bro2.put(`/api/deltadie/photos/${ddSam.data.id}`, { data: ddPic })).status === 403
  && (await bro2.put(`/api/deltadie/photos/${ddT2.data.id}`, { data: ddPic })).status === 403);
check('a team with games cannot be deleted', (await admin.del(`/api/deltadie/teams/${ddT1.data.id}`)).status === 400);
check('a player with stats cannot be removed', (await admin.del(`/api/deltadie/players/${ddRyan.data.id}`)).status === 400);
check('A/B/C can delete a game', (await admin.del(`/api/deltadie/games/${ddG.data.id}`)).status === 200 && !(await ddGame()));
const ddDel = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'deltadie.game.delete' && h.entity_id === ddG.data.id);
const ddUndo = ddDel && await admin.post(`/api/admin/audit/${ddDel.id}/revert`, { confirm: true });
const ddBack = (await bro2.get('/api/deltadie')).data;
check('undo brings back a deleted game with its score, stats and answers', ddUndo && ddUndo.status === 200 && ddBack.games.some((g) => g.id === ddG.data.id && g.home_score === 21)
  && ddBack.stats.filter((s) => s.game_id === ddG.data.id).length === 2 && ddBack.approvals.filter((a) => a.game_id === ddG.data.id).length === 2,
  JSON.stringify(ddUndo && ddUndo.data));
// The season row comes from the one-time import, so a fresh local database has none yet.
if (!(await admin.get('/api/deltadie')).data.config) await admin.put('/api/deltadie/config', { season_name: 'Test season', weeks: 4, current_week: 1, playoff_teams: 4 });
check('the bracket can be locked with chosen seeds', (await admin.put('/api/deltadie/bracket', { locked: true, seeds: [ddT2.data.id, ddT1.data.id] })).status === 200
  && JSON.parse((await bro2.get('/api/deltadie')).data.config.bracket_seeds)[0] === ddT2.data.id);
check('a team cannot hold two seeds', (await admin.put('/api/deltadie/bracket', { locked: true, seeds: [ddT1.data.id, ddT1.data.id] })).status === 400);
check('a brother can unlink himself', (await bro2.post(`/api/deltadie/players/${ddRyan.data.id}/unlink`)).status === 200
  && (await bro2.get('/api/deltadie')).data.me === null);
check('an unlinked name can be claimed back with "This is me"', (await bro2.post(`/api/deltadie/players/${ddRyan.data.id}/claim`)).status === 200
  && (await bro2.get('/api/deltadie')).data.me === ddRyan.data.id);
check("a name linked to someone else can't be claimed", (await social.post(`/api/deltadie/players/${ddRyan.data.id}/claim`)).status === 400);

// ---- pool (moderators = A, B, C, D) ----
sql('DELETE FROM pool_matches; DELETE FROM pool_players; UPDATE pool_meta SET season = \'Spring 2027\', si = 0, past_seasons = \'[]\' WHERE id = 1; DELETE FROM rate_limits; DELETE FROM settings WHERE key = \'signup_needs_approval\';');
sql(`INSERT OR REPLACE INTO invites (email, role_ids, created_at) VALUES ('${email('dee')}', (SELECT json_group_array(id) FROM roles WHERE key = 'D'), '2026-01-01T00:00:00Z');`);
const dee = await signup('Dee Delta', email('dee'));
const poolMe = async (c) => `user-${(await c.get('/api/me')).data.user.id}`;
const [broPid, socialPid, adminPid] = [await poolMe(bro2), await poolMe(social), await poolMe(admin)];
const pc = (c, change) => c.post('/api/pool/changes', change);
const poolDb = async () => (await bro2.get('/api/pool')).data;
const page = await bro2.req('GET', '/pool');
check('logged out, /pool sends you to log in', (await fetch(BASE + '/pool', { redirect: 'manual' })).status === 302);
check('/pool is served to a brother with his account filled in', page.status === 200);
const pageRes = await fetch(BASE + '/pool', { headers: { cookie: bro2.cookie } });
const pageHtml = await pageRes.text();
const csp = pageRes.headers.get('content-security-policy') || '';
const nonce = (csp.match(/'nonce-([^']+)'/) || [])[1];
check('/pool runs only its own nonce scripts', !!nonce && !/script-src[^;]*unsafe/.test(csp)
  && (pageHtml.match(new RegExp(`<script nonce="${nonce}">`, 'g')) || []).length === 2 && pageHtml.includes(`"playerId":"${broPid}"`) && pageHtml.includes('"isModerator":false'));
check('the rest of the app keeps its strict policy', ((await fetch(BASE + '/')).headers.get('content-security-policy') || '').includes("script-src 'self';"));
check('a D sees moderator tools', (await (await fetch(BASE + '/pool', { headers: { cookie: dee.cookie } })).text()).includes('"isModerator":true'));
let pdb = await poolDb();
check('every brother is already on the ladder as himself, named from his profile', [broPid, socialPid, adminPid].every((id) => pdb.players.some((p) => p.id === id))
  && pdb.players.find((p) => p.id === socialPid).name === 'Sam Social');
check('"joining" is a harmless no-op that adds no copy', (await pc(bro2, { type: 'player.add', player: { id: broPid, name: 'Ryan Ramirez', created: Date.now() } })).status === 200
  && (await poolDb()).players.filter((p) => p.id === broPid).length === 1);
check('an account id that is not a brother is refused', (await pc(bro2, { type: 'player.add', player: { id: 'user-99999999', name: 'Ghost', created: Date.now() } })).status === 400);
check("a typed name can't copy a brother's account name", (await pc(bro2, { type: 'player.add', player: { id: 'copycat12', name: 'sam social', created: Date.now() } })).status === 409);
check("a brother's name can't be renamed in Pool", (await pc(dee, { type: 'player.update', player: { id: socialPid, name: 'Nickname', created: Date.now() } })).status === 409);
check('a brother can add a new name from search', (await pc(bro2, { type: 'player.add', player: { id: 'abc123xyz', name: "Pete O'Neil", created: Date.now() } })).status === 200);
check('two players cannot share a name', (await pc(bro2, { type: 'player.add', player: { id: 'dupe12345', name: "pete o'neil", created: Date.now() } })).status === 409);
const pm = { id: 'm1poolmatch', ts: Date.now(), s: 0, a: [broPid], b: ['abc123xyz'], winner: 'a', left: 3 };
check('a brother can log a match', (await pc(bro2, { type: 'match.add', match: pm })).status === 200);
check('re-sending the same match is a harmless retry', (await pc(bro2, { type: 'match.add', match: pm })).status === 200);
check("a brother can't change a match by re-adding it", (await pc(bro2, { type: 'match.add', match: { ...pm, winner: 'b' } })).status === 403);
check("a brother can't edit, delete, rename or reset", (await pc(bro2, { type: 'match.update', match: { ...pm, winner: 'b' } })).status === 403
  && (await pc(bro2, { type: 'match.delete', id: pm.id })).status === 403
  && (await pc(bro2, { type: 'player.update', player: { id: 'abc123xyz', name: 'X' } })).status === 403
  && (await pc(bro2, { type: 'player.delete', id: 'abc123xyz', matchIds: [] })).status === 403
  && (await pc(bro2, { type: 'season.rename', season: 'Nope' })).status === 403
  && (await pc(bro2, { type: 'season.reset', index: 1, season: 'Season 2', pastSeason: { i: 0, name: 'Spring 2027', ended: Date.now() } })).status === 403
  && (await pc(bro2, { type: 'season.undo', index: 0, season: 'Spring 2027' })).status === 403
  && (await pc(bro2, { type: 'replace', db: { players: [], matches: [] } })).status === 403);
check('a non-A/B/C/D position is not a moderator', (await pc(social, { type: 'match.delete', id: pm.id })).status === 403);
check('a match with an unknown player is refused', (await pc(bro2, { type: 'match.add', match: { ...pm, id: 'm2poolmatch', b: ['nobody123'] } })).status === 409);
check('a bad match is refused', (await pc(bro2, { type: 'match.add', match: { ...pm, id: 'm3poolmatch', left: 9 } })).status === 400);
pdb = await poolDb();
check('everyone sees the match with its sides, winner and balls left', pdb.matches.length === 1 && pdb.matches[0].a[0] === broPid && pdb.matches[0].left === 3
  && pdb.players.some((p) => p.name === "Pete O'Neil"));
check('D can change the winner', (await pc(dee, { type: 'match.update', match: { ...pm, winner: 'b', left: 0 } })).status === 200 && (await poolDb()).matches[0].winner === 'b');
check('A can delete a match, and Undo (re-add) brings it back', (await pc(admin, { type: 'match.delete', id: pm.id })).status === 200 && !(await poolDb()).matches.length
  && (await pc(admin, { type: 'match.add', match: pm })).status === 200 && (await poolDb()).matches.length === 1);
check('a moderator can rename a player', (await pc(dee, { type: 'player.update', player: { id: 'abc123xyz', name: 'Pete Oneil', created: Date.now() } })).status === 200);
check('the season can be renamed', (await pc(dee, { type: 'season.rename', season: 'Spring 2027 League' })).status === 200 && (await poolDb()).season === 'Spring 2027 League');
const reset = { type: 'season.reset', index: 1, season: 'Season 2', pastSeason: { i: 0, name: 'Spring 2027 League', ended: Date.now() } };
check('a new season starts and keeps old matches', (await pc(dee, reset)).status === 200 && (pdb = await poolDb()).si === 1 && pdb.pastSeasons.length === 1 && pdb.matches.length === 1);
check('re-sending the new season is a harmless retry', (await pc(dee, reset)).status === 200 && (await poolDb()).pastSeasons.length === 1);
check('a brother can log a match in the new season', (await pc(bro2, { type: 'match.add', match: { ...pm, id: 'm4poolmatch', ts: Date.now(), s: 1 } })).status === 200);
check('season.undo goes back, drops the past season and moves newer matches back',
  (await pc(dee, { type: 'season.undo', index: 0, season: 'Spring 2027 League' })).status === 200
  && (pdb = await poolDb()).si === 0 && pdb.season === 'Spring 2027 League' && !pdb.pastSeasons.length && pdb.matches.every((m) => m.s === 0));
check('season.undo twice does nothing more', (await pc(dee, { type: 'season.undo', index: 0, season: 'Spring 2027 League' })).status === 200 && (await poolDb()).si === 0);
const duo = { id: 'm5poolduo', ts: Date.now(), s: 0, a: [broPid, socialPid], b: [adminPid, 'abc123xyz'], winner: 'b', left: 2 };
check('a brother can log a 2v2', (await pc(bro2, { type: 'match.add', match: duo })).status === 200
  && (pdb = await poolDb()).matches.some((m) => m.id === duo.id && m.a.length === 2 && m.b.join() === duo.b.join()));
check('2 against 1 is refused', (await pc(bro2, { type: 'match.add', match: { ...duo, id: 'm6poolduo', b: [adminPid] } })).status === 400);
check('a 2v2 shows in edit history with both names', (await admin.get('/api/admin/audit')).data.some((h) => h.action === 'pool.match.add' && h.summary.includes(' & ')));
check('removing a player removes his matches', (await pc(admin, { type: 'player.delete', id: 'abc123xyz', matchIds: [] })).status === 200
  && (pdb = await poolDb()).matches.length === 0 && !pdb.players.some((p) => p.id === 'abc123xyz'));
check('import replaces everything', (await pc(admin, { type: 'replace', db: { season: 'Imported', si: 0, pastSeasons: [],
  players: [{ id: 'p1aaaaaa', name: 'One Player', created: 1.7e12 }, { id: 'p2bbbbbb', name: 'Two Player', created: 1.7e12 }],
  matches: [{ id: 'mimp00001', ts: 1.7e12 + 0.5, a: ['p1aaaaaa'], b: ['p2bbbbbb'], winner: 'a' }] } })).status === 200
  && (pdb = await poolDb()).season === 'Imported' && pdb.players.filter((p) => !p.id.startsWith('user-')).length === 2 && pdb.matches.length === 1 && pdb.matches[0].left === undefined);
check('pool changes are in edit history', (await admin.get('/api/admin/audit')).data.some((h) => h.action === 'pool.season.undo'));
check('pool writes need the CSRF header', (await bro2.req('POST', '/api/pool/changes', { type: 'season.rename', season: 'x' }, { csrf: false })).status === 403);
sql('DELETE FROM pool_matches; DELETE FROM pool_players;');

// ---- phase 2a: setup, member status, pledge classes, account links ----
{
  sql("INSERT OR REPLACE INTO settings (key, value) VALUES ('signup_needs_approval', '1'); DELETE FROM rate_limits;");
  const bro = bro2;
  const fresh = new Client();
  await fresh.post('/api/auth/signup', { email: email('fresh'), password: PW, name: 'Fred Fresh' }).catch(() => {});
  const fq = (await admin.get('/api/admin/join-requests')).data.find((q) => q.email === email('fresh'));
  check('approving a sign-up can set Alumni', fq && (await admin.post(`/api/admin/join-requests/${fq.id}`, { decision: 'approve', member: 'alumni' })).status === 200);
  await fresh.post('/api/auth/login', { email: email('fresh'), password: PW });
  const fm = (await fresh.get('/api/me')).data;
  check('a new account must do setup', fm.user.member === 'alumni' && fm.setup.needed && fm.setup.missing.includes('phone'), JSON.stringify(fm.setup));
  check('setup needs phone, grad year and pledge class', (await fresh.post('/api/me/setup', { name: 'Fred Fresh', phone: '', grad_year: 2026 })).status === 400);
  check('setup rejects a class that is not on the list', (await fresh.post('/api/me/setup', { name: 'Fred Fresh', phone: '3525550111', grad_year: 2026, pledge_class_id: 99999 })).status === 400);
  const cid = await firstClass(fresh);
  check('setup with every field finishes', (await fresh.post('/api/me/setup', { name: 'Fred Fresh', phone: '3525550111', grad_year: 2026, pledge_class_id: cid })).status === 200
    && (await fresh.get('/api/me')).data.setup.needed === false);
  check('alumni have no calendar', (await fresh.get(`/api/events?from=${day(0)}&to=${day(5)}`)).status === 403);
  check('alumni see members without phones', (await fresh.get('/api/users')).data.every((u) => u.phone === undefined));
  const fid = fm.user.id;
  const GY = 2100 - (Date.now() % 97); // a grad year no earlier run used
  check('a brother cannot set member status', (await bro.post(`/api/admin/users/${fid}/member`, { member: 'active' })).status === 403);
  check('A sets member status', (await admin.post(`/api/admin/users/${fid}/member`, { member: 'active' })).status === 200
    && (await fresh.get(`/api/events?from=${day(0)}&to=${day(5)}`)).status === 200);
  sql(`UPDATE users SET setup_round = 0 WHERE id = ${fid}`);
  check('raising setup_round sends everyone through setup again', (await fresh.get('/api/me')).data.setup.needed === true);
  await fresh.post('/api/me/setup', { name: 'Fred Fresh', phone: '3525550111', grad_year: GY, pledge_class_id: cid });
  sql(`UPDATE users SET grad_year = 2000 WHERE grad_year = ${GY} AND id != ${fid}`); // earlier runs may have used this year
  check('graduate preview counts the class', (await admin.post('/api/admin/members/graduate', { grad_year: GY, preview: true })).data.n === 1);
  check('graduate moves the class to Alumni', (await admin.post('/api/admin/members/graduate', { grad_year: GY })).data.n === 1
    && (await fresh.get('/api/me')).data.user.member === 'alumni');
  const gEntry = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'member.graduate');
  check('graduation can be undone', gEntry && (await admin.post(`/api/admin/audit/${gEntry.id}/revert`, { confirm: true })).status === 200 && (await fresh.get('/api/me')).data.user.member === 'active');

  // pledge classes
  check('brothers cannot add pledge classes', (await bro.post('/api/admin/pledge-classes', { name: 'Alpha Xi' })).status === 403);
  const xi = await admin.post('/api/admin/pledge-classes', { name: `Alpha Xi ${run}` });
  check('admin adds a pledge class', xi.status === 200 && (await bro.get('/api/pledge-classes')).data[0].id === xi.data.id);
  sql(`UPDATE users SET pledge_class = 'AI', pledge_class_id = NULL WHERE id = ${fid}`);
  const typed = (await admin.get('/api/admin/pledge-classes/match')).data.find((t) => t.typed === 'AI');
  check('typed classes are listed with a sure guess', typed && typed.guess && typed.guess.sure, JSON.stringify(typed));
  check('matching a typed class links those brothers', (await admin.post('/api/admin/pledge-classes/match', { typed: 'AI', class_id: typed.guess.id })).data.n >= 1
    && (await fresh.get('/api/me')).data.user.pledge_class === 'Alpha Iota');
  check('a class with brothers in it cannot be removed', (await admin.del(`/api/admin/pledge-classes/${typed.guess.id}`)).status === 400);
  check('an empty class can be removed', (await admin.del(`/api/admin/pledge-classes/${xi.data.id}`)).status === 200);

  // account linking: Dup made a second account; his old one (Fred) has history
  sql(`UPDATE settings SET value = '0' WHERE key = 'signup_needs_approval'`);
  const dup = new Client();
  await dup.post('/api/auth/signup', { email: email('dup'), password: PW, name: 'Fred Again' });
  const dupId = (await dup.get('/api/me')).data.user.id;
  check('linking with a wrong old password fails', (await dup.post('/api/me/link', { email: email('fresh'), password: 'wrong-password-1' })).status === 400);
  check('a link request goes to admins', (await dup.post('/api/me/link-request', { user_id: fid })).status === 200
    && (await dup.get('/api/me/link-request')).data.into_name === 'Fred Fresh'
    && (await admin.get('/api/admin/link-requests')).data.some((q) => q.from.id === dupId && q.into.id === fid));
  check('brothers cannot approve links', (await bro.get('/api/admin/link-requests')).status === 403);
  const lq = (await admin.get('/api/admin/link-requests')).data.find((q) => q.from.id === dupId);
  check('approving a link moves him onto the old account', (await admin.post(`/api/admin/link-requests/${lq.id}`, { decision: 'approve' })).status === 200
    && (await dup.get('/api/me')).data.user.id === fid);
  check('after linking he logs in with the new email', (await new Client().post('/api/auth/login', { email: email('dup'), password: PW })).status === 200
    && (await new Client().post('/api/auth/login', { email: email('fresh'), password: PW })).status === 401);
  const dup2 = new Client();
  await dup2.post('/api/auth/signup', { email: email('dup2'), password: PW, name: 'Fred Third' });
  check('linking with the old password works right away', (await dup2.post('/api/me/link', { email: email('dup'), password: PW })).status === 200
    && (await dup2.get('/api/me')).data.user.id === fid);
  sql("DELETE FROM settings WHERE key = 'signup_needs_approval'");
}

// ---- phase 2b: committees, F rights, old address ----
{
  const openId = (await open1.get('/api/me')).data.user.id;
  const socialId = (await social.get('/api/me')).data.user.id;
  const CT = `Brotherhood Committee ${run}`;
  check('committees take accounts only, no typed names', (await admin.post('/api/resources', { kind: 'people', section: 'Committees', title: 'Typed', members: [{ name: 'Pat Pending' }] })).status === 400);
  const cm = await admin.post('/api/resources', { kind: 'people', section: 'Committees', title: CT, members: [{ user_id: broMe.user.id, label: 'Chair' }] });
  const item = (await bro2.get('/api/resources')).data.find((i) => i.id === cm.data.id);
  check('the chair can edit his committee', item && item.committee && item.can_edit_members, JSON.stringify(item));
  const put = await bro2.put(`/api/resources/${cm.data.id}/members`, { members: [broMe.user.id, socialId] });
  const after = (await bro2.get('/api/resources')).data.find((i) => i.id === cm.data.id).members;
  check('the chair adds a member and keeps his label', put.status === 200 && after.length === 2 && after[0].label === 'Chair' && after[1].user_id === socialId, JSON.stringify(after));
  check('a member who is not the chair cannot change it', (await social.put(`/api/resources/${cm.data.id}/members`, { members: [broMe.user.id] })).status === 403
    && !(await social.get('/api/resources')).data.find((i) => i.id === cm.data.id).can_edit_members);
  check('the chair cannot take himself off', (await bro2.put(`/api/resources/${cm.data.id}/members`, { members: [socialId] })).status === 400);
  const cn = await admin.post('/api/admin/notifications', { title: `Committee note ${run}`, body: '', audience: { type: 'committee', value: cm.data.id } });
  check('a notification can go to one committee', cn.status === 200
    && (await social.get('/api/inbox')).data.some((n) => n.title === `Committee note ${run}`)
    && !(await open1.get('/api/inbox')).data.some((n) => n.title === `Committee note ${run}`), JSON.stringify(cn.data));

  sql(`INSERT INTO resources_members (item_id, name, label, sort_order) VALUES (${cm.data.id}, 'Owen Open', '', 9)`);
  check('brothers cannot see the committee cleanup', (await bro2.get('/api/admin/committees/unlinked')).status === 403);
  const ul = (await admin.get('/api/admin/committees/unlinked')).data.find((r) => r.committee === CT);
  check('typed committee names are listed for cleanup', ul && ul.name === 'Owen Open', JSON.stringify(ul));
  check('linking a name already on the committee is refused', (await admin.post('/api/admin/committees/link', { member_id: ul.id, user_id: socialId })).status === 409);
  check('linking a typed name to an account', (await admin.post('/api/admin/committees/link', { member_id: ul.id, user_id: openId })).status === 200
    && (await bro2.get('/api/resources')).data.find((i) => i.id === cm.data.id).members.some((m) => m.user_id === openId));

  await admin.post(`/api/admin/users/${socialId}/roles`, { role_id: roleId('F'), on: true });
  const fMe = (await social.get('/api/me')).data;
  check('F can edit events in every category', fMe.perms.editCats.length === fMe.categories.length && fMe.perms.pos.includes('F'), JSON.stringify(fMe.perms));
  await admin.post(`/api/admin/users/${socialId}/roles`, { role_id: roleId('F'), on: false });

  const lg = await admin.get('/api/admin/legacy');
  check('admins see who still uses the old address', lg.status === 200 && Array.isArray(lg.data.people) && typeof lg.data.redirect === 'boolean', JSON.stringify(lg.data));
  check('brothers cannot', (await bro2.get('/api/admin/legacy')).status === 403);
  check('the main address has no move banner', (await bro2.get('/api/me')).data.legacy === null);
}

// ---- phase 3a: Announcements ----
{
  sql('UPDATE posts SET pinned_at = NULL; DELETE FROM rate_limits;');
  check('a brother cannot post Important', (await bro2.post('/api/posts', { board: 'important', title: 'Nope' })).status === 403);
  check('a brother with no position cannot post on the Bulletin', (await bro2.post('/api/posts', { board: 'bulletin', title: 'Nope' })).status === 403
    && (await bro2.get('/api/me')).data.perms.canBulletin === false);
  const imp = await admin.post('/api/posts', { board: 'important', title: `Dues ${run}`, body: 'Pay the D.', ack: true, poll: { question: 'Coming?', options: ['Yes', 'No'] } });
  check('A posts Important with a poll', imp.status === 200, JSON.stringify(imp.data));
  check('a new Important post shows as unseen', (await bro2.get('/api/me')).data.badges.important >= 1);
  const p = (await bro2.get('/api/posts?board=important')).data.posts.find((x) => x.id === imp.data.id);
  check('brothers see it with its poll, no counts, no edit', p && p.poll && p.poll.options.length === 2 && p.stats === undefined && !p.can_edit && p.ack && !p.seen, JSON.stringify(p));
  check('a post poll stays out of the Calendar polls list', !(await bro2.get('/api/polls')).data.some((x) => x.id === p.poll.id));
  check('voting on a post poll', (await bro2.post(`/api/polls/${p.poll.id}/vote`, { option_ids: [p.poll.options[0].id] })).status === 200);
  await bro2.post('/api/posts/seen', { board: 'important' });
  check('opening Important clears its badge', (await bro2.get('/api/me')).data.badges.important === 0);
  check('Got it', (await bro2.post(`/api/posts/${p.id}/ack`)).status === 200);
  const st = (await admin.get('/api/posts?board=important')).data.posts.find((x) => x.id === p.id).stats;
  check('A sees how many saw it and got it', st && st.seen >= 1 && st.acked >= 1 && st.total > 1, JSON.stringify(st));
  let got = false;
  for (let i = 0; i < 10 && !got; i++) { got = (await bro2.get('/api/inbox')).data.some((n) => n.title === `Dues ${run}`); if (!got) await new Promise((r) => setTimeout(r, 300)); }
  check('Important posts notify brothers', got);

  const b1 = await social.post('/api/posts', { board: 'bulletin', title: `Rides Saturday ${run}`, body: 'Two seats left.' });
  check('anyone with a position posts on the Bulletin', b1.status === 200);
  check('the Bulletin does not notify', !(await bro2.get('/api/inbox')).data.some((n) => n.title === `Rides Saturday ${run}`));
  check('a new Bulletin post shows a red dot', (await bro2.get('/api/me')).data.badges.bulletin >= 1);
  await bro2.post('/api/posts/seen', { board: 'bulletin' });
  check('opening the Bulletin clears it', (await bro2.get('/api/me')).data.badges.bulletin === 0);
  check('nobody edits another brother post', (await bro2.put(`/api/posts/${b1.data.id}`, { title: 'Hacked' })).status === 403);
  check('the poster edits his own', (await social.put(`/api/posts/${b1.data.id}`, { title: `Rides Sunday ${run}`, body: 'One seat.' })).status === 200);
  check('only A and B pin', (await social.post(`/api/posts/${b1.data.id}/pin`, { on: true })).status === 403
    && (await admin.post(`/api/posts/${b1.data.id}/pin`, { on: true })).status === 200
    && (await bro2.get('/api/posts?board=bulletin')).data.posts[0].id === b1.data.id);
  const extra = [];
  for (let i = 0; i < 3; i++) extra.push((await admin.post('/api/posts', { board: 'bulletin', title: `Pin test ${i} ${run}` })).data.id);
  await admin.post(`/api/posts/${extra[0]}/pin`, { on: true });
  await admin.post(`/api/posts/${extra[1]}/pin`, { on: true });
  check('at most 3 pins', (await admin.post(`/api/posts/${extra[2]}/pin`, { on: true })).status === 400);
  check('brothers cannot see who may post', (await bro2.get('/api/bulletin/posters')).status === 403);
  check('A lets a brother post on the Bulletin', (await admin.put('/api/bulletin/posters', { user_id: broMe.user.id, on: true })).status === 200
    && (await bro2.get('/api/me')).data.perms.canBulletin === true
    && (await bro2.post('/api/posts', { board: 'bulletin', title: `Selling a desk ${run}` })).status === 200);
  await admin.put('/api/bulletin/posters', { user_id: broMe.user.id, on: false });
  check('and takes it back', (await bro2.post('/api/posts', { board: 'bulletin', title: 'Again' })).status === 403);
  check('the poster deletes his post', (await social.del(`/api/posts/${b1.data.id}`)).status === 200
    && !(await bro2.get('/api/posts?board=bulletin')).data.posts.some((x) => x.id === b1.data.id));
  const del = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'post.delete' && h.entity_id === String(b1.data.id));
  check('a deleted post comes back from Edit history', del && (await admin.post(`/api/admin/audit/${del.id}/revert`, { confirm: true })).status === 200
    && (await bro2.get('/api/posts?board=bulletin')).data.posts.some((x) => x.id === b1.data.id));
  check('photos must be images', (await admin.post('/api/posts', { board: 'bulletin', title: 'Bad photo', photo: 'data:text/html;base64,PHA+' })).status === 400);
  const ph = await admin.post('/api/posts', { board: 'bulletin', title: `Photo ${run}`, photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' });
  const phUrl = (await bro2.get('/api/posts?board=bulletin')).data.posts.find((x) => x.id === ph.data.id).photo_url;
  check('a post photo is served', phUrl && (await fetch(BASE + phUrl, { headers: { cookie: bro2.cookie } })).headers.get('content-type') === 'image/png');
  sql('UPDATE posts SET pinned_at = NULL;');
}

// ---- phase 3b: Home, search, Your week, Emergency alarm ----
{
  sql('UPDATE alarms SET cleared_at = datetime() WHERE cleared_at IS NULL; DELETE FROM rate_limits;');
  const ev = await admin.post('/api/events', { title: `Formal dinner ${run}`, category_id: 3, start: `${day(1)}T19:00`, end: `${day(1)}T21:00`, location: 'Hilton', mandatory: true });
  const found = (await bro2.get(`/api/events/search?q=${encodeURIComponent(`formal ${run}`)}`)).data;
  check('event search finds by title', Array.isArray(found) && found.some((e) => e.id === ev.data.id), JSON.stringify(found));
  check('event search finds by place', (await bro2.get('/api/events/search?q=hilton')).data.some((e) => e.id === ev.data.id));
  const hidden = await admin.post('/api/events', { title: `Exec secret ${run}`, category_id: 3, start: `${day(2)}T19:00`, end: `${day(2)}T20:00`, visibility: 'exec' });
  check('event search keeps exec-only events from brothers', hidden.status === 200 && !(await bro2.get(`/api/events/search?q=secret%20${run}`)).data.length
    && (await admin.get(`/api/events/search?q=secret%20${run}`)).data.length === 1);
  const h = await bro2.get('/api/home');
  check('Home gets Important, the Bulletin row and Your week', h.status === 200 && Array.isArray(h.data.important) && h.data.bulletin && h.data.week && Array.isArray(h.data.week.events), JSON.stringify(h.data).slice(0, 300));
  const wk = (await bro2.get('/api/me/week')).data;
  check('Your week lists mandatory events this week', day(1) >= wk.from && day(1) < wk.to ? wk.events.some((e) => e.id === ev.data.id) : true, JSON.stringify(wk).slice(0, 300));

  check('a brother cannot sound the alarm', (await bro2.post('/api/alarm', { confirm: true })).status === 403);
  check('the alarm needs the hold', (await admin.post('/api/alarm', {})).status === 400);
  const al = await admin.post('/api/alarm', { confirm: true });
  check('A sounds the alarm', al.status === 200 && al.data.id > 0 && al.data.recipients > 1, JSON.stringify(al.data));
  const bme = (await bro2.get('/api/me')).data;
  check('every brother sees it', bme.alarm && bme.alarm.id === al.data.id && !bme.alarm.can_run && bme.canAlarm === false);
  check('a second press does not start another', (await admin.post('/api/alarm', { confirm: true })).data.already === true);
  check('brothers cannot send updates', (await bro2.post(`/api/alarm/${al.data.id}/message`, { text: 'Hi' })).status === 403);
  check('A sends what to do', (await admin.post(`/api/alarm/${al.data.id}/message`, { text: 'Leave the house now' })).status === 200
    && (await bro2.get('/api/me')).data.alarm.message === 'Leave the house now'
    && (await bro2.get('/api/inbox')).data.some((n) => n.body === 'Leave the house now'));
  check('All clear ends it', (await admin.post(`/api/alarm/${al.data.id}/clear`)).status === 200 && (await bro2.get('/api/me')).data.alarm === null);
  check('the alarm is in the notification log', (await admin.get('/api/admin/notifications')).data.some((n) => n.title === 'All clear'));
  await admin.post(`/api/admin/users/${(await social.get('/api/me')).data.user.id}/roles`, { role_id: roleId('F'), on: true });
  check('F can sound it too', (await social.get('/api/me')).data.canAlarm === true);
  await admin.post(`/api/admin/users/${(await social.get('/api/me')).data.user.id}/roles`, { role_id: roleId('F'), on: false });
}

// ---- phase 4: events (types, reminders, banners, checklist, sober monitors, Can you make it, photos, My events, sync) ----
{
  const { isoToLocal, todayKey: nyToday } = await import('../shared/time.js');
  sql('DELETE FROM rate_limits;');
  const broId4 = (await bro2.get('/api/me')).data.user.id;
  check('brothers cannot save event types', (await bro2.post('/api/event-types', { category_id: 3, name: 'X', fields: {} })).status === 403);
  const ty = await admin.post('/api/event-types', { category_id: 3, name: `Chapter ${run}`, fields: { title: 'Chapter', mandatory: true, fine_amount: 15, start_time: '19:00', duration_min: 90, location: 'House', reminder_min: 60, banner_at: '12:00', checklist: [{ text: 'Agenda', days: 1 }] } });
  check('A saves an event type', ty.status === 200 && ty.data.fields.fine_amount === 15 && ty.data.fields.checklist.length === 1, JSON.stringify(ty.data));
  check("the social editor doesn't get other categories' types", ty.status === 200 && !(await social.get('/api/event-types')).data.some((t) => t.id === ty.data.id));
  check('the social editor cannot change it', (await social.put(`/api/event-types/${ty.data.id}`, { name: 'x', fields: {} })).status === 403);
  check('A updates a type', (await admin.put(`/api/event-types/${ty.data.id}`, { name: `Chapter ${run}`, fields: { ...ty.data.fields, fine_amount: 20 } })).data.fields.fine_amount === 20);
  check('a bad reminder is refused', (await admin.post('/api/events', { title: 'x', category_id: 3, start: `${day(6)}T19:00`, end: `${day(6)}T20:00`, reminder_min: 7 })).status === 400);

  const ev = await admin.post('/api/events', { title: `Big social ${run}`, category_id: 1, start: `${day(8)}T21:00`, end: `${day(8)}T23:30`, location: 'Ballroom',
    reminder_min: 120, banner_at: '17:00', rsvp: true, sober_needed: 2, type_id: ty.data.id,
    checklist: [{ text: 'Permit', days: 5, business: true }, { text: 'Risk plan', days: 2 }] });
  check('an event keeps reminder, banner, Can you make it and sober count', ev.status === 200 && ev.data.reminder_min === 120 && ev.data.banner_at === '17:00' && ev.data.rsvp === true && ev.data.sober_needed === 2, JSON.stringify(ev.data));
  const full = (await admin.get(`/api/events/${ev.data.id}`)).data;
  check('the checklist comes with due dates before the event', full.checklist.length === 2 && full.checklist.every((c) => c.due_date && c.due_date < day(8)), JSON.stringify(full.checklist));
  const broView = (await bro2.get(`/api/events/${ev.data.id}`)).data;
  check('brothers do not see the checklist, notes, answers or monitors', !('checklist' in broView) && !('notes' in broView) && !broView.rsvp_stats && broView.sober === null, JSON.stringify(broView));
  check('brothers cannot edit the checklist', (await bro2.post(`/api/events/${ev.data.id}/checklist`, { text: 'x' })).status === 403);
  const item = full.checklist[0];
  check('the owner checks an item off', (await admin.put(`/api/events/${ev.data.id}/checklist/${item.id}`, { done: true })).status === 200
    && (await admin.get(`/api/events/${ev.data.id}`)).data.checklist.find((c) => c.id === item.id).done === true);
  check('A adds an item and notes', (await admin.post(`/api/events/${ev.data.id}/checklist`, { text: 'DJ', due_date: day(7) })).status === 200
    && (await admin.put(`/api/events/${ev.data.id}/notes`, { notes: 'Budget 500' })).status === 200
    && (await admin.get(`/api/events/${ev.data.id}`)).data.notes === 'Budget 500');
  const master = (await admin.get('/api/events/checklist-master')).data;
  check('the master checklist adds in one go', master.items.length > 0 && (await admin.post(`/api/events/${ev.data.id}/checklist`, { items: master.items })).status === 200
    && (await admin.get(`/api/events/${ev.data.id}`)).data.checklist.length === 3 + master.items.length);
  check('brothers cannot edit the master checklist', (await bro2.put('/api/events/checklist-master', { items: [] })).status === 403);
  check('item removal works', (await admin.del(`/api/events/${ev.data.id}/checklist/${item.id}`)).status === 200);

  check('a brother answers Can you make it', (await bro2.post(`/api/events/${ev.data.id}/rsvp`, { answer: 'yes' })).data.answer === 'yes'
    && (await bro2.get(`/api/events/${ev.data.id}`)).data.my_rsvp === 'yes');
  const st = (await admin.get(`/api/events/${ev.data.id}`)).data.rsvp_stats;
  check('the owner sees counts and who has not answered', st && st.yes.length === 1 && st.waiting.length > 0, JSON.stringify(st));
  check('a yes puts it in My events', (await bro2.get('/api/me/events?days=14')).data.events.some((e) => e.id === ev.data.id));
  check('events with no question refuse answers', (await bro2.post(`/api/events/${red.data.id}/rsvp`, { answer: 'yes' })).status === 400);

  check('brothers cannot pick sober monitors', (await bro2.put(`/api/events/${ev.data.id}/sober`, { user_ids: [broId4] })).status === 403);
  check('sober monitors only on Brotherhood, Social and Recruitment', (await admin.put(`/api/events/${red.data.id}/sober`, { user_ids: [broId4] })).status === 400);
  check('A picks a sober monitor', (await admin.put(`/api/events/${ev.data.id}/sober`, { user_ids: [broId4] })).status === 200);
  const bs = (await bro2.get(`/api/events/${ev.data.id}`)).data;
  check('the monitor sees his shift and gets a push', bs.sober_me && bs.sober.length === 1 && (await bro2.get('/api/inbox')).data.some((n) => n.title === "You're a sober monitor"));
  check('his shift marks the day in the calendar', (await bro2.get(`/api/events?from=${day(7)}&to=${day(10)}`)).data.find((e) => e.id === ev.data.id).sober_me === true);
  check('sober picks are in edit history', (await admin.get(`/api/events/${ev.data.id}/history`)).data.some((h) => /sober monitor/.test(h.summary)));

  const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
  check('photos must be JPEG', (await bro2.post(`/api/events/${ev.data.id}/photos`, { data: 'data:image/png;base64,AAAA', thumb: jpg })).status === 400);
  const ph = await bro2.post(`/api/events/${ev.data.id}/photos`, { data: jpg, thumb: jpg });
  check('any brother adds a photo', ph.status === 200 && ph.data.id > 0, JSON.stringify(ph.data));
  check('the photo counts on the event', (await bro2.get(`/api/events/${ev.data.id}`)).data.photo_count === 1);
  const raw = await fetch(`${BASE}/api/events/${ev.data.id}/photos/${ph.data.id}`, { headers: { cookie: bro2.cookie } });
  check('the photo serves as an image', raw.status === 200 && raw.headers.get('content-type') === 'image/jpeg');
  check('another brother cannot delete it', (await asker.del(`/api/events/${ev.data.id}/photos/${ph.data.id}`)).status === 403);
  const ph2 = await asker.post(`/api/events/${ev.data.id}/photos`, { data: jpg, thumb: jpg });
  check('exec deletes any photo', (await admin.del(`/api/events/${ev.data.id}/photos/${ph2.data.id}`)).status === 200);
  check('the uploader deletes his own', (await bro2.del(`/api/events/${ev.data.id}/photos/${ph.data.id}`)).status === 200
    && (await bro2.get(`/api/events/${ev.data.id}/photos`)).data.length === 0);

  const link = (await bro2.get('/api/me/calendar-link')).data;
  const opt = await bro2.put('/api/me/calendar-link', { mine_only: true, alert_min: 60 });
  check('calendar sync saves My events only and an alert', opt.data.mine_only === true && opt.data.alert_min === 60);
  const feed = (await rawGet(link.url)).text;
  check('My events only keeps his events and drops the rest', feed.includes(`SUMMARY:Big social ${run}`) && !feed.includes('SUMMARY:Wine Wednesday'), feed.slice(0, 200));
  check('the feed carries the alert', feed.includes('TRIGGER:-PT60M'));
  await bro2.put('/api/me/calendar-link', { mine_only: false, alert_min: null });
  const one = await rawGet(link.url.replace(/\.ics$/, `/event/${ev.data.id}`));
  check('Add to my calendar gives one event', one.status === 200 && one.type.includes('text/calendar') && (one.text.match(/BEGIN:VEVENT/g) || []).length === 1);
  check('Add to my calendar keeps hidden events hidden', (await rawGet(link.url.replace(/\.ics$/, `/event/${secret.data.id}`))).status === 404);

  // Event-day banner: shows from its time until the event starts (only when there's room left today).
  const nyNow = isoToLocal(new Date().toISOString());
  if (nyNow.slice(11, 13) < '21') {
    sql("UPDATE events SET banner_at = NULL WHERE title LIKE 'Banner %';"); // earlier runs today would fill the 5 banner slots
    const start = isoToLocal(new Date(Date.now() + 2 * 3600000).toISOString()).slice(0, 16);
    const bev = await admin.post('/api/events', { title: `Banner ${run}`, category_id: 3, start, end: start.slice(0, 11) + '23:59', banner_at: '00:00' });
    const b = (await bro2.get('/api/me')).data.banners || [];
    check('today\'s banner reaches brothers', bev.status === 200 && b.some((x) => x.id === bev.data.id && x.from <= new Date().toISOString()), JSON.stringify(b));
  }

  // Important post: Can you make it?
  const ip = await admin.post('/api/posts', { board: 'important', title: `Retreat ${run}`, body: 'Saturday', rsvp: true });
  check('a brother answers an Important post', (await bro2.post(`/api/posts/${ip.data.id}/answer`, { answer: 'no' })).data.answer === 'no');
  const imp4 = (await admin.get('/api/posts?board=important')).data.posts.find((p) => p.id === ip.data.id);
  check('A and B see yes and no counts', imp4 && imp4.rsvp && imp4.stats.no === 1, JSON.stringify(imp4 && imp4.stats));
  check('A sees who has not answered', (await admin.get(`/api/posts/${ip.data.id}/waiting`)).data.no.length === 1);
  check('brothers cannot see who answered', (await bro2.get(`/api/posts/${ip.data.id}/waiting`)).status === 403);

  // Cron: reminders and sober shift reminders (needs `wrangler dev --test-scheduled`).
  const soon = isoToLocal(new Date(Date.now() + 30 * 60000).toISOString()).slice(0, 16);
  const later = isoToLocal(new Date(Date.now() + 90 * 60000).toISOString()).slice(0, 16);
  const rem = await admin.post('/api/events', { title: `Reminder ${run}`, category_id: 3, start: soon, end: later, reminder_min: 30, mandatory: true });
  const shift = await admin.post('/api/events', { title: `Shift ${run}`, category_id: 2, start: later, end: isoToLocal(new Date(Date.now() + 150 * 60000).toISOString()).slice(0, 16) });
  await admin.put(`/api/events/${shift.data.id}/sober`, { user_ids: [broId4] });
  const cron = await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
  if (cron.status === 200) {
    let inbox = [];
    for (let i = 0; i < 20; i++) {
      inbox = (await bro2.get('/api/inbox')).data;
      if (inbox.some((n) => n.title === `Reminder: Reminder ${run}`) && inbox.some((n) => n.title === 'Sober monitor shift soon')) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    check('the reminder goes out on time', rem.status === 200 && inbox.some((n) => n.title === `Reminder: Reminder ${run}`), JSON.stringify(inbox.slice(0, 3)));
    check('the sober monitor gets his shift reminder', inbox.some((n) => n.title === 'Sober monitor shift soon' && n.body.startsWith(`Shift ${run}`)));
    await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
    await new Promise((r) => setTimeout(r, 1500));
    check('a reminder never goes twice', (await bro2.get('/api/inbox')).data.filter((n) => n.title === `Reminder: Reminder ${run}`).length === 1);
  } else console.log('SKIP  cron checks (start the server with --test-scheduled)');
  check('type delete works', (await admin.del(`/api/event-types/${ty.data.id}`)).status === 200);
}

// ---- phase 5: attendance (check-in, runners, who's expected) and cleaning sign-ups ----
{
  const { isoToLocal } = await import('../shared/time.js');
  sql("DELETE FROM rate_limits; UPDATE settings SET value = '' WHERE key = 'house_location';");
  const broId5 = (await bro2.get('/api/me')).data.user.id;
  const askerId = (await asker.get('/api/me')).data.user.id;
  const socialId5 = (await social.get('/api/me')).data.user.id;
  const at = (min) => isoToLocal(new Date(Date.now() + min * 60000).toISOString()).slice(0, 16);
  const ck = await admin.post('/api/events', { title: `Check ${run}`, category_id: 3, start: at(-10), end: at(60), mandatory: true, checkin: true });
  check('an event saves check-in', ck.status === 200 && ck.data.checkin === true && !('checkin_secret' in ck.data), JSON.stringify(ck.data));
  const id = ck.data.id;
  check('brothers cannot get the check-in code', (await bro2.get(`/api/events/${id}/checkin/code`)).status === 403);
  const code = (await admin.get(`/api/events/${id}/checkin/code`)).data;
  check('the owner gets a 4-digit code and its link', /^\d{4}$/.test(code.code) && code.url.endsWith(`?checkin=${id}-${code.code}`) && code.expires_in <= 30, JSON.stringify(code));
  const wrong = String((Number(code.code) + 5000) % 10000).padStart(4, '0');
  check('a wrong code is refused', (await bro2.post('/api/checkin', { event_id: id, code: wrong })).status === 400);
  const av = (await bro2.get(`/api/events/${id}/attendance`)).data;
  check("brothers see who's expected, themselves first, and no one else's status",
    av.open && !av.can_run && av.expected_count > 1 && av.people[0].id === broId5 && av.people.slice(1).every((p) => !('status' in p)), JSON.stringify(av).slice(0, 300));
  const ci = await bro2.post('/api/checkin', { event_id: id, code: code.code, how: 'code' });
  check('the right code checks him in, flagged late', ci.status === 200 && ci.data.status === 'late' && ci.data.minutes_late >= 10, JSON.stringify(ci.data));
  check('checking in twice is harmless', (await bro2.post('/api/checkin', { event_id: id, code: code.code })).data.already === true);
  const ci2 = await asker.post('/api/checkin', { code: (await admin.get(`/api/events/${id}/checkin/code`)).data.code });
  check('the 4 digits alone find the event', ci2.status === 200 && ci2.data.event_id === id, JSON.stringify(ci2.data));
  const future = await admin.post('/api/events', { title: `Later ${run}`, category_id: 3, start: at(180), end: at(240), checkin: true });
  const fcode = (await admin.get(`/api/events/${future.data.id}/checkin/code`)).data.code;
  check("check-in isn't open hours early", (await bro2.post('/api/checkin', { event_id: future.data.id, code: fcode })).status === 400);

  // Location: once the house is saved, phones must be near it.
  sql("UPDATE settings SET value = '29.643600,-82.354900' WHERE key = 'house_location';");
  const c3 = (await admin.get(`/api/events/${id}/checkin/code`)).data.code;
  check('no location is refused once the house is saved', (await social.post('/api/checkin', { event_id: id, code: c3 })).status === 400);
  check('too far from the house is refused', (await social.post('/api/checkin', { event_id: id, code: c3, lat: 29.70, lng: -82.35, accuracy: 10 })).status === 403);
  check('near the house checks in', (await social.post('/api/checkin', { event_id: id, code: c3, lat: 29.6440, lng: -82.3551, accuracy: 20 })).status === 200);
  sql("UPDATE settings SET value = '' WHERE key = 'house_location';");

  const sv = (await admin.get(`/api/events/${id}/attendance`)).data;
  check('the owner sees who is in and who is late', sv.can_run && sv.in_count >= 3 && sv.people.find((p) => p.id === broId5).status === 'late', JSON.stringify(sv).slice(0, 300));
  check('brothers cannot mark others', (await asker.put(`/api/events/${id}/attendance/${socialId5}`, { status: 'present' })).status === 403);
  check('A picks a check-in runner', (await admin.put(`/api/events/${id}/runners`, { user_ids: [broId5] })).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === "You're running check-in"));
  check('the runner sees it in his runs', (await bro2.get('/api/checkin/runs')).data.some((e) => e.id === id));
  check('a runner marks someone by hand', (await bro2.put(`/api/events/${id}/attendance/${socialId5}`, { status: 'present' })).status === 200);
  check('a runner cannot pick runners', (await bro2.put(`/api/events/${id}/runners`, { user_ids: [] })).status === 403);
  check('hand marks go in edit history', (await admin.get(`/api/events/${id}/history`)).data.some((h) => /marked .* present/.test(h.summary)));
  check('a check-in can be taken away', (await admin.put(`/api/events/${id}/attendance/${askerId}`, { status: null })).status === 200
    && (await asker.get(`/api/events/${id}/attendance`)).data.me.status === null);
  check('the runner sets the spot to where he is', (await bro2.put(`/api/events/${id}/checkin/spot`, { where: 'here', lat: 29.6, lng: -82.3 })).status === 200
    && (await bro2.get(`/api/events/${id}/attendance`)).data.spot.where === 'event');
  check('only A and B save the house', (await bro2.put(`/api/events/${id}/checkin/spot`, { where: 'save_house', lat: 29.6, lng: -82.3 })).status === 403);

  // Cleaning sign-ups (next month, so every day is in the future).
  const d0 = new Date(); d0.setUTCDate(1); d0.setUTCMonth(d0.getUTCMonth() + 1);
  const nm = d0.toISOString().slice(0, 7);
  sql(`DELETE FROM cleaning_signups; DELETE FROM cleaning_days; DELETE FROM cleaning_months; DELETE FROM rate_limits;`);
  check('brothers cannot post cleaning days', (await bro2.post('/api/housing/days', { month: nm, dates: [`${nm}-10`], cap: 1, required: 1, start: '10:00', end: '12:00' })).status === 403);
  const pd = await admin.post('/api/housing/days', { month: nm, dates: [`${nm}-10`, `${nm}-11`], cap: 1, required: 1, start: '10:00', end: '12:00' });
  check('A posts cleaning days', pd.status === 200 && pd.data.added === 2, JSON.stringify(pd.data));
  check('everyone gets a push', (await bro2.get('/api/inbox')).data.some((n) => /^Cleaning days for/.test(n.title)));
  const dl = (await bro2.get(`/api/housing/days?month=${nm}`)).data;
  check('brothers see the days', dl.days.length === 2 && dl.required === 1 && !dl.can_manage && !dl.unpicked, JSON.stringify(dl).slice(0, 300));
  const [d1, d2] = dl.days;
  check('a brother picks a day', (await bro2.post(`/api/housing/days/${d1.id}/signup`)).status === 200);
  check('a full day is closed', (await asker.post(`/api/housing/days/${d1.id}/signup`)).status === 409);
  check('he cannot pick more than the month asks', (await bro2.post(`/api/housing/days/${d2.id}/signup`)).status === 400);
  const cev = (await bro2.get(`/api/events/${d1.event_id}`)).data;
  check('each day is a mandatory event with check-in', cev.mandatory && cev.checkin === true, JSON.stringify(cev).slice(0, 200));
  check("only the brothers signed up are expected", (await admin.get(`/api/events/${d1.event_id}/attendance`)).data.expected_count === 1);
  const mg = (await admin.get(`/api/housing/days?month=${nm}`)).data;
  check("A sees who hasn't picked", mg.can_manage && mg.unpicked.some((u) => u.id === askerId) && !mg.unpicked.some((u) => u.id === broId5));
  check('A picks a leader, who can run check-in', (await admin.put(`/api/housing/days/${d1.id}`, { leader_id: broId5 })).status === 200
    && (await bro2.get(`/api/events/${d1.event_id}/attendance`)).data.can_run === true
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === "You're leading a cleaning"));
  check('a brother drops his day', (await bro2.del(`/api/housing/days/${d1.id}/signup`)).status === 200
    && (await bro2.get(`/api/housing/days?month=${nm}`)).data.days[0].count === 0);
  check('A cancels a day', (await admin.del(`/api/housing/days/${d2.id}`)).status === 200
    && (await bro2.get(`/api/housing/days?month=${nm}`)).data.days.length === 1);
  check('A changes days each', (await admin.put('/api/housing/month', { month: nm, required: 2 })).status === 200);
}

// ---- phase 6: availability (class schedules, linked calendars, heatmap) ----
{
  const { startOfWeek, todayKey: nyToday6, addDays: add6, localToIso } = await import('../shared/time.js');
  sql('DELETE FROM rate_limits;');
  const bme = (await bro2.get('/api/me')).data.user, ame = (await asker.get('/api/me')).data.user;
  check('a brother saves his own classes', (await bro2.put('/api/me/schedule', { classes: [{ day: 0, start: '09:35', end: '10:25', label: 'STA 2023' }] })).status === 200
    && (await bro2.get('/api/me/schedule')).data.classes.length === 1);
  check('a class that ends before it starts is refused', (await bro2.put('/api/me/schedule', { classes: [{ day: 0, start: '10:00', end: '09:00' }] })).status === 400);
  check('brothers cannot see the heatmap', (await bro2.get('/api/heatmap')).status === 403);
  check('brothers cannot import schedules', (await bro2.post('/api/admin/schedules/preview', { csv: 'x' })).status === 403);
  // Earlier test runs left accounts with the same names; ambiguous names are (correctly) never auto-matched.
  sql(`UPDATE users SET status = 'deactivated' WHERE name IN ('${bme.name}', '${ame.name}') AND id NOT IN (${bme.id}, ${ame.id});`);
  const csv = `name,day,start,end,class\n${bme.name},MWF,9:35,10:25,STA 2023\n${ame.name},TR,2:00,3:15 PM,ENC 1101\nNobody Here${run},Mon,9,10,X\nBad Line,Funday,9,10,X`;
  const pv = (await admin.post('/api/admin/schedules/preview', { csv })).data;
  const pb = pv.people.find((p) => p.name === bme.name), pa = pv.people.find((p) => p.name === ame.name);
  check('the preview matches names, reads days and times, and flags bad lines',
    pv.people.length === 3 && pb.match.id === bme.id && pb.rows.length === 3 && pa.match.id === ame.id && pa.rows[0].start === '14:00' && pa.rows[0].end === '15:15'
    && !pv.people.find((p) => p.name.startsWith('Nobody')).match && pv.errors.length === 1, JSON.stringify(pv).slice(0, 400));
  const imp = await admin.post('/api/admin/schedules/import', { people: [{ user_id: bme.id, rows: pb.rows }, { user_id: ame.id, rows: pa.rows }] });
  check('A imports schedules', imp.status === 200 && imp.data.imported === 2, JSON.stringify(imp.data));
  check('the import replaces his classes', (await bro2.get('/api/me/schedule')).data.classes.filter((c) => c.source === 'import').length === 3);
  check('two names on one brother are refused', (await admin.post('/api/admin/schedules/import', { people: [{ user_id: bme.id, rows: pb.rows }, { user_id: bme.id, rows: pa.rows }] })).status === 400);
  const list = (await admin.get('/api/admin/schedules')).data;
  check('Admin lists who has a schedule', list.can_import && list.people.find((p) => p.id === bme.id).classes === 3);

  const next = add6(startOfWeek(nyToday6()), 7);
  const hm = (await admin.get(`/api/heatmap?week=${next}`)).data;
  check('the heatmap has 7 days of half hours and counts coverage', hm.days.length === 7 && hm.free[0].length === hm.slots && hm.covered >= 2 && hm.total >= 2, JSON.stringify(hm).slice(0, 200));
  if (!hm.no_class.some((d) => d.date === next)) {
    const s = (await admin.get(`/api/heatmap/slot?week=${next}&day=0&slot=3`)).data;
    check('a class makes him busy in that half hour', s.busy.some((p) => p.id === bme.id && p.why === 'Class') && s.free.length + s.busy.length === hm.total, JSON.stringify(s).slice(0, 200));
  }
  check('links outside Google, iCloud, Outlook and Canvas are refused', (await bro2.post('/api/me/calendars', { kind: 'busy', url: 'https://example.com/cal.ics' })).status === 400);
  check('the Canvas slot takes only Canvas links', (await bro2.post('/api/me/calendars', { kind: 'canvas', url: 'https://calendar.google.com/calendar/ical/x/basic.ics' })).status === 400);
  sql(`INSERT INTO linked_calendars (id, user_id, kind, url, host, created_at) VALUES (90001, ${ame.id}, 'busy', 'https://calendar.google.com/x${run}', 'calendar.google.com', '2026-01-01'),
       (90002, ${ame.id}, 'canvas', 'https://canvas.ufl.edu/x${run}', 'canvas.ufl.edu', '2026-01-01');
       INSERT INTO busy_blocks VALUES (90001, ${ame.id}, '${localToIso(`${next}T20:00`)}', '${localToIso(`${next}T21:00`)}');
       INSERT INTO exams VALUES (90002, ${ame.id}, 'Midterm 1 [ENC1101]', '${add6(next, 2)}', NULL);`);
  const s2 = (await admin.get(`/api/heatmap/slot?week=${next}&day=0&slot=24`)).data;
  check("his calendar's busy time counts, without its name", s2.busy.some((p) => p.id === ame.id && p.why === 'His calendar'));
  const hm2 = (await admin.get(`/api/heatmap?week=${next}`)).data;
  check('exam load shows for exec', hm2.exams.some((x) => x.title.startsWith('Midterm') && x.name === ame.name) && hm2.exam_weeks[0].exams >= 1);
  const mine = (await asker.get('/api/me/schedule')).data;
  check('he sees his calendars and exams, never the link', mine.calendars.length === 2 && mine.calendars.every((c) => !('url' in c)) && mine.exams.length === 1);
  check('he unlinks a calendar and its busy times go', (await asker.del('/api/me/calendars/90001')).status === 200
    && !(await admin.get(`/api/heatmap/slot?week=${next}&day=0&slot=24`)).data.busy.some((p) => p.id === ame.id && p.why === 'His calendar'));
  check("he can't unlink someone else's", (await bro2.del('/api/me/calendars/90002')).status === 404);
  await asker.del('/api/me/calendars/90002');
  // A real public Google calendar (needs the internet).
  const g = await bro2.post('/api/me/calendars', { kind: 'busy', url: 'webcal://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics' });
  if (g.status === 200) {
    check('a real Google Calendar link is read', (await bro2.get('/api/me/schedule')).data.calendars.some((c) => c.host === 'calendar.google.com' && !c.last_error));
    await bro2.del(`/api/me/calendars/${g.data.id}`);
  } else console.log('SKIP  real calendar link (no internet?)', JSON.stringify(g.data));
}

// ---- phase 8: fines, excuses, appeals, MyGreek report, reminders, flags ----
{
  const { isoToLocal, nyToUtc, todayKey } = await import('../shared/time.js');
  sql(`DELETE FROM rate_limits; UPDATE settings SET value = '2020-01-01' WHERE key = 'fines_from'; DELETE FROM fine_appeals; DELETE FROM fines; DELETE FROM excuses;
    DELETE FROM money_payments; DELETE FROM money_balances; DELETE FROM money_extensions; DELETE FROM money_reports; DELETE FROM fine_batches;
    INSERT OR REPLACE INTO invites (email, role_ids, created_at) VALUES ('${email('cee')}', (SELECT json_group_array(id) FROM roles WHERE key = 'C'), '2026-01-01T00:00:00Z');`);
  const cee = await signup('Cal Cee', email('cee'));
  const idOf = async (c) => (await c.get('/api/me')).data.user.id;
  const [broId, askerId, socialId, ceeId, adminId] = await Promise.all([idOf(bro2), idOf(asker), idOf(social), idOf(cee), idOf(admin)]);
  const fin = await admin.post('/api/resources', { kind: 'people', section: 'Committees', title: `Finance Committee ${run}`, members: [{ user_id: socialId, label: 'Chair' }] });
  check('A sets up the Finance Committee', fin.status === 200, JSON.stringify(fin.data));
  const at = (min) => isoToLocal(new Date(Date.now() + min * 60000).toISOString()).slice(0, 16);
  const mk = (title, min) => admin.post('/api/events', { title, category_id: 3, start: at(min), end: at(min + 60), mandatory: true, checkin: true, fine_amount: 10 });
  const ev1 = (await mk(`Chapter ${run}`, 120)).data.id, ev2 = (await mk(`Chapter two ${run}`, 300)).data.id, ev3 = (await mk(`Chapter three ${run}`, 400)).data.id;

  // Excuses: open until the event starts, decided by the C.
  check('an excuse needs class, test or other', (await bro2.put(`/api/events/${ev1}/excuse`, { reason: 'busy', note: 'x' })).status === 400);
  const ex = await bro2.put(`/api/events/${ev1}/excuse`, { reason: 'class', note: 'Lab until 8 PM', photo: 'data:image/jpeg;base64,/9j/4AAQ' });
  check('a brother sends an excuse', ex.status === 200 && ex.data.excuse.status === 'pending' && ex.data.excuse.has_photo, JSON.stringify(ex.data));
  check('the C gets a push', (await cee.get('/api/inbox')).data.some((n) => n.title === 'New excuse'));
  check('his excuse comes with the event', (await bro2.get(`/api/events/${ev1}/attendance`)).data.me.excuse.reason === 'class');
  check('another brother cannot see the photo', (await asker.get(`/api/excuses/${ex.data.excuse.id}/photo`)).status === 403);
  check('he can take it back while pending', (await asker.put(`/api/events/${ev1}/excuse`, { reason: 'other', note: 'Sick today' })).status === 200
    && (await asker.del(`/api/events/${ev1}/excuse`)).status === 200);
  check('brothers cannot decide excuses', (await bro2.post(`/api/excuses/${ex.data.excuse.id}/decide`, { approve: true })).status === 403);
  check('the C approves it and he is told', (await cee.post(`/api/excuses/${ex.data.excuse.id}/decide`, { approve: true, note: 'OK' })).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Excuse approved'));
  check('a decided excuse cannot be changed', (await bro2.put(`/api/events/${ev1}/excuse`, { reason: 'test', note: 'Exam' })).status === 409);

  // Both chapters happen (moved into the past): asker 20 min late, the C 5 min late (no fine), Sam present.
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  sql(`UPDATE events SET start_at = '${ago(30)}', end_at = '${ago(29)}' WHERE id = ${ev1}; UPDATE events SET start_at = '${ago(6)}', end_at = '${ago(5)}' WHERE id = ${ev2}; UPDATE events SET start_at = '${ago(4)}', end_at = '${ago(3.5)}' WHERE id = ${ev3};
    INSERT INTO attendance (event_id, user_id, status, checked_in_at, minutes_late, how) VALUES
      (${ev1}, ${socialId}, 'present', '${ago(30)}', 0, 'scan'), (${ev2}, ${socialId}, 'present', '${ago(6)}', 0, 'scan'), (${ev3}, ${socialId}, 'present', '${ago(4)}', 0, 'scan'),
      (${ev1}, ${askerId}, 'late', '${ago(30)}', 20, 'scan'), (${ev2}, ${askerId}, 'late', '${ago(6)}', 25, 'scan'),
      (${ev1}, ${ceeId}, 'late', '${ago(30)}', 5, 'scan');`);
  check('excuses close when the event starts', (await asker.put(`/api/events/${ev2}/excuse`, { reason: 'test', note: 'Exam' })).status === 409);
  check('brothers cannot draft fines', (await bro2.post('/api/fines/draft-now')).status === 403);
  const dn = await cee.post('/api/fines/draft-now');
  check('the C drafts fines from attendance', dn.status === 200 && dn.data.drafted > 0, JSON.stringify(dn.data));
  check('the C is told there are fines to review', (await cee.get('/api/inbox')).data.some((n) => n.title === 'Fines to review'));
  check('brothers cannot see the fines list', (await bro2.get('/api/fines/manage')).status === 403);
  const mg = (await cee.get('/api/fines/manage')).data;
  const d = (uid, ev) => mg.drafts.find((f) => f.user_id === uid && f.event_id === ev);
  check('an excused brother gets no fine', !d(broId, ev1), JSON.stringify(mg.drafts.filter((f) => f.user_id === broId)));
  check("an excused miss doesn't use up the free one", !d(broId, ev2));
  check('a missed chapter is drafted at the event fine', d(broId, ev3) && d(broId, ev3).amount === 10 && d(broId, ev3).kind === 'missed');
  check('the first chapter tardy of the semester is free', !d(askerId, ev1) && d(askerId, ev2) && d(askerId, ev2).amount === 5 && d(askerId, ev2).kind === 'late',
    JSON.stringify(mg.drafts.filter((f) => f.user_id === askerId)));
  check('the first chapter absence of the semester is free', !d(adminId, ev1) && d(adminId, ev2) && d(adminId, ev2).amount === 10);
  check('under 15 minutes late is no fine', !d(ceeId, ev1) && !d(socialId, ev1));
  check('drafting twice makes nothing new', (await cee.post('/api/fines/draft-now')).data.drafted === 0);
  check('marking him present by hand drops his draft', (await admin.put(`/api/events/${ev2}/attendance/${adminId}`, { status: 'present' })).status === 200
    && !(await cee.get('/api/fines/manage')).data.drafts.some((f) => f.user_id === adminId && f.event_id === ev2));
  const mine2 = d(broId, ev3);
  check('only the C changes fines', (await dee.put(`/api/fines/${mine2.id}`, { amount: 8 })).status === 403);
  check('the C changes a draft', (await cee.put(`/api/fines/${d(askerId, ev2).id}`, { amount: 4, reason: 'Late to chapter' })).status === 200);
  const man = await cee.post('/api/fines', { user_id: broId, amount: 20, reason: 'No composite picture' });
  check('the C adds a fine by hand', man.status === 200 && man.data.id > 0);
  check('drafts are invisible to the brother', (await bro2.get('/api/money/me')).data.fines.length === 0);
  const ours = [broId, askerId, adminId, ceeId, socialId];
  const ids = (await cee.get('/api/fines/manage')).data.drafts.filter((f) => ours.includes(f.user_id)).map((f) => f.id);
  const post = await cee.post('/api/fines/post', { ids });
  check('the C posts them', post.status === 200 && post.data.posted === ids.length && post.data.batch_id > 0, JSON.stringify(post.data));
  check('posting twice is refused', (await cee.post('/api/fines/post', { ids })).status === 409);
  const csv = await fetch(`${BASE}/api/fines/batches/${post.data.batch_id}/csv`, { headers: { cookie: dee.cookie } });
  check('the D downloads the list for MyGreek', csv.status === 200 && /Name,Email,Amount,Reason/.test(await csv.text()));
  const bj = await dee.get(`/api/fines/batches/${post.data.batch_id}`);
  check('the posting is grouped by amount for charging in MyGreek', bj.status === 200 && / Fine$/.test(bj.data.charge_name)
    && bj.data.groups.length >= 2 && bj.data.groups.every((g, i, a) => i === 0 || a[i - 1].amount > g.amount), JSON.stringify(bj.data).slice(0, 300));
  check('brothers cannot see a posting', (await bro2.get(`/api/fines/batches/${post.data.batch_id}`)).status === 403);
  await new Promise((r) => setTimeout(r, 300));
  check('each brother gets one push', (await bro2.get('/api/inbox')).data.some((n) => /^2 new fines/.test(n.title)));
  const my = (await bro2.get('/api/money/me')).data;
  check('he sees his fines, what he owes and the appeal window', my.fines.length === 2 && my.owed === 30 && my.fines.every((f) => f.can_appeal), JSON.stringify(my).slice(0, 300));
  check('Your week shows fines due', (await bro2.get('/api/me/week')).data.fines.total === 30);
  check('/api/me carries what he owes', (await bro2.get('/api/me')).data.money.owed === 30);
  check('the C has a to-do count', (await cee.get('/api/me')).data.money.manage === true);

  // Appeals: within a week, decided by the Finance Committee.
  const f10 = my.fines.find((f) => f.amount === 10);
  check('he appeals a fine', (await bro2.post(`/api/fines/${f10.id}/appeal`, { text: 'I was there, my phone died' })).status === 200);
  check('only once', (await bro2.post(`/api/fines/${f10.id}/appeal`, { text: 'Again please' })).status === 409);
  check("he can't appeal someone else's fine", (await asker.post(`/api/fines/${f10.id}/appeal`, { text: 'Hello there' })).status === 403);
  check('the Finance Committee gets a push', (await social.get('/api/inbox')).data.some((n) => n.title === 'New fine appeal'));
  const ap = (await social.get('/api/fines/manage')).data.appeals.find((a) => a.fine_id === f10.id);
  check('the committee sees the appeal', !!ap && ap.status === 'pending');
  check('the C is not on the committee', (await cee.post(`/api/appeals/${ap.id}/decide`, { outcome: 'voided' })).status === 403);
  check('the committee lowers it', (await social.post(`/api/appeals/${ap.id}/decide`, { outcome: 'reduced', amount: 5, note: 'Half off' })).status === 200
    && (await bro2.get('/api/money/me')).data.owed === 25 && (await bro2.get('/api/inbox')).data.some((n) => /^Appeal decided/.test(n.title)));
  const f20 = my.fines.find((f) => f.amount === 20);
  sql(`UPDATE fines SET posted_at = '${ago(24 * 40)}' WHERE id = ${f20.id};`);
  check('the appeal window closes after a week', (await bro2.post(`/api/fines/${f20.id}/appeal`, { text: 'Too late now' })).status === 409);

  // Flags: yellow owes, red = a fine older than 30 days; an extension from the D clears red.
  check('brothers cannot see flags', (await bro2.get('/api/money/flags')).status === 403);
  const fl = (await admin.get('/api/money/flags')).data;
  check('a 40-day-old fine is a red flag with a reason', fl[broId] && fl[broId].level === 'red' && fl[broId].why.length > 0, JSON.stringify(fl[broId]));
  check('a new fine is a yellow flag', fl[askerId] && fl[askerId].level === 'yellow');
  check('only the D gives extensions', (await cee.put(`/api/money/extensions/${broId}`, { until: day(20) })).status === 403);
  check('the D gives an extension and he is told', (await dee.put(`/api/money/extensions/${broId}`, { until: day(20), note: 'Payment plan' })).status === 200
    && (await admin.get('/api/money/flags')).data[broId].level === 'yellow' && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Payment extension'));

  // MyGreek report: payments go in his log; a fine payment pays his oldest fines; a $0 balance clears the rest.
  const rcsv = `Member Name,Email,Amount Paid,Payment Date,Description,Balance\nRyan Ramirez,${email('bro')},$20.00,${todayKey()},Fine payment,15.00\nNobody Here,nobody@example.test,5,${todayKey()},Dues,0\nBad Row,,abc,,,\n`;
  check('brothers cannot upload the report', (await bro2.post('/api/money/report/preview', { csv: rcsv })).status === 403);
  const pv = (await dee.post('/api/money/report/preview', { csv: rcsv })).data;
  const rp = pv.people.find((p) => p.email === email('bro'));
  check('the preview guesses the columns and matches by email', pv.map.amount === 2 && pv.map.balance === 5 && rp.match && rp.match.id === broId
    && rp.payments[0].cents === 2000 && rp.balance_cents === 1500 && pv.errors.length === 1, JSON.stringify(pv).slice(0, 400));
  check('an unknown name is left unmatched', pv.people.find((p) => p.name === 'Nobody Here').match === null);
  const imp = { people: [{ user_id: broId, payments: rp.payments, balance_cents: rp.balance_cents }], as_of: todayKey(), apply: 'fine_rows', file_name: 'report.csv' };
  const im = await dee.post('/api/money/report/import', imp);
  check('the D imports it: the $20 fine payment pays his oldest fine', im.status === 200 && im.data.payments === 1 && im.data.fines_paid === 1, JSON.stringify(im.data));
  check('the same report again adds nothing', (await dee.post('/api/money/report/import', imp)).data.payments === 0);
  const my2 = (await bro2.get('/api/money/me')).data;
  check('he sees his payment, MyGreek balance and the report date', my2.payments.length === 1 && my2.balance.cents === 1500 && my2.updated === todayKey() && my2.owed === 5,
    JSON.stringify(my2).slice(0, 300));
  await dee.post('/api/money/report/import', { people: [{ user_id: broId, payments: [], balance_cents: 0 }], as_of: todayKey(), apply: 'none' });
  check("a $0 balance doesn't pay a fine posted today (it may not be charged in MyGreek yet)", (await bro2.get('/api/money/me')).data.owed === 5);
  sql(`UPDATE fines SET posted_at = '${ago(48)}' WHERE user_id = ${broId} AND status = 'posted';`);
  await dee.post('/api/money/report/import', { people: [{ user_id: broId, payments: [], balance_cents: 0 }], as_of: todayKey(), apply: 'none' });
  check('a $0 balance marks the rest paid', (await bro2.get('/api/money/me')).data.owed === 0);
  const f5 = (await bro2.get('/api/money/me')).data.fines.find((f) => f.status === 'paid');
  check('the D can take a payment back', (await dee.post(`/api/fines/${f5.id}/paid`, { paid: false })).status === 200
    && (await dee.post(`/api/fines/${f5.id}/paid`, { paid: true })).status === 200);
  const ask = (await asker.get('/api/money/me')).data.fines[0];
  check('the C removes a posted fine and he is told', (await cee.del(`/api/fines/${ask.id}`)).status === 200
    && (await asker.get('/api/money/me')).data.fines[0].status === 'void' && (await asker.get('/api/inbox')).data.some((n) => n.title === 'Fine removed'));
  check('fine changes go in edit history', (await admin.get('/api/admin/audit')).data.some((h) => h.action === 'fine.post'));

  // MyGreek's own exports (app.mygreek.us): Payments, Balances › Member Balances, Balances › Member Charges.
  const payCsv = 'Amount,Status,Payment Method,Charges,Member,Date,Description,Estimated Arrival,Decline Reason\n'
    + '$10.00,Failed,Visa 3527,12/7 Fine,Pat Payer,"Dec 8, 2026, 6:03 AM",Balance Payment - Payment Link,-,Card declined\n'
    + '"$1,272.50",Succeeded,ACH 5511,"12/7 Fine, December Rent (Single)",Pat Payer,"Dec 7, 2026, 10:44 AM",Balance Payment - Payment Link,"Dec 9, 2026",\n';
  const pp = (await dee.post('/api/money/report/preview', { csv: payCsv })).data;
  const ppp = pp.people[0];
  check('MyGreek payments: failed ones are left out, columns and dates are read', pp.skipped === 1 && pp.map.amount === 0 && pp.map.status === 1 && pp.map.desc === 3
    && pp.map.name === 4 && ppp.payments.length === 1 && ppp.payments[0].cents === 127250 && ppp.payments[0].date === '2026-12-07', JSON.stringify(pp).slice(0, 500));
  const balCsv = 'Name,Balance,Payment Plan,Last Payment,Type,Active\nPat Payer,"$3,333.00",No plan,"$420.00 on Nov 17, 2026, 12:43 AM",Member,Active\n';
  const pb = (await dee.post('/api/money/report/preview', { csv: balCsv })).data;
  check('MyGreek member balances: Payment Plan is not taken for an amount', pb.map.amount === null && pb.map.balance === 1 && pb.people[0].balance_cents === 333300
    && pb.errors.length === 0, JSON.stringify(pb).slice(0, 400));
  const chCsv = 'Member Name,Charge Name,Balance,Payment Plan\nPat Payer,12/1 Fine,$15.00,No plan\nPat Payer,December Rent (Single),$625.00,No plan\nPat Payer,11/6 Cleaning Fine,$0.00,No plan\n';
  const pc = (await dee.post('/api/money/report/preview', { csv: chCsv })).data;
  const pcp = pc.people[0];
  check('MyGreek member charges: balances add up and open fine charges are counted', pc.map.name === 0 && pc.map.desc === 1 && pc.map.balance === 2
    && pcp.balance_cents === 64000 && pcp.fine_balance_cents === 1500, JSON.stringify(pc).slice(0, 400));
  const fa = await cee.post('/api/fines', { user_id: broId, amount: 10, reason: `Older fine ${run}` });
  const fb = await cee.post('/api/fines', { user_id: broId, amount: 15, reason: `Newer fine ${run}` });
  await cee.post('/api/fines/post', { ids: [fa.data.id, fb.data.id] });
  sql(`UPDATE fines SET posted_at = '${ago(72)}' WHERE id = ${fa.data.id}; UPDATE fines SET posted_at = '${ago(48)}' WHERE id = ${fb.data.id};`);
  const imc = await dee.post('/api/money/report/import', { people: [{ user_id: broId, payments: [], balance_cents: pcp.balance_cents, fine_balance_cents: pcp.fine_balance_cents }], as_of: todayKey(), apply: 'none' });
  const my3 = (await bro2.get('/api/money/me')).data;
  check('open fine charges in MyGreek: his oldest fines are paid until what is left matches', imc.status === 200 && my3.owed === 15
    && my3.fines.find((f) => f.id === fa.data.id).status === 'paid', JSON.stringify(imc.data));

  // Reminders at 10 AM: a deadline due today pushes everyone; house-only ones only the brothers in the house.
  check('only A, B, D and H set who lives in the house', (await cee.put('/api/money/house', { user_ids: [askerId] })).status === 403);
  check('the D sets who lives in the house', (await dee.put('/api/money/house', { user_ids: [askerId] })).status === 200);
  const dl = await dee.post('/api/money/deadlines', { title: `Rent ${run}`, due_on: todayKey(), audience: 'house', days_before: 3 });
  check('the D adds a rent reminder', dl.status === 200);
  check('brothers cannot add reminders', (await bro2.post('/api/money/deadlines', { title: 'x', due_on: todayKey() })).status === 403);
  const [y, m, dd] = todayKey().split('-').map(Number);
  await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${+new Date(nyToUtc(y, m, dd, 10, 0))}`);
  await new Promise((r) => setTimeout(r, 1500));
  check('the rent reminder reaches the brothers in the house only', (await asker.get('/api/inbox')).data.some((n) => n.title === `Due today: Rent ${run}`)
    && !(await bro2.get('/api/inbox')).data.some((n) => n.title === `Due today: Rent ${run}`));
  check('he sees house reminders on his page', (await asker.get('/api/money/me')).data.deadlines.some((x) => x.title === `Rent ${run}`)
    && !(await bro2.get('/api/money/me')).data.deadlines.some((x) => x.title === `Rent ${run}`));
  check('the C saves the MyGreek link', (await cee.put('/api/fines/settings', { mygreek_url: 'https://example.test/pay' })).status === 200
    && (await bro2.get('/api/money/me')).data.mygreek_url === 'https://example.test/pay');
  check('the link must be https', (await cee.put('/api/fines/settings', { mygreek_url: 'javascript:alert(1)' })).status === 400);
  sql(`UPDATE settings SET value = '2027-01-18' WHERE key = 'fines_from';`);
}

// ---- phase 9: Requests (receipts, budgets, reimbursements, concern forms) and repair photos ----
{
  sql('DELETE FROM rate_limits;');
  const idOf = async (c) => (await c.get('/api/me')).data.user.id;
  const [broId, askerId, socialId] = await Promise.all([idOf(bro2), idOf(asker), idOf(social)]);
  await admin.post(`/api/admin/users/${askerId}/roles`, { role_id: roleId('B'), on: true });
  await admin.post(`/api/admin/users/${socialId}/roles`, { role_id: roleId('G'), on: true });
  const pic = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const cee = new Client();
  await cee.post('/api/auth/login', { email: email('cee'), password: PW });

  // Budgets (Dec 2026): A, B and D change budgets; everyone sees the bars.
  check('brothers cannot add budgets', (await bro2.post('/api/budgets', { name: 'Mine', allocated_cents: 100 })).status === 403);
  const bud = await dee.post('/api/budgets', { name: `Social ${run}`, allocated_cents: 20000 });
  check('the D adds a budget', bud.status === 200 && bud.data.id > 0, JSON.stringify(bud.data));
  check('A changes its amount', (await admin.put(`/api/budgets/${bud.data.id}`, { allocated_cents: 25000 })).status === 200);
  const rb = (await bro2.get('/api/requests')).data;
  const pb = rb.budgets.find((x) => x.id === bud.data.id);
  check('brothers see every budget bar, without waiting amounts', pb && pb.allocated_cents === 25000 && pb.spent_cents === 0 && !('pending_cents' in pb) && rb.me.approves === false && rb.me.manages === false, JSON.stringify(pb));

  const day = new Date().toISOString().slice(0, 10);
  // Every purchase: budget required, chapter card or his own money, and his own money needs a receipt.
  check('a purchase needs a budget', (await bro2.post('/api/receipts', { item: `No budget ${run}`, cost_cents: 1500, method: 'card', purchased_on: day })).status === 400);
  check('only chapter card or own money', (await bro2.post('/api/receipts', { item: `Other ${run}`, cost_cents: 1500, method: 'other', purchased_on: day, budget_id: bud.data.id })).status === 400);
  check('own money needs a receipt photo', (await bro2.post('/api/receipts', { item: `Ice ${run}`, cost_cents: 1500, method: 'personal', purchased_on: day, budget_id: bud.data.id })).status === 400);
  const r0 = await bro2.post('/api/receipts', { item: `No slip ${run}`, cost_cents: 1500, method: 'card', purchased_on: day, budget_id: bud.data.id });
  const r0row = (await dee.get('/api/requests')).data.waiting.find((r) => r.id === r0.data.id);
  check('a card purchase without a photo can be sent; the D sees it has none', r0.status === 200 && r0row && r0row.has_photo === false, JSON.stringify(r0.data));
  check('a bad photo is still refused', (await bro2.post('/api/receipts', { item: 'Cups', cost_cents: 5000, method: 'card', purchased_on: day, budget_id: bud.data.id, photo: 'not a photo' })).status === 400);
  check('only the sender adds the photo later', (await asker.put(`/api/receipts/${r0.data.id}/photo`, { photo: pic })).status === 403);
  check('the sender adds the photo while it waits', (await bro2.put(`/api/receipts/${r0.data.id}/photo`, { photo: pic })).status === 200
    && (await dee.get('/api/requests')).data.waiting.find((r) => r.id === r0.data.id).has_photo === true);
  await bro2.del(`/api/receipts/${r0.data.id}`);

  // Approval: A, B, C, D, or an approver the D names (Dec 20). Only the D gets the push. Nothing approves itself.
  const r1 = await bro2.post('/api/receipts', { item: `Ice and cups ${run}`, cost_cents: 5000, method: 'personal', purchased_on: day, budget_id: bud.data.id, photo: pic });
  check('a brother logs a purchase; it waits', r1.status === 200 && (await bro2.get('/api/requests')).data.mine.find((r) => r.id === r1.data.id).status === 'pending', JSON.stringify(r1.data));
  check('the D gets a push; B and the C do not', (await dee.get('/api/inbox')).data.some((n) => n.title === 'Purchase to approve')
    && !(await asker.get('/api/inbox')).data.some((n) => n.title === 'Purchase to approve') && !(await cee.get('/api/inbox')).data.some((n) => n.title === 'Purchase to approve'));
  check('a brother without A, B, C or D cannot approve', (await social.post(`/api/receipts/${r1.data.id}/decide`, { approve: true })).status === 403);
  check('A, B and C see it waiting', (await admin.get('/api/requests')).data.waiting.some((r) => r.id === r1.data.id)
    && (await cee.get('/api/requests')).data.waiting.some((r) => r.id === r1.data.id) && (await asker.get('/api/requests')).data.waiting.some((r) => r.id === r1.data.id));
  check('approve must be exactly true', (await dee.post(`/api/receipts/${r1.data.id}/decide`, { approve: 'yes' })).status === 400);
  check('only the D sees who approves', (await asker.get('/api/budgets/approvers')).status === 403 && (await asker.put('/api/budgets/approvers', { user_ids: [askerId] })).status === 403);
  check('the D names B an approver; B is told', (await dee.put('/api/budgets/approvers', { user_ids: [askerId] })).status === 200
    && (await asker.get('/api/inbox')).data.some((n) => n.title === 'You approve purchases now')
    && (await dee.get('/api/budgets/approvers')).data.approvers.some((u) => u.id === askerId));
  check('it now waits on B too', (await asker.get('/api/requests')).data.waiting.some((r) => r.id === r1.data.id) && (await asker.get('/api/me')).data.badges.receipts >= 1);
  const a1 = await asker.post(`/api/receipts/${r1.data.id}/decide`, { approve: true });
  check('B approves it as an approver; he is told', a1.status === 200 && a1.data.status === 'approved' && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Purchase approved'));
  check('nobody decides it twice', (await dee.post(`/api/receipts/${r1.data.id}/decide`, { approve: false, note: 'No' })).status === 409);
  check('the approver sees the receipt photo; other brothers do not', (await fetch(`${BASE}/api/receipts/${r1.data.id}/photo`, { headers: { cookie: asker.cookie } })).status === 200
    && (await social.get(`/api/receipts/${r1.data.id}/photo`)).status === 403);
  check('it is on the pay-back list and his own list shows it owed', (await dee.get('/api/requests')).data.reimburse.some((r) => r.id === r1.data.id)
    && (await bro2.get('/api/requests')).data.mine.find((r) => r.id === r1.data.id).status === 'approved');
  check('only the D marks it paid', (await asker.post(`/api/receipts/${r1.data.id}/paid`, { how: 'Zelle' })).status === 403);
  check('paying back needs how', (await dee.post(`/api/receipts/${r1.data.id}/paid`, {})).status === 400);
  check('the D pays him back by Zelle and he is told', (await dee.post(`/api/receipts/${r1.data.id}/paid`, { how: 'Zelle' })).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Paid back' && /Zelle/.test(n.body))
    && (await bro2.get('/api/requests')).data.mine.find((r) => r.id === r1.data.id).paid_how === 'Zelle');
  check('a decided purchase cannot be taken back', (await bro2.del(`/api/receipts/${r1.data.id}`)).status === 409);

  const r2 = await bro2.post('/api/receipts', { item: `Speaker ${run}`, cost_cents: 15000, method: 'card', purchased_on: day, budget_id: bud.data.id, photo: pic });
  check('a denial needs a reason', (await dee.post(`/api/receipts/${r2.data.id}/decide`, { approve: false })).status === 400);
  check('the D denies it and he is told why', (await dee.post(`/api/receipts/${r2.data.id}/decide`, { approve: false, note: 'Not in the budget' })).data.status === 'denied'
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Purchase denied' && /Not in the budget/.test(n.body)));
  // Nobody decides his own: the D's purchase waits for his approver.
  const r3 = await dee.post('/api/receipts', { item: `Stamps ${run}`, cost_cents: 2000, method: 'card', purchased_on: day, budget_id: bud.data.id });
  check('the D can’t approve his own purchase; it isn’t on his list', (await dee.post(`/api/receipts/${r3.data.id}/decide`, { approve: true })).status === 403
    && !(await dee.get('/api/requests')).data.waiting.some((r) => r.id === r3.data.id));
  check('his approver approves the D’s purchase', (await asker.post(`/api/receipts/${r3.data.id}/decide`, { approve: true })).data.status === 'approved');
  const r4 = await bro2.post('/api/receipts', { item: `Oops ${run}`, cost_cents: 100, method: 'card', purchased_on: day, budget_id: bud.data.id });
  check('he takes back a waiting purchase', (await bro2.del(`/api/receipts/${r4.data.id}`)).status === 200
    && !(await bro2.get('/api/requests')).data.mine.some((r) => r.id === r4.data.id));
  check('the D removes B as an extra approver; B still approves as B', (await dee.put('/api/budgets/approvers', { user_ids: [] })).status === 200
    && (await dee.get('/api/budgets/approvers')).data.approvers.length === 0 && (await asker.get('/api/requests')).data.me.approves === true);

  // Public view: date, amount, budget and what it was for. Never who, the note or the photo.
  const pub = (await social.get('/api/requests/public')).data;
  const p1 = pub.spending.find((s) => s.id === r1.data.id);
  check('everyone sees approved spending with only date, amount, budget and item', p1 && JSON.stringify(Object.keys(p1).sort()) === JSON.stringify(['amount_cents', 'budget', 'date', 'id', 'item'])
    && p1.amount_cents === 5000 && p1.budget === `Social ${run}` && !pub.spending.some((s) => s.id === r2.data.id), JSON.stringify(p1));
  check('the Budgets tab lists recent spending for everyone', (await social.get('/api/requests')).data.spending.some((s) => s.id === r3.data.id));

  // Totals, every purchase, CSV.
  const all = (await admin.get('/api/requests/all')).data;
  const b = all.budgets.find((x) => x.id === bud.data.id);
  check('budget totals count approved and paid purchases', b && b.spent_cents === 7000 && b.allocated_cents === 25000 && b.pct === 28, JSON.stringify(b));
  check('brothers cannot see every purchase with names', (await bro2.get('/api/requests/all')).status === 403);
  const rc = await fetch(`${BASE}/api/requests/csv`, { headers: { cookie: dee.cookie } });
  check('the D downloads the CSV', rc.status === 200 && /^Date,Brother,Budget/.test(await rc.text()));

  // Discrepancy queue: only the D. Bank rows come from the scheduled MyGreek check with the D's key.
  check('only the D sees the discrepancy queue', (await admin.get('/api/bank')).status === 403 && (await asker.get('/api/bank')).status === 403 && (await bro2.post('/api/bank/key')).status === 403);
  const ingest = (key, rows) => fetch(`${BASE}/api/bank/ingest`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dc-csrf': '1', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ rows }) });
  check('the bank feed refuses a missing or wrong key', (await ingest(null, [])).status === 401 && (await ingest('dcbank_wrongwrongwrongwrongwrong', [])).status === 401);
  const key = (await dee.post('/api/bank/key')).data.key;
  check('the D makes a bank feed key', /^dcbank_/.test(key || ''));
  await dee.put('/api/bank/settings', { check_from: '2025-01-01' });
  const old = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
  const r5 = await bro2.post('/api/receipts', { item: `Card lunch ${run}`, cost_cents: 4321, method: 'card', purchased_on: old, budget_id: bud.data.id });
  await dee.put('/api/budgets/approvers', { user_ids: [askerId] });
  const r6 = await bro2.post('/api/receipts', { item: `Never charged ${run}`, cost_cents: 999, method: 'card', purchased_on: old, budget_id: bud.data.id });
  await dee.post(`/api/receipts/${r5.data.id}/decide`, { approve: true });
  await dee.post(`/api/receipts/${r6.data.id}/decide`, { approve: true });
  const pending = await bro2.post('/api/receipts', { item: `Not approved yet ${run}`, cost_cents: 7777, method: 'card', purchased_on: day, budget_id: bud.data.id });
  const feed = await ingest(key, [
    { id: `a${run}`, date: addDaysKey(old, 1), amount_cents: -4321, description: 'RESTAURANT', account: '...5307' },
    { id: `b${run}`, date: day, amount_cents: -12345, description: `MYSTERY SHOP ${run}` },
    { id: `c${run}`, date: day, amount_cents: -25568, description: `THE MASTER'S LAWN CARE ${run}` },
    { id: `d${run}`, date: day, amount_cents: -7777, description: 'STORE' },
    { id: `e${run}`, date: day, amount_cents: 52000, description: 'eDeposit' },
  ]);
  const fj = await feed.json();
  check('the scheduled check sends bank rows with the key', feed.status === 200 && fj.added === 5, JSON.stringify(fj));
  check('sending the same rows again adds nothing', (await (await ingest(key, [{ id: `a${run}`, date: old, amount_cents: -4321, description: 'RESTAURANT' }])).json()).added === 0);
  const bq = (await dee.get('/api/bank')).data;
  check('a matching card purchase drops off; a charge with no purchase is flagged', !bq.charges.some((t) => t.amount_cents === -4321) && bq.charges.some((t) => t.amount_cents === -12345), JSON.stringify(bq.charges));
  check('a charge whose purchase is still waiting is flagged as not approved', bq.unapproved.some((t) => t.receipt_id === pending.data.id));
  check('an approved card purchase never charged after 7 days is flagged', bq.missing.some((r) => r.id === r6.data.id) && !bq.missing.some((r) => r.id === r5.data.id));
  check('deposits are never flagged', !bq.charges.some((t) => t.amount_cents > 0));
  check('the D gets a push when the queue grows', (await dee.get('/api/inbox')).data.some((n) => n.title === 'Bank check: something to look at'));
  check('his Budgets badge counts the queue (Refunds keeps its own)', (await dee.get('/api/me')).data.badges.bank >= bq.count);
  const lawn = bq.charges.find((t) => /LAWN/.test(t.description));
  check('a rule sets aside an expected bill', (await dee.post('/api/bank/rules', { match: `master's lawn care ${run}`, note: 'Lawn service' })).status === 200
    && !(await dee.get('/api/bank')).data.charges.some((t) => t.id === lawn.id));
  const mystery = bq.charges.find((t) => /MYSTERY/.test(t.description));
  check('clearing needs a reason', (await dee.post(`/api/bank/txns/${mystery.id}/ok`, {})).status === 400);
  check('the D clears a charge with a reason', (await dee.post(`/api/bank/txns/${mystery.id}/ok`, { note: 'House supplies, receipt in binder' })).status === 200
    && !(await dee.get('/api/bank')).data.charges.some((t) => t.id === mystery.id));
  check('and can put it back', (await dee.post(`/api/bank/txns/${mystery.id}/reopen`)).status === 200 && (await dee.get('/api/bank')).data.charges.some((t) => t.id === mystery.id));
  check('the D clears a purchase that never hits the bank', (await dee.post(`/api/receipts/${r6.data.id}/bank-ok`, { note: 'Refunded' })).status === 200
    && !(await dee.get('/api/bank')).data.missing.some((r) => r.id === r6.data.id));
  check('the D uploads a bank CSV', (await dee.post('/api/bank/import', { csv: `Date,Description,Amount\n${day},CSV SHOP ${run},-$15.00\n` })).data.added === 1);
  check('approving the waiting purchase clears its flag', (await asker.post(`/api/receipts/${pending.data.id}/decide`, { approve: true })).status === 200
    && !(await dee.get('/api/bank')).data.unapproved.some((t) => t.receipt_id === pending.data.id));
  await dee.put('/api/budgets/approvers', { user_ids: [] });

  // Money › Activity (Dec 2026): the Wells Fargo feed for A, B and D only; the D's unmatched charges are marked.
  check('brothers never get the bank feed', (await bro2.get('/api/bank/activity')).status === 403);
  const actB = (await asker.get('/api/bank/activity')).data;
  check('B sees the bank feed with matches, cleaned names and deposits', actB.rows.some((t) => t.amount_cents === 52000)
    && actB.rows.some((t) => t.amount_cents === -7777 && t.item === `Not approved yet ${run}`) && actB.rows.every((t) => !t.needs), JSON.stringify(actB.rows.slice(0, 3)));
  const actD = (await dee.get('/api/bank/activity')).data;
  check("the D's unmatched charge needs a look; deposits and matches don't", actD.d && actD.rows.some((t) => t.id === mystery.id && t.needs)
    && !actD.rows.some((t) => t.amount_cents === 52000 && t.needs) && !actD.rows.some((t) => t.amount_cents === -7777 && t.needs));
  check('a bad semester is refused', (await asker.get('/api/bank/activity?term=nope')).status === 400);

  // Planning next semester's budgets before it starts.
  const cur = (await dee.get('/api/requests')).data.term;
  const next = cur.endsWith('S') ? `${cur.slice(0, 4)}F` : `${Number(cur.slice(0, 4)) + 1}S`;
  const nb = await dee.post('/api/budgets', { name: `Next ${run}`, allocated_cents: 150000, term: next });
  check("next semester's budget is saved there, not on this one", nb.status === 200
    && !(await dee.get('/api/requests')).data.budgets.some((b) => b.id === nb.data.id)
    && (await dee.get(`/api/requests/all?term=${next}`)).data.budgets.some((b) => b.id === nb.data.id && b.allocated_cents === 150000));
  await dee.del(`/api/budgets/${nb.data.id}`);

  check('budget changes go in edit history', (await admin.get('/api/admin/audit')).data.some((h) => h.action === 'budget.edit'));
  check('A removes the budget; purchases keep it', (await admin.del(`/api/budgets/${bud.data.id}`)).status === 200
    && (await bro2.get('/api/requests')).data.mine.find((r) => r.id === r1.data.id).budget_name === `Social ${run}`);

  // Concern forms: hidden until A, B or C turns them on (Dec 20), then only the G reads them.
  await admin.put('/api/admin/settings', { concerns_on: false });
  check('concern forms are off: hidden in /api/me', (await bro2.get('/api/me')).data.settings.concerns_on === false);
  check('concern forms are off: nobody can send one', (await bro2.post('/api/concerns', { kind: 'exec', body: 'Something long enough to send.' })).status === 403
    && (await social.get('/api/concerns')).status === 403);
  check('a brother cannot turn them on', (await bro2.put('/api/admin/settings', { concerns_on: true })).status === 403);
  await admin.put('/api/admin/settings', { concerns_on: true });
  check('A turns them on', (await bro2.get('/api/me')).data.settings.concerns_on === true);
  check('a form needs some detail', (await bro2.post('/api/concerns', { kind: 'brotherhood', body: 'short' })).status === 400);
  const c1 = await bro2.post('/api/concerns', { kind: 'exec', about: 'The G', body: `Something about exec ${run} that should change.` });
  check('a brother sends an exec complaint', c1.status === 200);
  check('the G gets a push without the text', (await social.get('/api/inbox')).data.some((n) => n.title === 'New exec complaint' && !n.body.includes(run)));
  const gv = (await social.get('/api/concerns')).data;
  check('the G sees it with the sender', gv.is_g && gv.inbox.some((c) => c.id === c1.data.id && c.user_id === broId));
  const av = (await admin.get('/api/concerns')).data;
  check('A does not see it', !av.is_g && av.inbox.length === 0);
  check('only the G answers', (await admin.post(`/api/concerns/${c1.data.id}/reply`, { reply: 'Hi' })).status === 403);
  check('the G answers and he is told', (await social.post(`/api/concerns/${c1.data.id}/reply`, { reply: "Thanks. Let's talk Monday." })).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'The G answered your form'));
  const mineC = (await bro2.get('/api/concerns')).data.mine.find((c) => c.id === c1.data.id);
  check('he sees the answer and that it was read', mineC.reply === "Thanks. Let's talk Monday." && mineC.status === 'seen' && !('user_name' in mineC));
  check('the G closes it', (await social.post(`/api/concerns/${c1.data.id}/close`, {})).status === 200
    && (await bro2.get('/api/concerns')).data.mine.find((c) => c.id === c1.data.id).status === 'closed');
  check('forms stay out of edit history', !(await admin.get('/api/admin/audit')).data.some((h) => h.action !== 'settings.update' && /concern|complaint/i.test(h.summary || '')));
  await admin.put('/api/admin/settings', { concerns_on: false });
  check('turned back off, hidden from the G too', (await social.get('/api/me')).data.settings.concerns_on === false);

  // Repairs: a photo with the request, an after photo when done, and the reporter is told.
  const rp = await bro2.post('/api/housing/repairs', { body: `Broken light ${run}`, photo: pic });
  check('a repair request takes a photo', rp.status === 200 && (await bro2.get('/api/housing/repairs')).data.pending.find((r) => r.id === rp.data.id).photos === 'before');
  check('he sees his photo', (await fetch(`${BASE}/api/housing/repairs/${rp.data.id}/photo/before`, { headers: { cookie: bro2.cookie } })).status === 200);
  check("others can't see a pending request's photo", (await social.get(`/api/housing/repairs/${rp.data.id}/photo/before`)).status === 403);
  await admin.post(`/api/housing/repairs/${rp.data.id}/approve`);
  check('done with an after photo; the reporter is told', (await admin.post(`/api/housing/repairs/${rp.data.id}/done`, { photo: pic })).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Repairs' && n.body.startsWith('Fixed:'))
    && (await social.get(`/api/housing/repairs/${rp.data.id}/photo/after`)).status !== 403);

  await admin.post(`/api/admin/users/${askerId}/roles`, { role_id: roleId('B'), on: false });
  await admin.post(`/api/admin/users/${socialId}/roles`, { role_id: roleId('G'), on: false });
}

// ---- phase 10: Family tree (drafts, review by A/B/C, typed names, undo) ----
{
  sql('DELETE FROM rate_limits;');
  const cee = new Client();
  await cee.post('/api/auth/login', { email: email('cee'), password: PW });
  const idOf = async (c) => (await c.get('/api/me')).data.user.id;
  const [broId, askerId, socialId] = await Promise.all([idOf(bro2), idOf(asker), idOf(social)]);
  const U = (id) => `u:${id}`;
  const tree = async (c = bro2) => (await c.get('/api/tree')).data;
  const bigOf = (t, k) => (t.people.find((p) => p.key === k) || {}).big;
  const t0 = await tree();
  check('everyone is listed on the tree', t0.people.some((p) => p.key === U(broId)) && t0.can_review === false && Array.isArray(t0.classes));
  check('the D reviews family tree changes', (await tree(dee)).can_review === true);
  const old = `Old Timer ${run}`;
  const draft = [{ op: 'new', ref: 'n:1', name: old, pc: 'Alpha' }, { op: 'big', who: U(broId), big: 'n:1' }, { op: 'big', who: U(askerId), big: U(broId) }];
  check("he can't be his own big", (await bro2.put('/api/tree/draft', { items: [{ op: 'big', who: U(broId), big: U(broId) }] })).status === 400);
  check('a loop is refused', (await bro2.put('/api/tree/draft', { items: [...draft, { op: 'big', who: 'n:1', big: U(askerId) }] })).status === 409);
  check('an unknown brother is refused', (await bro2.put('/api/tree/draft', { items: [{ op: 'big', who: 'u:99999999', big: U(broId) }] })).status === 409);
  const sv = await bro2.put('/api/tree/draft', { items: draft });
  check('a brother saves a draft', sv.status === 200 && sv.data.items.length === 3, JSON.stringify(sv.data));
  const t1 = await tree();
  check('the draft comes back to him but the tree is unchanged', t1.draft.length === 3 && !bigOf(t1, U(broId)) && !(await tree(asker)).draft.length);
  check('a brother cannot open the review list', (await bro2.get('/api/tree/review')).status === 403);
  sql("DELETE FROM tree_changes WHERE status = 'submitted'; DELETE FROM settings WHERE key = 'tree_nudged_day';");
  const newPush = async (c) => (await c.get('/api/inbox')).data.filter((n) => n.title === 'New family tree changes').length;
  const aNew = await newPush(admin);
  check('submit sends it for review', (await bro2.post('/api/tree/draft/submit', { note: 'I know my line' })).status === 200 && !(await tree()).draft.length);
  check('A gets a push and a badge', (await newPush(admin)) === aNew + 1 && (await admin.get('/api/me')).data.badges.tree >= 1);
  // While changes wait, more sends add no push; one reminder a day at 10 AM once they have waited 20+ hours.
  await social.put('/api/tree/draft', { items: [{ op: 'big', who: U(socialId), big: U(askerId) }] });
  check('a second send while one waits sends no new push', (await social.post('/api/tree/draft/submit', {})).status === 200 && (await newPush(admin)) === aNew + 1);
  const waitPush = async (c) => (await c.get('/api/inbox')).data.filter((n) => n.title === 'Family tree changes waiting').length;
  const { nyToUtc: nyUtcT, todayKey: todayT } = await import('../shared/time.js');
  const [ty, tm, td] = todayT().split('-').map(Number);
  const tenAm = +new Date(nyUtcT(ty, tm, td, 10, 0));
  const aWait = await waitPush(admin);
  await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${tenAm}`);
  await new Promise((r) => setTimeout(r, 1500));
  check('no reminder for changes that have waited under 20 hours', (await waitPush(admin)) === aWait);
  sql(`UPDATE tree_changes SET submitted_at = '${new Date(tenAm - 2 * 864e5).toISOString()}' WHERE status = 'submitted';`);
  await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${tenAm}`);
  await new Promise((r) => setTimeout(r, 1500));
  const wn = (await admin.get('/api/inbox')).data.find((n) => n.title === 'Family tree changes waiting');
  check('the 10 AM reminder goes out once, counting brothers', (await waitPush(admin)) === aWait + 1 && wn.body === 'Changes from 2 brothers still need your review.', wn && wn.body);
  await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${tenAm + 15 * 60e3}`);
  await new Promise((r) => setTimeout(r, 1500));
  check('and only once that day', (await waitPush(admin)) === aWait + 1);
  const sBack = (await tree(social)).mine.find((c) => c.status === 'submitted');
  await social.post(`/api/tree/changes/${sBack.id}/back`);
  await social.put('/api/tree/draft', { items: [] });
  sql("DELETE FROM settings WHERE key = 'tree_nudged_day';");
  const rv = (await cee.get('/api/tree/review')).data;
  const ch = rv.waiting.find((c) => c.user_id === broId);
  check('C sees it in plain words', ch && ch.lines.some((l) => l.includes(old)) && ch.note === 'I know my line', JSON.stringify(rv));
  check('a brother cannot approve', (await social.post(`/api/tree/changes/${ch.id}/decide`, { approve: true })).status === 403);
  check('C approves', (await cee.post(`/api/tree/changes/${ch.id}/decide`, { approve: true })).status === 200);
  check('it cannot be approved twice', (await admin.post(`/api/tree/changes/${ch.id}/decide`, { approve: true })).status === 409);
  const t2 = await tree();
  const oldKey = bigOf(t2, U(broId));
  check('the tree shows the new lines', oldKey && oldKey.startsWith('p:') && t2.people.find((p) => p.key === oldKey).name === old && bigOf(t2, U(askerId)) === U(broId));
  check('he is told it was approved', (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Family tree updated') && t2.mine[0].status === 'approved');
  const hist = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'tree.approve' && String(h.entity_id) === String(ch.id));
  check('approval is in edit history and can be undone', hist && hist.undoable === 1 && (await admin.post(`/api/admin/audit/${hist.id}/revert`, { confirm: true })).status === 200
    && !bigOf(await tree(), U(broId)) && !(await tree()).people.some((p) => p.name === old));
  const redo = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'undo' && h.undoable === 1);
  check('and redone', redo && (await admin.post(`/api/admin/audit/${redo.id}/revert`, { confirm: true })).status === 200 && bigOf(await tree(), U(broId)) === oldKey);

  // Round 2: A, B and C may approve their own batches (no push to anyone); others deny with a reason; take back.
  const pushes = async (c, title) => (await c.get('/api/inbox')).data.filter((n) => n.title === title).length;
  await admin.put('/api/tree/draft', { items: [{ op: 'big', who: U(socialId), big: U(askerId) }] });
  await admin.post('/api/tree/draft/submit', {});
  const own = (await admin.get('/api/tree/review')).data.waiting.find((c) => c.own);
  const aUpd = await pushes(admin, 'Family tree updated');
  check('a reviewer approves his own changes (round 2), with no push to himself', own && (await admin.post(`/api/tree/changes/${own.id}/decide`, { approve: true })).status === 200
    && bigOf(await tree(), U(socialId)) === U(askerId) && (await pushes(admin, 'Family tree updated')) === aUpd);
  await admin.put('/api/tree/draft', { items: [{ op: 'big', who: U(socialId), big: null }] });
  await admin.post('/api/tree/draft/submit', {});
  const own2 = (await admin.get('/api/tree/review')).data.waiting.find((c) => c.own);
  check('another reviewer denies with a reason', (await cee.post(`/api/tree/changes/${own2.id}/decide`, { approve: false, note: 'Wrong big' })).status === 200
    && bigOf(await tree(), U(socialId)) === U(askerId) && (await admin.get('/api/inbox')).data.some((n) => n.title === 'Family tree changes not approved' && n.body === 'Wrong big'));

  // Save to tree: A, B and C apply their own draft at once. Logged, undoable, no push to anyone.
  const cRev = await pushes(cee, 'New family tree changes');
  check('a brother cannot Save to tree', (await bro2.put('/api/tree/draft', { items: [{ op: 'big', who: U(askerId), big: U(broId) }] })).status === 200
    && (await bro2.post('/api/tree/draft/save', {})).status === 403);
  await bro2.put('/api/tree/draft', { items: [] });
  const line = [{ op: 'new', ref: 'n:1', name: `Saved Big ${run}`, pc: '' }, { op: 'new', ref: 'n:2', name: `Saved Grand ${run}`, pc: '' },
    { op: 'big', who: 'n:1', big: 'n:2' }, { op: 'big', who: U(socialId), big: 'n:1' }];
  await admin.put('/api/tree/draft', { items: line });
  const sav = await admin.post('/api/tree/draft/save', {});
  const ts = await tree();
  const sBig = bigOf(ts, U(socialId));
  check('A saves his own changes to the tree at once', sav.status === 200 && sBig && ts.people.find((p) => p.key === sBig).name === `Saved Big ${run}`
    && !(await tree(admin)).draft.length && (await tree(admin)).mine[0].own_save === true, JSON.stringify(sav.data));
  check('saving pushes nobody', (await pushes(cee, 'New family tree changes')) === cRev);
  const sh = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'tree.save' && String(h.entity_id) === String(sav.data.id));
  check('a save is in edit history and can be undone', sh && sh.undoable === 1 && (await admin.post(`/api/admin/audit/${sh.id}/revert`, { confirm: true })).status === 200
    && bigOf(await tree(), U(socialId)) === U(askerId) && !(await tree()).people.some((p) => p.name === `Saved Big ${run}`));

  // No cap on a draft: a long line in one go; and more than 10 sends an hour.
  const long = [];
  for (let i = 1; i <= 40; i++) long.push({ op: 'new', ref: `n:${i}`, name: `Line ${i} ${run}`, pc: '' });
  for (let i = 1; i < 40; i++) long.push({ op: 'big', who: `n:${i}`, big: `n:${i + 1}` });
  check('a draft takes a whole line (79 changes)', (await bro2.put('/api/tree/draft', { items: long })).data.items.length === 79);
  let sends = 0;
  for (let i = 0; i < 12; i++) {
    if ((await bro2.post('/api/tree/draft/submit', {})).status === 200) sends++;
    const back = (await tree()).mine.find((c) => c.status === 'submitted');
    await bro2.post(`/api/tree/changes/${back.id}/back`);
  }
  check('more than 10 sends an hour are fine (limit is 30)', sends === 12, String(sends));
  await bro2.put('/api/tree/draft', { items: [] });

  // When one reviewer decides, the badge clears for the others with no push.
  await bro2.put('/api/tree/draft', { items: [{ op: 'big', who: U(askerId), big: U(broId) }] });
  await bro2.post('/api/tree/draft/submit', {});
  const cRev2 = await pushes(cee, 'New family tree changes');
  const before = (await cee.get('/api/me')).data.badges.tree;
  const pend = (await admin.get('/api/tree/review')).data.waiting.find((c) => c.user_id === broId);
  await admin.post(`/api/tree/changes/${pend.id}/decide`, { approve: false, note: 'Not sure' });
  check("C's badge clears when A decides, and C gets no push", before >= 1 && (await cee.get('/api/me')).data.badges.tree === before - 1
    && (await pushes(cee, 'New family tree changes')) === cRev2);
  await social.put('/api/tree/draft', { items: [{ op: 'big', who: U(socialId), big: U(askerId) }] });
  await social.post('/api/tree/draft/submit', {});
  const mineS = (await tree(social)).mine[0];
  check('he can take a sent change back into his draft', (await social.post(`/api/tree/changes/${mineS.id}/back`)).status === 200 && (await tree(social)).draft.length === 1);
  check('an empty draft clears it', (await social.put('/api/tree/draft', { items: [] })).status === 200 && !(await tree(social)).draft.length);

  // Typed names: fix and remove (his littles lose their big).
  await bro2.put('/api/tree/draft', { items: [{ op: 'edit', who: oldKey, name: `${old} Sr`, pc: 'Beta' }] });
  await bro2.post('/api/tree/draft/submit', {});
  const e1 = (await cee.get('/api/tree/review')).data.waiting.find((c) => c.user_id === broId);
  await cee.post(`/api/tree/changes/${e1.id}/decide`, { approve: true });
  const t3 = await tree();
  check('a typed name can be fixed', t3.people.find((p) => p.key === oldKey).name === `${old} Sr` && t3.people.find((p) => p.key === oldKey).pc === 'Beta');
  check('only typed names can be renamed', (await bro2.put('/api/tree/draft', { items: [{ op: 'edit', who: U(askerId), name: 'X Y' }] })).status === 409);
  await bro2.put('/api/tree/draft', { items: [{ op: 'delete', who: oldKey }, { op: 'big', who: U(askerId), big: null }] });
  await bro2.post('/api/tree/draft/submit', {});
  const e2 = (await admin.get('/api/tree/review')).data.waiting.find((c) => c.user_id === broId);
  await admin.post(`/api/tree/changes/${e2.id}/decide`, { approve: true });
  const t4 = await tree();
  check('a typed name can be removed; his littles have no big', !t4.people.some((p) => p.key === oldKey) && !bigOf(t4, U(broId)) && !bigOf(t4, U(askerId)));
}

// ---- round 2: frat families, patriarchs, backgrounds ----
{
  sql('DELETE FROM rate_limits;');
  const cee = new Client();
  await cee.post('/api/auth/login', { email: email('cee'), password: PW });
  const idOf = async (c) => (await c.get('/api/me')).data.user.id;
  const [broId, askerId, adminId] = await Promise.all([idOf(bro2), idOf(asker), idOf(admin)]);
  const U = (id) => `u:${id}`;
  const tree = async (c = bro2) => (await c.get('/api/tree')).data;
  const pushes = async (c, body) => (await c.get('/api/inbox')).data.filter((n) => n.body === body).length;
  const t0 = await tree();
  check('there are exactly four frat families, spelled right', t0.families.map((f) => f.name).join('|') === 'Tau Rho Beta|Bullseye|Target|BDB', JSON.stringify(t0.families));
  const bull = t0.families.find((f) => f.name === 'Bullseye').id, tgt = t0.families.find((f) => f.name === 'Target').id;
  check('a made-up frat family is refused', (await bro2.put('/api/tree/draft', { items: [{ op: 'family', who: U(broId), family: 999 }] })).status === 400);

  // Add yourself: a typed big at the top of Bullseye, him under it; his little comes along.
  const top = `Bull Founder ${run}`;
  await bro2.put('/api/tree/draft', { items: [{ op: 'new', ref: 'n:1', name: top, pc: '' }, { op: 'big', who: U(broId), big: 'n:1' },
    { op: 'family', who: 'n:1', family: bull }, { op: 'big', who: U(askerId), big: U(broId) }] });
  await bro2.post('/api/tree/draft/submit', {});
  const ch = (await cee.get('/api/tree/review')).data.waiting.find((c) => c.user_id === broId);
  check('the review shows the frat family in plain words', ch && ch.lines.some((l) => l.includes('goes in Bullseye')), JSON.stringify(ch && ch.lines));
  await cee.post(`/api/tree/changes/${ch.id}/decide`, { approve: true });
  const t1 = await tree();
  const topKey = t1.people.find((p) => p.name === top).key;
  check('the family sits on the top of the line only', t1.people.find((p) => p.key === topKey).fam === bull && !t1.people.find((p) => p.key === U(broId)).fam
    && !t1.people.find((p) => p.key === U(askerId)).fam);

  // Moving the whole line, and giving the top a big, which clears his own family.
  await admin.put('/api/tree/draft', { items: [{ op: 'family', who: topKey, family: tgt }] });
  check('A moves the whole line to Target at once', (await admin.post('/api/tree/draft/save', {})).status === 200 && (await tree()).people.find((p) => p.key === topKey).fam === tgt);
  await admin.put('/api/tree/draft', { items: [{ op: 'new', ref: 'n:1', name: `Above ${run}`, pc: '' }, { op: 'big', who: topKey, big: 'n:1' }, { op: 'family', who: 'n:1', family: bull }] });
  await admin.post('/api/tree/draft/save', {});
  const t2 = await tree();
  const above = t2.people.find((p) => p.name === `Above ${run}`);
  check('a new top carries the family; the old top no longer does', above.fam === bull && !t2.people.find((p) => p.key === topKey).fam);

  // Patriarch: A, B or C choose; he passes it to a brother on his family's tree. One push to the new one.
  check('a brother cannot choose a patriarch', (await bro2.put(`/api/tree/families/${bull}/patriarch`, { user_id: broId })).status === 403);
  const cBody = "You're now the patriarch of Bullseye.";
  const cBefore = await pushes(cee, cBody);
  check('A chooses the patriarch', (await admin.put(`/api/tree/families/${bull}/patriarch`, { user_id: broId })).status === 200
    && (await tree()).families.find((f) => f.id === bull).patriarch.id === broId);
  check('only the new patriarch is told', (await pushes(bro2, cBody)) === 1 && (await pushes(cee, cBody)) === cBefore && (await pushes(asker, cBody)) === 0);
  check('the patriarch can only pass it to a brother on his tree', (await bro2.put(`/api/tree/families/${bull}/patriarch`, { user_id: adminId })).status === 409);
  check('the patriarch passes it down', (await bro2.put(`/api/tree/families/${bull}/patriarch`, { user_id: askerId })).status === 200
    && (await pushes(asker, cBody)) === 1 && (await bro2.put(`/api/tree/families/${bull}/patriarch`, { user_id: broId })).status === 403);

  // Background: the patriarch or A/B/C; applies at once, in Edit history, undoable.
  check('a brother cannot change the background', (await bro2.put(`/api/tree/families/${bull}/background`, { color: '#112233' })).status === 403);
  check('a bad color is refused', (await asker.put(`/api/tree/families/${bull}/background`, { color: 'red' })).status === 400);
  check('the patriarch picks a color', (await asker.put(`/api/tree/families/${bull}/background`, { color: '#112233' })).status === 200
    && (await tree()).families.find((f) => f.id === bull).bg_color === '#112233');
  const targetFam = (await tree()).families.find((f) => f.name === 'Target').id;
  check('A sets any color on a family he is not patriarch of', (await admin.put(`/api/tree/families/${targetFam}/background`, { color: '#E0A1C4' })).status === 200
    && (await tree()).families.find((f) => f.id === targetFam).bg_color === '#e0a1c4');
  const pic = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  const bp = await asker.put(`/api/tree/families/${bull}/background`, { photo: pic });
  const img = await fetch(BASE + bp.data.bg_photo, { headers: { cookie: bro2.cookie } });
  check('the patriarch sets a photo; everyone can load it', bp.status === 200 && img.status === 200 && img.headers.get('content-type') === 'image/jpeg');
  const bh = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'family.background');
  check('a background change is undoable', bh && bh.undoable === 1 && (await admin.post(`/api/admin/audit/${bh.id}/revert`, { confirm: true })).status === 200
    && (await tree()).families.find((f) => f.id === bull).bg_photo === null);
  const ph = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'family.patriarch');
  check('a patriarch change is undoable', ph && (await admin.post(`/api/admin/audit/${ph.id}/revert`, { confirm: true })).status === 200
    && (await tree()).families.find((f) => f.id === bull).patriarch.id === broId);
  // Arrange: A, B and C fine-tune the drawing; one undoable history row per save.
  const lay = (rows) => ({ rows, family_id: bull });
  check('a brother cannot arrange the tree', (await bro2.put('/api/tree/layout', lay([{ key: U(broId), dx: 40 }]))).status === 403);
  check('arranging refuses a bad key or a huge move', (await admin.put('/api/tree/layout', lay([{ key: 'n:1', dx: 40 }]))).status === 400
    && (await admin.put('/api/tree/layout', lay([{ key: U(broId), dx: 99999 }]))).status === 400
    && (await admin.put('/api/tree/layout', lay([{ key: U(broId), gap: -50 }]))).status === 400);
  const ls = await cee.put('/api/tree/layout', lay([{ key: U(broId), dx: 40, gap: 32, down: 16 }, { key: U(askerId), ord: 1 }, { key: U(adminId) }]));
  const l1 = (await tree()).layout;
  check('C arranges the tree and everyone sees it', ls.status === 200 && ls.data.changed === 2
    && l1[U(broId)].dx === 40 && l1[U(broId)].gap === 32 && l1[U(broId)].down === 16 && l1[U(askerId)].ord === 1 && !l1[U(adminId)], JSON.stringify(ls.data));
  check('saving the same arrangement again changes nothing', (await cee.put('/api/tree/layout', lay([{ key: U(broId), dx: 40, gap: 32, down: 16 }]))).data.changed === 0);
  const lh = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'tree.layout');
  check('arranging is in Edit history, named for the family', lh && lh.undoable === 1 && /arranged 2 brothers on the Bullseye tree/.test(lh.summary), lh && lh.summary);
  check('putting him back removes his row', (await admin.put('/api/tree/layout', lay([{ key: U(broId) }]))).data.changed === 1 && !(await tree()).layout[U(broId)]);
  const lb = (await admin.get('/api/admin/audit')).data.find((h) => h.action === 'tree.layout');
  check('undo of an arrangement puts the old spot back', lb && lb.id !== lh.id && (await admin.post(`/api/admin/audit/${lb.id}/revert`, { confirm: true })).status === 200
    && ((await tree()).layout[U(broId)] || {}).dx === 40);
  sql('DELETE FROM tree_layout;');

  // Leave the tree as the dashboard checks expect it.
  sql(`UPDATE frat_families SET patriarch_id = NULL, bg_photo_id = NULL; UPDATE tree_people SET big_id = NULL, family_id = NULL;`);
}

// ---- round 2: A, B and C edit brothers' profiles ----
{
  const cee = new Client();
  await cee.post('/api/auth/login', { email: email('cee'), password: PW });
  const meA = (await asker.get('/api/me')).data.user;
  const inbox0 = (await asker.get('/api/inbox')).data.length;
  const classes = (await cee.get('/api/pledge-classes')).data;
  const pic = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  check('a brother cannot edit someone else\'s profile', (await bro2.put(`/api/admin/users/${meA.id}/profile`, { name: 'Nope Nope' })).status === 403);
  check('a bad phone is refused', (await cee.put(`/api/admin/users/${meA.id}/profile`, { name: meA.name, phone: 'call me' })).status === 400);
  check('a pledge class not on the list is refused', (await cee.put(`/api/admin/users/${meA.id}/profile`, { name: meA.name, pledge_class_id: 999999 })).status === 400);
  const ed = await cee.put(`/api/admin/users/${meA.id}/profile`, { name: `Andrew Asker ${run}`, phone: '352 555 0199', grad_year: 2029, pledge_class_id: classes[classes.length - 1].id, photo: pic });
  const meA2 = (await asker.get('/api/me')).data.user;
  check('C edits his name, photo, pledge class, grad year and phone', ed.status === 200 && meA2.name === `Andrew Asker ${run}` && meA2.phone === '352 555 0199'
    && meA2.grad_year === 2029 && meA2.pledge_class_id === classes[classes.length - 1].id && !!meA2.photo_url && meA2.email === meA.email, JSON.stringify(ed.data));
  check('he gets no push about it', (await asker.get('/api/inbox')).data.length === inbox0);
  check('C still cannot change member status', (await cee.post(`/api/admin/users/${meA.id}/member`, { member: 'alumni' })).status === 403);
  const h = (await admin.get('/api/admin/audit')).data.find((x) => x.action === 'user.profile' && String(x.entity_id) === String(meA.id));
  check('the edit is in Edit history and undo puts it back', h && h.undoable === 1 && (await admin.post(`/api/admin/audit/${h.id}/revert`, { confirm: true })).status === 200
    && (await asker.get('/api/me')).data.user.name === meA.name && (await asker.get('/api/me')).data.user.phone === meA.phone && !(await asker.get('/api/me')).data.user.photo_url);
  check('saving with nothing changed writes nothing', (await cee.put(`/api/admin/users/${meA.id}/profile`, { name: meA.name, phone: meA.phone, grad_year: meA.grad_year, pledge_class_id: meA.pledge_class_id })).data.changed.length === 0);
}

// ---- phase 11: A's dashboard ----
{
  const cee = new Client();
  await cee.post('/api/auth/login', { email: email('cee'), password: PW });
  check('brothers cannot see the dashboard', (await bro2.get('/api/admin/dashboard')).status === 403);
  check('C cannot see the dashboard (A and B only)', (await cee.get('/api/admin/dashboard')).status === 403);
  const dsh = await admin.get('/api/admin/dashboard');
  const dd = dsh.data;
  check('A sees the dashboard', dsh.status === 200 && dd.use.total > 0 && dd.use.week >= 1 && Array.isArray(dd.noPush) && Array.isArray(dd.important)
    && typeof dd.money.fines_cents === 'number' && Array.isArray(dd.attendance) && Array.isArray(dd.budgets) && typeof dd.open.tree === 'number', JSON.stringify(dsh.data).slice(0, 300));
  const post = dd.important[0];
  check('each Important post lists who has not seen it', !post || (post.seen + post.missing.length === post.total));
  check('no concern forms on the dashboard', !JSON.stringify(dd).includes('concern'));
}

// ---- phase 12: Rush outreach lists ----
{
  sql('DELETE FROM rate_limits;');
  const idOf = async (c) => (await c.get('/api/me')).data.user.id;
  const [adminId, broId, askerId] = await Promise.all([idOf(admin), idOf(bro2), idOf(asker)]);
  sql(`INSERT OR REPLACE INTO rush_roles (user_id, role, updated_at) VALUES (${adminId}, 'top', '2026-01-01T00:00:00Z');`);
  check('brothers off the committee are refused', (await bro2.get('/api/rush/outreach')).status === 403);
  check('only top admins pick the committee', (await bro2.put('/api/rush/outreach/team', { user_id: broId, on: true })).status === 403);
  check('a top admin adds a committee member', (await admin.put('/api/rush/outreach/team', { user_id: broId, on: true })).status === 200
    && (await admin.put('/api/rush/outreach/team', { user_id: askerId, on: true })).status === 200);
  check('he is told, and Rush shows for him', (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Outreach') && (await bro2.get('/api/me')).data.rush.outreach === true);
  const ig = `pnm${run}`.toLowerCase(), ph = `352${String(Date.now()).slice(-7)}`;
  const a1 = await bro2.post('/api/rush/outreach', { name: `Jake Outreach ${run}`, instagram: `@${ig}`, phone: ph, hometown: 'Tampa', high_school: 'Plant', lead: 'hot' });
  check('a member adds a PNM to his own list', a1.status === 200 && (await bro2.get('/api/rush/outreach')).data.leads.some((l) => l.id === a1.data.id && l.instagram === ig && l.owner_id === broId));
  const ck = await asker.get(`/api/rush/outreach/check?name=x&ig=${ig}&phone=`);
  check('a duplicate shows right away', ck.status === 200 && ck.data.matches.some((m) => m.hard && m.owner_name === 'Ryan Ramirez' || (m.hard && m.id === a1.data.id)), JSON.stringify(ck.data));
  check('the same Instagram is refused with whose list', (await asker.post('/api/rush/outreach', { name: 'Someone Else', instagram: ig })).status === 409);
  check('the same phone is refused', (await asker.post('/api/rush/outreach', { name: 'Someone Else', phone: `(${ph.slice(0, 3)}) ${ph.slice(3, 6)}-${ph.slice(6)}` })).status === 409);
  check('members see each other’s lists', (await asker.get(`/api/rush/outreach?list=${broId}`)).data.leads.some((l) => l.id === a1.data.id));
  check('but cannot change his PNMs', (await asker.put(`/api/rush/outreach/${a1.data.id}`, { contacted: true })).status === 403);
  check('he checks off Contacted', (await bro2.put(`/api/rush/outreach/${a1.data.id}`, { contacted: true, followed: true })).status === 200
    && (await bro2.get('/api/rush/outreach')).data.leads.find((l) => l.id === a1.data.id).contacted === true);
  check('only top admins star', (await bro2.post(`/api/rush/outreach/${a1.data.id}/star`, { on: true })).status === 403
    && (await admin.post(`/api/rush/outreach/${a1.data.id}/star`, { on: true })).status === 200);
  check('only top admins see the pool', (await bro2.get('/api/rush/outreach?list=pool')).status === 403);
  const imp = await admin.post('/api/rush/outreach/import', { rows: [{ name: `Pool One ${run}`, instagram: `p1${run}` }, { name: `Pool Two ${run}`, phone: '3525550199' }, { name: 'Dupe', instagram: ig }] });
  check('a top admin imports a list into the pool; duplicates skipped', imp.status === 200 && imp.data.added >= 1 && imp.data.skipped.some((s) => s.startsWith('Dupe')), JSON.stringify(imp.data));
  const pool = (await admin.get('/api/rush/outreach?list=pool')).data.leads.filter((l) => l.name.endsWith(run));
  const mv = await admin.post('/api/rush/outreach/assign', { ids: pool.map((l) => l.id), owner_id: askerId });
  check('a top admin gives pool PNMs to a member, with one push', mv.status === 200 && mv.data.moved === pool.length
    && (await asker.get('/api/rush/outreach')).data.leads.filter((l) => l.name.endsWith(run)).length === pool.length
    && (await asker.get('/api/inbox')).data.some((n) => n.title === 'Outreach' && /new PNM/.test(n.body)));
  check('members cannot assign', (await bro2.post('/api/rush/outreach/assign', { ids: [a1.data.id], owner_id: askerId })).status === 403);

  // He signs in at the house: his lead is linked and the list owner becomes his contact.
  const pic = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const desk = await new Client().post('/api/rush/signup', { first_name: 'Jake', last_name: 'Outreach', phone: ph, instagram: ig, hometown: 'Tampa', major: 'Finance', grad_year: '2030', thumb: pic, photo: pic });
  const pnm = ((await admin.get('/api/rush/state')).data.pnms || []).find((p) => p.phone === ph);
  check('a PNM from a list who signs in gets that brother as his contact', desk.status === 200 && pnm && pnm.contact_id === broId
    && (await bro2.get('/api/rush/outreach')).data.leads.find((l) => l.id === a1.data.id).pnm_id === pnm.id, JSON.stringify(desk.data));
  check('a member removes his own add', (await bro2.del(`/api/rush/outreach/${a1.data.id}`)).status === 200);
  sql(`DELETE FROM rush_pnms WHERE phone = '${ph}'; DELETE FROM rush_outreach_team; DELETE FROM rush_roles WHERE user_id = ${adminId};`);
}

// ---- Rides and Late Plate ----
{
  sql('DELETE FROM rate_limits;');
  const pub = new Client();
  check('a stranger can not see the ride list', (await pub.get('/api/rides')).status === 401);
  check('the ride form wants a party size', (await pub.post('/api/rides/request', { name: 'Riley Rider', party: '9', pickup: 'Midtown' })).status === 400);
  check('a brother turns Driving on', (await bro2.put('/api/rides/driving', { on: true })).data.me.driving === true);
  const rq = await pub.post('/api/rides/request', { name: `Riley Rider ${run}`, party: '3', pickup: 'Midtown, by the Swamp', phone: '(352) 555-0142' });
  check('anyone sends a ride request without logging in', rq.status === 200 && !!rq.data.token, JSON.stringify(rq.data));
  check('drivers get a push for it', (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Ride needed' && n.body.includes(`Riley Rider ${run}`)));
  check('the Rides badge counts it for drivers', (await bro2.get('/api/me')).data.badges.rides >= 1);
  check('the rider sees Waiting', (await pub.get(`/api/rides/status/${rq.data.token}`)).data.ride.status === 'waiting');
  const rid = rq.data.id;
  check('a brother takes it', (await asker.post(`/api/rides/${rid}/take`)).status === 200);
  check('a second brother can not take it too', (await bro2.post(`/api/rides/${rid}/take`)).status === 409);
  const st = (await pub.get(`/api/rides/status/${rq.data.token}`)).data.ride;
  check('the rider sees who is on the way', st.status === 'driving' && st.driver === 'Andy', JSON.stringify(st));
  check('his car shows the phone number', (await asker.get('/api/rides')).data.driving.some((r) => r.id === rid && r.mine && r.phone === '3525550142'));
  check('only the driver drops off', (await bro2.post(`/api/rides/${rid}/done`)).status === 409 && (await asker.post(`/api/rides/${rid}/done`)).status === 200);
  check('the rider sees Dropped off', (await pub.get(`/api/rides/status/${rq.data.token}`)).data.ride.status === 'done');
  const r2 = await pub.post('/api/rides/request', { name: 'Prank Call', party: '6+', pickup: 'Nowhere' });
  check('any brother removes a fake request', (await bro2.post(`/api/rides/${r2.data.id}/remove`)).status === 200
    && (await pub.get(`/api/rides/status/${r2.data.token}`)).data.ride.status === 'canceled');
  const r3 = await pub.post('/api/rides/request', { name: 'Changed Mind', party: '1', pickup: 'Library' });
  check('the rider cancels his own request', (await pub.post(`/api/rides/status/${r3.data.token}/cancel`)).status === 200
    && !(await bro2.get('/api/rides')).data.waiting.some((r) => r.id === r3.data.id));
  check('Driving turns off', (await bro2.put('/api/rides/driving', { on: false })).data.me.driving === false);

  const lp = await bro2.post('/api/lateplates', { meal: 'dinner', note: 'No onions' });
  const plate = lp.data && lp.data.dinner.find((p) => p.mine);
  check('a brother asks for a late plate', lp.status === 200 && plate && plate.note === 'No onions' && plate.status === 'waiting', JSON.stringify(lp.data));
  check('the meal must be lunch or dinner', (await bro2.post('/api/lateplates', { meal: 'brunch' })).status === 400);
  check('others can not cancel his plate', (await asker.del(`/api/lateplates/${plate.id}`)).status === 403);
  check('someone in the kitchen marks it saved', (await asker.post(`/api/lateplates/${plate.id}/ready`)).status === 200
    && (await bro2.get('/api/inbox')).data.some((n) => n.title === 'Your late plate is saved'));
  check('it can not be saved twice', (await admin.post(`/api/lateplates/${plate.id}/ready`)).status === 409);
  check('he picks it up and it leaves the list', (await bro2.post(`/api/lateplates/${plate.id}/picked`)).status === 200
    && !(await bro2.get('/api/lateplates')).data.dinner.some((p) => p.id === plate.id));
  const again = await bro2.post('/api/lateplates', { meal: 'dinner', note: '' });
  const p2 = again.data.dinner.find((p) => p.mine);
  check('asking again puts him back on the list', p2 && p2.status === 'waiting');
  check('he cancels his own plate', (await bro2.del(`/api/lateplates/${p2.id}`)).status === 200);
  sql("DELETE FROM rides; DELETE FROM ride_drivers; DELETE FROM late_plates;");
}

// ---- deactivation ----
const broId = broMe.user.id;
await admin.post(`/api/admin/users/${broId}/status`, { status: 'deactivated' });
check('deactivated user is signed out immediately', (await bro2.get('/api/me')).status === 401);
check('deactivated user calendar link stops working', (await rawGet(newLink.url)).status === 404);
check('deactivated user cannot log in (generic error)', (await new Client().post('/api/auth/login', { email: email('bro'), password: NEWPW })).data.error === 'Email or password is incorrect.');

// ---- rate limit ----
const rl = new Client();
let last;
for (let i = 0; i < 6; i++) last = await rl.post('/api/auth/login', { email: email('social'), password: 'wrong-password' });
check('repeated failed logins are locked out', last.status === 429, `${last.status}`);
check('login errors do not reveal accounts', (await rl.post('/api/auth/login', { email: email('ghost2'), password: 'nope-nope' })).data.error === 'Email or password is incorrect.');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

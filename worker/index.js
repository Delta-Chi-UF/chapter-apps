import { HttpError, json, readJson, SECURITY_HEADERS } from './lib.js';
import { authRoutes, loadSession } from './auth.js';
import { eventRoutes } from './apps/calendar/events.js';
import { auditRoutes } from './audit.js';
import { adminRoutes } from './admin.js';
import { pollRoutes } from './apps/calendar/polls.js';
import { feedRoutes } from './apps/calendar/feed.js';
import { extraRoutes, eventsCron } from './apps/calendar/extras.js';
import { attendanceRoutes } from './apps/calendar/attendance.js';
import { signupRoutes } from './apps/housing/signups.js';
import { resourceRoutes } from './apps/resources/resources.js';
import { dodgebeerRoutes } from './apps/dodgebeer/dodgebeer.js';
import { deltadieRoutes } from './apps/deltadie/deltadie.js';
import { rushRoutes, rushCron } from './apps/rush/rush.js';
import { nightRoutes } from './apps/rush/night.js';
import { outreachRoutes } from './apps/rush/outreach.js';
import { housingRoutes } from './apps/housing/housing.js';
import { repairRoutes } from './apps/housing/repairs.js';
import { cleaningRoutes } from './apps/housing/cleaning.js';
import { poolRoutes, servePool } from './apps/pool/pool.js';
import { notifyRoutes, scheduled } from './notify.js';
import { memberRoutes } from './members.js';
import { announceRoutes, bulletinCron } from './apps/announce/announce.js';
import { homeRoutes } from './home.js';
import { alarmRoutes } from './alarm.js';
import { scheduleRoutes, calendarsCron } from './schedules.js';
import { fineRoutes } from './fines.js';
import { requestRoutes } from './apps/requests/requests.js';
import { bankRoutes, bankCron } from './apps/requests/bank.js';
import { concernRoutes } from './apps/requests/concerns.js';
import { treeRoutes, treeCron } from './apps/tree/tree.js';
import { rideRoutes } from './apps/rides/rides.js';
import { lateplateRoutes } from './apps/lateplate/lateplate.js';
import { dashboardRoutes } from './dashboard.js';
import { moneyRoutes, moneyCron } from './money.js';

const routes = [...authRoutes, ...extraRoutes, ...attendanceRoutes, ...signupRoutes, ...eventRoutes, ...auditRoutes, ...adminRoutes, ...pollRoutes, ...feedRoutes, ...resourceRoutes, ...dodgebeerRoutes, ...deltadieRoutes, ...outreachRoutes, ...rushRoutes, ...nightRoutes, ...housingRoutes, ...repairRoutes, ...cleaningRoutes, ...poolRoutes, ...notifyRoutes, ...memberRoutes, ...announceRoutes, ...homeRoutes, ...alarmRoutes, ...scheduleRoutes, ...fineRoutes, ...moneyRoutes, ...requestRoutes, ...bankRoutes, ...concernRoutes, ...treeRoutes, ...rideRoutes, ...lateplateRoutes, ...dashboardRoutes].map(([method, path, handler, opts = {}]) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return k === 'id' ? '(\\d+)' : '([^/]+)'; }) + '$');
  return { method, re, keys, handler, opts };
});

const CALENDAR_RE = /^\/api\/(events|event-types|checkin|polls|availability|school-days|me\/calendar-link|me\/events|posts|bulletin|lateplates|rides(?!\/(?:request|status)))(\/|$)/;

async function handleApi(req, env, execCtx) {
  const url = new URL(req.url);
  const ctx = { req, env, url, params: {}, body: {}, ip: req.headers.get('cf-connecting-ip') || 'local', waitUntil: (p) => execCtx.waitUntil(p) };
  try {
    const candidates = routes.filter((r) => r.re.test(url.pathname));
    if (!candidates.length) throw new HttpError(404, 'Not found');
    const route = candidates.find((r) => r.method === req.method);
    if (!route) throw new HttpError(405, 'Method not allowed');
    route.keys.forEach((k, i) => { ctx.params[k] = route.re.exec(url.pathname)[i + 1]; });

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // CSRF: a custom header can't be sent cross-site without a CORS preflight (which we never allow),
      // and the Origin, when present, must be ours.
      const origin = req.headers.get('origin');
      if (req.headers.get('x-dc-csrf') !== '1' || (origin && origin !== url.origin)) throw new HttpError(403, 'Bad request origin');
      if ((req.headers.get('content-type') || '').includes('application/json')) ctx.body = (await readJson(req)) || {};
    }

    await loadSession(ctx);
    if (!route.opts.public && !ctx.user) throw new HttpError(401, 'Please log in');
    if (route.opts.admin && !ctx.perms.admin) throw new HttpError(403, 'Only A, B and C can do that');
    // Inactive and alumni brothers have no calendar (events, polls, availability, calendar sync) and no Announcements.
    if (ctx.user && ctx.user.member !== 'active' && CALENDAR_RE.test(url.pathname)) throw new HttpError(403, 'That is for active brothers.');

    const result = await route.handler(ctx);
    const res = result instanceof Response ? result : json(result ?? { ok: true });
    if (ctx.setCookie) res.headers.append('set-cookie', ctx.setCookie);
    return res;
  } catch (err) {
    if (err instanceof HttpError) {
      const res = json({ error: err.message, ...(err.extra || {}) }, err.status);
      if (ctx.setCookie) res.headers.append('set-cookie', ctx.setCookie);
      return res;
    }
    console.error(err && err.stack ? err.stack : err);
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
}

function withHeaders(res) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req, env, execCtx) {
    const url = new URL(req.url);
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/')) return withHeaders(await handleApi(req, env, execCtx));
    // Old calendar address: once A, B or C turns on Admin › Old address › Send everyone to the new app,
    // page loads (not files) go to the main app with the same path and query. The API keeps answering.
    if (env.LEGACY === '1' && env.MAIN_URL && req.method === 'GET' && !url.pathname.split('/').pop().includes('.')) {
      const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'legacy_redirect'").first();
      if (r && r.value === '1') return withHeaders(Response.redirect(env.MAIN_URL + url.pathname + url.search, 302));
    }
    // The pool app is its own page with its own CSP (servePool sets every header on it); see worker/apps/pool/pool.js.
    if (url.pathname === '/pool' || url.pathname === '/pool/') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return withHeaders(new Response('Method not allowed', { status: 405 }));
      const res = await servePool(req, env);
      return res.status === 200 ? res : withHeaders(res);
    }
    return withHeaders(await env.ASSETS.fetch(req));
  },
  scheduled(event, env, execCtx) {
    execCtx.waitUntil(scheduled(event, env));
    execCtx.waitUntil(rushCron(env).catch((e) => console.error('rush cron', e)));
    // Event reminders, event-day banner pushes, sober monitor reminders, checklist due dates.
    execCtx.waitUntil(eventsCron(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('events cron', e)));
    execCtx.waitUntil(calendarsCron(env).catch((e) => console.error('calendars cron', e)));
    // Bulletin reminder: every 15 minutes is plenty for a 2-day timer.
    if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 15 === 0) execCtx.waitUntil(bulletinCron(env).catch((e) => console.error('bulletin cron', e)));
    // Fines: draft from attendance, then the 10 AM fines and dues reminders.
    if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 15 === 0) execCtx.waitUntil(moneyCron(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('money cron', e)));
    // Family tree: one 10 AM reminder a day to A, B, C and D while changes have waited 20+ hours.
    if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 15 === 0) execCtx.waitUntil(treeCron(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('tree cron', e)));
    // Budgets: one 10 AM push to the D when the every-two-days bank check hasn't sent anything in 4 days.
    if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 15 === 0) execCtx.waitUntil(bankCron(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('bank cron', e)));
  },
};

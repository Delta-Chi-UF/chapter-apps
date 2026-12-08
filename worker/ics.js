// Reads a calendar file (.ics) from Google Calendar, iCloud, Outlook or Canvas.
// parseIcs(text, fromMs, toMs) returns every event occurrence in the window as {start, end, allDay, title, busy},
// with repeating events (daily, weekly, monthly, yearly), skipped dates and moved occurrences handled.

const WIN_TZ = {
  'Eastern Standard Time': 'America/New_York', 'US Eastern Standard Time': 'America/Indiana/Indianapolis',
  'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles', 'GMT Standard Time': 'Europe/London', UTC: 'UTC',
};
const DAY = 86400000;
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const fmts = new Map();
function wallIn(tz, ms) {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmts.set(tz, f);
  }
  const p = {};
  for (const { type, value } of f.formatToParts(new Date(ms))) p[type] = value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}
function zoneOk(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
function toUtc(y, mo, d, h, mi, s, tz) {
  const target = Date.UTC(y, mo - 1, d, h, mi, s);
  if (tz === 'UTC') return target;
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const diff = target - wallIn(tz, guess);
    if (!diff) break;
    guess += diff;
  }
  return guess;
}

// A date-time value: {y, mo, d, h, mi, s, tz, date}.
function readTime(value, params, fallbackTz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec((value || '').trim());
  if (!m) return null;
  const date = !m[4] || params.VALUE === 'DATE';
  let tz = fallbackTz;
  if (m[7]) tz = 'UTC';
  else if (params.TZID) {
    const raw = params.TZID.replace(/^"|"$/g, '').replace(/^\//, '');
    tz = WIN_TZ[raw] || (zoneOk(raw) ? raw : fallbackTz);
  }
  return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0), tz, date };
}
const msOf = (t) => (t.date ? Date.UTC(t.y, t.mo - 1, t.d) : toUtc(t.y, t.mo, t.d, t.h, t.mi, t.s, t.tz));

function duration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || '').trim());
  if (!m) return null;
  const ms = ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 * 3600 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

function splitLine(line) {
  let q = false, i = 0;
  for (; i < line.length; i++) {
    if (line[i] === '"') q = !q;
    else if (line[i] === ':' && !q) break;
  }
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts = head.split(';');
  const params = {};
  for (const p of parts.slice(1)) {
    const k = p.indexOf('=');
    if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1);
  }
  return { name: parts[0].toUpperCase(), params, value };
}

const unescape = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

export function readEvents(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let calTz = 'America/New_York';
  const events = [];
  let ev = null, depth = 0;
  for (const raw of lines) {
    if (!raw) continue;
    const { name, params, value } = splitLine(raw);
    if (name === 'X-WR-TIMEZONE' && !ev && zoneOk(value.trim())) calTz = value.trim();
    if (name === 'BEGIN') {
      if (value === 'VEVENT') { ev = { params: {}, exdates: [], raw: {} }; depth = 0; } else if (ev) depth++;
      continue;
    }
    if (name === 'END') {
      if (value === 'VEVENT' && ev) { events.push(ev); ev = null; } else if (ev) depth--;
      continue;
    }
    if (!ev || depth > 0) continue; // skip alarms inside the event
    if (name === 'EXDATE') ev.exdates.push({ params, value });
    else ev.raw[name] = { params, value };
  }
  return { events, calTz };
}

function parseRule(v) {
  const r = {};
  for (const p of (v || '').split(';')) {
    const [k, val] = p.split('=');
    if (k) r[k.toUpperCase()] = val;
  }
  return r;
}

export function parseIcs(text, from, to, max = 4000) {
  const { events, calTz } = readEvents(text);
  const out = [];
  // Moved or cancelled single occurrences of a repeating event: skip the original time.
  const moved = new Map();
  for (const ev of events) {
    const rid = ev.raw['RECURRENCE-ID'];
    if (rid && ev.raw.UID) {
      const t = readTime(rid.value, rid.params, calTz);
      if (t) {
        const set = moved.get(ev.raw.UID.value) || new Set();
        set.add(msOf(t));
        moved.set(ev.raw.UID.value, set);
      }
    }
  }
  for (const ev of events) {
    const r = ev.raw;
    if (!r.DTSTART) continue;
    if ((r.STATUS && /CANCELLED/i.test(r.STATUS.value))) continue;
    const s = readTime(r.DTSTART.value, r.DTSTART.params, calTz);
    if (!s) continue;
    const first = msOf(s);
    let dur;
    if (r.DTEND) { const e = readTime(r.DTEND.value, r.DTEND.params, calTz); dur = e ? msOf(e) - first : 0; }
    else if (r.DURATION) dur = duration(r.DURATION.value) || 0;
    else dur = s.date ? DAY : 0;
    if (dur < 0) dur = 0;
    const title = r.SUMMARY ? unescape(r.SUMMARY.value).slice(0, 160) : '';
    const busy = !(r.TRANSP && /TRANSPARENT/i.test(r.TRANSP.value)) && !s.date;
    const skip = new Set();
    for (const x of ev.exdates) for (const v of x.value.split(',')) { const t = readTime(v, x.params, s.tz); if (t) skip.add(msOf(t)); }
    if (!r['RECURRENCE-ID'] && r.UID && moved.has(r.UID.value)) for (const t of moved.get(r.UID.value)) skip.add(t);
    const push = (t) => { if (t < to && t + Math.max(dur, 1) > from && !skip.has(t)) out.push({ start: t, end: t + dur, allDay: s.date, title, busy }); };

    if (!r.RRULE || r['RECURRENCE-ID']) { push(first); if (out.length >= max) break; continue; }
    const rule = parseRule(r.RRULE.value);
    const interval = Math.max(1, +rule.INTERVAL || 1);
    const count = rule.COUNT ? +rule.COUNT : Infinity;
    let until = Infinity;
    if (rule.UNTIL) { const u = readTime(rule.UNTIL, {}, s.tz); if (u) until = u.date && !s.date ? msOf(u) + DAY - 1 : msOf(u); }
    const byday = rule.BYDAY ? rule.BYDAY.split(',').map((x) => DOW[x.slice(-2)]).filter((x) => x !== undefined) : null;
    const bymd = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : null;
    const startDay = Math.floor(Date.UTC(s.y, s.mo - 1, s.d) / DAY);
    const startDow = new Date(startDay * DAY).getUTCDay();
    const weekStart = startDay - ((startDow + 6) % 7);
    const fromDay = Math.floor(from / DAY) - 2, toDay = Math.ceil(to / DAY) + 1;
    // Without COUNT we can start near the window; with COUNT every occurrence from the start has to be counted.
    let day = count === Infinity ? Math.max(startDay, fromDay - Math.ceil(dur / DAY)) : startDay;
    let n = 0;
    for (; day <= toDay && day - startDay < 3660 && n < count; day++) {
      const dt = new Date(day * DAY);
      const y = dt.getUTCFullYear(), mo = dt.getUTCMonth() + 1, d = dt.getUTCDate(), dow = dt.getUTCDay();
      let hit = false;
      if (rule.FREQ === 'DAILY') hit = (day - startDay) % interval === 0 && (!byday || byday.includes(dow));
      else if (rule.FREQ === 'WEEKLY') hit = Math.floor((day - weekStart) / 7) % interval === 0 && (byday || [startDow]).includes(dow);
      else if (rule.FREQ === 'MONTHLY') hit = ((y - s.y) * 12 + (mo - s.mo)) % interval === 0 && (bymd || [s.d]).includes(d) && !rule.BYDAY;
      else if (rule.FREQ === 'YEARLY') hit = (y - s.y) % interval === 0 && mo === s.mo && d === s.d;
      else break;
      if (!hit) continue;
      const t = s.date ? Date.UTC(y, mo - 1, d) : toUtc(y, mo, d, s.h, s.mi, s.s, s.tz);
      if (t < first) continue;
      if (t > until) break;
      n++;
      push(t);
      if (out.length >= max) break;
    }
    if (rule.FREQ === 'MONTHLY' && rule.BYDAY && from <= first && first < to) push(first); // nth-weekday rules: first date only
    if (out.length >= max) break;
  }
  return out;
}

// Canvas: exams, midterms, finals and tests (assignments and quizzes are left out).
export const isExam = (title) => /\b(exam|midterm|mid-term|final|test)\b/i.test(title) && !/\b(practice|review|study|sample)\b/i.test(title);

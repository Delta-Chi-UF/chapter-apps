// All events are stored in UTC and shown in America/New_York.
// "Local" strings in this module are NY wall time: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM'.
export const TZ = 'America/New_York';

const dtf = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

const pad = (n) => String(n).padStart(2, '0');

export function nyParts(date) {
  const p = {};
  for (const { type, value } of dtf.formatToParts(date)) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
}

export function nyToUtc(y, m, d, h = 0, mi = 0) {
  const target = Date.UTC(y, m - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = nyParts(new Date(guess));
    const diff = target - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    if (!diff) break;
    guess += diff;
  }
  return new Date(guess);
}

export function parseLocal(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(str || '');
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0 };
}

export function localToIso(str) {
  const p = parseLocal(str);
  if (!p) return null;
  return nyToUtc(p.y, p.m, p.d, p.h, p.mi).toISOString();
}

export function isoToLocal(iso) {
  const p = nyParts(new Date(iso));
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

export const dateKey = (iso) => isoToLocal(iso).slice(0, 10);
export const timeOf = (iso) => isoToLocal(iso).slice(11, 16);

export function todayKey() {
  return dateKey(new Date().toISOString());
}

// Pure calendar math on 'YYYY-MM-DD' strings (no time zone involved).
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-01`;
}

export function dayOfWeek(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// Weeks start on Monday.
export function startOfWeek(key) {
  return addDays(key, -((dayOfWeek(key) + 6) % 7));
}

export function minutesToHHMM(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function fmtTime(iso) {
  const [h, mi] = timeOf(iso).split(':').map(Number);
  const suffix = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 || 12;
  return mi ? `${h12}:${pad(mi)}${suffix}` : `${h12}${suffix}`;
}

export function fmtMinutes(min) {
  const h = Math.floor(min / 60) % 24, mi = min % 60;
  const h12 = h % 12 || 12;
  return `${h12}${mi ? ':' + pad(mi) : ''}${h < 12 ? 'am' : 'pm'}`;
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const monthName = (m) => MONTHS[m - 1];
export const dowName = (i) => DOW[i];

export function fmtDate(key, opts = {}) {
  const [y, m, d] = key.split('-').map(Number);
  const s = `${opts.dow === false ? '' : DOW[dayOfWeek(key)] + ', '}${MONTHS[m - 1].slice(0, opts.long ? 20 : 3)} ${d}`;
  return opts.year ? `${s}, ${y}` : s;
}

// Expand a repeat rule in NY wall time so DST shifts keep the same clock time.
export function expandSeries(startLocal, rule, untilKey, max = 200) {
  const p = parseLocal(startLocal);
  const time = startLocal.slice(10);
  const out = [];
  if (rule === 'monthly') {
    for (let i = 0; out.length < max; i++) {
      const y = p.y + Math.floor((p.m - 1 + i) / 12);
      const m = ((p.m - 1 + i) % 12) + 1;
      if (p.d > daysInMonth(y, m)) continue;
      const key = `${y}-${pad(m)}-${pad(p.d)}`;
      if (key > untilKey) break;
      out.push(key + time);
    }
  } else {
    const step = rule === 'biweekly' ? 14 : 7;
    let key = startLocal.slice(0, 10);
    while (key <= untilKey && out.length < max) {
      out.push(key + time);
      key = addDays(key, step);
    }
  }
  return out;
}

// Rush rules shared by the app and the Worker: who a sign-up is, the instant-bid rule,
// interests pulled out of brothers' notes, and the starting house map.

export const ROLES = [
  ['brother', 'Brother'],
  ['top', 'Top admin'],
  ['admin', 'Admin'],
  ['interviewer', 'Interviewer'],
  ['runner', 'Runner'],
  ['walkout', 'Walk-out committee'],
  ['bidder', 'Bid giver'],
];
export const roleName = (r) => (ROLES.find(([k]) => k === r) || ROLES[0])[1];
export const isAdminRole = (r) => r === 'top' || r === 'admin';

// bell_min: minutes between bells (the first one rings bell_min after rush starts). room_over_min: a room turns red.
// bid_wait_min: a PNM waiting that long for his bid shows in Action needed.
export const DEFAULT_CONFIG = { min_ratings: 5, min_avg: 3.5, nudge_min: 30, grad_years: ['2031', '2030', '2029'], bell_min: 20, room_over_min: 6, bid_wait_min: 10 };

// A runner's room is an interview room's map id, or this for the runner who covers the bid room and the waiting room.
export const BID_RUNNER = 'bid';

// ---------- who is this sign-up ----------

export const normPhone = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  return d.length === 11 && d[0] === '1' ? d.slice(1) : d;
};
export const normIg = (v) => String(v || '').trim().toLowerCase()
  .replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/^@+/, '').replace(/[/?].*$/, '');
const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

export function dedupeKey({ phone, instagram, first_name, last_name }) {
  const p = normPhone(phone);
  if (p.length === 10) return p;
  const ig = normIg(instagram);
  if (ig) return `ig:${ig}`;
  return `nm:${normName(first_name)}|${normName(last_name)}`;
}

// Dice coefficient over letter pairs: 1 = same name, 0 = nothing in common.
export function dice(a, b) {
  a = normName(a); b = normName(b);
  if (a === b) return a ? 1 : 0;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map();
  for (let i = 0; i < a.length - 1; i++) { const g = a.slice(i, i + 2); grams.set(g, (grams.get(g) || 0) + 1); }
  let hit = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    if (grams.get(g) > 0) { hit++; grams.set(g, grams.get(g) - 1); }
  }
  return (2 * hit) / (a.length + b.length - 2);
}

// A returning PNM: same phone, then same Instagram, then a very close name, but never when
// both have full phone numbers that differ ("two Feldmans are two people").
export function findExisting(list, s) {
  const phone = normPhone(s.phone), ig = normIg(s.instagram), name = `${s.first_name} ${s.last_name}`;
  if (phone.length === 10) { const m = list.find((p) => normPhone(p.phone) === phone); if (m) return m; }
  if (ig) { const m = list.find((p) => normIg(p.instagram) === ig); if (m) return m; }
  let best = null, score = 0.86;
  for (const p of list) {
    const other = normPhone(p.phone);
    if (phone.length === 10 && other.length === 10 && phone !== other) continue;
    const d = dice(name, `${p.first_name} ${p.last_name}`);
    if (d >= score) { best = p; score = d; }
  }
  return best;
}

// ---------- interview rule ----------

// Instant bid: two interviewers give 5 and 4 (or better); three give 5, 5 and 4 (or better).
export function instantBid(values) {
  if (values.length < 2) return false;
  const v = [...values].sort((a, b) => b - a);
  return v.slice(0, -1).every((x) => x === 5) && v[v.length - 1] >= 4;
}

// Brothers only ever learn where a PNM landed: accepted (waiting room counts), holding, walked out. Everything else is "rushing".
export const publicStatus = (s) => (s === 'waiting' || s === 'accepted' ? 'accepted' : s === 'holding' ? 'holding' : s === 'walked_out' ? 'walked_out' : 'active');

// waiting = took his bid, in the waiting room until the next bell. holding = has his bid, deciding until the end of the week.
export const STATUS_LABEL = {
  active: 'On the floor', walkout: 'Walk-out list', walked_out: 'Walked out', decision: 'Needs a decision', chapter: 'Chapter decision',
  bid: 'Getting his bid', waiting: 'Waiting room', holding: 'Holding', accepted: 'Accepted', declined: 'Declined',
};

// ---------- interests from notes ----------

// Only neutral topics. A note like "kind of quiet, loves golf" adds Golf and nothing else.
const TOPICS = {
  Golf: ['golf', 'golfs', 'golfing', 'golfer'],
  Basketball: ['basketball', 'hoops', 'hooper', 'hoops', 'nba'],
  Football: ['football', 'nfl', 'quarterback', 'linebacker'],
  Baseball: ['baseball', 'mlb', 'pitcher'],
  Soccer: ['soccer', 'futbol', 'premier league'],
  Lacrosse: ['lacrosse', 'lax'],
  Hockey: ['hockey', 'nhl'],
  Tennis: ['tennis', 'pickleball'],
  Wrestling: ['wrestling', 'wrestler', 'wrestled'],
  Swimming: ['swimming', 'swimmer', 'swam', 'water polo'],
  Running: ['running', 'runner', 'track', 'cross country', 'marathon'],
  Lifting: ['lifting', 'lifts', 'gym', 'weightlifting', 'bodybuilding', 'powerlifting'],
  'Combat sports': ['boxing', 'mma', 'ufc', 'jiu jitsu', 'bjj', 'muay thai'],
  Surfing: ['surfing', 'surfs', 'surfer', 'surf'],
  Fishing: ['fishing', 'fishes', 'fisherman', 'spearfishing'],
  Hunting: ['hunting', 'hunts', 'hunter'],
  Boating: ['boating', 'boat', 'boats', 'wakeboarding', 'wakesurfing', 'jet ski', 'sailing'],
  Skiing: ['skiing', 'skis', 'snowboarding', 'snowboard'],
  Skating: ['skating', 'skateboarding', 'skates', 'skater'],
  Outdoors: ['hiking', 'camping', 'climbing', 'outdoors', 'backpacking'],
  Cars: ['cars', 'car guy', 'trucks', 'f1', 'formula 1', 'nascar', 'racing'],
  'Video games': ['video games', 'gaming', 'gamer', 'xbox', 'playstation', 'ps5', 'fortnite', 'call of duty', 'cod', 'madden', 'fifa', '2k', 'minecraft'],
  Poker: ['poker', 'blackjack', 'cards'],
  'Sports betting': ['sports betting', 'parlays', 'parlay', 'prizepicks', 'fantasy football', 'fantasy'],
  Music: ['music', 'concerts', 'concert', 'festivals', 'festival', 'edm', 'rap', 'country music', 'rock'],
  DJing: ['dj', 'djs', 'djing', 'produces music', 'producer'],
  Guitar: ['guitar', 'guitarist', 'bass', 'drums', 'drummer', 'piano', 'band'],
  Movies: ['movies', 'films', 'film', 'cinema'],
  Cooking: ['cooking', 'cooks', 'grilling', 'grills', 'bbq', 'barbecue', 'smoking meat'],
  Travel: ['travel', 'traveling', 'travels', 'traveled', 'study abroad'],
  Investing: ['investing', 'stocks', 'stock market', 'crypto', 'trading', 'day trading'],
  Business: ['business', 'entrepreneur', 'startup', 'started a company', 'sales', 'real estate'],
  Finance: ['finance', 'investment banking', 'banking', 'accounting'],
  Engineering: ['engineering', 'engineer', 'mechanical', 'aerospace', 'civil'],
  'Computer science': ['computer science', 'coding', 'programming', 'software', 'cs major'],
  'Pre-med': ['pre med', 'premed', 'pre-med', 'medicine', 'doctor', 'nursing', 'biology'],
  'Pre-law': ['pre law', 'prelaw', 'pre-law', 'law school', 'lawyer'],
  Gators: ['gators', 'gator football', 'gator games', 'the swamp'],
  Beach: ['beach', 'beaches'],
  Dogs: ['dog', 'dogs', 'puppy'],
  Fashion: ['fashion', 'sneakers', 'shoes', 'thrifting', 'clothes'],
  Volunteering: ['volunteering', 'volunteer', 'philanthropy', 'community service', 'eagle scout'],
  'Student government': ['student government', 'sga', 'class president', 'debate', 'model un'],
  Military: ['rotc', 'military', 'army', 'navy', 'marines', 'air force'],
  Photography: ['photography', 'photographer', 'videography', 'editing videos'],
  Art: ['art', 'drawing', 'painting', 'design'],
  Reading: ['reading', 'books', 'reads'],
  Chess: ['chess'],
  Die: ['beer die', 'plays die', 'playing die', 'die table'],
  Volleyball: ['volleyball', 'spikeball'],
  Tampa: ['tampa'], Miami: ['miami'], Orlando: ['orlando'], Jacksonville: ['jacksonville', 'jax'],
  'South Florida': ['south florida', 'fort lauderdale', 'boca', 'boca raton', 'west palm', 'palm beach', 'parkland', 'weston'],
  Naples: ['naples', 'fort myers'], Sarasota: ['sarasota', 'bradenton'], Tallahassee: ['tallahassee'], Gainesville: ['gainesville'],
  'New York': ['new york', 'nyc', 'long island', 'westchester'], 'New Jersey': ['new jersey', 'jersey'],
  Chicago: ['chicago'], Atlanta: ['atlanta'], Texas: ['texas', 'dallas', 'houston', 'austin'], California: ['california', 'los angeles', 'san diego'],
  Boston: ['boston', 'massachusetts'], Philadelphia: ['philadelphia', 'philly'], 'DC area': ['dc', 'maryland', 'virginia', 'dmv'],
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MATCHERS = Object.entries(TOPICS).map(([tag, words]) => [tag, new RegExp(`\\b(${words.map(esc).join('|')})\\b`, 'g')]);
const NEGATION = /\b(not|no|never|doesn'?t|don'?t|isn'?t|hates?|dislikes?|quit|stopped)\b[^.,;!?]{0,24}$/;

export function extractInterests(text) {
  const t = String(text || '').toLowerCase().replace(/[’`]/g, "'");
  const out = [];
  for (const [tag, re] of MATCHERS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(t))) {
      if (!NEGATION.test(t.slice(Math.max(0, m.index - 40), m.index))) { out.push(tag); break; }
    }
  }
  return out;
}

// ---------- the house ----------

// Units: the map is 760 wide by 1000 tall. `use` marks a room's job on rush night.
function defaultLayout() {
  const s = [];
  const add = (id, label, x, y, w, h, kind = 'room', extra = {}) => s.push({ id, label, x, y, w, h, kind, use: '', title: '', ...extra });
  add('topyard', 'Top Yard', 20, 17, 192, 129, 'yard');
  add('hammock', 'Hammock', 212, 25, 141, 79, 'yard');
  add('newarea', 'New Area', 366, 17, 274, 189, 'yard');
  add('sideyard', 'Side Yard', 219, 146, 147, 489, 'yard');
  add('new2', 'New 2', 282, 262, 84, 120, 'yard');
  add('lowerdeck', 'Lower Back Deck', 366, 206, 274, 204, 'deck');
  add('backyard', 'Back Yard', 563, 410, 172, 323, 'yard');
  add('stairs', 'Stairs', 366, 410, 197, 59, 'deck');
  add('backdeck', 'Back Deck', 366, 469, 197, 81, 'deck');
  add('ucr', 'UCR', 366, 550, 197, 183, 'common');
  add('lcr', 'LCR', 236, 635, 130, 126, 'common');
  add('backhall', 'Back Hall', 90, 146, 59, 834, 'hall');
  const uses = {
    12: { use: 'tiebreak', title: 'Tiebreak' }, 20: { use: 'screening', title: 'Screening 1' }, 2: { use: 'screening', title: 'Screening 2' },
    17: { use: 'screening', title: 'Screening 3' }, 6: { use: 'waiting', title: 'Waiting room' },
  };
  for (let n = 13; n >= 1; n--) add(`r${n}`, String(n), 20, Math.round(186 + (13 - n) * 59.4), 70, 59, 'room', uses[n] || {});
  for (let n = 14; n <= 20; n++) add(`r${n}`, String(n), 149, Math.round(186 + (n - 14) * 59.4), 70, 59, 'room', uses[n] || {});
  add('walkway', 'Walkway', 149, 601, 87, 104, 'hall');
  add('bath', 'Bath', 149, 705, 70, 112);
  add('a', 'A', 149, 817, 70, 82);
  add('girlsbath', 'Girls bath', 236, 761, 89, 45);
  add('entry', 'Entry', 325, 761, 76, 154, 'hall');
  add('foyer', 'Foyer', 401, 732, 211, 50, 'hall');
  add('chapter', 'Chapter Room', 401, 782, 211, 189, 'common', { use: 'bid', title: 'Bid room' });
  add('alum', 'Alum', 612, 732, 84, 71);
  add('kitchen', 'Kitchen', 612, 814, 84, 60);
  return s;
}
export const DEFAULT_LAYOUT = defaultLayout();
export const MAP_W = 760, MAP_H = 1000;

export const ROOM_USES = ['screening', 'tiebreak', 'waiting', 'bid'];
// Maps saved before Dec 2026 called the waiting room "holding" and the bid room "bell".
export const normUse = (u) => (u === 'holding' ? 'waiting' : u === 'bell' ? 'bid' : ROOM_USES.includes(u) ? u : '');
export const interviewRooms = (layout) => layout.filter((r) => r.use === 'screening' || r.use === 'tiebreak');
export const roomTitle = (r) => (r ? (r.title ? `${r.title} (${r.label})` : r.label) : 'Room');

// What the setup check and the 30-minute warning look at. roles: [{role, room, lead, name}].
export function setupChecks(layout, roles, config = DEFAULT_CONFIG) {
  const rooms = interviewRooms(layout);
  const has = (role, room) => roles.filter((r) => r.role === role && (room === undefined || r.room === room));
  const emptyRooms = rooms.filter((r) => has('interviewer', r.id).length < (r.use === 'tiebreak' ? 1 : 2)).map((r) => r.title || r.label);
  const noRunner = rooms.filter((r) => !has('runner', r.id).length).map((r) => r.title || r.label);
  const bidRunner = has('runner', BID_RUNNER).length > 0;
  const n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
  return [
    { key: 'rooms', label: 'Rooms', ok: rooms.some((r) => r.use === 'screening') && !emptyRooms.length,
      detail: emptyRooms.length ? `Not enough interviewers: ${emptyRooms.join(', ')}` : `${rooms.length} set` },
    { key: 'interviewers', label: 'Interviewers', ok: has('interviewer').length > 0, detail: `${has('interviewer').length} assigned` },
    { key: 'runners', label: 'Runners', ok: !noRunner.length && bidRunner,
      detail: noRunner.length ? `None for ${noRunner.join(', ')}` : bidRunner ? `${has('runner').length} · rooms + bid` : 'Nobody for the bid and waiting rooms' },
    { key: 'bidder', label: 'Bid giver', ok: has('bidder').length > 0, detail: has('bidder').map((r) => r.name).join(', ') || 'Nobody yet' },
    { key: 'bells', label: 'Bells', ok: true, detail: `every ${config.bell_min} min` },
    { key: 'walkout', label: 'Walk-out committee', ok: has('walkout').length > 0, detail: n(has('walkout').length, 'brother') },
  ];
}

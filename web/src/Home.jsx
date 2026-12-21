import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { spring, SNAPPY, QUICK, reduceMotion } from './motion.js';
import { useApp, BellButton } from './App.jsx';
import { ScanButton } from './Scan.jsx';
import { api, ago, cls, haptic, store } from './lib.js';
import { Icon, Screen, Sheet, Spinner, useLoad } from './ui.jsx';
import { APPS } from './apps.jsx';
import { WeekCard, YourWeek } from './Week.jsx';
import { useBanners, BannerCard } from './apps/calendar/Extras.jsx';
import { buildIndex, search } from './apps/resources/search.js';
import { todayKey, addDays, startOfWeek, dateKey, dayOfWeek, fmtDate, fmtTime } from '../../shared/time.js';

// The main app's Home (the Home mockup look): search, app icons in rows of 5, the emergency alarm,
// Important and Bulletin, Your week, then one week of events with ‹ › to move between weeks.
// The last week and announcements it loaded stay on the phone, so Home still works without signal.

export default function Home() {
  const { me, openApp, openAppFrom, openEvent, dataVersion, go } = useApp();
  const [banners, dismissBanner] = useBanners(me);
  const active = me.user.member === 'active';
  const [q, setQ] = useState('');
  const [openFolder, setOpenFolder] = useState(null);
  const [weekOpen, setWeekOpen] = useState(false);

  const visible = APPS.filter((a) => !a.show || a.show(me));
  const main = visible.filter((a) => !a.folder && !a.last);
  const last = visible.filter((a) => !a.folder && a.last);
  const folders = FOLDERS.map((f) => ({ ...f, apps: visible.filter((a) => a.folder === f.id) })).filter((f) => f.apps.length);
  const folder = folders.find((f) => f.id === openFolder);
  const [folderFrom, setFolderFrom] = useState(null);
  const open = (a, icon) => {
    setOpenFolder(null);
    if (a.href) window.open(a.href, '_blank', 'noopener');
    else if (a.link) location.assign(a.link);
    else openAppFrom(a.id);
  };

  // Announcements and Your week, kept on the phone for offline use.
  const [home, setHome] = useState(() => (active ? store('dc-home') : null));
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    api('/api/home').then((h) => { if (live) { setHome(h); store('dc-home', h); } }).catch(() => {});
    return () => { live = false; };
  }, [active, dataVersion, me.badges.important, me.badges.bulletin]);

  const searching = q.trim().length > 0;
  return (
    <Screen title="Delta Chi" right={<><ScanButton /><BellButton /></>}>
      <label className="hm-search">
        <Icon name="search" size={18} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={active ? 'Search events, forms, bylaws' : 'Search forms, bylaws, exec'}
          aria-label="Search" autoComplete="off" enterKeyHint="search" />
        {searching && <button className="hm-search-x" aria-label="Clear search" onClick={() => setQ('')}><Icon name="x" size={16} /></button>}
      </label>

      {searching ? <SearchResults q={q} active={active} /> : (
        <>
          <div className="hm-card hm-apps">
            {main.map((a) => <AppIcon key={a.id} app={a} me={me} onOpen={(icon) => open(a, icon)} />)}
            {/* Late Plate goes after the other apps; the folders are always the last icons. */}
            {last.map((a) => <AppIcon key={a.id} app={a} me={me} onOpen={(icon) => open(a, icon)} />)}
            {folders.map((f) => {
              const n = f.apps.reduce((sum, a) => sum + badgeOf(a, me), 0);
              return (
                <button key={f.id} className="app-btn" onClick={(e) => { setFolderFrom(e.currentTarget.querySelector('.app-icon')); setOpenFolder(f.id); }}>
                  <span className="app-icon folder" data-folder={f.id}>
                    {f.apps.slice(0, 4).map((a) => <img key={a.id} src={a.icon} alt="" />)}
                    {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
                  </span>
                  <span className="app-label">{f.name}</span>
                </button>
              );
            })}
          </div>

          {me.alarm && <AlarmCard alarm={me.alarm} />}
          {banners.map((b) => <BannerCard key={b.id} banner={b} onDismiss={dismissBanner} onOpen={(id) => { openApp('calendar'); openEvent(id); }} />)}

          {active && home && <Important posts={home.important} onAll={() => go('important')} onOpen={(id) => go('important', { post: id })} />}
          {active && home && home.bulletin && home.bulletin.items.length > 0 && (
            <BulletinRow b={home.bulletin} onOpen={(id) => go('bulletin', id ? { post: id } : undefined)} />
          )}
          {active && <WeekCard week={home && home.week} onOpen={() => setWeekOpen(true)} />}
          {active && <Week onEvent={(id) => { openApp('calendar'); openEvent(id); }} />}

        </>
      )}

      {weekOpen && <YourWeek onBack={() => setWeekOpen(false)} />}
      {folder && <Folder folder={folder} from={folderFrom} me={me} onClose={() => setOpenFolder(null)} onOpen={open} />}
    </Screen>
  );
}

const badgeOf = (a, me) => (a.badge ? a.badge(me) : 0);

// Folders are always the last Home icons (after Late Plate). An app joins one with folder: '<id>' in apps.jsx.
const FOLDERS = [{ id: 'games', name: 'Games' }, { id: 'more', name: 'More' }];

function AppIcon({ app, me, onOpen }) {
  const n = badgeOf(app, me);
  return (
    <button className="app-btn" onClick={(e) => onOpen(e.currentTarget.querySelector('.app-icon'))}>
      <span className="app-icon" data-app-icon={app.id}>
        <img src={app.icon} alt="" />
        {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
      </span>
      <span className="app-label">{app.short || app.name}</span>
    </button>
  );
}

// A folder opens like on the iPhone Home Screen: the panel grows out of the folder icon while the
// Home screen blurs behind it, and shrinks back into the icon when you tap outside.
function Folder({ folder, from, me, onClose, onOpen }) {
  const overlay = useRef(), box = useRef(), panel = useRef();
  const st = useRef({ p: 0, anim: null, geo: null });
  const set = (p) => {
    st.current.p = p;
    const g = st.current.geo;
    overlay.current.style.setProperty('--p', Math.max(0, Math.min(1, p)).toFixed(3));
    if (!g) return;
    const k = g.s + (1 - g.s) * p;
    panel.current.style.transform = `translate3d(${g.dx * (1 - p)}px, ${g.dy * (1 - p)}px, 0) scale(${k})`;
    panel.current.style.borderRadius = `${38 / k * (0.35 + 0.65 * Math.max(0, Math.min(1, p)))}px`;
    for (const c of panel.current.children) c.style.opacity = Math.max(0, Math.min(1, p * 1.6 - 0.4)).toFixed(3);
  };
  const run = (to, preset, then) => {
    if (st.current.anim) st.current.anim.stop();
    st.current.anim = spring(st.current.p, to, { ...preset, onUpdate: set, onDone: then });
  };
  useLayoutEffect(() => {
    const r = from && from.getBoundingClientRect(), f = panel.current.getBoundingClientRect();
    if (r && r.width && !reduceMotion()) st.current.geo = { s: r.width / f.width, dx: r.left - f.left, dy: r.top - f.top };
    set(0);
    run(1, SNAPPY);
    return () => st.current.anim && st.current.anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = (then) => run(0, QUICK, then || onClose);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div ref={overlay} className="folder-overlay" role="dialog" aria-label={folder.name} onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} className="folder-box" onClick={(e) => e.target === e.currentTarget && close()}>
        <h2 className="folder-name">{folder.name}</h2>
        <div ref={panel} className="folder-panel">
          {folder.apps.map((a) => <AppIcon key={a.id} app={a} me={me} onOpen={(icon) => onOpen(a, icon)} />)}
        </div>
      </div>
    </div>
  );
}

function AlarmCard({ alarm }) {
  return (
    <div className="hm-alarm" role="alert">
      <Icon name="bell" size={24} />
      <div className="grow">
        <div className="hm-alarm-title">Emergency</div>
        <div>{alarm.message || 'Wait for instructions.'}</div>
      </div>
    </div>
  );
}

function Head({ title, extra, action, onAction }) {
  return (
    <div className="hm-head">
      <h2>{title}{extra}</h2>
      {action && <button className="link-btn" onClick={onAction}>{action}</button>}
    </div>
  );
}

const byline = (p) => [p.author, p.role, ago(p.created_at)].filter(Boolean).join(' · ');

function Important({ posts, onAll, onOpen }) {
  const { toast, refreshMe } = useApp();
  const [acked, setAcked] = useState({});
  if (!posts.length) return null;
  const [lead, ...rest] = posts;
  const ack = async (p) => {
    haptic();
    setAcked((a) => ({ ...a, [p.id]: true }));
    try { await api(`/api/posts/${p.id}/ack`, { method: 'POST' }); refreshMe(); } catch (e) { toast(e.message, 'error'); }
  };
  const done = lead.my_ack || acked[lead.id];
  return (
    <section className="hm-section">
      <Head title="Important" action="See all" onAction={onAll} />
      <div className={cls('hm-card hm-lead', !lead.seen && 'unseen')}>
        <div className="hm-meta">{!lead.seen && <span className="hm-dot" />}{byline(lead)}</div>
        <button className="hm-lead-title" onClick={() => onOpen(lead.id)}>{lead.title}</button>
        {lead.body && <div className="hm-lead-body">{lead.body}</div>}
        <div className="btn-row hm-lead-btns">
          {lead.ack && (done ? <span className="hm-acked"><Icon name="check" size={18} />Got it</span>
            : <button className="btn sm" onClick={() => ack(lead)}>Got it</button>)}
          <button className="btn sm secondary" onClick={() => onOpen(lead.id)}>Open</button>
        </div>
      </div>
      {rest.map((p) => (
        <button key={p.id} className="hm-card hm-row" onClick={() => onOpen(p.id)}>
          <span className="hm-meta">{!p.seen && <span className="hm-dot" />}{byline(p)}</span>
          <span className="hm-row-title">{p.title}</span>
        </button>
      ))}
    </section>
  );
}

function BulletinRow({ b, onOpen }) {
  return (
    <section className="hm-section">
      <Head title="Bulletin" extra={b.new > 0 && <span className="hm-new">{b.new} new</span>} action="Open" onAction={() => onOpen()} />
      <div className="hm-card hm-list">
        {b.items.map((p) => (
          <button key={p.id} className="hm-item" onClick={() => onOpen(p.id)}>
            {p.pinned && <span className="hm-pin"><Icon name="tack" size={16} /></span>}
            <span className="grow">
              <span className="hm-row-title one">{p.title}</span>
              <span className="hm-meta">{[p.author, p.role, p.pinned ? 'Pinned' : ago(p.created_at)].filter(Boolean).join(' · ')}</span>
            </span>
            <Icon name="right" className="chev" />
          </button>
        ))}
      </div>
    </section>
  );
}

// One week of events (Monday to Sunday) with ‹ › on either side of the label.
function Week({ onEvent }) {
  const { dataVersion } = useApp();
  const [off, setOff] = useState(0);
  const from = addDays(startOfWeek(todayKey()), off * 7);
  const to = addDays(from, 7);
  const [events, setEvents] = useState(() => readWeek(from));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setEvents(readWeek(from));
    setFailed(false);
    api(`/api/events?from=${from}&to=${to}`)
      .then((r) => { if (live) { setEvents(r); saveWeek(from, r); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [from, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = off === 0 ? 'This week' : off === 1 ? 'Next week' : off === -1 ? 'Last week' : off > 1 ? `In ${off} weeks` : `${-off} weeks ago`;
  const range = `${fmtDate(from, { dow: false })} – ${fmtDate(addDays(from, 6), { dow: false })}`;
  const list = (events || []).slice().sort((a, b) => a.start_at.localeCompare(b.start_at));
  const step = (n) => { haptic(); setOff((o) => o + n); };
  return (
    <section className="hm-section">
      <div className="hm-weekbar">
        <button className="hm-arrow" aria-label="Previous week" onClick={() => step(-1)}><Icon name="left" size={22} /></button>
        <button className="hm-weeklabel" onClick={() => off && setOff(0)} aria-label={off ? 'Back to this week' : label}>
          <span>{label}</span><span className="hm-range">{range}</span>
        </button>
        <button className="hm-arrow" aria-label="Next week" onClick={() => step(1)}><Icon name="right" size={22} /></button>
      </div>
      <div className="hm-card hm-list">
        {!events ? (failed ? <div className="hm-empty">No signal. This week will show once you're back online.</div> : <Spinner />)
          : !list.length ? <div className="hm-empty">Nothing on the calendar {off === 0 ? 'this week' : 'that week'}.</div>
          : list.map((e, i) => {
            const k = dateKey(e.start_at);
            const first = i === 0 || dateKey(list[i - 1].start_at) !== k;
            return (
              <button key={`${e.id}-${e.start_at}`} className="hm-event" onClick={() => onEvent(e.id)}>
                <span className="hm-day">{first && <><span>{DOW[dayOfWeek(k)]}</span><b>{Number(k.slice(8))}</b></>}</span>
                <span className="hm-bar" style={{ background: `var(--cat-${e.category_id}-bg, var(--cat-${e.category_id}))` }} />
                <span className="grow">
                  <span className="hm-row-title">{e.title}</span>
                  <span className="hm-meta">{[e.all_day ? 'All day' : fmtTime(e.start_at), e.location, e.mandatory && 'Mandatory'].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            );
          })}
        {failed && events && <div className="hm-empty small">Offline: showing what this phone saved last.</div>}
      </div>
    </section>
  );
}

const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']; // dayOfWeek(): 0 = Sunday

// Weeks this phone has loaded, newest 6 kept.
function readWeek(from) {
  const all = store('dc-weeks') || {};
  return all[from] ? all[from].events : null;
}
function saveWeek(from, events) {
  const all = store('dc-weeks') || {};
  all[from] = { events, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 6);
  store('dc-weeks', Object.fromEntries(keep));
}

// Home search: events (server search, same visibility as the calendar) and Resources (the Resources search engine).
function SearchResults({ q, active }) {
  const { openApp, openEvent, go } = useApp();
  const { data: items } = useLoad(() => api('/api/resources'), []);
  const index = useMemo(() => (items ? buildIndex(items) : null), [items]);
  const res = useMemo(() => (index ? search(index, q).slice(0, 8) : []), [index, q]);
  const [events, setEvents] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    setEvents(null);
    const t = setTimeout(() => api(`/api/events/search?q=${encodeURIComponent(q.trim())}`).then(setEvents).catch(() => setEvents([])), 250);
    return () => clearTimeout(t);
  }, [q, active]);
  const [best, ...others] = res.map((r) => r.item);
  const now = new Date().toISOString();
  return (
    <>
      {active && (
        <section className="hm-section">
          <Head title="Events" />
          <div className="hm-card hm-list">
            {!events ? <Spinner /> : !events.length ? <div className="hm-empty">No events match.</div> : events.slice(0, 8).map((e) => (
              <button key={e.id} className="hm-event" onClick={() => { openApp('calendar'); openEvent(e.id); }}>
                <span className="hm-bar" style={{ background: `var(--cat-${e.category_id}-bg, var(--cat-${e.category_id}))` }} />
                <span className="grow">
                  <span className="hm-row-title">{e.title}</span>
                  <span className="hm-meta">{[fmtDate(dateKey(e.start_at), { year: e.start_at.slice(0, 4) !== now.slice(0, 4) }), !e.all_day && fmtTime(e.start_at), e.location, e.end_at < now && 'Past'].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="hm-section">
        <Head title="Resources" />
        {!items ? <Spinner /> : !best ? <div className="hm-card hm-empty">Nothing in Resources matches.</div> : (
          <>
            <div className="hm-card hm-best">
              <div className="hm-meta">{best.section}</div>
              <div className="hm-lead-title static">{best.title}</div>
              {best.body && <div className="hm-lead-body clamp">{best.body}</div>}
              <div className="btn-row hm-lead-btns">
                {best.kind === 'form' && best.url && <a className="btn sm" href={best.url} target="_blank" rel="noopener noreferrer">Open form</a>}
                <button className="btn sm secondary" onClick={() => go('resources', { resource: best.id })}>Details</button>
              </div>
            </div>
            {others.length > 0 && (
              <div className="hm-card hm-list">
                {others.map((i) => (
                  <button key={i.id} className="hm-item" onClick={() => go('resources', { resource: i.id })}>
                    <span className="grow"><span className="hm-row-title one">{i.title}</span><span className="hm-meta">{i.section}</span></span>
                    <Icon name="right" className="chev" />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

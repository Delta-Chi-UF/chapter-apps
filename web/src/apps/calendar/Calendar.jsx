import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { attachDrag, atEdge, project, spring, SNAPPY, SMOOTH } from '../../motion.js';
import { useApp, BellButton } from '../../App.jsx';
import { api, catStyle, cls, store } from '../../lib.js';
import { Icon, Segmented, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { EventDetail, EventForm } from './Events.jsx';
import {
  todayKey, dateKey, addDays, addMonths, startOfWeek, dayOfWeek, monthName, dowName, fmtDate, fmtTime, isoToLocal, timeOf,
} from '../../../../shared/time.js';

const HOUR = 52;
const SCHOOL_LABEL = { no_class: 'No class', reading: 'Reading day', finals: 'Finals' };

const lastDay = (ev) => {
  const s = dateKey(ev.start_at);
  const e = dateKey(new Date(Date.parse(ev.end_at) - 1).toISOString());
  return e < s ? s : e;
};
const minutesOf = (iso) => { const [h, m] = timeOf(iso).split(':').map(Number); return h * 60 + m; };

// Month, week and day pages follow the finger sideways. Let go past a third of the screen (or flick)
// and the next page springs in carrying the finger's speed; otherwise it springs back.
function useSwipe(el, enabled, onPrev, onNext) {
  const cb = useRef({ onPrev, onNext });
  cb.current = { onPrev, onNext };
  const pending = useRef(null);
  useEffect(() => {
    const node = el.current;
    if (!node || !enabled) return undefined;
    let anim = null;
    const pager = () => node.querySelector('[data-pager]');
    const set = (x) => { const p = pager(); if (p) p.style.transform = x ? `translate3d(${x}px, 0, 0)` : ''; };
    return attachDrag(node, {
      axis: 'x',
      claim: (e, dx, dy, target) => Math.abs(dx) > Math.abs(dy) * 1.2 && atEdge(target, node, 'x'),
      start: () => { if (anim) anim.stop(); },
      move: set,
      end: (d, v) => {
        const w = node.clientWidth, land = d + project(v);
        if (Math.abs(land) > w / 3 && Math.sign(land) === Math.sign(d)) {
          set(0);
          pending.current = { from: (d < 0 ? 1 : -1) * w * 0.4, v };
          (d < 0 ? cb.current.onNext : cb.current.onPrev)();
        } else anim = spring(d, 0, { ...SNAPPY, velocity: v, onUpdate: set });
      },
    });
  }, [el, enabled]);
  // After the swap, slide the new page in from the side it came from.
  const settle = () => {
    const go = pending.current;
    pending.current = null;
    const p = el.current && el.current.querySelector('[data-pager]');
    if (!go || !p) return;
    p.style.opacity = '0.4';
    spring(go.from, 0, { ...SMOOTH, velocity: go.v, onUpdate: (x) => {
      p.style.transform = Math.abs(x) > 0.5 ? `translate3d(${x}px, 0, 0)` : '';
      p.style.opacity = String(Math.min(1, 1 - Math.abs(x / go.from) * 0.6));
    } });
  };
  return settle;
}

export default function Calendar() {
  const { me, cats, canEdit, openEventId, openEvent, dataVersion, bump } = useApp();
  const today = todayKey();
  const [view, setViewState] = useState(store('dc_view') || 'month');
  const [sel, setSel] = useState(today);
  const [hidden, setHidden] = useState(() => new Set(store('dc_hidden') || []));
  const [form, setForm] = useState(null);
  const [listDays, setListDays] = useState(120);
  const [slide, setSlide] = useState(0);
  const [searching, setSearching] = useState(false);
  const scrollRef = useRef();

  const setView = (v) => { setViewState(v); store('dc_view', v); };
  const toggleCat = (id) => {
    const next = new Set(hidden);
    next.has(id) ? next.delete(id) : next.add(id);
    setHidden(next);
    store('dc_hidden', [...next]);
  };

  const [from, to] = useMemo(() => {
    if (view === 'month') { const f = startOfWeek(sel.slice(0, 8) + '01'); return [f, addDays(f, 42)]; }
    if (view === 'list') return [today, addDays(today, listDays)];
    const f = startOfWeek(sel);
    return [f, addDays(f, 7)];
  }, [view, sel, listDays, today]);

  const { data: events = [] } = useLoad(() => api(`/api/events?from=${from}&to=${to}`), [from, to, dataVersion]);
  const { data: school = [] } = useLoad(() => api(`/api/school-days?from=${from}&to=${to}`), [from, to, dataVersion]);
  const schoolMap = useMemo(() => new Map(school.map((s) => [s.date, s])), [school]);

  const byDay = useMemo(() => {
    const m = new Map();
    for (const ev of events) {
      if (hidden.has(ev.category_id)) continue;
      const end = lastDay(ev);
      for (let d = dateKey(ev.start_at), i = 0; d <= end && i < 62; d = addDays(d, 1), i++) {
        if (!m.has(d)) m.set(d, []);
        m.get(d).push(ev);
      }
    }
    for (const list of m.values()) list.sort((a, b) => (b.all_day - a.all_day) || a.start_at.localeCompare(b.start_at));
    return m;
  }, [events, hidden]);

  const step = (dir, swiped) => {
    setSlide(swiped ? 0 : dir);
    if (view === 'month') {
      const m = addMonths(sel, dir);
      setSel(m.slice(0, 7) === today.slice(0, 7) ? today : m);
    } else if (view === 'week') setSel(addDays(sel, 7 * dir));
    else if (view === 'day') setSel(addDays(sel, dir));
  };
  const settleSwipe = useSwipe(scrollRef, view !== 'list', () => step(-1, true), () => step(1, true));
  useLayoutEffect(settleSwipe, [sel, view]);

  useEffect(() => {
    if ((view === 'week' || view === 'day') && scrollRef.current) {
      const now = new Date();
      scrollRef.current.scrollTop = sel === today ? Math.max(0, (now.getHours() - 1.5) * HOUR) : 7.5 * HOUR;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const [y, m] = sel.split('-').map(Number);
  const title = view === 'list' ? 'Upcoming' : monthName(m);

  return (
    <>
      <div className="topbar">
        <h1>{title}{view !== 'list' && <span className="yr"> {y}</span>}</h1>
        {view !== 'list' && sel !== today && <button className="pill-btn" onClick={() => setSel(today)}>Today</button>}
        {view !== 'list' && <button className="icon-btn nav-arrow" onClick={() => step(-1)} aria-label="Previous"><Icon name="left" /></button>}
        {view !== 'list' && <button className="icon-btn nav-arrow" onClick={() => step(1)} aria-label="Next"><Icon name="right" /></button>}
        <button className="icon-btn" onClick={() => setSearching(true)} aria-label="Search events"><Icon name="search" /></button>
        <BellButton />
        {canEdit.size > 0 && <button className="icon-btn" onClick={() => setForm({ date: sel })} aria-label="New event"><Icon name="plus" /></button>}
      </div>
      <div className="cal-controls">
        <Segmented options={[['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['list', 'List']]} value={view} onChange={setView} />
        <div className="filter-row">
          {me.categories.map((c) => (
            <button key={c.id} className={cls('fchip', hidden.has(c.id) && 'off')} style={catStyle(c.id)} onClick={() => toggleCat(c.id)} aria-pressed={!hidden.has(c.id)}>
              <i />{c.name}
            </button>
          ))}
          {hidden.size > 0 && <button className="fchip" onClick={() => { setHidden(new Set()); store('dc_hidden', []); }}>Show all</button>}
        </div>
        {view === 'week' && <WeekStrip sel={sel} today={today} onPick={(d) => { setSel(d); setView('day'); }} withGutter />}
        {view === 'day' && <WeekStrip sel={sel} today={today} onPick={setSel} />}
        {(view === 'week' || view === 'day') && (
          <AllDayRow days={view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(sel), i)) : [sel]} byDay={byDay} onOpen={openEvent} />
        )}
      </div>
      <div className="scroll" ref={scrollRef}>
        <div className="scroll-inner">
        {view === 'month' && (
          <>
            <div key={sel.slice(0, 7)} data-pager className={slide > 0 ? 'slide-next' : slide < 0 ? 'slide-prev' : ''}><MonthGrid sel={sel} today={today} byDay={byDay} schoolMap={schoolMap} onPick={setSel} meId={me.user.id} /></div>
            <DayAgenda day={sel} events={byDay.get(sel) || []} school={schoolMap.get(sel)} onOpen={openEvent} />
          </>
        )}
        {view === 'week' && <div key={from} data-pager className={slide > 0 ? 'slide-next' : slide < 0 ? 'slide-prev' : ''}><TimeGrid days={Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(sel), i))} byDay={byDay} today={today} schoolMap={schoolMap} onOpen={openEvent} /></div>}
        {view === 'day' && (
          <>
            {schoolMap.get(sel) && <div className={`school-tag school-${schoolMap.get(sel).kind}`} style={{ margin: '8px 12px', display: 'inline-block' }}>{schoolMap.get(sel).label || SCHOOL_LABEL[schoolMap.get(sel).kind]}</div>}
            <div key={sel} data-pager><TimeGrid days={[sel]} byDay={byDay} today={today} schoolMap={schoolMap} onOpen={openEvent} detailed /></div>
          </>
        )}
        {view === 'list' && <ListView events={events.filter((e) => !hidden.has(e.category_id))} today={today} onOpen={openEvent} onMore={() => setListDays(listDays + 120)} />}
        </div>
      </div>
      {openEventId && (
        <EventDetail id={openEventId} onClose={() => openEvent(null)}
          onEdit={(ev) => { openEvent(null); setForm({ event: ev }); }} onDuplicate={(ev) => { openEvent(null); setForm({ duplicate: ev }); }} onChanged={bump} />
      )}
      {searching && <EventSearch onClose={() => setSearching(false)} onOpen={(id) => { setSearching(false); openEvent(id); }} />}
      {form && <EventForm initial={form} cats={cats} onClose={() => setForm(null)} onSaved={(ev) => { setForm(null); bump(); if (ev) setSel(dateKey(ev.start_at)); }} />}
    </>
  );
}

// He's required there: a mandatory event meant for him, or his sober monitor shift.
export const requiredFor = (e, meId) => e.sober_me || (e.mandatory && (!e.people || e.people.includes(meId)));

function MonthGrid({ sel, today, byDay, schoolMap, onPick, meId }) {
  const first = sel.slice(0, 8) + '01';
  const start = startOfWeek(first);
  const month = sel.slice(0, 7);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const rows = cells[35].slice(0, 7) === month ? 6 : 5;
  return (
    <>
      <div className="dow-row">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="month-grid">
        {cells.slice(0, rows * 7).map((d) => {
          const evs = byDay.get(d) || [];
          const seen = new Map();
          for (const e of evs) if (!seen.has(e.category_id) || e.mandatory) seen.set(e.category_id, e);
          const dots = [...seen.values()];
          const sch = schoolMap.get(d);
          const dow = dayOfWeek(d);
          const req = evs.some((e) => requiredFor(e, meId));
          return (
            <button key={d} className={cls('cell', req && 'req', d.slice(0, 7) !== month && 'out', d === today && 'today', d === sel && 'sel', (dow === 0 || dow === 6) && 'weekend', sch && `school-${sch.kind}`)}
              onClick={() => onPick(d)} aria-label={`${fmtDate(d, { long: true })}, ${evs.length} events${req ? ', you are required' : ''}`}>
              <span className="num">{Number(d.slice(8))}</span>
              <span className="dots">
                {dots.slice(0, 4).map((e) => <i key={e.category_id} className={e.mandatory ? '' : 'hollow'} style={catStyle(e.category_id)} />)}
                {dots.length > 4 && <span className="more">+</span>}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function whenLabel(ev, day) {
  if (ev.all_day) return <>all-day</>;
  const startsToday = dateKey(ev.start_at) === day;
  const endsToday = lastDay(ev) === day;
  if (!startsToday && !endsToday) return <>all-day</>;
  if (!startsToday) return <>until<span>{fmtTime(ev.end_at)}</span></>;
  return <>{fmtTime(ev.start_at)}<span>{endsToday ? fmtTime(ev.end_at) : 'overnight'}</span></>;
}

export function EventItem({ ev, day, onOpen }) {
  if (ev.is_deadline) {
    return (
      <button className={cls('flag-chip', ev.mandatory ? 'solid' : 'hollow')} data-cat={ev.category_id} style={catStyle(ev.category_id)} onClick={() => onOpen(ev.id)}>
        <Icon name="flag" /><span>{ev.title}</span>
      </button>
    );
  }
  return (
    <button className={cls('ev', ev.mandatory ? 'solid' : 'hollow')} data-cat={ev.category_id} style={catStyle(ev.category_id)} onClick={() => onOpen(ev.id)}>
      <div className="when">{whenLabel(ev, day)}</div>
      <div className="grow">
        <div className="t">
          <span className="txt">{ev.title}</span>
          {ev.visibility === 'exec' && <Icon name="lock" className="mini" />}
          {ev.people && <Icon name="users" className="mini" />}
          {ev.series_id && <Icon name="repeat" className="mini" />}
        </div>
        {(ev.location || (ev.mandatory && ev.fine_amount)) && (
          <div className="s">{[ev.location, ev.mandatory && ev.fine_amount ? `$${ev.fine_amount} fine` : null].filter(Boolean).join(' · ')}</div>
        )}
      </div>
    </button>
  );
}

function DayAgenda({ day, events, school, onOpen }) {
  const deadlines = events.filter((e) => e.is_deadline);
  const rest = events.filter((e) => !e.is_deadline);
  return (
    <div className="agenda">
      <div className="agenda-head">
        <h3>{day === todayKey() ? 'Today · ' : ''}{fmtDate(day, { long: true })}</h3>
        {school && <span className={`school-tag school-${school.kind}`}>{school.label || SCHOOL_LABEL[school.kind]}</span>}
      </div>
      {deadlines.length > 0 && <div>{deadlines.map((e) => <EventItem key={e.id} ev={e} day={day} onOpen={onOpen} />)}</div>}
      {rest.map((e) => <EventItem key={e.id} ev={e} day={day} onOpen={onOpen} />)}
      {!events.length && <div className="empty" style={{ padding: '24px 0' }}>No events</div>}
    </div>
  );
}

function WeekStrip({ sel, today, onPick, withGutter }) {
  const start = startOfWeek(sel);
  return (
    <div className={cls('strip', !withGutter && 'day')}>
      {withGutter && <span />}
      {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => (
        <button key={d} className={cls(d === today && 'today', d === sel && !withGutter && 'sel')} onClick={() => onPick(d)}>
          {dowName(dayOfWeek(d)).slice(0, 1)}
          <span className="n">{Number(d.slice(8))}</span>
        </button>
      ))}
    </div>
  );
}

function AllDayRow({ days, byDay, onOpen }) {
  const cols = days.map((d) => (byDay.get(d) || []).filter((e) => e.all_day || (dateKey(e.start_at) < d && lastDay(e) > d)));
  if (!cols.some((c) => c.length)) return null;
  return (
    <div className="allday" style={{ '--cols': days.length }}>
      <span className="lbl">all-day</span>
      {cols.map((evs, i) => (
        <div className="col" key={days[i]}>
          {evs.map((e) => (
            <button key={e.id} className={cls('ad', e.mandatory ? 'solid' : 'hollow')} data-cat={e.category_id} style={catStyle(e.category_id)} onClick={() => onOpen(e.id)}>
              {e.is_deadline && <Icon name="flag" />}{e.title}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

// Side-by-side columns for overlapping events.
function layoutDay(evs, day) {
  const items = evs.map((ev) => {
    const s = dateKey(ev.start_at) === day ? minutesOf(ev.start_at) : 0;
    const e = dateKey(ev.end_at) === day ? minutesOf(ev.end_at) : 1440;
    return { ev, s, e: Math.max(e, s + 20) };
  }).sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], end = -1, colsEnd = [];
  const flush = () => { cluster.forEach((it) => { it.n = colsEnd.length; }); cluster = []; colsEnd = []; };
  for (const it of items) {
    if (it.s >= end && cluster.length) flush();
    let c = colsEnd.findIndex((x) => x <= it.s);
    if (c === -1) { c = colsEnd.length; colsEnd.push(it.e); } else colsEnd[c] = it.e;
    it.col = c;
    cluster.push(it);
    end = Math.max(end, it.e);
  }
  flush();
  return items;
}

function TimeGrid({ days, byDay, today, schoolMap, onOpen, detailed }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t); }, []);
  const nowMin = minutesOf(new Date().toISOString());
  return (
    <div className="tgrid" style={{ '--cols': days.length, height: 24 * HOUR + 12, paddingTop: 8 }}>
      <div className="hours">
        {Array.from({ length: 24 }, (_, h) => <div key={h} className="hour">{h === 0 ? '' : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`}</div>)}
      </div>
      {days.map((d) => {
        const timed = (byDay.get(d) || []).filter((e) => !e.all_day && !(dateKey(e.start_at) < d && lastDay(e) > d));
        const sch = schoolMap.get(d);
        return (
          <div key={d} className={cls('daycol', d === today && 'today-col', sch && `school-${sch.kind}`)}>
            {layoutDay(timed, d).map(({ ev, s, e, col, n }) => (
              <button key={ev.id} className={cls('blk', ev.mandatory ? 'solid' : 'hollow')} data-cat={ev.category_id} style={{
                ...catStyle(ev.category_id), top: (s / 60) * HOUR, height: Math.max(((e - s) / 60) * HOUR - 1, 18),
                left: `${(col / n) * 100}%`, width: `${100 / n}%`,
              }} onClick={() => onOpen(ev.id)}>
                <b>{ev.title}</b>
                {(detailed || e - s >= 60) && <span className="bt">{fmtTime(ev.start_at)}{detailed && ` – ${fmtTime(ev.end_at)}`}{detailed && ev.location ? ` · ${ev.location}` : ''}</span>}
              </button>
            ))}
            {d === today && <div className="nowline" style={{ top: (nowMin / 60) * HOUR }} />}
          </div>
        );
      })}
    </div>
  );
}

// Calendar search: events only, past and future, the same visibility as the calendar.
function EventSearch({ onClose, onOpen }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return undefined; }
    setRes(undefined);
    const t = setTimeout(() => api(`/api/events/search?q=${encodeURIComponent(q.trim())}`).then(setRes).catch(() => setRes([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  const today = todayKey();
  const up = (res || []).filter((e) => e.end_at >= new Date().toISOString());
  const past = (res || []).filter((e) => e.end_at < new Date().toISOString());
  const item = (e) => (
    <div key={e.id}>
      <div className="search-when">{dateKey(e.start_at) === today ? 'Today' : fmtDate(dateKey(e.start_at), { year: dateKey(e.start_at).slice(0, 4) !== today.slice(0, 4) })}</div>
      <EventItem ev={e} day={dateKey(e.start_at)} onOpen={onOpen} />
    </div>
  );
  return (
    <Sheet full title="Search Events" left="Done" onClose={onClose}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Event or place" autoFocus autoComplete="off" autoCorrect="off" enterKeyHint="search" />
      {res === undefined && <Spinner />}
      {res && !res.length && <div className="empty">No events match.</div>}
      {up.length > 0 && <><div className="list-title">Coming up</div><div className="agenda">{up.map(item)}</div></>}
      {past.length > 0 && <><div className="list-title">Past</div><div className="agenda">{past.map(item)}</div></>}
    </Sheet>
  );
}

function ListView({ events, today, onOpen, onMore }) {
  const groups = new Map();
  for (const ev of events) {
    const k = dateKey(ev.start_at) < today ? today : dateKey(ev.start_at);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(ev);
  }
  const keys = [...groups.keys()].sort();
  return (
    <div style={{ paddingBottom: 24 }}>
      {!keys.length && <div className="empty">No upcoming events</div>}
      {keys.map((k) => (
        <div className="list-day" key={k}>
          <h4 className={k === today ? 'today' : ''}>{k === today ? 'Today' : fmtDate(k, { long: true })}<span className="muted">{k === today ? fmtDate(k) : ''}</span></h4>
          {groups.get(k).sort((a, b) => (b.is_deadline - a.is_deadline) || (b.all_day - a.all_day) || a.start_at.localeCompare(b.start_at))
            .map((e) => <EventItem key={e.id} ev={e} day={k} onOpen={onOpen} />)}
        </div>
      ))}
      <div style={{ padding: '8px 16px' }}><button className="btn secondary" onClick={onMore}>Show more</button></div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, cls, fmtStamp, haptic } from '../../lib.js';
import { Icon, Sheet, Page, Screen, Toggle, Spinner, useLoad, timeOptions, ActionSheet } from '../../ui.jsx';
import { EventForm } from './Events.jsx';
import { addDays, daysBetween, dayOfWeek, dowName, fmtDate, fmtMinutes, todayKey, dateKey, timeOf } from '../../../../shared/time.js';

// A Page inside My events (asPage), since Calendar's second tab became My events.
export default function Polls({ active, asPage, onClose }) {
  const { me, focus, clearFocus, refreshMe, cats, canEdit, bump } = useApp();
  const polls = useLoad(() => api('/api/polls'), []);
  const avail = useLoad(() => api('/api/availability'), []);
  const { data: users = [] } = useLoad(() => api('/api/users'), []);
  const names = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
  const [menu, setMenu] = useState(false);
  const [creating, setCreating] = useState(null);
  const [openPoll, setOpenPoll] = useState(null);
  const [openAvail, setOpenAvail] = useState(null);
  const [paint, setPaint] = useState(null);
  const [eventDraft, setEventDraft] = useState(null);

  // Refresh whenever the tab is opened so results and the badge stay current.
  useEffect(() => { if (active) { polls.reload(); avail.reload(); } }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focus && focus.poll) { setOpenPoll(focus.poll); clearFocus(); }
    if (focus && focus.availability) { setOpenAvail(focus.availability); clearFocus(); }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = () => { polls.reload(); avail.reload(); refreshMe(); };

  const items = [
    ...(polls.data || []).map((p) => ({ type: 'poll', open: p.open, at: p.created_at, p })),
    ...(avail.data || []).map((a) => ({ type: 'avail', open: !a.closed_at && a.end_date >= todayKey(), at: a.created_at, a })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  const live = items.filter((i) => i.open);
  const ended = items.filter((i) => !i.open).slice(0, 15);

  const createOptions = [
    ...(me.perms.canPoll ? [
      { label: 'Pick a Time', onClick: () => setCreating('time') },
      { label: 'Ask a Question', onClick: () => setCreating('question') },
    ] : []),
    ...(me.perms.canAvail ? [{ label: 'Availability Grid', onClick: () => setCreating('grid') }] : []),
  ];

  const card = (i, isEnded) => (i.type === 'poll'
    ? <PollCard key={`p${i.p.id}`} poll={i.p} ended={isEnded} onChanged={changed} onOpen={() => setOpenPoll(i.p.id)} />
    : <AvailCard key={`a${i.a.id}`} req={i.a} ended={isEnded} onOpen={() => setOpenAvail(i.a.id)} onPaint={() => setPaint(i.a)} />);

  const poll = openPoll && (polls.data || []).find((p) => p.id === openPoll);
  const Wrap = asPage ? Page : Screen;
  return (
    <>
      <Wrap title="Polls" {...(asPage ? { back: 'My events', onBack: onClose } : {})} right={<>
        <BellButton />
        {createOptions.length > 0 && <button className="icon-btn" onClick={() => setMenu(true)} aria-label="New poll"><Icon name="plus" /></button>}
      </>}>
        {(!polls.data || !avail.data) ? <Spinner /> : (
          <>
            {live.length === 0 && <div className="empty">No active polls right now.</div>}
            {live.map((i) => card(i, false))}
            {ended.length > 0 && <div className="list-title">Ended</div>}
            {ended.map((i) => card(i, true))}
          </>
        )}
      </Wrap>
      {menu && <ActionSheet title="New poll" options={createOptions} onClose={() => setMenu(false)} />}
      {(creating === 'time' || creating === 'question') && (
        <CreatePoll kind={creating} onClose={() => setCreating(null)} onCreated={() => { setCreating(null); changed(); }} />
      )}
      {creating === 'grid' && <CreateAvail onClose={() => setCreating(null)} onCreated={() => { setCreating(null); changed(); }} />}
      {openPoll && (poll ? (
        <PollResults poll={poll} names={names} onClose={() => setOpenPoll(null)} onChanged={changed}
          onSchedule={canEdit.size > 0 ? (o) => setEventDraft({ title: poll.question, date: dateKey(o.starts_at), start_time: timeOf(o.starts_at), end_time: o.ends_at ? timeOf(o.ends_at) : null, end_date: o.ends_at ? dateKey(o.ends_at) : null }) : null} />
      ) : polls.data && <Page title="Poll" onBack={() => setOpenPoll(null)}><div className="empty">This poll was removed.</div></Page>)}
      {openAvail && <AvailFull id={openAvail} names={names} onClose={() => setOpenAvail(null)} onChanged={changed} />}
      {paint && <AvailPaint request={paint} onClose={() => setPaint(null)} onSaved={() => { setPaint(null); changed(); }} />}
      {eventDraft && <EventForm initial={eventDraft} cats={cats} onClose={() => setEventDraft(null)} onSaved={() => { setEventDraft(null); bump(); }} />}
    </>
  );
}

// ---------- polls ----------

function pollMeta(p) {
  return [
    p.created_by_name,
    p.kind === 'time' ? 'Pick times' : null,
    p.anonymous ? 'Anonymous' : null,
    p.multi_select ? 'Pick any' : 'Pick one',
    p.closed_at ? 'Ended' : p.deadline ? (p.open ? `Ends ${fmtStamp(p.deadline)}` : 'Ended') : null,
  ].filter(Boolean).join(' · ');
}

function OptionLabel({ o, kind }) {
  if (kind !== 'time') return <span className="lbl">{o.label}</span>;
  const [day, time] = o.label.split(' · ');
  return <span className="lbl"><b>{day}</b><span className="opt-time">{time}</span></span>;
}

function PollCard({ poll: p, ended, onChanged, onOpen }) {
  const { toast } = useApp();
  const [picked, setPicked] = useState(new Set(p.my_votes));
  const [askEnd, setAskEnd] = useState(false);
  useEffect(() => setPicked(new Set(p.my_votes)), [p.my_votes.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = p.voters || 0;
  const voted = p.my_votes.length > 0;
  const showResults = voted || !p.open;
  const dirty = p.multi_select && [...picked].sort().join(',') !== [...p.my_votes].sort().join(',');
  const best = Math.max(0, ...p.options.map((o) => o.count));

  async function vote(ids) {
    haptic();
    try {
      await api(`/api/polls/${p.id}/vote`, { method: 'POST', body: { option_ids: ids } });
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function end() {
    try {
      await api(`/api/polls/${p.id}/close`, { method: 'POST', body: { closed: true } });
      toast('Poll ended');
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  const tap = (o) => {
    if (!p.open) return onOpen();
    if (p.multi_select) {
      haptic();
      const n = new Set(picked);
      n.has(o.id) ? n.delete(o.id) : n.add(o.id);
      setPicked(n);
    } else vote(p.my_votes[0] === o.id ? [] : [o.id]);
  };

  return (
    <div className={cls('card', ended && 'ended')}>
      <div className="card-kind">
        <Icon name={p.kind === 'time' ? 'clock' : 'poll'} size={14} />{p.kind === 'time' ? 'When works?' : 'Poll'}
        {!ended && !voted && <span className="new-dot">Needs your answer</span>}
      </div>
      <h3>{p.question}</h3>
      <div className="meta">{pollMeta(p)}</div>
      {p.options.map((o) => {
        const pct = total ? Math.round((o.count / total) * 100) : 0;
        const mine = p.my_votes.includes(o.id);
        return (
          <button key={o.id} className={cls('opt', mine && 'mine', picked.has(o.id) && 'picked', !p.open && o.count === best && best > 0 && 'best')} onClick={() => tap(o)}>
            {showResults && <span className="fillbar" style={{ width: `${pct}%` }} />}
            {p.open && <span className={cls('check', p.multi_select && 'sq')}>{(picked.has(o.id) || mine) && <Icon name="check" />}</span>}
            <OptionLabel o={o} kind={p.kind} />
            {showResults && <span className="pct">{o.count}</span>}
          </button>
        );
      })}
      {dirty && <button className="btn sm" style={{ marginTop: 4 }} onClick={() => vote([...picked])}>Submit</button>}
      <div className="card-actions">
        <button className="link-btn" onClick={onOpen}>{total} {total === 1 ? 'response' : 'responses'} · Results</button>
        {p.open && p.can_manage && <button className="link-btn danger" onClick={() => setAskEnd(true)}>End poll</button>}
      </div>
      {askEnd && <ActionSheet title="End this poll? Nobody can answer after it ends." onClose={() => setAskEnd(false)}
        options={[{ label: 'End Poll', destructive: true, onClick: end }]} />}
    </div>
  );
}

function PollResults({ poll: p, names, onClose, onChanged, onSchedule }) {
  const { toast } = useApp();
  const [ask, setAsk] = useState(false);
  const total = p.voters || 0;
  const best = Math.max(0, ...p.options.map((o) => o.count));
  const ordered = p.kind === 'time' ? p.options : p.options.slice().sort((a, b) => b.count - a.count);
  async function act(path, method = 'POST', body = {}) {
    try {
      await api(path, { method, body });
      onChanged();
      if (method === 'DELETE') onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  return (
    <Page title="Results" back="Polls" onBack={onClose}>
      <h2 style={{ margin: '4px 0' }}>{p.question}</h2>
      <div className="muted small" style={{ marginBottom: 14 }}>{pollMeta(p)} · {total} {total === 1 ? 'response' : 'responses'}</div>
      {ordered.map((o) => (
        <div key={o.id}>
          <div className={cls('opt', o.count === best && best > 0 && 'best')} style={{ minHeight: 52 }}>
            <span className="fillbar" style={{ width: `${total ? (o.count / total) * 100 : 0}%` }} />
            <OptionLabel o={o} kind={p.kind} />
            <span className="pct" style={{ fontSize: 15 }}>{o.count}</span>
          </div>
          {o.voters && o.voters.length > 0 && <div className="voters">{o.voters.map((id) => names.get(id) || 'Brother').join(', ')}</div>}
          {p.kind === 'time' && onSchedule && o.count === best && best > 0 && (
            <button className="link-btn small" style={{ margin: '0 0 12px 12px' }} onClick={() => onSchedule(o)}>Add this time to the calendar</button>
          )}
        </div>
      ))}
      {p.anonymous && <p className="small muted center">Anonymous poll: nobody can see who picked what.</p>}
      {p.can_manage && (
        <div className="list" style={{ marginTop: 16 }}>
          <button className="row" onClick={() => act(`/api/polls/${p.id}/close`, 'POST', { closed: !p.closed_at })}>
            <div className="grow" style={{ color: 'var(--accent)' }}>{p.closed_at ? 'Reopen poll' : 'End poll now'}</div>
          </button>
          <button className="row" onClick={() => setAsk(true)}><div className="grow" style={{ color: '#ff3b30' }}>Delete poll</div></button>
        </div>
      )}
      {ask && <ActionSheet title="Delete this poll?" onClose={() => setAsk(false)} options={[{ label: 'Delete Poll', destructive: true, onClick: () => act(`/api/polls/${p.id}`, 'DELETE') }]} />}
    </Page>
  );
}

const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function CreatePoll({ kind, onClose, onCreated }) {
  const { me, toast } = useApp();
  const tomorrow = addDays(todayKey(), 1);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [times, setTimes] = useState([{ date: tomorrow, start: '19:00', end: '20:00' }]);
  const [multi, setMulti] = useState(kind === 'time');
  const [anon, setAnon] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [notify, setNotify] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = q.trim() && (kind === 'time' ? times.length >= 1 : opts.filter((o) => o.trim()).length >= 2);

  const setTime = (i, patch) => setTimes(times.map((t, j) => {
    if (j !== i) return t;
    const next = { ...t, ...patch };
    // Moving the start keeps the same length.
    if (patch.start && t.end) next.end = hhmm(Math.min(toMin(patch.start) + (toMin(t.end) - toMin(t.start)), 23 * 60 + 59));
    return next;
  }));
  const addTime = () => {
    const last = times[times.length - 1];
    setTimes([...times, { ...last, date: addDays(last.date, 1) }]);
  };

  async function save() {
    setErr('');
    setBusy(true);
    try {
      const options = kind === 'time'
        ? times.map((t) => ({ start: `${t.date}T${t.start}`, end: t.end ? `${t.date}T${t.end}` : null }))
        : opts;
      const r = await api('/api/polls', { method: 'POST', body: { question: q, kind, options, multi_select: multi, anonymous: anon, deadline: deadline || null } });
      if (notify) {
        await api('/api/admin/notifications', { method: 'POST', body: { title: kind === 'time' ? 'When works for you?' : 'New poll', body: q, link: `/?poll=${r.id}`, audience: { type: 'everyone' } } });
      }
      toast('Poll created');
      onCreated();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet full title={kind === 'time' ? 'Pick a Time' : 'New Poll'} onClose={onClose} right="Create" onRight={save} rightDisabled={!valid || busy}>
      <div className="list">
        <label className="row title-input">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'time' ? 'What for? (e.g. Retreat planning)' : 'Question'} maxLength={200} />
        </label>
      </div>
      {kind === 'time' ? (
        <>
          <div className="list-title">Times to choose from</div>
          <div className="list">
            {times.map((t, i) => (
              <div className="row time-opt" key={i}>
                <input type="date" value={t.date} onChange={(e) => e.target.value && setTime(i, { date: e.target.value })} />
                <input type="time" step="900" value={t.start} onChange={(e) => e.target.value && setTime(i, { start: e.target.value })} />
                <span className="muted">–</span>
                <input type="time" step="900" value={t.end} onChange={(e) => setTime(i, { end: e.target.value })} />
                {times.length > 1 && <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--text3)' }} onClick={() => setTimes(times.filter((_, j) => j !== i))} aria-label="Remove time"><Icon name="x" size={18} /></button>}
              </div>
            ))}
            {times.length < 20 && <button className="row" onClick={addTime}><Icon name="plus" className="ico" style={{ color: 'var(--accent)' }} /><div className="grow" style={{ color: 'var(--accent)' }}>Add another time</div></button>}
          </div>
          <p className="list-foot">Brothers tap every time that works for them. You'll see the counts and who picked what.</p>
        </>
      ) : (
        <>
          <div className="list-title">Options</div>
          <div className="list">
            {opts.map((o, i) => (
              <div className="row" key={i}>
                <input value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} style={{ textAlign: 'left' }} maxLength={100} />
                {opts.length > 2 && <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--text3)' }} onClick={() => setOpts(opts.filter((_, j) => j !== i))} aria-label="Remove option"><Icon name="x" size={18} /></button>}
              </div>
            ))}
            {opts.length < 20 && <button className="row" onClick={() => setOpts([...opts, ''])}><Icon name="plus" className="ico" style={{ color: 'var(--accent)' }} /><div className="grow" style={{ color: 'var(--accent)' }}>Add option</div></button>}
          </div>
        </>
      )}
      <div className="list">
        <div className="row"><div className="grow">Allow picking more than one</div><Toggle checked={multi} onChange={setMulti} label="Multiple choice" /></div>
        <div className="row"><div className="grow">Anonymous<div className="sub">Hide who picked what</div></div><Toggle checked={anon} onChange={setAnon} label="Anonymous" /></div>
        <label className="row"><div className="grow">Ends automatically<div className="sub">Optional. You can also end it anytime.</div></div><input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} style={{ flex: 'none', maxWidth: 190 }} /></label>
        {me.perms.admin && <div className="row"><div className="grow">Notify everyone</div><Toggle checked={notify} onChange={setNotify} label="Notify everyone" /></div>}
      </div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// ---------- availability grid (for the rare full-week ask) ----------

const slotKey = (day, min) => `${day}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const range = (a, b, step = 30) => Array.from({ length: Math.max(0, (b - a) / step) }, (_, i) => a + i * step);

function requestShape(r) {
  const n = daysBetween(r.start_date, r.end_date) + 1;
  const days = Array.from({ length: n }, (_, i) => addDays(r.start_date, i)).map((d) => ({ key: d, top: dowName(dayOfWeek(d)), sub: `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` }));
  return { days, mins: range(r.day_start, r.day_end), key: slotKey };
}

export function AGrid({ shape, mode, selected, onChange, counts = {}, max = 1, picked, onPick, cellH = 22 }) {
  const painting = useRef(null);
  const apply = (k) => onChange((prev) => {
    const n = new Set(prev);
    painting.current ? n.add(k) : n.delete(k);
    return n;
  });
  const handlers = mode === 'paint' ? {
    onPointerDown: (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      e.preventDefault();
      painting.current = !selected.has(k);
      haptic();
      apply(k);
    },
    onPointerMove: (e) => {
      if (painting.current === null) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const k = el && el.dataset && el.dataset.k;
      if (k) apply(k);
    },
    onPointerUp: () => { painting.current = null; },
    onPointerCancel: () => { painting.current = null; },
  } : {};
  const mini = mode === 'mini';
  return (
    <div className="agrid-wrap">
      <div className={cls('agrid', mini && 'mini static')} {...handlers}
        style={{ gridTemplateColumns: `${mini ? 0 : 44}px repeat(${shape.days.length}, minmax(${mini ? 6 : 34}px, 1fr))`, gridAutoRows: mini ? 5 : cellH }}>
        {!mini && <><span />{shape.days.map((d) => <div key={d.key} className="hd" style={{ gridRow: 'span 2' }}>{d.top}<br />{d.sub}</div>)}<span /></>}
        {shape.mins.map((m) => (
          <React.Fragment key={m}>
            {!mini ? <div className="tm">{m % 60 === 0 ? fmtMinutes(m) : ''}</div> : <span />}
            {shape.days.map((d) => {
              const k = shape.key(d.key, m);
              const n = (counts[k] || []).length;
              if (mode === 'paint') return <div key={k} data-k={k} className={cls('sl', selected.has(k) && 'on')} />;
              return (
                <div key={k} data-k={k} className={cls('sl', n && 'heat', picked === k && 'picked')} style={n ? { '--h': Math.max(0.15, n / max) } : undefined}
                  onClick={onPick ? () => { haptic(); onPick(k); } : undefined} />
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

const maxCount = (slots) => Math.max(1, ...Object.values(slots || {}).map((v) => v.length));

function AvailCard({ req: r, ended, onOpen, onPaint }) {
  return (
    <div className={cls('card', ended && 'ended')}>
      <div className="card-kind"><Icon name="cal" size={14} />Availability{!ended && !r.responded && <span className="new-dot">Needs your answer</span>}</div>
      <h3>{r.title}</h3>
      <div className="meta">
        {fmtDate(r.start_date)} – {fmtDate(r.end_date)} · {fmtMinutes(r.day_start)}–{r.day_end === 1440 ? 'midnight' : fmtMinutes(r.day_end)}
        <br />{r.responders} {r.responders === 1 ? 'brother has' : 'brothers have'} responded{ended ? ' · Ended' : ''}
      </div>
      <button className="mini-heat" onClick={onOpen} aria-label="Open heatmap">
        <AGrid shape={requestShape(r)} mode="mini" counts={r.slots} max={maxCount(r.slots)} />
      </button>
      {!ended && (
        <button className={cls('btn sm', r.responded && 'secondary')} onClick={onPaint}>
          {r.responded ? <><Icon name="check" size={16} /> Edit my times</> : 'Mark when I’m free'}
        </button>
      )}
    </div>
  );
}

function AvailFull({ id, names, onClose, onChanged }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api(`/api/availability/${id}`), [id]);
  const [picked, setPicked] = useState(null);
  const shape = data && requestShape(data);
  const max = data ? maxCount(data.slots) : 1;
  const who = picked && data ? (data.slots[picked] || []) : [];
  const label = (k) => { const [h, m] = k.slice(11).split(':').map(Number); return `${fmtDate(k.slice(0, 10))} at ${fmtMinutes(h * 60 + m)}`; };

  async function toggleClosed() {
    try {
      await api(`/api/availability/${id}/close`, { method: 'POST', body: { closed: !data.closed_at } });
      reload();
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <Page title={data ? data.title : 'Availability'} back="Polls" onBack={onClose}>
      {!data ? <Spinner /> : (
        <>
          <div className="muted small" style={{ marginBottom: 8 }}>{data.responders} {data.responders === 1 ? 'brother' : 'brothers'} responded. Tap a slot to see who is free.</div>
          <div className="legend-scale">
            <span>Fewer</span>
            {[0.15, 0.4, 0.7, 1].map((h) => <i key={h} style={{ background: `color-mix(in srgb, var(--good) ${h * 100}%, var(--fill))` }} />)}
            <span>More (max {max})</span>
          </div>
          <AGrid shape={shape} mode="heat" counts={data.slots} max={max} picked={picked} onPick={setPicked} cellH={26} />
          <div className="who">
            {!picked ? <span className="muted">Tap a slot to see exactly who is free.</span> : (
              <>
                <b>{label(picked)}</b> · {who.length} free
                <div style={{ marginTop: 6 }}>{who.length ? who.map((u) => names.get(u) || 'Brother').join(', ') : <span className="muted">Nobody yet</span>}</div>
              </>
            )}
          </div>
          {data.can_manage && (
            <div className="list" style={{ marginTop: 16 }}>
              <button className="row" onClick={toggleClosed}><div className="grow" style={{ color: 'var(--accent)' }}>{data.closed_at ? 'Reopen' : 'End it now'}</div></button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function AvailPaint({ request, onClose, onSaved }) {
  const { toast } = useApp();
  const { data } = useLoad(() => api(`/api/availability/${request.id}`), []);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !sel) setSel(new Set(data.mine)); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true);
    try {
      await api(`/api/availability/${request.id}/mine`, { method: 'PUT', body: { slots: [...sel] } });
      toast('Saved');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  }

  return (
    <Sheet full title="When are you free?" onClose={onClose} right="Save" onRight={save} rightDisabled={!sel || busy}>
      <p className="muted small" style={{ marginTop: 0 }}>Tap or drag across the slots when you're free. Each box is 30 minutes.</p>
      {!sel ? <Spinner /> : <AGrid shape={requestShape(request)} mode="paint" selected={sel} onChange={setSel} cellH={24} />}
      {sel && <button className="btn secondary sm" style={{ marginTop: 14 }} onClick={() => setSel(new Set())}>Clear all</button>}
    </Sheet>
  );
}

function CreateAvail({ onClose, onCreated }) {
  const { toast } = useApp();
  const t = todayKey();
  const [f, setF] = useState({ title: '', start_date: t, end_date: addDays(t, 6), day_start: 600, day_end: 1320 });
  const [err, setErr] = useState('');
  const set = (k, num) => (e) => setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });
  async function save() {
    setErr('');
    try {
      await api('/api/availability', { method: 'POST', body: f });
      toast('Created');
      onCreated();
    } catch (e) {
      setErr(e.message);
    }
  }
  return (
    <Sheet title="Availability Grid" onClose={onClose} right="Create" onRight={save} rightDisabled={!f.title.trim()}>
      <p className="muted small" style={{ marginTop: 0 }}>For when you need everyone's free time across a whole week. For a few options, use <b>Pick a Time</b> instead.</p>
      <div className="list">
        <label className="row title-input"><input value={f.title} onChange={set('title')} placeholder="What's it for?" maxLength={100} /></label>
      </div>
      <div className="list">
        <label className="row"><div className="grow">First day</div><input type="date" value={f.start_date} onChange={set('start_date')} style={{ flex: 'none' }} /></label>
        <label className="row"><div className="grow">Last day</div><input type="date" value={f.end_date} min={f.start_date} max={addDays(f.start_date, 13)} onChange={set('end_date')} style={{ flex: 'none' }} /></label>
        <label className="row"><div className="grow">Each day from</div>
          <select value={f.day_start} onChange={set('day_start', true)} style={{ flex: 'none' }}>{timeOptions(0, 1410).map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select>
        </label>
        <label className="row"><div className="grow">Until</div>
          <select value={f.day_end} onChange={set('day_end', true)} style={{ flex: 'none' }}>{timeOptions(30, 1440).map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select>
        </label>
      </div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

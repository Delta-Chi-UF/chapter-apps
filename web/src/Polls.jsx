import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, cls, fmtStamp } from './lib.js';
import { Icon, Sheet, Toggle, Segmented, Spinner, useLoad, timeOptions, ActionSheet } from './ui.jsx';
import { addDays, daysBetween, dayOfWeek, dowName, fmtDate, fmtMinutes, todayKey, localToIso } from '../../shared/time.js';

export default function Polls() {
  const { me, focus, clearFocus, dataVersion } = useApp();
  const [seg, setSeg] = useState(focus && focus.availability ? 'avail' : 'polls');
  const [creating, setCreating] = useState(false);
  const { data: users = [] } = useLoad(() => api('/api/users'), []);
  const names = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);

  useEffect(() => { if (focus && focus.availability) setSeg('avail'); if (focus && focus.poll) setSeg('polls'); }, [focus]);

  const canCreate = seg === 'polls' ? me.perms.canPoll : me.perms.canAvail;
  return (
    <>
      <div className="topbar">
        <h1>{seg === 'polls' ? 'Polls' : 'Availability'}</h1>
        <BellButton />
        {canCreate && <button className="icon-btn" onClick={() => setCreating(true)} aria-label="Create"><Icon name="plus" /></button>}
      </div>
      <div className="cal-controls" style={{ paddingTop: 2 }}>
        <Segmented options={[['polls', 'Polls'], ['avail', 'Availability']]} value={seg} onChange={(v) => { setSeg(v); clearFocus(); }} />
      </div>
      <div className="scroll page">
        <div className="page-pad">
          {seg === 'polls' ? <PollList names={names} key={dataVersion} creating={creating} setCreating={setCreating} />
            : <AvailList names={names} key={dataVersion} creating={creating} setCreating={setCreating} />}
        </div>
      </div>
    </>
  );
}

// ---------- polls ----------

function PollList({ names, creating, setCreating }) {
  const { focus } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/polls'), []);
  const [expanded, setExpanded] = useState(null);
  useEffect(() => { if (focus && focus.poll) setExpanded(focus.poll); }, [focus]);
  const exp = data && data.find((p) => p.id === expanded);
  return (
    <>
      {error && <div className="err">{error.message}</div>}
      {!data ? <Spinner /> : !data.length ? <div className="empty">No polls yet.</div>
        : data.map((p) => <PollCard key={p.id} poll={p} onChanged={reload} onExpand={() => setExpanded(p.id)} />)}
      {exp && <PollResults poll={exp} names={names} onClose={() => setExpanded(null)} onChanged={reload} />}
      {creating && <CreatePoll onClose={() => setCreating(false)} onCreated={() => { setCreating(false); reload(); }} />}
    </>
  );
}

function pollMeta(p) {
  return [
    p.created_by_name,
    p.anonymous ? 'Anonymous' : 'Named',
    p.multi_select ? 'Pick any' : 'Pick one',
    p.closed_at ? 'Closed' : p.deadline ? (p.open ? `Closes ${fmtStamp(p.deadline)}` : 'Closed') : null,
  ].filter(Boolean).join(' · ');
}

function PollCard({ poll: p, onChanged, onExpand }) {
  const { toast } = useApp();
  const [picked, setPicked] = useState(new Set(p.my_votes));
  useEffect(() => setPicked(new Set(p.my_votes)), [p.my_votes.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = p.voters || 0;
  const voted = p.my_votes.length > 0;
  const showResults = voted || !p.open;
  const dirty = p.multi_select && [...picked].sort().join(',') !== [...p.my_votes].sort().join(',');

  async function vote(ids) {
    try {
      await api(`/api/polls/${p.id}/vote`, { method: 'POST', body: { option_ids: ids } });
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  const tap = (o) => {
    if (!p.open) return onExpand();
    if (p.multi_select) {
      const n = new Set(picked);
      n.has(o.id) ? n.delete(o.id) : n.add(o.id);
      setPicked(n);
    } else vote(p.my_votes[0] === o.id ? [] : [o.id]);
  };

  return (
    <div className="card">
      <h3>{p.question}</h3>
      <div className="meta">{pollMeta(p)}</div>
      {p.options.map((o) => {
        const pct = total ? Math.round((o.count / total) * 100) : 0;
        const mine = p.my_votes.includes(o.id);
        return (
          <button key={o.id} className={cls('opt', mine && 'mine', picked.has(o.id) && 'picked')} onClick={() => tap(o)}>
            {showResults && <span className="fillbar" style={{ width: `${pct}%` }} />}
            {p.open && <span className={cls('check', p.multi_select && 'sq')}>{(picked.has(o.id) || mine) && <Icon name="check" />}</span>}
            <span className="lbl">{o.label}</span>
            {showResults && <span className="pct">{o.count} · {pct}%</span>}
          </button>
        );
      })}
      {dirty && <button className="btn sm" style={{ marginTop: 4 }} onClick={() => vote([...picked])}>Submit</button>}
      <div className="card-actions">
        <button className="link-btn" onClick={onExpand}>{total} {total === 1 ? 'vote' : 'votes'} · See results</button>
      </div>
    </div>
  );
}

function PollResults({ poll: p, names, onClose, onChanged }) {
  const { toast } = useApp();
  const [ask, setAsk] = useState(false);
  const total = p.voters || 0;
  const max = Math.max(1, ...p.options.map((o) => o.count));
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
    <Sheet title="Results" onClose={onClose} left="Done">
      <h2 style={{ margin: '4px 0' }}>{p.question}</h2>
      <div className="muted small" style={{ marginBottom: 14 }}>{pollMeta(p)} · {total} {total === 1 ? 'voter' : 'voters'}</div>
      {p.options.slice().sort((a, b) => b.count - a.count).map((o) => (
        <div key={o.id}>
          <div className={cls('opt', o.count === max && o.count > 0 && 'mine')} style={{ minHeight: 52 }}>
            <span className="fillbar" style={{ width: `${total ? (o.count / total) * 100 : 0}%` }} />
            <span className="lbl" style={{ fontSize: 17 }}>{o.label}</span>
            <span className="pct" style={{ fontSize: 15 }}>{o.count}</span>
          </div>
          {o.voters && o.voters.length > 0 && <div className="voters">{o.voters.map((id) => names.get(id) || 'Brother').join(', ')}</div>}
        </div>
      ))}
      {p.anonymous && <p className="small muted center">Anonymous poll: nobody can see who picked what.</p>}
      {p.can_manage && (
        <div className="list" style={{ marginTop: 16 }}>
          <button className="row" onClick={() => act(`/api/polls/${p.id}/close`, 'POST', { closed: !p.closed_at })}>
            <div className="grow" style={{ color: 'var(--accent)' }}>{p.closed_at ? 'Reopen poll' : 'Close poll now'}</div>
          </button>
          <button className="row" onClick={() => setAsk(true)}><div className="grow" style={{ color: '#ff3b30' }}>Delete poll</div></button>
        </div>
      )}
      {ask && <ActionSheet title="Delete this poll?" onClose={() => setAsk(false)} options={[{ label: 'Delete Poll', destructive: true, onClick: () => act(`/api/polls/${p.id}`, 'DELETE') }]} />}
    </Sheet>
  );
}

function CreatePoll({ onClose, onCreated }) {
  const { me, toast } = useApp();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [anon, setAnon] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [notify, setNotify] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = q.trim() && opts.filter((o) => o.trim()).length >= 2;

  async function save() {
    setErr('');
    setBusy(true);
    try {
      const r = await api('/api/polls', { method: 'POST', body: { question: q, options: opts, multi_select: multi, anonymous: anon, deadline: deadline || null } });
      if (notify) {
        await api('/api/admin/notifications', { method: 'POST', body: { title: 'New poll', body: q, link: `/?poll=${r.id}`, audience: { type: 'everyone' } } });
      }
      toast('Poll created');
      onCreated();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet full title="New Poll" onClose={onClose} right="Create" onRight={save} rightDisabled={!valid || busy}>
      <div className="list">
        <label className="row title-input"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Question" maxLength={200} autoFocus /></label>
      </div>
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
      <div className="list">
        <div className="row"><div className="grow">Allow multiple choices</div><Toggle checked={multi} onChange={setMulti} label="Multiple choice" /></div>
        <div className="row"><div className="grow">Anonymous<div className="sub">Hide who picked what</div></div><Toggle checked={anon} onChange={setAnon} label="Anonymous" /></div>
        <label className="row"><div className="grow">Deadline<div className="sub">Optional</div></div><input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} style={{ flex: 'none' }} /></label>
        {me.perms.admin && <div className="row"><div className="grow">Notify everyone</div><Toggle checked={notify} onChange={setNotify} label="Notify everyone" /></div>}
      </div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// ---------- availability ----------

const slotKey = (day, min) => `${day}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const standingKey = (dow, min) => `${dow}-${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const range = (a, b, step = 30) => Array.from({ length: Math.max(0, (b - a) / step) }, (_, i) => a + i * step);

function requestShape(r) {
  const n = daysBetween(r.start_date, r.end_date) + 1;
  const days = Array.from({ length: n }, (_, i) => addDays(r.start_date, i)).map((d) => ({ key: d, top: dowName(dayOfWeek(d)), sub: `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` }));
  return { days, mins: range(r.day_start, r.day_end), key: slotKey };
}

const STANDING = { days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ key: String(d), top: dowName(d), sub: '' })), mins: range(8 * 60, 24 * 60), key: standingKey };

// One grid for painting your own slots, the full heatmap and the mini preview.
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
  const gutter = mini ? 0 : 44;
  return (
    <div className="agrid-wrap">
      <div className={cls('agrid', mini && 'mini static')} {...handlers}
        style={{ gridTemplateColumns: `${gutter}px repeat(${shape.days.length}, minmax(${mini ? 6 : 34}px, 1fr))`, gridAutoRows: mini ? 5 : cellH }}>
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
                  onClick={onPick ? () => onPick(k) : undefined} />
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

const maxCount = (slots) => Math.max(1, ...Object.values(slots || {}).map((v) => v.length));

function AvailList({ names, creating, setCreating }) {
  const { focus, me } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/availability'), []);
  const standing = useLoad(() => api('/api/availability/standing'), []);
  const [full, setFull] = useState(null);
  const [paint, setPaint] = useState(null);
  useEffect(() => { if (focus && focus.availability) setFull(focus.availability); }, [focus]);

  return (
    <>
      {error && <div className="err">{error.message}</div>}
      {!data ? <Spinner /> : (
        <>
          {!data.length && <div className="empty">No availability requests right now.{me.perms.canAvail ? ' Tap + to ask for a week.' : ''}</div>}
          {data.map((r) => (
            <div className="card" key={r.id}>
              <h3>{r.title}</h3>
              <div className="meta">
                {fmtDate(r.start_date)} – {fmtDate(r.end_date)} · {fmtMinutes(r.day_start)}–{r.day_end === 1440 ? 'midnight' : fmtMinutes(r.day_end)}
                <br />{r.responders} {r.responders === 1 ? 'brother has' : 'brothers have'} responded{r.closed_at ? ' · Closed' : ''}
              </div>
              <button className="mini-heat" onClick={() => setFull(r.id)} aria-label="Open heatmap">
                <AGrid shape={requestShape(r)} mode="mini" counts={r.slots} max={maxCount(r.slots)} />
              </button>
              {!r.closed_at && (
                <button className={cls('btn sm', r.responded && 'secondary')} onClick={() => setPaint({ request: r })}>
                  {r.responded ? <><Icon name="check" size={16} /> Edit my times</> : 'Mark when I’m free'}
                </button>
              )}
            </div>
          ))}
          <div className="list-title">Usual availability</div>
          <div className="card">
            <div className="meta">Your normal weekly free times. Optional: update it whenever you want. {standing.data ? `${standing.data.responders} brothers have filled it out.` : ''}</div>
            {standing.data && (
              <button className="mini-heat" onClick={() => setFull('standing')} aria-label="Open usual availability heatmap">
                <AGrid shape={STANDING} mode="mini" counts={standing.data.slots} max={maxCount(standing.data.slots)} />
              </button>
            )}
            <button className="btn sm secondary" onClick={() => setPaint({ standing: true })}>Edit my usual times</button>
          </div>
        </>
      )}
      {full && <AvailFull id={full} names={names} onClose={() => setFull(null)} onChanged={reload} />}
      {paint && <AvailPaint {...paint} onClose={() => setPaint(null)} onSaved={() => { setPaint(null); reload(); standing.reload(); }} />}
      {creating && <CreateAvail onClose={() => setCreating(false)} onCreated={() => { setCreating(false); reload(); }} />}
    </>
  );
}

function AvailFull({ id, names, onClose, onChanged }) {
  const { toast } = useApp();
  const isStanding = id === 'standing';
  const { data, reload } = useLoad(() => api(isStanding ? '/api/availability/standing' : `/api/availability/${id}`), [id]);
  const [picked, setPicked] = useState(null);
  const shape = data && (isStanding ? STANDING : requestShape(data));
  const max = data ? maxCount(data.slots) : 1;
  const who = picked && data ? (data.slots[picked] || []) : [];

  function label(k) {
    if (isStanding) { const [d, t] = k.split('-'); const [h, m] = t.split(':').map(Number); return `${dowName(Number(d))}s at ${fmtMinutes(h * 60 + m)}`; }
    const [h, m] = k.slice(11).split(':').map(Number);
    return `${fmtDate(k.slice(0, 10))} at ${fmtMinutes(h * 60 + m)}`;
  }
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
    <Sheet full title={isStanding ? 'Usual availability' : data ? data.title : 'Availability'} onClose={onClose} left="Done">
      {!data ? <Spinner /> : (
        <>
          <div className="muted small" style={{ marginBottom: 8 }}>
            {data.responders} {data.responders === 1 ? 'brother' : 'brothers'} responded. Tap a slot to see who is free.
          </div>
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
          {!isStanding && data.can_manage && (
            <div className="list" style={{ marginTop: 16 }}>
              <button className="row" onClick={toggleClosed}><div className="grow" style={{ color: 'var(--accent)' }}>{data.closed_at ? 'Reopen request' : 'Close request'}</div></button>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

function AvailPaint({ request, standing, onClose, onSaved }) {
  const { toast } = useApp();
  const { data } = useLoad(() => api(standing ? '/api/availability/standing' : `/api/availability/${request.id}`), []);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !sel) setSel(new Set(data.mine)); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shape = standing ? STANDING : request && requestShape(request);

  async function save() {
    setBusy(true);
    try {
      await api(standing ? '/api/availability/standing' : `/api/availability/${request.id}/mine`, { method: 'PUT', body: { slots: [...sel] } });
      toast('Saved');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet full title={standing ? 'My usual times' : 'When are you free?'} onClose={onClose} right="Save" onRight={save} rightDisabled={!sel || busy}>
      <p className="muted small" style={{ marginTop: 0 }}>Tap or drag across the slots when you're free. Each box is 30 minutes.</p>
      {!sel ? <Spinner /> : <AGrid shape={shape} mode="paint" selected={sel} onChange={setSel} cellH={24} />}
      {sel && (
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn secondary sm" onClick={() => setSel(new Set())}>Clear all</button>
        </div>
      )}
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
      toast('Request created');
      onCreated();
    } catch (e) {
      setErr(e.message);
    }
  }
  return (
    <Sheet title="Ask for availability" onClose={onClose} right="Create" onRight={save} rightDisabled={!f.title.trim()}>
      <div className="list">
        <label className="row title-input"><input value={f.title} onChange={set('title')} placeholder="What's it for? (e.g. Retreat planning)" maxLength={100} autoFocus /></label>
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
      <p className="list-foot">Up to 14 days, in 30-minute slots. Everyone can see the results heatmap.</p>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

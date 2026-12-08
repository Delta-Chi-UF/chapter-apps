import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls, haptic } from '../../lib.js';
import { Icon, Sheet, Spinner, Segmented, HoldButton, useLoad } from '../../ui.jsx';
import { fmtDate, todayKey, addDays, monthName } from '../../../../shared/time.js';

// Spring update phase 5: cleaning sign-ups (worker/apps/housing/signups.js). The housing team, A or B posts a
// month's days with a cap; every active brother picks his days; full days close. Each day is a House event
// with check-in on, and its leader shows the code when the cleaning is done.

const hm = (s) => {
  if (!s) return '';
  const [h, m] = s.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function CleaningDays({ active }) {
  const { me, toast, bump } = useApp();
  const [month, setMonth] = useState(null);
  const { data, error, reload } = useLoad(() => api(`/api/housing/days${month ? `?month=${month}` : ''}`), [month, active]);
  const [busy, setBusy] = useState(false);
  const [posting, setPosting] = useState(false);
  const [day, setDay] = useState(null);
  const [unpicked, setUnpicked] = useState(false);
  if (error) return <div className="empty">{error.message}</div>;
  if (!data) return <Spinner />;
  if (!data.posted && !data.can_manage) return null;

  const go = async (d, on) => {
    haptic();
    setBusy(true);
    try {
      await api(`/api/housing/days/${d.id}/signup`, { method: on ? 'POST' : 'DELETE' });
      toast(on ? `You're on ${fmtDate(d.date)}` : 'Dropped');
      bump();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
    reload();
  };
  const done = data.required != null && data.my_count >= data.required && data.required > 0;
  const active_ = me.user.member === 'active';

  return (
    <>
      <div className="list-title">Cleaning days{data.posted ? ` · ${data.label}` : ''}</div>
      {data.months.length > 1 && (
        <div className="ck-seg"><Segmented options={data.months.map((m) => [m.month, m.label.split(' ')[0]])} value={data.month} onChange={setMonth} /></div>
      )}
      {data.posted ? (
        <>
          {active_ && (
            <div className="note">
              {data.required ? <>Pick <b>{plural(data.required, 'day')}</b>. You have {data.my_count}.</> : 'Pick the days you can clean.'}
              {' '}Each runs {hm(data.start_time)} to {hm(data.end_time)}. Scan the leader's code when you finish.
            </div>
          )}
          <div className="list">
            {data.days.map((d) => (
              <div key={d.id} className={cls('row', d.mine && 'cd-mine')}>
                <button className="grow cd-day" onClick={() => setDay(d)}>
                  <div>{fmtDate(d.date)}{d.mine && <Icon name="check" size={16} className="ck-ok" />}</div>
                  <div className="sub">{d.count} of {d.cap}{d.leader ? ` · Leader ${d.leader.name}` : ''}</div>
                </button>
                {!active_ ? null : d.past ? <span className="muted small">Done</span>
                  : d.mine ? <button className="btn sm secondary" disabled={busy} onClick={() => go(d, false)}>Drop</button>
                    : d.full ? <span className="muted small">Full</span>
                      : <button className="btn sm" disabled={busy || done} onClick={() => go(d, true)}>Pick</button>}
              </div>
            ))}
            {!data.days.length && <div className="row"><div className="grow muted">No days posted for {data.label}</div></div>}
          </div>
        </>
      ) : <div className="note">No cleaning days posted for {data.label} yet.</div>}
      {data.can_manage && (
        <div className="list">
          <button className="row" onClick={() => setPosting(true)}><Icon name="plus" className="ico" /><div className="grow">Post cleaning days</div><Icon name="right" className="chev" /></button>
          {data.unpicked && (
            <button className="row" onClick={() => setUnpicked(true)}><Icon name="users" className="ico" />
              <div className="grow">Haven't picked enough<div className="sub">{data.unpicked.length ? plural(data.unpicked.length, 'brother') : 'Everyone has picked'}</div></div>
              <Icon name="right" className="chev" /></button>
          )}
        </div>
      )}
      {posting && <PostDays data={data} onClose={(m) => { setPosting(false); if (m) { if (m !== data.month) setMonth(m); else reload(); } }} />}
      {day && <DaySheet d={day} manage={data.can_manage} onClose={(changed) => { setDay(null); if (changed) reload(); }} />}
      {unpicked && data.unpicked && (
        <Sheet title="Haven't picked enough" left="Done" onClose={() => setUnpicked(false)}>
          <div className="list">
            {data.unpicked.map((u) => <div key={u.id} className="row"><div className="grow">{u.name}</div><span className="muted">{u.picked} of {data.required}</span></div>)}
            {!data.unpicked.length && <div className="row"><div className="grow muted">Everyone has picked</div></div>}
          </div>
        </Sheet>
      )}
    </>
  );
}

function PostDays({ data, onClose }) {
  const { toast } = useApp();
  const today = todayKey();
  const months = [0, 1, 2].map((i) => {
    const d = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i, 1);
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return [m, `${monthName(d.getMonth() + 1)} ${d.getFullYear()}`];
  });
  const def = data.defaults || { cap: 25, required: 2, start: '10:00', end: '12:00' };
  const [m, setM] = useState(data.posted ? data.month : months[0][0]);
  const same = m === data.month && data.posted;
  const [sel, setSel] = useState(() => new Set());
  const [cap, setCap] = useState(String(def.cap));
  const [req, setReq] = useState(String(same && data.required != null ? data.required : def.required));
  const [start, setStart] = useState(same ? data.start_time : def.start);
  const [end, setEnd] = useState(same ? data.end_time : def.end);
  const [busy, setBusy] = useState(false);
  const taken = new Set(same ? data.days.map((d) => d.date) : []);

  // Month grid, weeks start Monday.
  const first = `${m}-01`;
  const lead = (new Date(`${first}T12:00`).getDay() + 6) % 7;
  const days = [];
  for (let d = first; d.slice(0, 7) === m; d = addDays(d, 1)) days.push(d);
  const toggle = (d) => { haptic(); setSel((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; }); };

  const save = async () => {
    setBusy(true);
    try {
      if (!sel.size && same) {
        await api('/api/housing/month', { method: 'PUT', body: { month: m, required: Number(req) } });
        toast('Saved');
      } else {
        const r = await api('/api/housing/days', { method: 'POST', body: { month: m, dates: [...sel], cap: Number(cap), required: Number(req), start, end } });
        toast(`${plural(r.added, 'day')} posted`);
      }
      onClose(m);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };

  return (
    <Sheet full title="Post cleaning days" onClose={() => onClose(null)} right={busy ? '…' : 'Post'} onRight={save} rightDisabled={busy || (!sel.size && !same)}>
      <div className="list">
        <label className="row"><div className="grow">Month</div>
          <select value={m} onChange={(e) => { setM(e.target.value); setSel(new Set()); }} style={{ flex: 'none' }}>
            {months.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
      </div>
      <div className="list-title">Tap the days</div>
      <div className="cd-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => <span key={i} className="cd-dow">{w}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {days.map((d) => {
          const past = d < today, has = taken.has(d);
          return (
            <button key={d} className={cls('cd-cell', sel.has(d) && 'on', has && 'has')} disabled={past || has} onClick={() => toggle(d)}>{Number(d.slice(8))}</button>
          );
        })}
      </div>
      {taken.size > 0 && <p className="list-foot">Gray days are already posted.</p>}
      <div className="list">
        <label className="row"><div className="grow">Brothers per day (cap)</div>
          <input value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" style={{ flex: 'none', width: 70 }} /></label>
        <label className="row"><div className="grow">Days each brother picks</div>
          <input value={req} onChange={(e) => setReq(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" style={{ flex: 'none', width: 70 }} /></label>
        <label className="row"><div className="grow">Starts</div><input type="time" step="900" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} style={{ flex: 'none', width: 112 }} /></label>
        <label className="row"><div className="grow">Ends</div><input type="time" step="900" value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} style={{ flex: 'none', width: 112 }} /></label>
      </div>
      <p className="list-foot">Each day goes on the calendar as a mandatory House event with check-in. The first time a month is posted, everyone gets a push. "Days each" applies to the whole month.</p>
    </Sheet>
  );
}

function DaySheet({ d, manage, onClose }) {
  const { toast } = useApp();
  const [cap, setCap] = useState(String(d.cap));
  const [leader, setLeader] = useState(d.leader ? String(d.leader.id) : '');
  const [busy, setBusy] = useState(false);
  const { openApp, openEvent } = useApp();
  const changed = cap !== String(d.cap) || leader !== (d.leader ? String(d.leader.id) : '');
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/housing/days/${d.id}`, { method: 'PUT', body: { cap: Number(cap), leader_id: leader ? Number(leader) : null } });
      toast('Saved');
      onClose(true);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const cancel = async () => {
    try { await api(`/api/housing/days/${d.id}`, { method: 'DELETE' }); toast('Day cancelled'); onClose(true); } catch (e) { toast(e.message, 'error'); }
  };
  const people = d.leader && !d.names.some((n) => n.id === d.leader.id) ? [d.leader, ...d.names] : d.names;
  return (
    <Sheet title={fmtDate(d.date)} left={manage ? 'Cancel' : 'Done'} onClose={() => onClose(false)}
      right={manage ? 'Save' : undefined} onRight={save} rightDisabled={busy || !changed || !cap}>
      <div className="list-title">Signed up ({d.count} of {d.cap})</div>
      <div className="list">
        {d.names.map((n) => <div key={n.id} className="row"><div className="grow">{n.name}</div>{d.leader && d.leader.id === n.id && <span className="tag">Leader</span>}</div>)}
        {!d.names.length && <div className="row"><div className="grow muted">No one yet</div></div>}
        <button className="row" onClick={() => { onClose(false); openApp('calendar'); openEvent(d.event_id); }}><Icon name="cal" className="ico" /><div className="grow">Open the event</div><Icon name="right" className="chev" /></button>
      </div>
      {manage && (
        <>
          <div className="list">
            <label className="row"><div className="grow">Cap</div>
              <input value={cap} onChange={(e) => setCap(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" style={{ flex: 'none', width: 70 }} /></label>
            <label className="row"><div className="grow">Leader<div className="sub">Shows the check-in code when it's done</div></div>
              <select value={leader} onChange={(e) => setLeader(e.target.value)} style={{ flex: 'none', maxWidth: 170 }}>
                <option value="">None</option>
                {people.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select></label>
          </div>
          {!d.past && <div style={{ margin: '8px 0 20px' }}><HoldButton className="btn danger" label="Hold to cancel this day" onConfirm={cancel} /></div>}
        </>
      )}
    </Sheet>
  );
}

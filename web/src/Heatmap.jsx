import React, { useState } from 'react';
import { useApp } from './App.jsx';
import { api, cls } from './lib.js';
import { Icon, Page, Sheet, Spinner, Segmented, useLoad } from './ui.jsx';
import { addDays, fmtDate, fmtTime, todayKey, startOfWeek } from '../../shared/time.js';
import { DAYS, hm } from './Schedule.jsx';

// Spring update phase 6 (worker/schedules.js): Admin › Availability heatmap and Admin › Class schedules.

const slotLabel = (from, step, k) => {
  const m = from + k * step;
  const h = Math.floor(m / 60) % 24;
  return m % 60 ? '' : `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
};

export function Heatmap() {
  const [week, setWeek] = useState(() => startOfWeek(todayKey()));
  const { data, error } = useLoad(() => api(`/api/heatmap?week=${week}`), [week]);
  const [cell, setCell] = useState(null);
  const [exams, setExams] = useState(false);
  if (error) return <div className="empty">{error.message}</div>;
  const max = data ? Math.max(1, data.total) : 1;
  return (
    <>
      <div className="hm-weeknav">
        <button className="icon-btn" onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week"><Icon name="left" /></button>
        <div className="grow center"><b>{data ? data.label : '…'}</b></div>
        <button className="icon-btn" onClick={() => setWeek(addDays(week, 7))} aria-label="Next week"><Icon name="right" /></button>
      </div>
      {!data ? <Spinner /> : (
        <>
          <p className="list-head">Darker = more brothers free. {data.covered} of {data.total} active brothers have a schedule or linked calendar; the rest count as free. Mandatory events count as busy. Tap a square for names.</p>
          <div className="hx">
            <div className="hx-row hx-head"><span />{data.days.map((d, i) => (
              <span key={d} className={cls(data.no_class.some((x) => x.date === d) && 'hx-off')}>{DAYS[i].slice(0, 2)}<br />{Number(d.slice(8))}</span>
            ))}</div>
            {[...Array(data.slots).keys()].map((k) => (
              <div key={k} className="hx-row">
                <span className="hx-time">{slotLabel(data.from, data.step, k)}</span>
                {data.days.map((d, i) => {
                  const n = data.free[i][k];
                  const ev = data.events.find((e) => e.day === i && slotHit(e, data, i, k));
                  return (
                    <button key={d} className={cls('hx-cell', ev && (ev.mandatory ? 'hx-ev' : 'hx-ev2'))} style={{ '--a': (n / max).toFixed(2) }}
                      onClick={() => setCell({ day: i, slot: k })} aria-label={`${DAYS[i]} ${slotLabel(data.from, data.step, k)}: ${n} free`}>
                      {n}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="list-foot hx-legend"><i className="hx-key hx-ev" /> mandatory event <i className="hx-key hx-ev2" /> other event <s>Mo</s> no-class day</p>
          <div className="list-title">Exam load (from Canvas)</div>
          <div className="list">
            <div className="row hx-load">
              {data.exam_weeks.map((w) => {
                const top = Math.max(1, ...data.exam_weeks.map((x) => x.exams));
                return (
                  <div key={w.week} className={cls('hx-bar', w.week === week && 'on')} onClick={() => setWeek(w.week)}>
                    <span className="n">{w.exams || ''}</span><i style={{ height: `${(w.exams / top) * 44 + 2}px` }} /><span>{fmtDate(w.week, { dow: false })}</span>
                  </div>
                );
              })}
            </div>
            <button className="row" onClick={() => setExams(true)} disabled={!data.exams.length}>
              <Icon name="school" className="ico" /><div className="grow">{data.exams.length} exams this week</div>{data.exams.length > 0 && <Icon name="right" className="chev" />}
            </button>
          </div>
          {data.events.length > 0 && (
            <>
              <div className="list-title">Chapter events this week</div>
              <div className="list">
                {data.events.map((e) => (
                  <div key={e.id} className="row"><div className="grow">{e.title}<div className="sub">{fmtDate(dk(e.start_at))} · {fmtTime(e.start_at)}{e.mandatory ? ' · Mandatory' : ''}</div></div></div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {cell && data && <SlotSheet week={week} cell={cell} data={data} onClose={() => setCell(null)} />}
      {exams && data && (
        <Sheet title="Exams this week" left="Done" onClose={() => setExams(false)}>
          <div className="list">
            {data.exams.map((x, i) => <div key={i} className="row"><div className="grow">{x.name}<div className="sub">{fmtDate(x.date)} · {x.title}</div></div></div>)}
          </div>
        </Sheet>
      )}
    </>
  );
}

const dk = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
function slotHit(e, data, i, k) {
  const [y, m, d] = data.days[i].split('-').map(Number);
  const mins = data.from + k * data.step;
  const toMin = (iso) => { const t = new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour12: false }); const [h, mi] = t.split(':').map(Number); return h * 60 + mi; };
  if (dk(e.start_at) !== `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) return false;
  const a = toMin(e.start_at), b = dk(e.end_at) === dk(e.start_at) ? toMin(e.end_at) : 24 * 60;
  return a < mins + data.step && b > mins;
}

function SlotSheet({ week, cell, data, onClose }) {
  const { data: s, error } = useLoad(() => api(`/api/heatmap/slot?week=${week}&day=${cell.day}&slot=${cell.slot}`), []);
  const [show, setShow] = useState('free');
  const m = data.from + cell.slot * data.step;
  const t = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  return (
    <Sheet title={`${DAYS[cell.day]} ${fmtDate(data.days[cell.day], { dow: false })} · ${hm(t(m))}`} left="Done" onClose={onClose}>
      {error ? <div className="empty">{error.message}</div> : !s ? <Spinner /> : (
        <>
          <div className="ck-seg"><Segmented options={[['free', `Free (${s.free.length})`], ['busy', `Busy (${s.busy.length})`]]} value={show} onChange={setShow} /></div>
          <div className="list">
            {(show === 'free' ? s.free : s.busy).map((p) => (
              <div key={p.id} className="row"><div className="grow">{p.name}</div><span className="muted small">{show === 'busy' ? p.why : p.no_info ? 'no schedule' : ''}</span></div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

// ---------- Admin › Class schedules ----------

export function Schedules() {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/admin/schedules'), []);
  const [pv, setPv] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState(false);
  if (error) return <div className="empty">{error.message}</div>;
  if (!data) return <Spinner />;
  const none = data.people.filter((p) => !p.classes && !p.calendars);
  const run = async (csv) => {
    setBusy(true);
    try { setPv(await api('/api/admin/schedules/preview', { method: 'POST', body: { csv } })); setPaste(false); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const file = (e) => { const f = e.target.files[0]; if (f) f.text().then(run); e.target.value = ''; };
  return (
    <>
      <div className="note">
        <b>{data.people.length - none.length} of {data.people.length}</b> active brothers have a class schedule or a linked calendar.
        {' '}{data.people.filter((p) => p.canvas).length} linked Canvas.
      </div>
      {data.can_import && (
        <>
          <div className="list">
            <label className="row"><Icon name="doc" className="ico" /><div className="grow">Upload a CSV file<div className="sub">Columns: name, day, start, end, class</div></div>
              <input type="file" accept=".csv,text/csv,text/plain" onChange={file} style={{ display: 'none' }} /><Icon name="right" className="chev" /></label>
            <button className="row" onClick={() => setPaste(true)}><Icon name="edit" className="ico" /><div className="grow">Paste CSV text</div><Icon name="right" className="chev" /></button>
          </div>
          <p className="list-foot">Example line: Jake Smith,MWF,9:35,10:25,STA 2023. Day can be Mon, MWF, TR or Tue/Thu. Importing replaces those brothers' schedules.</p>
        </>
      )}
      <div className="list-title">No schedule yet ({none.length})</div>
      <div className="list">
        {none.map((p) => <div key={p.id} className="row"><div className="grow">{p.name}</div></div>)}
        {!none.length && <div className="row"><div className="grow muted">Everyone has one</div></div>}
      </div>
      {paste && (
        <Sheet title="Paste CSV" onClose={() => setPaste(false)} right={busy ? '…' : 'Preview'} onRight={() => run(text)} rightDisabled={busy || !text.trim()}>
          <textarea className="sc-paste" value={text} onChange={(e) => setText(e.target.value)} placeholder={'name,day,start,end,class\nJake Smith,MWF,9:35,10:25,STA 2023'} />
        </Sheet>
      )}
      {pv && <ImportPreview pv={pv} onClose={(done) => { setPv(null); if (done) reload(); }} />}
    </>
  );
}

function ImportPreview({ pv, onClose }) {
  const { toast } = useApp();
  const [pick, setPick] = useState(() => Object.fromEntries(pv.people.map((p, i) => [i, p.match ? String(p.match.id) : ''])));
  const [busy, setBusy] = useState(false);
  const chosen = Object.values(pick).filter(Boolean);
  const dupes = chosen.length !== new Set(chosen).size;
  const go = async () => {
    setBusy(true);
    try {
      const people = pv.people.map((p, i) => ({ user_id: Number(pick[i]), rows: p.rows })).filter((p) => p.user_id);
      const r = await api('/api/admin/schedules/import', { method: 'POST', body: { people } });
      toast(`Imported ${r.imported} schedules`);
      onClose(true);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const unmatched = pv.people.filter((_, i) => !pick[i]).length;
  return (
    <Page title="Check the matches" back="Back" onBack={() => onClose(false)}
      right={<button className="nav-btn" disabled={busy || !chosen.length || dupes} onClick={go}>Import</button>}>
      <p className="list-head">{pv.people.length} names in the file. {unmatched ? `${unmatched} not matched: pick the brother or leave it on Skip.` : 'Every name matched.'}{dupes ? ' Two names point to the same brother.' : ''}</p>
      <div className="list">
        {pv.people.map((p, i) => (
          <label key={i} className={cls('row', !pick[i] && 'sc-unmatched')}>
            <div className="grow">{p.name}<div className="sub">{p.rows.length} class times</div></div>
            <select value={pick[i]} onChange={(e) => setPick({ ...pick, [i]: e.target.value })} style={{ flex: 'none', maxWidth: 170 }}>
              <option value="">Skip</option>
              {pv.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
        ))}
      </div>
      {pv.errors.length > 0 && (
        <>
          <div className="list-title">Lines that were skipped ({pv.errors.length})</div>
          <div className="list">
            {pv.errors.map((e) => <div key={e.line} className="row"><div className="grow">{e.why}<div className="sub">Line {e.line}: {e.text}</div></div></div>)}
          </div>
        </>
      )}
    </Page>
  );
}

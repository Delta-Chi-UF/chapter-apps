import React, { useState } from 'react';
import { useApp } from './App.jsx';
import { api, cls, haptic, isIOS, ago } from './lib.js';
import { Icon, Page, Sheet, Spinner, ActionSheet, useLoad } from './ui.jsx';
import { fmtDate } from '../../shared/time.js';

// Spring update phase 6 (worker/schedules.js): his class schedule and linked calendars.
// Only busy times are kept from Google/iPhone/Outlook calendars, never event names; Canvas gives exam dates.

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const hm = (s) => {
  const [h, m] = s.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? ' AM' : ' PM'}`;
};

export function SchedulePage({ onBack, back = 'Profile' }) {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/me/schedule'), []);
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState(null);
  const save = async (classes, msg) => {
    try {
      await api('/api/me/schedule', { method: 'PUT', body: { classes: classes.map(({ day, start, end, label }) => ({ day, start, end, label })) } });
      toast(msg);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title="Schedule" back={back} onBack={onBack}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <>
          <p className="list-head">Exec plans chapter events around the times brothers are free. Only exec sees the totals.</p>
          <div className="list-title">Your classes</div>
          <div className="list">
            {DAYS.map((d, i) => {
              const rows = data.classes.filter((c) => c.day === i);
              if (!rows.length) return null;
              return (
                <div key={d} className="row sc-day">
                  <div className="sc-dow">{d}</div>
                  <div className="grow">
                    {rows.map((c) => (
                      <button key={c.id} className="sc-class" onClick={() => setDel(c)}>
                        {hm(c.start)}–{hm(c.end)}{c.label ? <span className="muted"> · {c.label}</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {!data.classes.length && <div className="row"><div className="grow muted">No classes yet</div></div>}
            <button className="row" onClick={() => setAdding(true)}><Icon name="plus" className="ico" /><div className="grow">Add a class</div></button>
          </div>
          <p className="list-foot">Tap a class to remove it. Classes count every week, except on no-class, reading and finals days.</p>
          <LinkCalendars data={data} reload={reload} />
          {data.exams.length > 0 && (
            <>
              <div className="list-title">Your exams (from Canvas)</div>
              <div className="list">
                {data.exams.map((x, i) => <div key={i} className="row"><div className="grow">{x.title}<div className="sub">{fmtDate(x.date)}</div></div></div>)}
              </div>
            </>
          )}
        </>
      )}
      {adding && data && <AddClass onClose={() => setAdding(false)} onAdd={(rows) => { setAdding(false); save([...data.classes, ...rows], 'Class added'); }} />}
      {del && (
        <ActionSheet title={`${DAYS[del.day]} ${hm(del.start)}–${hm(del.end)}${del.label ? ` · ${del.label}` : ''}`} onClose={() => setDel(null)}
          options={[{ label: 'Remove this class time', destructive: true, onClick: () => save(data.classes.filter((c) => c.id !== del.id), 'Removed') }]} />
      )}
    </Page>
  );
}

function AddClass({ onClose, onAdd }) {
  const [days, setDays] = useState(new Set());
  const [start, setStart] = useState('09:35');
  const [end, setEnd] = useState('10:25');
  const [label, setLabel] = useState('');
  const toggle = (i) => { haptic(); setDays((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; }); };
  const ok = days.size && start && end && end > start;
  return (
    <Sheet title="Add a class" onClose={onClose} right="Add" rightDisabled={!ok}
      onRight={() => onAdd([...days].sort().map((day) => ({ day, start, end, label: label.trim() || null })))}>
      <div className="list-title">Days</div>
      <div className="sc-days">
        {DAYS.map((d, i) => <button key={d} className={cls('sc-daybtn', days.has(i) && 'on')} onClick={() => toggle(i)}>{d}</button>)}
      </div>
      <div className="list">
        <label className="row"><div className="grow">Starts</div><input type="time" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} style={{ flex: 'none', width: 120 }} /></label>
        <label className="row"><div className="grow">Ends</div><input type="time" value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} style={{ flex: 'none', width: 120 }} /></label>
        <label className="row"><div className="grow">Class</div><input value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} placeholder="STA 2023 (optional)" style={{ flex: 'none', width: 170 }} /></label>
      </div>
    </Sheet>
  );
}

const HELP = {
  google: ['On a computer, open calendar.google.com', 'Settings (gear) › Settings › click your calendar on the left', 'Scroll to Integrate calendar › Secret address in iCal format › copy it', 'Paste it here (send it to your phone first if you need to)'],
  iphone: isIOS
    ? ['Open the Calendar app › Calendars at the bottom', 'Tap ⓘ next to your iCloud calendar', 'Turn on Public Calendar › Share Link… › Copy', 'Paste it here']
    : ['On your iPhone: Calendar app › Calendars › ⓘ next to your iCloud calendar', 'Turn on Public Calendar › Share Link… › Copy', 'Paste it here'],
  canvas: ['Open Canvas in a browser (canvas.ufl.edu) › Calendar', 'At the bottom right, tap Calendar Feed', 'Copy the link and paste it here'],
};

// Linked calendars. Used in Profile › Schedule and in fresh setup.
export function LinkCalendars({ data, reload }) {
  // Fresh setup runs before the main app (no AppCtx there), so it shows messages itself.
  const app = useApp();
  const [msg, setMsg] = useState('');
  const toast = app ? app.toast : (m) => setMsg(m);
  const [adding, setAdding] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const add = async () => {
    setBusy(true);
    try {
      await api('/api/me/calendars', { method: 'POST', body: { kind: adding === 'canvas' ? 'canvas' : 'busy', url } });
      toast('Linked');
      setAdding(null); setUrl('');
      reload();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const remove = async (c) => {
    try { await api(`/api/me/calendars/${c.id}`, { method: 'DELETE' }); toast('Unlinked'); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const label = (c) => (c.kind === 'canvas' ? 'Canvas' : /google/.test(c.host) ? 'Google Calendar' : /icloud/.test(c.host) ? 'iPhone (iCloud)' : 'Outlook');
  return (
    <>
      <div className="list-title">Linked calendars</div>
      <div className="list">
        {data.calendars.map((c) => (
          <button key={c.id} className="row" onClick={() => setDel(c)}>
            <Icon name={c.kind === 'canvas' ? 'school' : 'cal'} className="ico" />
            <div className="grow">{label(c)}
              <div className={cls('sub', c.last_error && 'ck-bad')}>{c.last_error || (c.kind === 'canvas' ? `${c.exams} exams found` : `${c.busy} busy times`)}{c.last_ok_at ? ` · checked ${ago(c.last_ok_at)}` : ''}</div>
            </div>
          </button>
        ))}
        <button className="row" onClick={() => setAdding('google')}><Icon name="plus" className="ico" /><div className="grow">Link Google Calendar</div></button>
        <button className="row" onClick={() => setAdding('iphone')}><Icon name="plus" className="ico" /><div className="grow">Link iPhone Calendar</div></button>
        <button className="row" onClick={() => setAdding('canvas')}><Icon name="plus" className="ico" /><div className="grow">Link Canvas (exams)</div></button>
      </div>
      {msg && <div className="err">{msg}</div>}
      <p className="list-foot">Only the times you're busy are kept, never what the event is. From Canvas, only exam names and dates (exec can see them). Tap one to unlink it.</p>
      {adding && (
        <Sheet title={adding === 'canvas' ? 'Link Canvas' : adding === 'google' ? 'Link Google Calendar' : 'Link iPhone Calendar'} onClose={() => { setAdding(null); setUrl(''); }}
          right={busy ? '…' : 'Link'} onRight={add} rightDisabled={busy || url.trim().length < 12}>
          <ol className="steps" style={{ marginBottom: 16 }}>{HELP[adding].map((s) => <li key={s}>{s}</li>)}</ol>
          <div className="list">
            <label className="row"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste the link" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" style={{ width: '100%' }} /></label>
          </div>
          {adding === 'iphone' && <p className="list-foot">A Public Calendar link works for anyone who has it, so don't share it anywhere else. The app keeps it private.</p>}
        </Sheet>
      )}
      {del && <ActionSheet title={`Unlink ${label(del)}? Its busy times${del.kind === 'canvas' ? ' and exams' : ''} are deleted.`} onClose={() => setDel(null)}
        options={[{ label: 'Unlink', destructive: true, onClick: () => remove(del) }]} />}
    </>
  );
}

// Fresh setup step: link calendars (optional).
export function SetupCalendars({ onDone }) {
  const { data, reload } = useLoad(() => api('/api/me/schedule'), []);
  return (
    <div className="auth">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        <h1>Link your calendars</h1>
        <p>Optional. Exec plans events around when brothers are free. Only busy times are kept, never what your events are.</p>
      </div>
      {!data ? <Spinner /> : <div style={{ width: '100%' }}><LinkCalendars data={data} reload={reload} /></div>}
      <button className="btn" onClick={onDone}>{data && data.calendars.length ? 'Done' : 'Skip for now'}</button>
      <p className="small muted center" style={{ marginTop: 14 }}>You can do this later in Profile › Schedule.</p>
    </div>
  );
}

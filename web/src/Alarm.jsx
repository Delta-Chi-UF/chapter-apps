import React, { useEffect, useState } from 'react';
import { api, ago, haptic } from './lib.js';
import { HoldButton, Icon, Sheet } from './ui.jsx';

// Emergency alarm. A, B and F sound it from Profile; while it's on, every screen shows a red bar
// (AlarmBar, in the app shell) that opens the latest instruction. A, B and F send updates and the all clear there.

const QUICK = ['Leave the house now', 'Go to '];

// The red bar on every screen while an alarm is on. Polls /api/me so updates and the all clear show up fast.
export function AlarmBar({ alarm, refreshMe, toast, open, setOpen }) {
  useEffect(() => {
    const t = setInterval(refreshMe, 15000);
    return () => clearInterval(t);
  }, [refreshMe]);
  return (
    <>
      <button className="alarm-bar" onClick={() => setOpen(true)}>
        <span className="alarm-pulse" aria-hidden="true" />
        <span className="alarm-text">
          <b>Emergency</b>
          <span>{alarm.message || 'Wait for instructions.'}</span>
        </span>
        <Icon name="right" size={18} />
      </button>
      {open && <AlarmSheet alarm={alarm} refreshMe={refreshMe} toast={toast} onClose={() => setOpen(false)} />}
    </>
  );
}

function AlarmSheet({ alarm, refreshMe, toast, onClose }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (path, body, ok) => {
    setBusy(true);
    try {
      const r = await api(path, { method: 'POST', body });
      haptic();
      toast(`${ok} · ${r.pushed} ${r.pushed === 1 ? 'phone' : 'phones'}`);
      setText('');
      await refreshMe();
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };
  return (
    <Sheet title="Emergency" left="Close" onClose={onClose}>
      <div className="alarm-card">
        <div className="alarm-big">{alarm.message || 'Wait for instructions.'}</div>
        <div className="alarm-meta">
          {alarm.message ? `${alarm.message_by} · ${ago(alarm.message_at)}` : `Sounded by ${alarm.started_by} · ${ago(alarm.started_at)}`}
        </div>
      </div>
      {alarm.can_run && (
        <>
          <div className="list-title">Tell everyone what to do</div>
          <div className="chips" style={{ margin: '0 0 10px' }}>
            {QUICK.map((q) => <button key={q} className="chip" onClick={() => setText(q)}>{q.trim() === 'Go to' ? 'Go to [place]' : q}</button>)}
          </div>
          <div className="list">
            <label className="row"><input style={{ textAlign: 'left' }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type the instruction" maxLength={200} /></label>
          </div>
          <button className="btn" disabled={busy || text.trim().length < 2} onClick={() => send(`/api/alarm/${alarm.id}/message`, { text: text.trim() }, 'Sent')}>
            <Icon name="send" size={20} />Send to everyone
          </button>
          <div style={{ height: 22 }} />
          <HoldButton className="btn secondary" label="Hold for All clear" onConfirm={() => send(`/api/alarm/${alarm.id}/clear`, {}, 'All clear sent').then(onClose)} />
          <p className="list-foot" style={{ marginTop: 10 }}>Every message goes to every active brother as a notification, and is saved in the notification log.</p>
        </>
      )}
    </Sheet>
  );
}

// Profile › Emergency alarm (A, B and F only).
export function AlarmStart({ refreshMe, toast, onClose, onStarted }) {
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const r = await api('/api/alarm', { method: 'POST', body: { confirm: true } });
      haptic();
      toast(r.already ? 'An alarm is already on' : `Alarm sent to ${r.pushed} ${r.pushed === 1 ? 'phone' : 'phones'}`);
      await refreshMe();
      onStarted();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Sheet title="Emergency Alarm" onClose={onClose}>
      <div className="alarm-warn">
        <Icon name="bell" size={34} />
        <p>Every active brother gets a notification right away: <b>“Emergency. Wait for instructions.”</b> The app shows a red bar on every screen until you give the all clear.</p>
      </div>
      <p className="small muted" style={{ margin: '0 4px 18px' }}>Next, send what to do (for example “Leave the house now”). On iPhone, notifications can't ring through silent mode or Focus.</p>
      {busy ? <button className="btn alarm-go" disabled>Sending…</button>
        : <HoldButton className="btn alarm-go" ms={2000} label="Hold to sound the alarm" onConfirm={start} />}
    </Sheet>
  );
}

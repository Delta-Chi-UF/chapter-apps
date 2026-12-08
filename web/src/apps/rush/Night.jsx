import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, Sheet, ActionSheet, Spinner, useLoad } from '../../ui.jsx';
import { localToIso, todayKey } from '../../../../shared/time.js';
import { bellLeft, bellText, clockTime, dayLabel, longClock } from './parts.jsx';

// A short two-tone chime for the open board when the bell hits zero.
function chime() {
  try {
    const A = window.AudioContext || window.webkitAudioContext;
    const ctx = new A();
    [880, 660, 880].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch { /* no sound on this phone */ }
}

// The thin bell strip: the same countdown on every phone (saved as a clock time). Top admins get the controls.
export function BellStrip({ s, now, top, act, onRing }) {
  const [menu, setMenu] = useState(false);
  const [setting, setSetting] = useState(false);
  const left = bellLeft(s, now), paused = s.bell && !s.bell.at;
  const prev = useRef(left);
  useEffect(() => {
    if (prev.current != null && prev.current > 0 && left === 0 && !paused) { chime(); onRing && onRing(); }
    prev.current = left;
  }, [left, paused, onRing]);
  if (!s.open || !s.bell) return null;
  const bell = (action, extra = {}) => act('/api/rush/bell', { action, ...extra });
  return (
    <div className="rxbell">
      <div className="grow">
        <div className="rxbell-k"><span className={`rxdot ${paused ? 'off' : ''}`} />{paused ? 'BELL PAUSED' : `NEXT BELL · ${clockTime(s.bell.at)}`}</div>
        <div className="num rxbell-t">{bellText(left)}</div>
      </div>
      {top && (<>
        <button type="button" className="rxbtn" aria-label="Minus 5 minutes" onClick={() => bell('minus')}>−5</button>
        <button type="button" className="rxbtn" aria-label="Plus 5 minutes" onClick={() => bell('plus')}>+5</button>
        <button type="button" className="rxbtn" aria-label="More bell controls" onClick={() => setMenu(true)}>···</button>
        <button type="button" className="rxbtn white" onClick={() => bell('ring')}>Ring</button>
      </>)}
      {menu && <ActionSheet title="Bell" onClose={() => setMenu(false)} options={[
        paused ? { label: 'Resume', onClick: () => bell('resume') } : { label: 'Pause', onClick: () => bell('pause') },
        { label: 'Set the next bell', onClick: () => setSetting(true) },
        { label: 'Ring now', onClick: () => bell('ring') },
      ]} />}
      {setting && <SetBell onClose={() => setSetting(false)} bell={bell} />}
    </div>
  );
}

function SetBell({ onClose, bell }) {
  const [mins, setMins] = useState('');
  const [time, setTime] = useState('');
  const save = () => {
    const body = time ? { at: localToIso(`${todayKey()}T${time}`) } : { minutes: Number(mins) };
    bell('set', body).then((r) => r && onClose());
  };
  return (
    <Sheet title="Next bell" onClose={onClose} right="Save" onRight={save} rightDisabled={!time && !(Number(mins) > 0)}>
      <div className="list">
        <label className="row"><span className="label">Minutes from now</span><input inputMode="numeric" value={mins} onChange={(e) => { setMins(e.target.value.replace(/\D/g, '')); setTime(''); }} placeholder="10" /></label>
        <label className="row"><span className="label">Or at this time</span><input type="time" value={time} onChange={(e) => { setTime(e.target.value); setMins(''); }} /></label>
      </div>
      <div className="list-foot">Every phone switches to the new countdown. The bell after it comes 20 minutes later as usual.</div>
    </Sheet>
  );
}

// Before the night: top admins see Start rush (or the countdown with Change time, Cancel, Start now); everyone else sees when.
export function StartPanel({ s, now, top, act, onStart }) {
  const [confirm, setConfirm] = useState(false);
  if (s.open) return null;
  if (s.start_at) {
    const left = Math.max(0, Math.floor((Date.parse(s.start_at) - now - (s.skew || 0)) / 1000));
    const bad = (s.checks || []).filter((c) => !c.ok);
    return (
      <div className="rxbanner">
        <div className="rxrow"><span className="lbl" style={{ margin: 0 }}>RUSH STARTS IN</span><span className="rxsub">{dayLabel(s.start_at)} · {clockTime(s.start_at)}</span></div>
        <div className="num" style={{ margin: '6px 0' }}>{longClock(left)}</div>
        <div className="rxsub" style={{ fontSize: 13 }}>Starts on its own. Rush night screens stay locked until then.</div>
        {top && left <= 1800 && bad.length > 0 && <div className="rxact-note amber" style={{ marginTop: 6 }}>Still missing: {bad.map((c) => c.label).join(', ')}</div>}
        {top && (
          <div className="rxtwo" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginTop: 10 }}>
            <button type="button" className="rxbtn" onClick={onStart}>Change time</button>
            <button type="button" className="rxbtn" onClick={() => act('/api/rush/start/cancel')}>Cancel</button>
            <button type="button" className="rxbtn white" onClick={() => setConfirm(true)}>Start now</button>
          </div>
        )}
        {confirm && <ActionSheet title="Start rush now? Every rush screen opens and the first bell is set." onClose={() => setConfirm(false)} options={[{ label: 'Start rush now', onClick: () => act('/api/rush/start/now') }]} />}
      </div>
    );
  }
  return (
    <div className="rxpanel">
      <h2 className="num">{s.night ? `NIGHT ${s.night} IS OVER` : 'PRE-RUSH'}</h2>
      <div className="rxsub" style={{ margin: '6px 0 10px' }}>{s.night ? 'Schedule the next night when you are ready.' : 'Admins rate PNMs who have been here. Rush night screens stay locked until rush starts.'}</div>
      {top ? <button type="button" className="rxbtn white" style={{ width: '100%' }} onClick={onStart}>Start rush</button> : <div className="rxsub">A top admin starts rush.</div>}
    </div>
  );
}

// Start rush: 1 password, 2 check setup, 3 start time. Several taps so nobody starts it by accident; it then starts on its own.
export function StartPage({ s, onBack, onSetup, reload }) {
  const { toast } = useApp();
  const changing = !!s.start_at;
  const [step, setStep] = useState(changing ? 3 : 1);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(changing ? new Date(s.start_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : todayKey());
  const [time, setTime] = useState(changing ? new Date(s.start_at).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }) : '19:00');
  const run = (fn) => { setBusy(true); return fn().catch((e) => { toast(e.message, 'error'); return null; }).finally(() => setBusy(false)); };
  const unlock = () => run(() => api('/api/rush/start/unlock', { method: 'POST', body: { password: pw } }).then(() => { setPw(''); setStep(2); }));
  const at = localToIso(`${day}T${time}`);
  const schedule = () => run(() => api('/api/rush/start/schedule', { method: 'POST', body: { at } }).then(() => { toast(`Rush starts ${dayLabel(at)} at ${clockTime(at)}`); reload(); onBack(); }));
  const checks = s.checks || [];
  return (
    <Page title="Start rush" back="Board" onBack={onBack}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 className="num rxtitle">START RUSH</h1>
        <ol className="rxsteps">
          {['Password', 'Check setup', 'Start time'].map((x, i) => <li key={x} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}>{i + 1} · {x}{step > i + 1 ? ' ✓' : ''}</li>)}
        </ol>
        {step === 1 && (
          <section className="rxpanel">
            <label className="lbl" htmlFor="rxpw" style={{ marginTop: 0 }}>YOUR PASSWORD</label>
            <div className="rxinputs"><input id="rxpw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pw && unlock()} /></div>
            <div className="rxwarn">The one you log in with. It keeps rush from being started by accident.</div>
            <button type="button" className="rxbtn white" style={{ width: '100%', marginTop: 12 }} disabled={!pw || busy} onClick={unlock}>Continue</button>
          </section>
        )}
        {step === 2 && (
          <section className="rxpanel">
            <span className="lbl" style={{ marginTop: 0 }}>SETUP CHECK</span>
            <div className="rxlist">
              {checks.map((c) => <div key={c.key}><span className={`rcheckmark ${c.ok ? 'ok' : ''}`}>{c.ok ? '✓' : '!'}</span><span>{c.label}</span><span className="rxsub" style={{ textAlign: 'right' }}>{c.detail}</span></div>)}
            </div>
            <div className="rxtwo" style={{ marginTop: 12 }}>
              <button type="button" className="rxbtn ghost" onClick={onSetup}>Fix setup</button>
              <button type="button" className="rxbtn white" onClick={() => setStep(3)}>{checks.every((c) => c.ok) ? 'Looks right' : 'Continue anyway'}</button>
            </div>
          </section>
        )}
        {step === 3 && (<>
          <section className="rxpanel">
            <label className="lbl" htmlFor="rxday" style={{ marginTop: 0 }}>RUSH STARTS AT</label>
            <div className="rxinputs">
              <input id="rxday" type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Start date" />
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Start time" className="num" />
            </div>
            <div className="rxwarn">First bell {s.config.bell_min} min after start, then every {s.config.bell_min} min. You can change the time until rush starts.</div>
          </section>
          <button type="button" className="rxbtn crimson" style={{ height: 52, fontSize: 17 }} disabled={busy || !at} onClick={schedule}>
            {changing ? 'Move rush' : 'Schedule rush'} for {at ? clockTime(at) : '…'}
          </button>
        </>)}
      </div>
    </Page>
  );
}

// Every decision tonight, newest first, with who did it and Undo (top admins).
export function Activity({ s, onBack, act }) {
  const [allNights, setAll] = useState(false);
  const { data, error, reload } = useLoad(() => api(`/api/rush/activity${allNights ? '?all=1' : ''}`), [allNights, s.last && s.last.id]);
  const top = s.me.role === 'top';
  const undo = (a) => act(`/api/rush/actions/${a.id}/undo`).then(reload);
  return (
    <Page title="Activity" back="Board" onBack={onBack}>
      <div className="rxrow" style={{ marginBottom: 8 }}>
        <h1 className="num rxtitle">ACTIVITY</h1>
        <div className="rxseg"><button type="button" className={!allNights ? 'on' : ''} onClick={() => setAll(false)}>Tonight</button><button type="button" className={allNights ? 'on' : ''} onClick={() => setAll(true)}>All</button></div>
      </div>
      {error ? <div className="rxempty">{error.message}</div> : !data ? <Spinner /> : !data.length ? <div className="rxempty">Nothing yet.</div> : (
        <div className="rxlog">
          {data.map((a) => (
            <div key={a.id} className={a.undone_at ? 'undone' : ''}>
              <div className="grow">{a.summary}<small>{clockTime(a.at)} · {dayLabel(a.at)}{a.undone_at ? ` · undone by ${(a.undone_name || '').split(' ')[0]}` : ''}</small></div>
              {top && a.can_undo && !a.undone_at && <button type="button" className="rxbtn ghost sm" onClick={() => undo(a)}>Undo</button>}
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}

// End-of-night recap: sign-ins, interviews, bids, accepts, walk-outs.
export function Recap({ onBack }) {
  const { data, error } = useLoad(() => api('/api/rush/recap'), []);
  const tiles = data ? [['Signed in', data.signins, data.new_pnms ? `${data.new_pnms} new` : ''], ['Interviews', data.interviews], ['Bids', data.bids], ['Accepted', data.accepted, data.rung ? `${data.rung} rang in` : ''], ['Holding', data.holding], ['Walked out', data.walked_out]] : [];
  return (
    <Page title="Recap" back="Board" onBack={onBack}>
      <h1 className="num rxtitle" style={{ marginBottom: 12 }}>{data && data.night ? `NIGHT ${data.night}` : 'TONIGHT'}</h1>
      {error ? <div className="rxempty">{error.message}</div> : !data ? <Spinner /> : (
        <div className="rxrecap">{tiles.map(([k, v, x]) => <div key={k}><span className="num">{v}</span><small>{k}{x ? ` · ${x}` : ''}</small></div>)}</div>
      )}
    </Page>
  );
}

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from './App.jsx';
import { api, haptic, isIOS, isStandalone } from './lib.js';
import { Icon, Sheet, Spinner, useLoad } from './ui.jsx';
import { fmtTime } from '../../shared/time.js';

// Spring update phase 5: Scan to check in (worker/apps/calendar/attendance.js).
// The runner's phone shows a QR code (a link with the event and a 4-digit code that changes every 30 seconds).
// The camera reads it with the browser's own QR reader where there is one (Android Chrome), otherwise with jsQR
// (loaded only when the camera opens, e.g. iPhone). Everyone can also type the 4 digits.

export const parseCheckin = (s) => {
  const m = /checkin=(\d+)-(\d{4})/.exec(s || '');
  return m ? { event: Number(m[1]), code: m[2] } : null;
};

// The phone's location for one check-in: {lat, lng, accuracy} or {error}.
export function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: 'unsupported' });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => resolve({ error: e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  });
}

// Returns a function that reads QR codes in the video's current frame.
async function makeReader() {
  if ('BarcodeDetector' in window) {
    try {
      if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (v) => (await det.detect(v)).map((x) => x.rawValue);
      }
    } catch { /* use jsQR */ }
  }
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  return async (v) => {
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) return [];
    const s = Math.min(1, 640 / Math.max(w, h));
    canvas.width = Math.round(w * s);
    canvas.height = Math.round(h * s);
    g.drawImage(v, 0, 0, canvas.width, canvas.height);
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return r ? [r.data] : [];
  };
}

export function LocationHelp({ error }) {
  if (error === 'timeout') return <p className="ck-help">Your phone took too long to find you. Step outside or near a window and try again.</p>;
  return (
    <div className="ck-help">
      <b>Check-in needs your location</b> (only at the moment you check in).
      {isIOS ? (
        <ol className="steps">
          <li>Open the <b>Settings</b> app › <b>Privacy &amp; Security</b> › <b>Location Services</b>: turn it on</li>
          <li>In that list, tap <b>Safari Websites</b> › <b>While Using the App</b></li>
          <li>Come back here and tap <b>Try again</b>. If it asks, tap <b>Allow</b></li>
        </ol>
      ) : (
        <ol className="steps">
          <li>Turn on <b>Location</b> (swipe down from the top of the screen)</li>
          <li>{isStandalone ? <>Press and hold the app's icon › <b>App info</b> › <b>Permissions</b> › <b>Location</b> › <b>Allow</b></>
            : <>Tap the icon left of the address bar › <b>Permissions</b> › <b>Location</b> › <b>Allow</b></>}</li>
          <li>Come back here and tap <b>Try again</b></li>
        </ol>
      )}
    </div>
  );
}

export function ScanButton() {
  const { me, openScan } = useApp();
  if (me.user.member !== 'active') return null;
  return <button className="icon-btn" onClick={() => openScan()} aria-label="Scan to check in"><Icon name="qr" /></button>;
}

// event + code come from a scanned link (?checkin=ID-CODE); event alone comes from the event's Check in button.
export function ScanSheet({ event, code, onClose }) {
  const { toast, bump, openApp, openEvent } = useApp();
  const [phase, setPhase] = useState(code ? 'sending' : 'scan');
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);
  const canScan = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const [camErr, setCamErr] = useState('');
  const loc = useRef(null);
  const video = useRef(null);
  const { data: runs } = useLoad(() => (event ? Promise.resolve([]) : api('/api/checkin/runs').catch(() => [])), []);

  if (!loc.current) loc.current = getLocation();

  const submit = useCallback(async (c, eventId, how) => {
    setPhase('sending');
    setErr(null);
    const l = await loc.current;
    try {
      const r = await api('/api/checkin', {
        method: 'POST',
        body: { code: c, how, ...(eventId ? { event_id: eventId } : {}), ...(l.error ? {} : { lat: l.lat, lng: l.lng, accuracy: l.accuracy }) },
      });
      haptic();
      setResult(r);
      setPhase('done');
      bump();
    } catch (e) {
      setErr({ msg: e.message, loc: /location/i.test(e.message) && l.error ? l.error : null });
      setPhase('error');
      setTyped('');
    }
  }, [bump]);

  useEffect(() => { if (code) submit(code, event, 'scan'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Camera.
  const camOn = canScan && phase === 'scan';
  useEffect(() => {
    if (!camOn) return undefined;
    let stream, timer, stopped = false;
    (async () => {
      try {
        const read = await makeReader();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const hit = (await read(video.current)).map(parseCheckin).find(Boolean);
            if (hit) { submit(hit.code, hit.event, 'scan'); return; }
          } catch { /* next frame */ }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch {
        setCamErr("The camera didn't open. Type the 4 digits instead.");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); };
  }, [camOn, submit]);

  const type = (v) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    setTyped(d);
    if (d.length === 4) submit(d, event, 'code');
  };
  const retry = () => { loc.current = getLocation(); setErr(null); setPhase('scan'); };
  const runCheckin = (id) => { onClose(); openApp('calendar'); openEvent(id); };

  return (
    <Sheet title="Check in" left="Done" onClose={onClose}>
      {phase === 'sending' ? <div className="ck-wait"><Spinner /><div className="muted">Checking you in…</div></div>
        : phase === 'done' ? (
          <div className="ck-done">
            <div className={`ck-big ${result.status === 'late' ? 'late' : ''}`}><Icon name="check" size={44} /></div>
            <h2>{result.already ? "You're already checked in" : result.status === 'late' ? `Checked in, ${result.minutes_late} min late` : "You're checked in"}</h2>
            <div className="muted">{result.title}</div>
            <button className="btn" style={{ marginTop: 24 }} onClick={onClose}>Done</button>
          </div>
        ) : (
          <>
            {phase === 'error' && (
              <div className="ck-err">
                <Icon name="info" size={20} />
                <div className="grow">{err.msg}</div>
              </div>
            )}
            {phase === 'error' && err.loc && <LocationHelp error={err.loc} />}
            {phase === 'error' && err.loc ? <button className="btn" onClick={retry}>Try again</button> : (
              <>
                {canScan && !camErr && (
                  <div className="ck-cam"><video ref={video} playsInline muted /><span className="ck-frame" /></div>
                )}
                {camErr && <p className="muted small" style={{ textAlign: 'center' }}>{camErr}</p>}
                <div className="ck-type">
                  <div className="muted">{canScan && !camErr ? 'Point at the code on the runner\'s phone, or type its 4 digits' : 'Type the 4 digits on the runner\'s phone'}</div>
                  <input className="ck-digits-in" value={typed} onChange={(e) => type(e.target.value)} onFocus={() => phase === 'error' && setPhase('scan')}
                    inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={4} placeholder="0000" aria-label="4-digit code" autoFocus={!canScan} />
                  <div className="sub">The code changes every 30 seconds.</div>
                </div>
              </>
            )}
            {runs && runs.length > 0 && (
              <>
                <div className="list-title">You're running check-in</div>
                <div className="list">
                  {runs.map((r) => (
                    <button key={r.id} className="row" onClick={() => runCheckin(r.id)}>
                      <Icon name="qr" className="ico" /><div className="grow">{r.title}<div className="sub">{fmtTime(r.start_at)}</div></div><Icon name="right" className="chev" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
    </Sheet>
  );
}

// Opened from the phone's normal camera (a ?checkin= link) without being logged in here.
export function CheckinLanding({ onLogin }) {
  return (
    <div className="ck-landing">
      <img src="/icons/icon-192.png" alt="" />
      <h1>Check in from the app</h1>
      <p>Open the <b>Delta Chi</b> app on your Home Screen, tap the <b>scan button</b> at the top of Home, and scan the code again (or type its 4 digits).</p>
      <p className="muted small">The phone's camera app can't check you in. The code only works inside the app.</p>
      <button className="btn secondary" onClick={onLogin}>Log in here instead</button>
    </div>
  );
}

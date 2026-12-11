import React, { useEffect, useState } from 'react';
import '../rush/desk.css';
import './ride.css';

// The public ride request form at /ride (no login). Looks like a Google Form on purpose.
// After sending, the phone keeps the request's token and shows its status until the ride is over.

const KEY = 'dc-ride';
const PARTY = ['1', '2', '3', '4', '5', '6+'];
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dc-csrf': '1' }, body: JSON.stringify(body || {}) })
  .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.'); return d; });

export default function RideForm() {
  const [tok, setTok] = useState(() => { try { return localStorage.getItem(KEY); } catch { return null; } });
  useEffect(() => { document.title = 'Delta Chi Ride Request'; }, []);
  const save = (t) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private mode */ } setTok(t); };
  return tok ? <Status tok={tok} onNew={() => save(null)} /> : <Form onSent={save} />;
}

function Form({ onSent }) {
  const [f, setF] = useState({ name: '', party: '', pickup: '', phone: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) return setError('Name is required');
    if (!f.party) return setError('Pick how many people');
    if (!f.pickup.trim()) return setError('Pickup location is required');
    setError(''); setBusy(true);
    try { const d = await post('/api/rides/request', f); onSent(d.token); window.scrollTo(0, 0); }
    catch (err) { setError(err.message === 'Failed to fetch' ? 'No connection. Check your signal and tap Submit again.' : err.message); }
    finally { setBusy(false); }
  };

  return (
    <form className="desk ride" onSubmit={submit} noValidate>
      <div className="desk-card desk-head"><h1>Delta Chi Ride Request</h1><p>A brother will come pick you up.</p><p className="req" style={{ marginTop: 10 }}>* Required</p></div>
      <div className="desk-card">
        <label htmlFor="name">Name<span className="req"> *</span></label>
        <input id="name" value={f.name} onChange={set('name')} placeholder="Your answer" autoComplete="name" autoCapitalize="words" />
      </div>
      <div className="desk-card">
        <label>How many people?<span className="req"> *</span></label>
        {PARTY.map((p) => (
          <label key={p} className="desk-radio">
            <input type="radio" name="party" checked={f.party === p} onChange={() => setF({ ...f, party: p })} />{p}
          </label>
        ))}
      </div>
      <div className="desk-card">
        <label htmlFor="pickup">Pickup location<span className="req"> *</span></label>
        <input id="pickup" value={f.pickup} onChange={set('pickup')} placeholder="Your answer" autoComplete="off" />
      </div>
      <div className="desk-card">
        <label htmlFor="phone">Phone number</label>
        <input id="phone" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="Your answer" autoComplete="tel" />
      </div>
      {error && <div className="desk-error">{error}</div>}
      <button className="desk-submit" disabled={busy}>{busy ? 'Sending…' : 'Submit'}</button>
    </form>
  );
}

const SAY = {
  waiting: ['Waiting for a driver', "We got your request. Keep this page open; it updates by itself."],
  driving: [null, 'Head to your pickup spot.'],
  done: ['Dropped off', 'Get home safe.'],
  canceled: ['Canceled', 'This ride was canceled.'],
  expired: ['No driver found', 'Nobody took this request. Send a new one if you still need a ride.'],
};

function Status({ tok, onNew }) {
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => fetch(`/api/rides/status/${encodeURIComponent(tok)}`).then(async (res) => {
      const d = await res.json().catch(() => ({}));
      if (!live) return;
      if (res.status === 404) return onNew();
      if (!res.ok) throw new Error(d.error || 'Could not load your ride.');
      setR(d.ride); setError('');
    }).catch((e) => live && setError(e.message === 'Failed to fetch' ? 'No connection. Retrying…' : e.message));
    load();
    const t = setInterval(load, 10000);
    return () => { live = false; clearInterval(t); };
  }, [tok, onNew]);

  const cancel = async () => {
    setBusy(true);
    try { await post(`/api/rides/status/${encodeURIComponent(tok)}/cancel`); setR({ ...r, status: 'canceled' }); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  if (!r) return <div className="desk ride"><div className="desk-card desk-head"><h1>Your ride</h1><p>{error || 'Loading…'}</p></div></div>;
  const [title, text] = SAY[r.status] || SAY.waiting;
  const over = ['done', 'canceled', 'expired'].includes(r.status);
  return (
    <div className="desk ride">
      <div className={`desk-card desk-head ride-status ${r.status}`}>
        <h1>{r.status === 'driving' ? `${r.driver || 'A brother'} is on the way` : title}</h1>
        <p>{text}</p>
      </div>
      <div className="desk-card">
        <div className="ride-row"><span>Name</span><b>{r.name}</b></div>
        <div className="ride-row"><span>People</span><b>{r.party}</b></div>
        <div className="ride-row"><span>Pickup</span><b>{r.pickup}</b></div>
      </div>
      {error && <div className="desk-error">{error}</div>}
      {over ? <button className="desk-submit" onClick={onNew}>Request another ride</button>
        : <button className="ride-cancel" disabled={busy} onClick={cancel}>{busy ? 'Canceling…' : 'Cancel my ride'}</button>}
    </div>
  );
}

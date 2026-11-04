import React, { useState } from 'react';
import { api, isIOS, isStandalone, deviceId, store, pushSupported, enablePush, resizeImage } from './lib.js';
import { Icon, Avatar } from './ui.jsx';

function InstallGuide() {
  if (!isIOS || isStandalone) return null;
  return (
    <div className="note">
      <b>iPhone: add to Home Screen first, then log in.</b> The Home Screen app and Safari don't share logins.
      <ol className="steps">
        <li>Tap <Icon name="share" className="share-ico" /> <b>Share</b> in Safari's toolbar</li>
        <li>Tap <b>Add to Home Screen</b>, then <b>Add</b></li>
        <li>Open <b>ΔΧ Calendar</b> from your Home Screen and log in there</li>
      </ol>
    </div>
  );
}

export default function Auth({ onDone }) {
  const [mode, setMode] = useState(store('dc_waiting') ? 'waiting' : 'login');
  const [email, setEmail] = useState(store('dc_waiting') || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const go = (m) => { setMode(m); setErr(''); setPassword(''); setConfirm(''); };

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if ((mode === 'signup' || mode === 'forgot') && password !== confirm) return setErr("Passwords don't match");
    setBusy(true);
    try {
      if (mode === 'login') {
        await api('/api/auth/login', { method: 'POST', body: { email, password } });
        store('dc_waiting', null);
        onDone();
      } else if (mode === 'signup') {
        await api('/api/auth/signup', { method: 'POST', body: { email, password } });
        onDone();
      } else if (mode === 'forgot') {
        await api('/api/auth/forgot', { method: 'POST', body: { email, password, device_id: deviceId() } });
        store('dc_waiting', email.trim().toLowerCase());
        go('waiting');
      }
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  const titles = { login: 'Log in', signup: 'Create your account', forgot: 'Reset password' };

  if (mode === 'waiting') {
    return (
      <div className="auth">
        <div className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <h1>Waiting for approval</h1>
          <p>Your reset request for <b>{email}</b> was sent to A, B and C.</p>
        </div>
        <div className="note">
          An exec will confirm it's really you (text, Flare or in person) and approve it. Until then your old password still works.
          Once approved, log in with your <b>new</b> password.
        </div>
        <button className="btn" onClick={() => { store('dc_waiting', null); go('login'); }}>Log in</button>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        <h1>Delta Chi Calendar</h1>
        <p>Florida Chapter</p>
      </div>
      <InstallGuide />
      <form className="form-gap" onSubmit={submit}>
        <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>{titles[mode]}</h2>
        {mode === 'signup' && <p className="muted small" style={{ margin: '0 0 8px' }}>Use the email exec invited. Then pick a password.</p>}
        {mode === 'forgot' && <p className="muted small" style={{ margin: '0 0 8px' }}>Pick a new password. It starts working once A, B or C approves the request. No email is sent.</p>}
        <input className="text-input" type="email" autoComplete="username" inputMode="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="text-input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder={mode === 'login' ? 'Password' : 'New password (8+ characters)'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'login' ? 1 : 8} />
        {mode !== 'login' && <input className="text-input" type="password" autoComplete="new-password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />}
        {err && <div className="err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'One sec…' : mode === 'login' ? 'Log in' : mode === 'signup' ? 'Create account' : 'Send request'}</button>
      </form>
      <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
        {mode === 'login' ? (
          <>
            <button className="link-btn" onClick={() => go('signup')}>First time? Create your account</button>
            <button className="link-btn" onClick={() => go('forgot')}>Forgot password?</button>
          </>
        ) : (
          <button className="link-btn" onClick={() => go('login')}>Back to log in</button>
        )}
      </div>
    </div>
  );
}

export function ProfileSetup({ me, onDone }) {
  const [step, setStep] = useState('profile');
  const [f, setF] = useState({ name: '', grad_year: '', pledge_class: '', phone: '' });
  const [photo, setPhoto] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api('/api/me', { method: 'PUT', body: { ...f, notify_enabled: true } });
      if (photo) await api('/api/me/photo', { method: 'PUT', body: { data: photo } });
      setStep('notify');
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function turnOn() {
    setErr('');
    try {
      await enablePush(me.vapidPublicKey);
      onDone();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  if (step === 'notify') {
    return (
      <div className="auth">
        <div className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <h1>Turn on notifications</h1>
          <p>Exec uses these for announcements and polls. You'll only get what A, B or C send.</p>
        </div>
        {isIOS && !isStandalone && <InstallGuide />}
        {isIOS && isStandalone && <div className="note">Tap <b>Turn on</b>, then <b>Allow</b> when your iPhone asks.</div>}
        {err && <div className="err">{err}</div>}
        <div className="form-gap">
          {pushSupported && <button className="btn" onClick={turnOn}>Turn on</button>}
          <button className="btn secondary" onClick={onDone}>Not now</button>
        </div>
        <p className="muted small center" style={{ marginTop: 16 }}>You can change this anytime in Profile.</p>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="brand">
        <h1>Set up your profile</h1>
        <p>Welcome, brother. This is how the chapter sees you.</p>
      </div>
      <form onSubmit={save}>
        <div className="profile-head">
          <label className="photo-btn">
            <Avatar user={{ name: f.name, photo_url: photo }} size={88} />
            <span className="cam"><Icon name="camera" /></span>
            <input type="file" accept="image/*" hidden onChange={async (e) => e.target.files[0] && setPhoto(await resizeImage(e.target.files[0]))} />
          </label>
          <span className="muted small">Photo (optional)</span>
        </div>
        <div className="list">
          <label className="row"><span className="label">Name</span><input value={f.name} onChange={set('name')} placeholder="First Last" required autoComplete="name" /></label>
          <label className="row"><span className="label">Grad year</span><input value={f.grad_year} onChange={set('grad_year')} placeholder="2028" inputMode="numeric" /></label>
          <label className="row"><span className="label">Pledge class</span><input value={f.pledge_class} onChange={set('pledge_class')} placeholder="Fall 2025" /></label>
          <label className="row"><span className="label">Phone</span><input value={f.phone} onChange={set('phone')} placeholder="Optional" type="tel" autoComplete="tel" /></label>
        </div>
        <p className="list-foot">Your phone number is only visible to exec.</p>
        {err && <div className="err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
      </form>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { api, isIOS, isStandalone, deviceId, store, enablePush, resizeImage } from './lib.js';
import { Icon, Avatar } from './ui.jsx';
import { SetupCalendars } from './Schedule.jsx';

function InstallGuide() {
  if (!isIOS || isStandalone) return null;
  return (
    <div className="note">
      <b>iPhone: add to Home Screen first, then log in.</b> The Home Screen app and Safari don't share logins.
      <ol className="steps">
        <li>Tap <Icon name="share" className="share-ico" /> <b>Share</b> in Safari's toolbar</li>
        <li>Tap <b>Add to Home Screen</b>, then <b>Add</b></li>
        <li>Open <b>Delta Chi</b> from your Home Screen and log in there</li>
      </ol>
    </div>
  );
}

export default function Auth({ onDone }) {
  const [joinToken, setJoinToken] = useState(() => new URLSearchParams(location.search).get('join'));
  if (joinToken) return <Join token={joinToken} onDone={onDone} onLogin={() => { history.replaceState(null, '', '/'); setJoinToken(null); }} />;
  return <LoginFlow onDone={onDone} />;
}

// Sign-up through a shared join link: name, email, password (and position for the exec link).
function Join({ token, onDone, onLogin }) {
  const [info, setInfo] = useState(undefined);
  const [f, setF] = useState({ name: '', email: '', password: '', confirm: '', role_id: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  useEffect(() => {
    api(`/api/auth/join/${encodeURIComponent(token)}`).then(setInfo).catch((e) => setInfo({ error: e.message }));
  }, [token]);
  const finish = () => { history.replaceState(null, '', '/'); onDone(); };

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (f.password !== f.confirm) return setErr("Passwords don't match");
    setBusy(true);
    try {
      const r = await api('/api/auth/join', { method: 'POST', body: { token, name: f.name, email: f.email, password: f.password, role_id: f.role_id || null } });
      if (r.pendingRole) setPending(r.pendingRole);
      else finish();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  if (pending) {
    return (
      <div className="auth">
        <div className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <h1>You're in</h1>
          <p>Your position (<b>{pending}</b>) is waiting for A, B or C to approve it. Until then you'll see the regular brother view.</p>
        </div>
        <button className="btn" onClick={finish}>Continue</button>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        <h1>Join Delta Chi</h1>
        <p>{info && info.type === 'exec' ? 'Exec sign-up · Florida Chapter' : 'Florida Chapter'}</p>
      </div>
      {info === undefined ? <div className="spinner" /> : info.error ? (
        <>
          <div className="note">{info.error}</div>
          <button className="link-btn" style={{ alignSelf: 'center' }} onClick={onLogin}>Go to log in</button>
        </>
      ) : (
        <>
          {isIOS && !isStandalone && (
            <div className="note">Create your account here first. Next, the app walks you through adding it to your Home Screen, where you log in with the same email and password.</div>
          )}
          <form className="form-gap" onSubmit={submit}>
            <input className="text-input" placeholder="Full name" autoComplete="name" value={f.name} onChange={set('name')} required minLength={2} />
            <input className="text-input" type="email" autoComplete="username" inputMode="email" placeholder="Email" value={f.email} onChange={set('email')} required />
            {info.type === 'exec' && (
              <select className="text-input" value={f.role_id} onChange={set('role_id')} required>
                <option value="">Your exec position…</option>
                {info.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
            <input className="text-input" type="password" autoComplete="new-password" placeholder="Password (8+ characters)" value={f.password} onChange={set('password')} required minLength={8} />
            <input className="text-input" type="password" autoComplete="new-password" placeholder="Confirm password" value={f.confirm} onChange={set('confirm')} required />
            {err && <div className="err">{err}</div>}
            <button className="btn" disabled={busy}>{busy ? 'One sec…' : 'Create account'}</button>
          </form>
          {info.type === 'exec' && <p className="muted small center">A, B or C approves your position before you get exec access.</p>}
          <button className="link-btn" style={{ marginTop: 18, alignSelf: 'center' }} onClick={onLogin}>Already have an account? Log in</button>
        </>
      )}
    </div>
  );
}

function LoginFlow({ onDone }) {
  const [mode, setMode] = useState(store('dc_waiting') ? 'waiting' : 'login');
  const [email, setEmail] = useState(store('dc_waiting') || '');
  const [name, setName] = useState('');
  const [waitFor, setWaitFor] = useState(store('dc_waiting_kind') || 'reset');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Wrong passwords in a row. After 2, a big "Ask to be let in" button opens the reset request (Zack, Dec 20).
  const [misses, setMisses] = useState(0);

  const go = (m) => { setMode(m); setErr(''); setPassword(''); setConfirm(''); };

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if ((mode === 'signup' || mode === 'forgot') && password !== confirm) return setErr("Passwords don't match");
    setBusy(true);
    try {
      if (mode === 'login') {
        await api('/api/auth/login', { method: 'POST', body: { email, password } });
        setMisses(0);
        store('dc_waiting', null);
        store('dc_waiting_kind', null);
        onDone();
      } else if (mode === 'signup') {
        const r = await api('/api/auth/signup', { method: 'POST', body: { email, password, name } });
        if (r.pending) {
          store('dc_waiting', email.trim().toLowerCase());
          store('dc_waiting_kind', 'join');
          setWaitFor('join');
          go('waiting');
        } else onDone();
      } else if (mode === 'forgot') {
        await api('/api/auth/forgot', { method: 'POST', body: { email, password, device_id: deviceId() } });
        store('dc_waiting', email.trim().toLowerCase());
        store('dc_waiting_kind', 'reset');
        setWaitFor('reset');
        go('waiting');
      }
    } catch (e2) {
      setErr(e2.message);
      if (mode === 'login' && e2.status === 401) setMisses((n) => n + 1);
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
          <p>Your {waitFor === 'join' ? 'request to join' : 'reset request'} for <b>{email}</b> was sent to {waitFor === 'join' ? 'A, B and C' : 'the A'}.</p>
        </div>
        {waitFor === 'join' ? (
          <div className="note">
            An exec will check it's really you and approve it. Once they do, log in with this email and the password you just picked.
          </div>
        ) : (
          <div className="note">
            The A will confirm it's really you (text, Flare or in person) and approve it. Until then your old password still works.
            Once approved, log in with your <b>new</b> password.
          </div>
        )}
        <button className="btn" onClick={() => { store('dc_waiting', null); go('login'); }}>Log in</button>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        <h1>Delta Chi</h1>
        <p>Florida Chapter</p>
      </div>
      <InstallGuide />
      <form className="form-gap" onSubmit={submit}>
        <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>{titles[mode]}</h2>
        {mode === 'signup' && <p className="muted small" style={{ margin: '0 0 8px' }}>Use any email you like and pick a password. You'll need to turn on notifications to use the app.</p>}
        {mode === 'signup' && <input className="text-input" autoComplete="name" placeholder="First and last name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />}
        {mode === 'forgot' && <p className="muted small" style={{ margin: '0 0 8px' }}>Pick a new password. It starts working once the A approves your request. No email is sent.</p>}
        <input className="text-input" type="email" autoComplete="username" inputMode="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="text-input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder={mode === 'login' ? 'Password' : 'New password (8+ characters)'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'login' ? 1 : 8} />
        {mode !== 'login' && <input className="text-input" type="password" autoComplete="new-password" placeholder="Confirm password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />}
        {err && <div className="err">{err}</div>}
        {mode === 'login' && misses >= 2 && (
          <div className="note">
            Can't remember it? Ask to be let in: pick a new password and the A approves it.
            <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => go('forgot')}>Ask to be let in</button>
          </div>
        )}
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

// Notifications are required. Nobody gets into the app until this device can receive them.
export function NotifyGate({ me, status, recheck }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function turnOn() {
    setErr('');
    setBusy(true);
    try {
      await enablePush(me.vapidPublicKey);
    } catch (e) {
      setErr(e.message);
    }
    await recheck();
    setBusy(false);
  }
  const logout = () => api('/api/auth/logout', { method: 'POST', body: {} }).finally(() => window.dispatchEvent(new Event('dc-logout')));
  return (
    <div className="auth">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        <h1>Turn on notifications</h1>
        <p>Notifications are required for every brother. Exec uses them for announcements and polls, and you'll only get what A, B or C send.</p>
      </div>
      {status === 'needs-install' && (
        <div className="note">
          <b>First, add this app to your Home Screen.</b> iPhones only allow notifications from Home Screen apps.
          <ol className="steps">
            <li>Tap <Icon name="share" className="share-ico" /> <b>Share</b> in Safari's toolbar</li>
            <li>Tap <b>Add to Home Screen</b>, then <b>Add</b></li>
            <li>Open <b>Delta Chi</b> from your Home Screen and log in there</li>
          </ol>
        </div>
      )}
      {status === 'off' && (
        <>
          {isIOS && <div className="note">Tap <b>Turn on</b>, then <b>Allow</b> when your iPhone asks.</div>}
          <button className="btn" onClick={turnOn} disabled={busy}>{busy ? 'One sec…' : 'Turn on notifications'}</button>
        </>
      )}
      {status === 'denied' && (
        <>
          <div className="note">
            Notifications are blocked for this app. Turn them back on, then come back here.
            <ol className="steps">
              {isIOS ? (
                <>
                  <li>Open the iPhone <b>Settings</b> app</li>
                  <li>Tap <b>Notifications</b>, then <b>Delta Chi</b></li>
                  <li>Turn on <b>Allow Notifications</b></li>
                </>
              ) : (
                <>
                  <li>Click the icon left of the address bar</li>
                  <li>Set <b>Notifications</b> to <b>Allow</b></li>
                  <li>Reload this page</li>
                </>
              )}
            </ol>
          </div>
          <button className="btn" onClick={recheck}>I turned them on</button>
        </>
      )}
      {status === 'unsupported' && (
        <div className="note">This browser can't receive notifications. On iPhone, open the link in <b>Safari</b> and add it to your Home Screen. On a computer, use Chrome, Edge, Firefox or Safari.</div>
      )}
      {status === 'error' && (
        <>
          <div className="note">Couldn't check notifications on this device. Close the app completely and open it again.</div>
          <button className="btn" onClick={recheck}>Try again</button>
        </>
      )}
      {err && <div className="err">{err}</div>}
      <button className="link-btn" style={{ marginTop: 24, alignSelf: 'center' }} onClick={logout}>Log out</button>
    </div>
  );
}

// Fresh setup: every brother goes through this on his first open after an update that asks for it
// (settings.setup_round), and the app stays locked until it's done. Later steps (notifications, and in
// later updates calendar links and location) follow in App.jsx's gates.
export function ProfileSetup({ me, onDone }) {
  const u = me.user;
  // A brand-new account goes straight to the profile; everyone else gets the welcome-back screen first.
  const fresh = !u.name || Date.now() - Date.parse(u.created_at) < 3 * 86400000;
  const [step, setStep] = useState(fresh ? 'profile' : 'welcome');
  const [f, setF] = useState({ name: u.name || '', grad_year: u.grad_year || '', pledge_class_id: u.pledge_class_id || '', phone: u.phone || '' });
  const [photo, setPhoto] = useState(null);
  const [classes, setClasses] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  useEffect(() => { api('/api/pledge-classes').then(setClasses).catch(() => setClasses([])); }, []);

  async function save(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (photo) await api('/api/me/photo', { method: 'PUT', body: { data: photo } });
      await api('/api/me/setup', { method: 'POST', body: f });
      setStep('calendars');
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  if (link) return <LinkOldAccount onClose={() => setLink(false)} onLinked={onDone} />;

  if (step === 'calendars') return <SetupCalendars onDone={onDone} />;

  if (step === 'welcome') {
    return (
      <div className="auth">
        <div className="brand">
          <img src="/icons/icon-192.png" alt="" />
          <h1>Welcome back{u.name ? `, ${u.name.split(' ')[0]}` : ''}</h1>
          <p>The app got a big update. Take a minute to check your profile so the chapter has your right details.</p>
        </div>
        <ol className="steps setup-steps">
          <li>Your photo, phone, grad year and pledge class</li>
          <li>Link your calendars (optional)</li>
          <li>Notifications on this phone</li>
        </ol>
        <button className="btn" onClick={() => setStep('profile')}>Start</button>
        <button className="link-btn" style={{ marginTop: 22, alignSelf: 'center' }} onClick={() => setLink(true)}>Made a new account by mistake? Link your old one</button>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="brand">
        <h1>Your profile</h1>
        <p>This is how the chapter sees you. Everything but the photo is required.</p>
      </div>
      <form onSubmit={save}>
        <div className="profile-head">
          <label className="photo-btn">
            <Avatar user={{ name: f.name, photo_url: photo || u.photo_url }} size={88} />
            <span className="cam"><Icon name="camera" /></span>
            <input type="file" accept="image/*" hidden onChange={async (e) => e.target.files[0] && setPhoto(await resizeImage(e.target.files[0]))} />
          </label>
          <span className="muted small">{photo || u.photo_url ? 'Tap to change your photo' : 'Add a photo'}</span>
        </div>
        <div className="list">
          <label className="row"><span className="label">Name</span><input value={f.name} onChange={set('name')} placeholder="First Last" required minLength={2} autoComplete="name" /></label>
          <label className="row"><span className="label">Phone</span><input value={f.phone} onChange={set('phone')} placeholder="352 555 0123" type="tel" required autoComplete="tel" /></label>
          <label className="row"><span className="label">Grad year</span><input value={f.grad_year} onChange={set('grad_year')} placeholder="2028" inputMode="numeric" required pattern="[0-9]{4}" /></label>
          <label className="row"><span className="label">Pledge class</span>
            <select value={f.pledge_class_id} onChange={set('pledge_class_id')} required>
              <option value="">{classes ? 'Pick one' : 'Loading…'}</option>
              {(classes || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <p className="list-foot">Your phone number is only visible to exec. Pledge class not on the list? Ask A, B or C to add it.</p>
        {err && <div className="err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
      </form>
      {fresh && <button className="link-btn" style={{ marginTop: 22, alignSelf: 'center' }} onClick={() => setLink(true)}>Already had an account? Link it</button>}
    </div>
  );
}

// A brother who made a second account moves back to his old one (with its history): with the old password,
// or by asking A, B or C. Afterwards he logs in with the email and password he's using now.
export function LinkOldAccount({ onClose, onLinked, inPage }) {
  const [mode, setMode] = useState('pick');
  const [f, setF] = useState({ email: '', password: '' });
  const [people, setPeople] = useState(null);
  const [q, setQ] = useState('');
  const [pending, setPending] = useState(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/me/link-request').then(setPending).catch(() => setPending(null)); }, []);
  useEffect(() => { if (mode === 'ask' && !people) api('/api/users').then(setPeople).catch(() => setPeople([])); }, [mode, people]);

  async function withPassword(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api('/api/me/link', { method: 'POST', body: f });
      onLinked();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }
  async function ask(p) {
    setErr('');
    try {
      await api('/api/me/link-request', { method: 'POST', body: { user_id: p.id } });
      setPending({ into_name: p.name });
    } catch (e2) {
      setErr(e2.message);
    }
  }

  const list = (people || []).filter((p) => q.length > 1 && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className={inPage ? '' : 'auth'}>
      {!inPage && (
        <div className="brand">
          <h1>Link your old account</h1>
          <p>Your old account keeps your history (Dodgebeer, Delta Die, Resources, committees). After linking you log in with the email and password you're using now.</p>
        </div>
      )}
      {pending ? (
        <div className="note">You asked to link to <b>{pending.into_name}</b>'s account. A, B or C will check it's you and approve it. You can keep using the app meanwhile.</div>
      ) : mode === 'pick' ? (
        <div className="form-gap">
          <button className="btn" onClick={() => setMode('password')}>I know my old password</button>
          <button className="btn secondary" onClick={() => setMode('ask')}>I don't. Ask A, B or C</button>
        </div>
      ) : mode === 'password' ? (
        <form className="form-gap" onSubmit={withPassword}>
          <input className="text-input" type="email" inputMode="email" placeholder="Old account's email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          <input className="text-input" type="password" placeholder="Old account's password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
          {err && <div className="err">{err}</div>}
          <button className="btn" disabled={busy}>{busy ? 'One sec…' : 'Link my old account'}</button>
        </form>
      ) : (
        <div className="form-gap">
          <input className="text-input" placeholder="Search your name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          {err && <div className="err">{err}</div>}
          <div className="list">
            {list.map((p) => (
              <button key={p.id} className="row" onClick={() => ask(p)}>
                <Avatar user={p} size={36} />
                <div className="grow">{p.name}<div className="sub">{[p.pledge_class, p.grad_year].filter(Boolean).join(' · ') || 'Tap to ask'}</div></div>
              </button>
            ))}
            {q.length > 1 && people && !list.length && <div className="row"><div className="grow sub">No account with that name</div></div>}
          </div>
        </div>
      )}
      <button className="link-btn" style={{ marginTop: 22, alignSelf: 'center' }} onClick={onClose}>{pending ? 'Done' : 'Back'}</button>
    </div>
  );
}

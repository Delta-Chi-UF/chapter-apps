import React, { useEffect, useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, pushSupported, enablePush, isIOS, isStandalone, resizeImage } from './lib.js';
import { Icon, Avatar, Toggle, Sheet, ActionSheet, Row } from './ui.jsx';

function usePushState() {
  const [state, setState] = useState('checking');
  const check = async () => {
    if (!pushSupported) return setState(isIOS && !isStandalone ? 'needs-install' : 'unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    if (Notification.permission === 'default') return setState('off');
    const reg = await navigator.serviceWorker.ready;
    setState((await reg.pushManager.getSubscription()) ? 'on' : 'off');
  };
  useEffect(() => { check(); }, []);
  return [state, check];
}

export default function Profile() {
  const { me, refreshMe, toast, go } = useApp();
  const u = me.user;
  const [f, setF] = useState({ name: u.name, grad_year: u.grad_year || '', pledge_class: u.pledge_class || '', phone: u.phone || '' });
  const [pw, setPw] = useState(false);
  const [logout, setLogout] = useState(false);
  const [push, recheck] = usePushState();
  const dirty = f.name !== u.name || String(f.grad_year) !== String(u.grad_year || '') || f.pledge_class !== (u.pledge_class || '') || f.phone !== (u.phone || '');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save(extra = {}) {
    try {
      await api('/api/me', { method: 'PUT', body: { ...f, notify_enabled: u.notify_enabled, ...extra } });
      await refreshMe();
      toast('Saved');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function photo(file) {
    try {
      await api('/api/me/photo', { method: 'PUT', body: { data: await resizeImage(file) } });
      await refreshMe();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function turnOn() {
    try {
      await enablePush(me.vapidPublicKey);
      await recheck();
      toast('Notifications on for this device');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function test() {
    try {
      const r = await api('/api/push/test', { method: 'POST', body: {} });
      toast(r.sent ? `Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}` : 'Could not reach this device. Try turning notifications on again.', r.sent ? undefined : 'error');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <>
      <div className="topbar"><h1>Profile</h1><BellButton /></div>
      <div className="scroll page">
        <div className="page-pad">
          <div className="profile-head">
            <label className="photo-btn">
              <Avatar user={u} size={96} />
              <span className="cam"><Icon name="camera" /></span>
              <input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && photo(e.target.files[0])} />
            </label>
            <h2>{u.name}</h2>
            <div>
              {me.perms.roles.length ? me.perms.roles.map((r) => <span key={r.id} className="role-badge">{r.name}</span>) : <span className="role-badge off">Brother</span>}
            </div>
            <div className="muted small">{u.email}</div>
          </div>

          <div className="list-title">Profile</div>
          <div className="list">
            <label className="row"><span className="label">Name</span><input value={f.name} onChange={set('name')} autoComplete="name" /></label>
            <label className="row"><span className="label">Grad year</span><input value={f.grad_year} onChange={set('grad_year')} inputMode="numeric" placeholder="—" /></label>
            <label className="row"><span className="label">Pledge class</span><input value={f.pledge_class} onChange={set('pledge_class')} placeholder="—" /></label>
            <label className="row"><span className="label">Phone</span><input value={f.phone} onChange={set('phone')} type="tel" placeholder="Optional" /></label>
          </div>
          <p className="list-foot">Phone is visible to exec only. Roles are set by A, B and C.</p>
          {dirty && <button className="btn" style={{ marginBottom: 22 }} onClick={() => save()}>Save changes</button>}

          <div className="list-title">Notifications</div>
          <div className="list">
            <div className="row">
              <div className="grow">Notifications from exec<div className="sub">Pushes to your phone. The bell inbox always keeps a copy.</div></div>
              <Toggle checked={u.notify_enabled} onChange={(v) => save({ notify_enabled: v })} label="Notifications" />
            </div>
            <div className="row">
              <div className="grow">This device
                <div className="sub">
                  {push === 'on' && 'On'}
                  {push === 'off' && 'Not set up yet'}
                  {push === 'denied' && 'Blocked. Open Settings › Notifications › ΔΧ Calendar and allow notifications.'}
                  {push === 'needs-install' && 'Add this app to your Home Screen, open it from there, then turn notifications on.'}
                  {push === 'unsupported' && 'This browser does not support push notifications.'}
                </div>
              </div>
              {push === 'off' && <button className="btn sm" onClick={turnOn}>Turn on</button>}
              {push === 'on' && <button className="btn sm secondary" onClick={test}>Test</button>}
            </div>
          </div>
          {push === 'needs-install' && (
            <div className="note">
              <b>On iPhone:</b> tap <Icon name="share" className="share-ico" /> Share › <b>Add to Home Screen</b>. Open the app from your Home Screen, log in, then tap <b>Turn on</b> here and <b>Allow</b>.
            </div>
          )}

          <div className="list-title">Availability</div>
          <div className="list">
            <Row label="My usual free times" sub="Optional. Exec may ask for specific weeks." onClick={() => go('polls', { availability: 'standing' })} chevron />
          </div>

          <div className="list-title">Account</div>
          <div className="list">
            <Row label="Change password" icon="key" onClick={() => setPw(true)} chevron />
            <button className="row" onClick={() => setLogout(true)}><div className="grow" style={{ color: '#ff3b30' }}>Log out</div></button>
          </div>
          <p className="small muted center">Delta Chi · Florida Chapter</p>
        </div>
      </div>
      {pw && <ChangePassword onClose={() => setPw(false)} />}
      {logout && (
        <ActionSheet title="You'll need your password to log back in." onClose={() => setLogout(false)} options={[{
          label: 'Log Out', destructive: true,
          onClick: () => api('/api/auth/logout', { method: 'POST', body: {} }).finally(() => window.dispatchEvent(new Event('dc-logout'))),
        }]} />
      )}
    </>
  );
}

function ChangePassword({ onClose }) {
  const { toast } = useApp();
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [err, setErr] = useState('');
  async function save() {
    setErr('');
    if (f.password !== f.confirm) return setErr("New passwords don't match");
    try {
      await api('/api/me/password', { method: 'POST', body: { current: f.current, password: f.password } });
      toast('Password changed. Other devices were signed out.');
      onClose();
    } catch (e) {
      setErr(e.message);
    }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="Change password" onClose={onClose} right="Save" onRight={save} rightDisabled={!f.current || f.password.length < 8}>
      <div className="list">
        <label className="row"><input type="password" value={f.current} onChange={set('current')} placeholder="Current password" autoComplete="current-password" style={{ textAlign: 'left' }} /></label>
        <label className="row"><input type="password" value={f.password} onChange={set('password')} placeholder="New password (8+ characters)" autoComplete="new-password" style={{ textAlign: 'left' }} /></label>
        <label className="row"><input type="password" value={f.confirm} onChange={set('confirm')} placeholder="Confirm new password" autoComplete="new-password" style={{ textAlign: 'left' }} /></label>
      </div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

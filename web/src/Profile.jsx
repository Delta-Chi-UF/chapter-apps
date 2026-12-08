import React, { useEffect, useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, resizeImage, loadCommittees, getTheme, setTheme } from './lib.js';
import { LinkOldAccount } from './Auth.jsx';
import { YourWeek } from './Week.jsx';
import { AlarmStart } from './Alarm.jsx';
import { SchedulePage } from './Schedule.jsx';
import { MoneyPage } from './Money.jsx';
import { Icon, Avatar, Sheet, ActionSheet, Row, Screen, Spinner, Segmented, Toggle, useLoad } from './ui.jsx';

export default function Profile() {
  const { me, refreshMe, toast, focus, clearFocus } = useApp();
  const u = me.user;
  const [money, setMoney] = useState(null);
  useEffect(() => { if (focus && focus.money) { setMoney(focus.money); clearFocus(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState({ name: u.name, grad_year: u.grad_year || '', pledge_class_id: u.pledge_class_id || '', phone: u.phone || '' });
  const [link, setLink] = useState(false);
  const { data: classes } = useLoad(() => api('/api/pledge-classes'), []);
  const [pw, setPw] = useState(false);
  const [logout, setLogout] = useState(false);
  const [sync, setSync] = useState(false);
  const [sched, setSched] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);
  const [alarm, setAlarm] = useState(false);
  const [theme, setThemeState] = useState(getTheme);
  const { data: committees } = useLoad(() => loadCommittees().catch(() => []), []);
  const mine = (committees || []).map((c) => ({ ...c, me: c.members.find((m) => m.user_id === u.id) })).filter((c) => c.me);
  const dirty = f.name !== u.name || String(f.grad_year) !== String(u.grad_year || '') || String(f.pledge_class_id) !== String(u.pledge_class_id || '') || f.phone !== (u.phone || '');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save() {
    try {
      await api('/api/me', { method: 'PUT', body: f });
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

  async function test() {
    try {
      const r = await api('/api/push/test', { method: 'POST', body: {} });
      toast(r.sent ? `Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}` : "Couldn't reach this device. Close the app and open it again.", r.sent ? undefined : 'error');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <Screen title="Profile" right={<BellButton />}>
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

      {(u.member === 'active' || me.canAlarm || (me.money && (me.money.manage || me.money.owed > 0))) && (
        <div className="list">
          {u.member === 'active' && <Row label="Your week" icon="check" onClick={() => setWeekOpen(true)} chevron />}
          {me.money && (u.member === 'active' || me.money.manage || me.money.owed > 0) && (
            <button className="row" onClick={() => setMoney('1')}><Icon name="money" className="ico" />
              <div className="grow">Fines and dues</div>
              {me.money.owed > 0 && <span className="val">${me.money.owed}</span>}
              {me.money.todo > 0 && <span className="count-pill">{me.money.todo}</span>}<Icon name="right" className="chev" /></button>
          )}
          {me.canAlarm && !me.alarm && (
            <button className="row" onClick={() => setAlarm(true)}><Icon name="bell" className="ico" /><div className="grow" style={{ color: '#ff3b30', fontWeight: 600 }}>Emergency alarm</div><Icon name="right" className="chev" /></button>
          )}
        </div>
      )}

      <div className="list-title">Profile</div>
      <div className="list">
        <label className="row"><span className="label">Name</span><input value={f.name} onChange={set('name')} autoComplete="name" /></label>
        <label className="row"><span className="label">Grad year</span><input value={f.grad_year} onChange={set('grad_year')} inputMode="numeric" placeholder="—" /></label>
        <label className="row"><span className="label">Pledge class</span>
          <select value={f.pledge_class_id} onChange={set('pledge_class_id')}>
            <option value="">Pick one</option>
            {(classes || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="row"><span className="label">Phone</span><input value={f.phone} onChange={set('phone')} type="tel" placeholder="Required" /></label>
        <Row label="Member status"><span className="val">{{ active: 'Active', inactive: 'Inactive', alumni: 'Alumni' }[u.member]}</span></Row>
      </div>
      <p className="list-foot">Phone is visible to exec only. Roles and member status are set by exec.</p>
      {dirty && <button className="btn" style={{ marginBottom: 22 }} onClick={save}>Save changes</button>}

      {committees && (mine.length > 0 || me.perms.isExec) && (
        <>
          <div className="list-title">Committees</div>
          <div className="list">
            {mine.map((c) => (
              <div className="row" key={c.id}><Icon name="users" className="ico" /><div className="grow">{c.title}</div>{c.me.label && <span className="muted">{c.me.label}</span>}</div>
            ))}
            {!mine.length && <div className="row"><div className="grow muted">None yet</div></div>}
          </div>
          <p className="list-foot">A, B and C set committees in the Resources app. You can make events for your committee in Calendar.</p>
        </>
      )}

      <div className="list-title">Appearance</div>
      <div className="list">
        <div className="row stack">
          <Segmented options={[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} value={theme}
            onChange={(t) => { setTheme(t); setThemeState(t); }} />
        </div>
      </div>
      <p className="list-foot">Automatic matches your phone's setting. Saved on this phone.</p>

      {u.member === 'active' && <>
      <div className="list-title">Notifications</div>
      <div className="list">
        <div className="row">
          <span className="status-dot" />
          <div className="grow">On for this device<div className="sub">Required for every brother. The bell inbox keeps a copy of everything.</div></div>
          <button className="btn sm secondary" onClick={test}>Test</button>
        </div>
      </div>

      <div className="list-title">Your calendar</div>
      <div className="list">
        <Row label="Add to Google or iPhone Calendar" icon="cal" onClick={() => setSync(true)} chevron />
        <Row label="Schedule and linked calendars" icon="school" onClick={() => setSched(true)} chevron />
      </div>
      <p className="list-foot">Chapter events show up next to your own and stay updated. Your schedule helps exec plan events when brothers are free.</p>
      </>}

      <div className="list-title">Account</div>
      <div className="list">
        <Row label="Change password" icon="key" onClick={() => setPw(true)} chevron />
        <Row label="Link an old account" icon="link" onClick={() => setLink(true)} chevron />
        <button className="row" onClick={() => setLogout(true)}><div className="grow" style={{ color: '#ff3b30' }}>Log out</div></button>
      </div>
      <p className="small muted center">Delta Chi · Florida Chapter</p>

      {pw && <ChangePassword onClose={() => setPw(false)} />}
      {link && (
        <Sheet title="Link an old account" left="Done" onClose={() => setLink(false)}>
          <p className="small muted" style={{ margin: '0 4px 14px' }}>Made a second account by mistake? Linking moves you back to your old one, with its history. You keep logging in with this account's email and password.</p>
          <LinkOldAccount inPage onClose={() => setLink(false)} onLinked={() => { setLink(false); refreshMe(); toast('Linked. Welcome back.'); }} />
        </Sheet>
      )}
      {sync && <CalendarSync onClose={() => setSync(false)} />}
      {sched && <SchedulePage onBack={() => setSched(false)} />}
      {money && <MoneyPage key={money} startManage={money === 'manage'} onBack={() => setMoney(null)} />}
      {weekOpen && <YourWeek back="Profile" onBack={() => setWeekOpen(false)} />}
      {alarm && <AlarmStart refreshMe={refreshMe} toast={toast} onClose={() => setAlarm(false)} onStarted={() => setAlarm(false)} />}
      {logout && (
        <ActionSheet title="You'll need your password to log back in." onClose={() => setLogout(false)} options={[{
          label: 'Log Out', destructive: true,
          onClick: () => api('/api/auth/logout', { method: 'POST', body: {} }).finally(() => window.dispatchEvent(new Event('dc-logout'))),
        }]} />
      )}
    </Screen>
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

// Subscribe link for Google / iPhone Calendar. The link is personal: it carries the brother's view of the calendar.
function CalendarSync({ onClose }) {
  const { toast } = useApp();
  const [link, setLink] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  React.useEffect(() => {
    api('/api/me/calendar-link').then(setLink).catch((e) => toast(e.message, 'error'));
  }, [toast]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link.url); toast('Link copied'); } catch { toast('Copy failed. Press and hold the link to copy it.', 'error'); }
  };
  const reset = () => api('/api/me/calendar-link/reset', { method: 'POST', body: {} })
    .then((l) => { setLink(l); toast('New link made. Add it to your calendar again.'); })
    .catch((e) => toast(e.message, 'error'));
  const google = link && `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(link.webcal)}`;
  const setOpt = (patch) => api('/api/me/calendar-link', { method: 'PUT', body: { mine_only: link.mine_only, alert_min: link.alert_min, ...patch } })
    .then((l) => { setLink(l); toast('Saved. Your calendar picks it up at its next refresh.'); })
    .catch((e) => toast(e.message, 'error'));

  return (
    <Sheet title="Sync your calendar" onClose={onClose} left="Done">
      {!link ? <Spinner /> : (
        <>
          <a className="btn" href={google} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 10 }}>Add to Google Calendar</a>
          <a className="btn secondary" href={link.webcal} style={{ marginBottom: 22 }}>Add to iPhone Calendar</a>

          <div className="list">
            <div className="row"><div className="grow">My events only<div className="sub">Only what you're expected at, your sober shifts and your Yes answers</div></div>
              <Toggle checked={link.mine_only} label="My events only" onChange={(v) => setOpt({ mine_only: v })} /></div>
            <div className="row"><div className="grow">Alert</div>
              <select value={link.alert_min || ''} onChange={(e) => setOpt({ alert_min: e.target.value ? Number(e.target.value) : null })} style={{ flex: 'none' }}>
                <option value="">None</option><option value="15">15 minutes before</option><option value="30">30 minutes before</option>
                <option value="60">1 hour before</option><option value="120">2 hours before</option><option value="1440">1 day before</option>
              </select></div>
          </div>
          <p className="list-foot">iPhone shows alerts if Remove Alerts is off for this calendar (Settings › Calendar › Accounts). Google Calendar ignores alerts from a link.</p>

          <div className="list-title">Your link</div>
          <div className="list">
            <div className="row"><div className="grow sub" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{link.url}</div></div>
            <button className="row" onClick={copy}><div className="grow" style={{ color: 'var(--accent)' }}>Copy link</div></button>
          </div>
          <p className="list-foot">
            If the Google button opens the Google Calendar app instead, copy the link, go to calendar.google.com on a computer,
            and choose Other calendars › From URL.
          </p>

          <p className="small muted" style={{ margin: '0 16px 22px' }}>
            Google checks for changes every few hours, so a new or moved event can take a while to show up there. This app is always up to date.
            The link is yours alone and shows what you can see here, so don't share it.
          </p>

          <div className="list">
            <button className="row" onClick={() => setConfirmReset(true)}><div className="grow" style={{ color: '#ff3b30' }}>Reset my link</div></button>
          </div>
          <p className="list-foot">Use this if your link got shared. The old link stops working right away.</p>
        </>
      )}
      {confirmReset && (
        <ActionSheet title="Your current link stops working. Any calendar using it stops updating until you add the new one." onClose={() => setConfirmReset(false)}
          options={[{ label: 'Reset Link', destructive: true, onClick: reset }]} />
      )}
    </Sheet>
  );
}

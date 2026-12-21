import React, { useEffect, useMemo, useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, catStyle, cls, ago, fmtStamp, resizeImage } from './lib.js';
import { Icon, Sheet, Page, Screen, ActionSheet, Toggle, Spinner, useLoad, Avatar, Row, HoldButton, Segmented } from './ui.jsx';
import { todayKey, addDays, fmtDate, dateKey } from '../../shared/time.js';
import { Heatmap, Schedules } from './Heatmap.jsx';
import Dashboard, { PushPreview } from './Dashboard.jsx';

const SECTIONS = [
  ['people', 'People & invites', 'users'],
  ['roles', 'Roles & edit rights', 'shield'],
  ['resets', 'Password resets', 'key'],
  ['notify', 'Send notification', 'send'],
  ['log', 'Notification log', 'bell'],
  ['groups', 'Groups', 'users'],
  ['history', 'Edit history', 'history'],
  ['heatmap', 'Availability heatmap', 'grid'],
  ['schedules', 'Class schedules', 'school'],
  ['school', 'School calendar', 'school'],
  ['classes', 'Pledge classes', 'list'],
  ['committees', 'Committee cleanup', 'users'],
  ['legacy', 'Old calendar address', 'link'],
];

const MEMBER = { active: 'Active', inactive: 'Inactive', alumni: 'Alumni' };
const isAB = (me) => me.perms.pos.includes('A') || me.perms.pos.includes('B');
// A, B, C and D edit brothers' profiles (round 2; PUT /api/admin/users/:id/profile).
const editsProfiles = (me) => ['A', 'B', 'C', 'D'].some((k) => me.perms.pos.includes(k));
// A, B, C and D see each brother's money flag (phase 8, /api/money/flags).
const seesMoney = (me) => ['A', 'B', 'C', 'D'].some((k) => me.perms.pos.includes(k));

export default function Admin() {
  const { me, focus, clearFocus } = useApp();
  const [section, setSection] = useState(null);
  useEffect(() => { if (focus && focus.admin) { setSection(focus.admin); clearFocus(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = section && SECTIONS.find((s) => s[0] === section)[1];
  const dash = me.perms.pos.includes('A') || me.perms.pos.includes('B');
  return (
    <Screen title="Admin" right={<BellButton />}>
      {dash && <Dashboard />}
      {dash && <div className="list-title">Admin</div>}
      <div className="list">
        {SECTIONS.filter(([id]) => id !== 'resets' || me.perms.pos.includes('A')).map(([id, label, icon]) => (
          <button key={id} className="row" onClick={() => setSection(id)}>
            <Icon name={icon} className="ico" style={{ color: 'var(--accent)' }} />
            <div className="grow">{label}</div>
            {id === 'resets' && me.pendingResets > 0 && <span className="count-pill">{me.pendingResets}</span>}
            {id === 'people' && me.pendingRoles > 0 && <span className="count-pill">{me.pendingRoles}</span>}
            <Icon name="right" className="chev" />
          </button>
        ))}
      </div>
      {section && (
        <Page key={section} title={title} back="Admin" onBack={() => setSection(null)}>
          {section === 'people' && <People />}
          {section === 'roles' && <Roles />}
          {section === 'resets' && <Resets />}
          {section === 'notify' && <Compose onSent={() => setSection('log')} />}
          {section === 'log' && <NotifyLog />}
          {section === 'groups' && <Groups />}
          {section === 'history' && <History />}
          {section === 'school' && <School />}
          {section === 'heatmap' && <Heatmap />}
          {section === 'schedules' && <Schedules />}
          {section === 'classes' && <PledgeClasses />}
          {section === 'committees' && <CommitteeCleanup />}
          {section === 'legacy' && <OldAddress />}
        </Page>
      )}
    </Screen>
  );
}

function useRoles() {
  return useLoad(() => api('/api/admin/roles'), []);
}

async function run(toast, fn, ok) {
  try {
    await fn();
    if (ok) toast(ok);
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

// ---------- people ----------

function People() {
  const { toast } = useApp();
  const users = useLoad(() => api('/api/admin/users'), []);
  const invites = useLoad(() => api('/api/admin/invites'), []);
  const roles = useRoles();
  const { me: meNow } = useApp();
  const flags = useLoad(() => (seesMoney(meNow) ? api('/api/money/flags').catch(() => ({})) : Promise.resolve({})), []);
  const [email, setEmail] = useState('');
  const [inviteRoles, setInviteRoles] = useState([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [fix, setFix] = useState(null); // fix-up mode: { ids, i }
  const roleName = useMemo(() => new Map((roles.data || []).map((r) => [r.id, r.name])), [roles.data]);

  async function invite(e) {
    e.preventDefault();
    if (await run(toast, () => api('/api/admin/invites', { method: 'POST', body: { email, role_ids: inviteRoles } }), `Invited ${email}`)) {
      setEmail('');
      setInviteRoles([]);
      invites.reload();
    }
  }

  const [filter, setFilter] = useState('all');
  const [cls_, setCls] = useState('');
  const { me } = useApp();
  const active = (users.data || []).filter((u) => u.status === 'active');
  const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, active.filter(f.test).length]));
  const classes = [...new Set(active.map((u) => u.pledge_class).filter(Boolean))].sort();
  const list = (filter === 'all' && !cls_ ? users.data || [] : active)
    .filter((u) => (filter === 'all' || FILTERS[filter].test(u)) && (!cls_ || u.pledge_class === cls_))
    .filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  const sel = open && (users.data || []).find((u) => u.id === open);
  return (
    <>
      <JoinLinks />
      <SignupApproval />
      <ConcernSwitch />
      <JoinRequests onChanged={users.reload} />
      <LinkRequests onChanged={users.reload} />
      <RoleRequests onChanged={users.reload} />
      <div className="list-title">Invite one person by email</div>
      <form className="card" onSubmit={invite}>
        <input className="text-input" type="email" placeholder="Their email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <div className="small muted" style={{ margin: '12px 0 8px' }}>Roles when they sign up (optional)</div>
        <div className="chips">
          {(roles.data || []).map((r) => (
            <button type="button" key={r.id} className={cls('chip', inviteRoles.includes(r.id) && 'on')}
              onClick={() => setInviteRoles(inviteRoles.includes(r.id) ? inviteRoles.filter((x) => x !== r.id) : [...inviteRoles, r.id])}>{r.name}</button>
          ))}
        </div>
        <button className="btn" style={{ marginTop: 14 }}>Invite</button>
        <p className="small muted" style={{ margin: '10px 0 0' }}>Pre-assigns their role with no approval step. No email is sent: send them the app link and have them tap “Create your account” with this exact address.</p>
      </form>

      {invites.data && invites.data.length > 0 && (
        <>
          <div className="list-title">Waiting to sign up ({invites.data.length})</div>
          <div className="list">
            {invites.data.map((i) => (
              <div className="row" key={i.email}>
                <div className="grow">{i.email}<div className="sub">{i.role_ids.map((r) => roleName.get(r)).filter(Boolean).join(', ') || 'Brother'} · invited {ago(i.created_at)}</div></div>
                <button className="link-btn danger" onClick={() => run(toast, () => api(`/api/admin/invites/${encodeURIComponent(i.email)}`, { method: 'DELETE' }), 'Invite cancelled').then(invites.reload)}>Cancel</button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="list-title">Brothers ({(users.data || []).filter((u) => u.status === 'active').length})</div>
      <input className="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {(isAB(me) || editsProfiles(me)) && users.data && (
        <div className="chips" style={{ margin: '0 0 12px' }}>
          <button className={cls('chip', filter === 'all' && 'on')} onClick={() => setFilter('all')}>All</button>
          {Object.entries(FILTERS).map(([k, f]) => (
            <button key={k} className={cls('chip', filter === k && 'on')} onClick={() => setFilter(filter === k ? 'all' : k)}>{f.label} · {counts[k]}</button>
          ))}
          <select className="chip" value={cls_} onChange={(e) => setCls(e.target.value)} aria-label="Pledge class">
            <option value="">Any pledge class</option>
            {classes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}
      {filter === 'incomplete' && editsProfiles(me) && list.length > 0 && (
        <button className="btn" style={{ margin: '0 0 12px' }} onClick={() => setFix({ ids: list.map((u) => u.id), i: 0 })}>Fix them one by one ({list.length})</button>
      )}
      {!users.data ? <Spinner /> : (
        <div className="list">
          {list.map((u) => (
            <button key={u.id} className="row" onClick={() => setOpen(u.id)}>
              <Avatar user={u} size={36} />
              <div className="grow">
                <div style={u.status !== 'active' ? { color: 'var(--text3)' } : undefined}>{u.name || u.email}{u.status !== 'active' && ' (deactivated)'}
                  {flags.data && flags.data[u.id] && <span className={`flag-dot ${flags.data[u.id].level}`} title={flags.data[u.id].level === 'red' ? 'Red flag' : 'Yellow flag'} />}</div>
                <div className="sub">{u.role_ids.map((r) => roleName.get(r)).filter(Boolean).join(', ') || 'Brother'}{u.member !== 'active' && ` · ${MEMBER[u.member]}`}</div>
              </div>
              <Icon name="right" className="chev" />
            </button>
          ))}
        </div>
      )}
      <Graduate onChanged={users.reload} />
      {sel && <UserSheet user={sel} flag={flags.data && flags.data[sel.id]} roles={roles.data || []} onClose={() => setOpen(null)} onChanged={users.reload} />}
      {fix && users.data && (() => {
        const u = users.data.find((x) => x.id === fix.ids[fix.i]);
        const next = () => (fix.i + 1 < fix.ids.length ? setFix({ ...fix, i: fix.i + 1 }) : (setFix(null), toast('That was the last one')));
        return u ? <ProfileEdit key={u.id} user={u} step={{ i: fix.i, n: fix.ids.length }} onClose={() => setFix(null)} onSkip={next}
          onSaved={() => { users.reload(); next(); }} /> : null;
      })()}
    </>
  );
}

// A and B move a whole grad year to Alumni at once (the May class).
// People filters for A and B. Counts and lists only cover accounts that can log in.
const FILTERS = {
  nopush: { label: 'No notifications', test: (u) => u.member === 'active' && !u.push_devices },
  idle: { label: 'Not opened in 14 days', test: (u) => !u.last_seen_at || Date.now() - Date.parse(u.last_seen_at) > 14 * 86400000 },
  incomplete: { label: 'Incomplete profile', test: (u) => !u.phone || !u.grad_year || !u.pledge_class_id },
  active: { label: 'Active', test: (u) => u.member === 'active' },
  inactive: { label: 'Inactive', test: (u) => u.member === 'inactive' },
  alumni: { label: 'Alumni', test: (u) => u.member === 'alumni' },
};

function Graduate({ onChanged }) {
  const { me, toast } = useApp();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [ask, setAsk] = useState(null);
  if (!isAB(me)) return null;
  const preview = () => run(toast, async () => {
    const r = await api('/api/admin/members/graduate', { method: 'POST', body: { grad_year: year, preview: true } });
    if (!r.n) throw new Error(`Nobody with grad year ${year} is left to move`);
    setAsk(r.n);
  });
  return (
    <>
      <div className="list-title">Graduating class</div>
      <div className="list">
        <label className="row"><span className="label">Grad year</span><input value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" /></label>
        <button className="row" onClick={preview}><div className="grow" style={{ color: 'var(--accent)' }}>Move this class to Alumni</div></button>
      </div>
      <p className="list-foot">Alumni keep their account and can see members and profiles, but get no calendar or notifications. Undo from Edit history.</p>
      {ask && <ActionSheet title={`Move ${ask} ${ask === 1 ? 'brother' : 'brothers'} with grad year ${year} to Alumni?`} onClose={() => setAsk(null)}
        options={[{ label: `Move ${ask} to Alumni`, onClick: () => run(toast, () => api('/api/admin/members/graduate', { method: 'POST', body: { grad_year: year } }), 'Moved to Alumni').then(onChanged) }]} />}
    </>
  );
}

// A, B, C and D edit a brother's name, photo, pledge class, grad year and phone. No push to him; undo in Edit history.
// In fix-up mode (step) it shows "3 of 12" with Skip, and Save moves to the next brother.
function ProfileEdit({ user: u, step, onClose, onSaved, onSkip }) {
  const { toast } = useApp();
  const { data: classes } = useLoad(() => api('/api/pledge-classes'), []);
  const [f, setF] = useState({ name: u.name || '', grad_year: u.grad_year || '', pledge_class_id: u.pledge_class_id || '', phone: u.phone || '' });
  const [photo, setPhoto] = useState(undefined); // undefined = keep, null = remove, data URL = new
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const shown = photo === undefined ? u : photo === null ? { ...u, photo_url: null } : { ...u, photo_url: photo };
  const missing = [!f.phone && 'phone', !f.grad_year && 'grad year', !f.pledge_class_id && 'pledge class'].filter(Boolean);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, ...(photo !== undefined ? { photo } : {}) };
      const r = await api(`/api/admin/users/${u.id}/profile`, { method: 'PUT', body });
      toast(r.changed.length ? 'Profile saved' : 'Nothing changed');
      onSaved();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title={step ? `${step.i + 1} of ${step.n}` : 'Edit profile'} onClose={onClose} left={step ? 'Stop' : 'Cancel'}
      right={busy ? 'Saving…' : step ? 'Save & next' : 'Save'} onRight={save} rightDisabled={busy || f.name.trim().length < 2}>
      <div className="profile-head">
        <Avatar user={shown} size={72} />
        <div className="muted small">{u.email}</div>
        <div style={{ display: 'flex', gap: 16, marginTop: 6 }}>
          <label className="link-btn">{shown.photo_url ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && resizeImage(e.target.files[0]).then(setPhoto, () => toast("Couldn't read that photo", 'error'))} /></label>
          {shown.photo_url && <button className="link-btn danger" onClick={() => setPhoto(null)}>Remove photo</button>}
        </div>
      </div>
      <div className="list">
        <label className="row"><span className="label">Name</span><input value={f.name} onChange={set('name')} maxLength={80} /></label>
        <label className="row"><span className="label">Pledge class</span>
          <select value={f.pledge_class_id} onChange={set('pledge_class_id')}>
            <option value="">{u.pledge_class && !u.pledge_class_id ? `${u.pledge_class} (typed)` : 'Not set'}</option>
            {(classes || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="row"><span className="label">Grad year</span><input value={f.grad_year} onChange={set('grad_year')} inputMode="numeric" placeholder="—" maxLength={4} /></label>
        <label className="row"><span className="label">Phone</span><input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="—" maxLength={30} /></label>
      </div>
      <p className="list-foot">{missing.length ? `Still missing: ${missing.join(', ')}. ` : ''}He isn't notified. Email, password and member status aren't changed here. Undo is in Edit history.</p>
      {step && <button className="btn secondary" onClick={onSkip}>Skip him</button>}
    </Sheet>
  );
}

function UserSheet({ user: u, flag, roles, onClose, onChanged }) {
  const { me, toast, refreshMe } = useApp();
  const [ask, setAsk] = useState(false);
  const [edit, setEdit] = useState(false);
  const setRole = (role_id, on) => run(toast, () => api(`/api/admin/users/${u.id}/roles`, { method: 'POST', body: { role_id, on } })).then(() => { onChanged(); if (u.id === me.user.id) refreshMe(); });
  const setStatus = (status) => run(toast, () => api(`/api/admin/users/${u.id}/status`, { method: 'POST', body: { status } }), status === 'active' ? 'Reactivated' : 'Deactivated and signed out everywhere').then(onChanged);
  const setMember = (member) => run(toast, () => api(`/api/admin/users/${u.id}/member`, { method: 'POST', body: { member } }), `Now ${MEMBER[member]}`).then(() => { onChanged(); if (u.id === me.user.id) refreshMe(); });
  return (
    <Page title={u.name || u.email} back="People" onBack={onClose}>
      <div className="profile-head">
        <Avatar user={u} size={72} />
        <h2 style={{ fontSize: 20 }}>{u.name || '(no profile yet)'}</h2>
        <div className="muted small">{u.email}</div>
      </div>
      {flag && (
        <div className={`money-flag ${flag.level}`}>
          <b>{flag.level === 'red' ? 'Red flag' : 'Yellow flag'} · money</b>
          {flag.why.map((w, i) => <div key={i}>{w}</div>)}
        </div>
      )}
      <div className="list">
        <Row label="Phone"><span className="val">{u.phone || '—'}</span></Row>
        <Row label="Grad year · Pledge class"><span className="val">{u.grad_year || '—'} · {u.pledge_class || '—'}{u.pledge_class && !u.pledge_class_id ? ' (typed)' : ''}</span></Row>
        <Row label="Profile setup"><span className="val">{u.setup_round >= (me.setup.round || 0) ? 'Done' : 'Not yet'}</span></Row>
        <Row label="Last opened the app"><span className="val">{u.last_seen_at ? ago(u.last_seen_at) : 'Never'}</span></Row>
        <Row label="Push notifications"><span className="val">{u.push_devices ? `${u.push_devices} device${u.push_devices === 1 ? '' : 's'}` : 'Not set up'}</span></Row>
        <Row label="Joined"><span className="val">{ago(u.created_at)}</span></Row>
        {editsProfiles(me) && <button className="row" onClick={() => setEdit(true)}><Icon name="edit" className="ico" /><div className="grow" style={{ color: 'var(--accent)' }}>Edit profile</div><Icon name="right" className="chev" /></button>}
      </div>
      <div className="list-title">Member status</div>
      <div className="list">
        <div className="row stack">
          {isAB(me) ? <Segmented options={Object.entries(MEMBER)} value={u.member} onChange={setMember} /> : <div className="grow">{MEMBER[u.member]}</div>}
        </div>
      </div>
      <p className="list-foot">{isAB(me) ? 'Inactive and Alumni: no calendar, no notifications, not expected at events, no fines. They still see members and profiles.' : 'Only A and B change member status.'}</p>
      <div className="list-title">Roles</div>
      <div className="list">
        {roles.map((r) => (
          <div className="row" key={r.id}>
            <div className="grow">{r.name}{!r.enabled && <div className="sub">Edit rights off for this role</div>}</div>
            <Toggle checked={u.role_ids.includes(r.id)} onChange={(on) => setRole(r.id, on)} label={r.name} />
          </div>
        ))}
      </div>
      {u.id !== me.user.id && (
        <div className="list">
          {u.status === 'active'
            ? <button className="row" onClick={() => setAsk(true)}><div className="grow" style={{ color: '#ff3b30' }}>Deactivate account</div></button>
            : <button className="row" onClick={() => setStatus('active')}><div className="grow" style={{ color: 'var(--accent)' }}>Reactivate account</div></button>}
        </div>
      )}
      {edit && <ProfileEdit user={u} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); onChanged(); }} />}
      {ask && <ActionSheet title="He'll be signed out everywhere and can't log in. His history stays." onClose={() => setAsk(false)}
        options={[{ label: 'Deactivate', destructive: true, onClick: () => setStatus('deactivated') }]} />}
    </Page>
  );
}

// ---------- roles ----------

function Roles() {
  const { me, toast, refreshMe } = useApp();
  const { data, reload } = useRoles();
  return (
    <>
      <div className="note" style={{ marginTop: 8 }}>
        Roles belong to the position, not the person. On Jan 1, reassign them in People. Turning a role's edit rights off makes its holders regular brothers in the app until you turn it back on.
      </div>
      {!data ? <Spinner /> : (
        <div className="list">
          {data.map((r) => (
            <div className="row" key={r.id}>
              <div className="grow">
                <div>{r.name} <span className="muted small">· {r.holders} {r.holders === 1 ? 'holder' : 'holders'}{!r.is_exec && ' · not exec'}</span></div>
                <div className="sub" style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                  {r.is_admin ? 'All categories · Admin' : r.cats.length ? r.cats.map((c) => (
                    <span key={c} style={{ ...catStyle(c), display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 6 }}>
                      <i style={{ width: 9, height: 9, borderRadius: 5, background: 'var(--c)', display: 'inline-block' }} />{me.categories.find((x) => x.id === c).name}
                    </span>
                  )) : 'No calendar edit rights'}
                </div>
              </div>
              {(r.is_admin || r.cats.length > 0) && (
                <Toggle checked={r.enabled} label={`Edit rights for ${r.name}`}
                  onChange={(v) => run(toast, () => api(`/api/admin/roles/${r.id}`, { method: 'PUT', body: { enabled: v } })).then(() => { reload(); refreshMe(); })} />
              )}
            </div>
          ))}
        </div>
      )}
      <div className="list-title">Availability requests</div>
      <div className="list">
        <div className="row">
          <div className="grow">Exec editors can start them<div className="sub">Off: only A, B and C can ask for availability.</div></div>
          <Toggle checked={me.settings.exec_can_start_availability} label="Exec editors can start availability requests"
            onChange={(v) => run(toast, () => api('/api/admin/settings', { method: 'PUT', body: { exec_can_start_availability: v } }), 'Saved').then(refreshMe)} />
        </div>
      </div>
    </>
  );
}

// ---------- resets ----------

function Resets() {
  const { toast, refreshMe } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/resets'), []);
  const [ask, setAsk] = useState(null);
  const decide = (r, decision) => run(toast, () => api(`/api/admin/resets/${r.id}`, { method: 'POST', body: { decision } }),
    decision === 'approve' ? `${r.name || r.email} can log in with the new password` : 'Request denied').then(() => { reload(); refreshMe(); });
  if (!data) return <Spinner />;
  const pending = data.filter((r) => r.status === 'pending');
  const done = data.filter((r) => r.status !== 'pending');
  return (
    <>
      <div className="note" style={{ marginTop: 8 }}>Before approving, confirm it's really him: text him, Flare, or ask in person. Approving signs him out of every other device; his profile, votes and history are untouched.</div>
      {!pending.length && <div className="empty">No pending requests</div>}
      {pending.map((r) => (
        <div className="card" key={r.id}>
          <h3>{r.name || r.email} wants back in</h3>
          <div className="meta">{r.email}{r.phone ? ` · ${r.phone}` : ''} · requested {ago(r.created_at)}</div>
          <div className="btn-row">
            <button className="btn sm danger" onClick={() => setAsk({ r, decision: 'deny' })}>Deny</button>
            <button className="btn sm" onClick={() => setAsk({ r, decision: 'approve' })}>Approve</button>
          </div>
        </div>
      ))}
      {done.length > 0 && (
        <>
          <div className="list-title">Last 30 days</div>
          <div className="list">
            {done.map((r) => (
              <div className="row" key={r.id}>
                <div className="grow">{r.name || r.email}<div className="sub">{r.status}{r.decided_by_name ? ` by ${r.decided_by_name}` : ''} · {ago(r.decided_at || r.created_at)}</div></div>
              </div>
            ))}
          </div>
        </>
      )}
      {ask && (
        <ActionSheet
          title={ask.decision === 'approve' ? `Approve the new password for ${ask.r.name || ask.r.email}? Only do this if you've confirmed it's him.` : 'Deny this request? Nothing changes for his account.'}
          onClose={() => setAsk(null)}
          options={[{ label: ask.decision === 'approve' ? 'Approve' : 'Deny', destructive: ask.decision === 'deny', onClick: () => decide(ask.r, ask.decision) }]} />
      )}
    </>
  );
}

// ---------- notifications ----------

function Compose({ onSent }) {
  const { toast } = useApp();
  const roles = useRoles();
  const groups = useLoad(() => api('/api/admin/groups'), []);
  const committees = useLoad(() => api('/api/resources').then((r) => r.filter((i) => i.committee && i.members.some((m) => m.user_id))), []);
  const users = useLoad(() => api('/api/admin/users'), []);
  const today = todayKey();
  const events = useLoad(() => api(`/api/events?from=${today}&to=${addDays(today, 90)}`), []);
  const polls = useLoad(() => api('/api/polls'), []);
  const avail = useLoad(() => api('/api/availability'), []);
  const [f, setF] = useState({ title: '', body: '', link: '', audience: 'everyone', people: [], schedule: false, when: '' });
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  const audience = () => {
    const [type, value] = f.audience.split(':');
    if (type === 'people') return { type, value: f.people };
    return value ? { type, value: Number(value) } : { type };
  };
  const audienceText = () => {
    const [type, value] = f.audience.split(':');
    if (type === 'everyone') return 'everyone';
    if (type === 'exec') return 'exec';
    if (type === 'group') return ((groups.data || []).find((g) => g.id === Number(value)) || {}).name;
    if (type === 'role') return `the ${((roles.data || []).find((r) => r.id === Number(value)) || {}).name}`;
    if (type === 'committee') return ((committees.data || []).find((c) => c.id === Number(value)) || {}).title;
    return `${f.people.length} ${f.people.length === 1 ? 'person' : 'people'}`;
  };

  async function send() {
    try {
      const r = await api('/api/admin/notifications', {
        method: 'POST',
        body: { title: f.title, body: f.body, link: f.link || null, audience: audience(), scheduled_for: f.schedule ? f.when : null },
      });
      toast(r.scheduled ? `Scheduled for ${r.recipients} brothers` : `Sent to ${r.recipients} brothers (${r.pushed} phones)`);
      onSent();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  const valid = f.title.trim() && (f.audience !== 'people' || f.people.length) && (!f.schedule || f.when);
  const peopleList = (users.data || []).filter((u) => u.status === 'active' && (!q || (u.name || u.email).toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <div className="list" style={{ marginTop: 8 }}>
        <label className="row title-input"><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" maxLength={80} /></label>
        <label className="row stack"><textarea value={f.body} onChange={(e) => set({ body: e.target.value })} placeholder="Message" maxLength={500} /></label>
      </div>
      <PushPreview title={f.title} body={f.body} />
      <div className="list">
        <label className="row"><div className="grow">Link to</div>
          <select value={f.link} onChange={(e) => set({ link: e.target.value })} style={{ maxWidth: '60%' }}>
            <option value="">Nothing</option>
            {(events.data || []).length > 0 && <optgroup label="Events">{events.data.map((e) => <option key={`e${e.id}`} value={`/?event=${e.id}`}>{fmtDate(dateKey(e.start_at), { dow: false })} · {e.title}</option>)}</optgroup>}
            {(polls.data || []).length > 0 && <optgroup label="Polls">{polls.data.filter((p) => p.open).map((p) => <option key={`p${p.id}`} value={`/?poll=${p.id}`}>{p.question}</option>)}</optgroup>}
            {(avail.data || []).length > 0 && <optgroup label="Availability">{avail.data.filter((a) => !a.closed_at).map((a) => <option key={`a${a.id}`} value={`/?availability=${a.id}`}>{a.title}</option>)}</optgroup>}
          </select>
        </label>
        <label className="row"><div className="grow">Send to</div>
          <select value={f.audience} onChange={(e) => set({ audience: e.target.value })} style={{ maxWidth: '60%' }}>
            <option value="everyone">Everyone</option>
            <option value="exec">Exec</option>
            {(groups.data || []).map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name}</option>)}
            {(committees.data || []).length > 0 && <optgroup label="A committee">{committees.data.map((c) => <option key={c.id} value={`committee:${c.id}`}>{c.title}</option>)}</optgroup>}
            <optgroup label="A specific role">{(roles.data || []).map((r) => <option key={r.id} value={`role:${r.id}`}>{r.name}</option>)}</optgroup>
            <option value="people">Pick people…</option>
          </select>
        </label>
        <div className="row"><div className="grow">Schedule for later</div><Toggle checked={f.schedule} onChange={(v) => set({ schedule: v })} label="Schedule" /></div>
        {f.schedule && <label className="row"><div className="grow">Send at</div><input type="datetime-local" value={f.when} onChange={(e) => set({ when: e.target.value })} style={{ flex: 'none' }} /></label>}
      </div>
      {f.audience === 'people' && (
        <>
          <input className="search" placeholder="Search brothers" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="list">
            {peopleList.map((u) => (
              <label className="row check-row" key={u.id}>
                <Avatar user={u} size={30} /><div className="grow">{u.name || u.email}</div>
                <input type="checkbox" checked={f.people.includes(u.id)} onChange={(e) => set({ people: e.target.checked ? [...f.people, u.id] : f.people.filter((x) => x !== u.id) })} />
              </label>
            ))}
          </div>
        </>
      )}
      <button className="btn" disabled={!valid} onClick={() => setAsk(true)}><Icon name="send" size={18} />{f.schedule ? 'Schedule' : 'Send now'}</button>
      <p className="small muted center">Brothers get a push on their phone plus a copy in their bell inbox.</p>
      {ask && <ActionSheet title={`${f.schedule ? 'Schedule' : 'Send'} "${f.title}" to ${audienceText()}?`} onClose={() => setAsk(false)}
        options={[{ label: f.schedule ? 'Schedule' : 'Send', onClick: send }]} />}
    </>
  );
}

function NotifyLog() {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/notifications'), []);
  const [ask, setAsk] = useState(null);
  if (!data) return <Spinner />;
  return (
    <>
      {!data.length && <div className="empty">Nothing sent yet</div>}
      <div className="list" style={{ marginTop: 8 }}>
        {data.map((n) => (
          <div className="row" key={n.id}>
            <div className="grow">
              <div style={{ fontWeight: 600 }}>{n.title}</div>
              {n.body && <div className="sub">{n.body}</div>}
              <div className="sub">
                {n.kind === 'system' ? 'System' : n.sent_by_name} → {n.audience.label} ·{' '}
                {n.status === 'sent' && `${fmtStamp(n.sent_at)} · ${n.recipient_count} brothers, ${n.push_count} phones`}
                {n.status === 'scheduled' && `Scheduled for ${fmtStamp(n.scheduled_for)}`}
                {n.status === 'canceled' && 'Cancelled'}
              </div>
            </div>
            <button className="icon-btn" style={{ color: '#ff3b30' }} onClick={() => setAsk(n)} aria-label={`Delete ${n.title}`}><Icon name="trash" size={20} /></button>
          </div>
        ))}
      </div>
      {ask && (
        <ActionSheet
          title={ask.status === 'scheduled' ? `Delete "${ask.title}"? It won't be sent.` : `Delete "${ask.title}" from the log and everyone's inbox? Phones that already got the push keep it.`}
          onClose={() => setAsk(null)}
          options={[{ label: 'Delete', destructive: true, onClick: () => run(toast, () => api(`/api/admin/notifications/${ask.id}`, { method: 'DELETE' }), 'Deleted').then(reload) }]} />
      )}
    </>
  );
}

// ---------- groups ----------

function Groups() {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/groups'), []);
  const users = useLoad(() => api('/api/admin/users'), []);
  const [open, setOpen] = useState(null);
  const [name, setName] = useState('');
  const g = open && (data || []).find((x) => x.id === open);
  return (
    <>
      <div className="note" style={{ marginTop: 8 }}>Groups are notification audiences, like the Social Committee.</div>
      {!data ? <Spinner /> : (
        <div className="list">
          {data.map((x) => <Row key={x.id} label={x.name} sub={`${x.members.length} ${x.members.length === 1 ? 'member' : 'members'}`} onClick={() => setOpen(x.id)} chevron />)}
        </div>
      )}
      <form className="list" onSubmit={(e) => { e.preventDefault(); run(toast, () => api('/api/admin/groups', { method: 'POST', body: { name } }), 'Group created').then((ok) => { if (ok) { setName(''); reload(); } }); }}>
        <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="New group name" style={{ textAlign: 'left' }} maxLength={60} /><button className="link-btn" disabled={!name.trim()}>Add</button></div>
      </form>
      {g && <GroupSheet group={g} users={users.data || []} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}

function GroupSheet({ group: g, users, onClose, onChanged }) {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [name, setName] = useState(g.name);
  const [ask, setAsk] = useState(false);
  const list = users.filter((u) => u.status === 'active' && (!q || (u.name || u.email).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (g.members.includes(b.id) - g.members.includes(a.id)));
  const toggle = (u, on) => run(toast, () => api(`/api/admin/groups/${g.id}/members`, { method: 'POST', body: { user_id: u.id, on } })).then(onChanged);
  return (
    <Page title={g.name} back="Groups" onBack={onClose}>
      <div className="list">
        <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} style={{ textAlign: 'left' }} maxLength={60} />
          {name.trim() && name !== g.name && <button className="link-btn" onClick={() => run(toast, () => api(`/api/admin/groups/${g.id}`, { method: 'PUT', body: { name } }), 'Renamed').then(onChanged)}>Rename</button>}
        </div>
      </div>
      <div className="list-title">{g.members.length} members</div>
      <input className="search" placeholder="Search brothers" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list">
        {list.map((u) => (
          <label className="row check-row" key={u.id}>
            <Avatar user={u} size={30} /><div className="grow">{u.name || u.email}</div>
            <input type="checkbox" checked={g.members.includes(u.id)} onChange={(e) => toggle(u, e.target.checked)} />
          </label>
        ))}
      </div>
      <div className="list"><button className="row" onClick={() => setAsk(true)}><div className="grow" style={{ color: '#ff3b30' }}>Delete group</div></button></div>
      {ask && <ActionSheet title={`Delete ${g.name}?`} onClose={() => setAsk(false)} options={[{
        label: 'Delete Group', destructive: true,
        onClick: () => run(toast, () => api(`/api/admin/groups/${g.id}`, { method: 'DELETE' }), 'Group deleted').then(() => { onChanged(); onClose(); }),
      }]} />}
    </Page>
  );
}

// ---------- history + undo ----------

function History() {
  const { me, bump } = useApp();
  const users = useLoad(() => api('/api/admin/users'), []);
  const [filt, setFilt] = useState({ actor: '', category: '', from: '', to: '' });
  const [pages, setPages] = useState([]);
  const [undo, setUndo] = useState(null);
  const qs = (before) => new URLSearchParams(Object.entries({ ...filt, ...(before ? { before } : {}) }).filter(([, v]) => v)).toString();
  const first = useLoad(() => api(`/api/admin/audit?${qs()}`).then((r) => { setPages([]); return r; }), [filt.actor, filt.category, filt.from, filt.to]);
  const rows = [...(first.data || []), ...pages];
  const more = async () => {
    const r = await api(`/api/admin/audit?${qs(rows[rows.length - 1].id)}`);
    setPages([...pages, ...r]);
  };
  const set = (k) => (e) => setFilt({ ...filt, [k]: e.target.value });
  return (
    <>
      <div className="list" style={{ marginTop: 8 }}>
        <label className="row"><div className="grow">Person</div>
          <select value={filt.actor} onChange={set('actor')} style={{ maxWidth: '55%' }}>
            <option value="">Anyone</option>
            {(users.data || []).map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
          </select>
        </label>
        <label className="row"><div className="grow">Category</div>
          <select value={filt.category} onChange={set('category')} style={{ maxWidth: '55%' }}>
            <option value="">All</option>
            {me.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="row"><div className="grow">From</div><input type="date" value={filt.from} onChange={set('from')} style={{ flex: 'none' }} /></label>
        <label className="row"><div className="grow">To</div><input type="date" value={filt.to} onChange={set('to')} style={{ flex: 'none' }} /></label>
      </div>
      {!first.data ? <Spinner /> : (
        <div className="list hist">
          {rows.map((h) => (
            <button key={h.id} className="row" onClick={() => h.undoable && setUndo(h.id)} disabled={!h.undoable}>
              <div className="grow">
                <div>{h.summary}{h.reverted_by && <span className="undone">{h.action === 'undo' ? 'REDONE' : 'UNDONE'}</span>}</div>
                <div className="sub">{fmtStamp(h.created_at)} · {ago(h.created_at)}</div>
              </div>
              {h.undoable ? <span className="link-btn small">{h.action === 'undo' ? 'Redo' : 'Undo'}</span> : null}
            </button>
          ))}
          {!rows.length && <div className="empty">Nothing matches</div>}
        </div>
      )}
      {rows.length >= 50 && rows.length % 50 === 0 && <button className="btn secondary" onClick={more}>Load older</button>}
      {undo && <UndoSheet id={undo} onClose={() => setUndo(null)} onDone={() => { setUndo(null); first.reload(); bump(); }} />}
    </>
  );
}

const EFFECT = { restore: 'Will be restored', delete: 'Will be deleted', add: 'Will be added back', remove: 'Will be removed', change: 'Will change' };

export function UndoSheet({ id, onClose, onDone }) {
  const { toast } = useApp();
  const { data, error } = useLoad(() => api(`/api/admin/audit/${id}/preview`), [id]);
  const [busy, setBusy] = useState(false);
  async function go(strong) {
    setBusy(true);
    try {
      await api(`/api/admin/audit/${id}/revert`, { method: 'POST', body: { confirm: true, strong, force: data.conflict } });
      toast(`${data.verb} done. It's logged and can be reversed from History.`);
      onDone();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  }
  const strong = data && (data.strongReasons.length > 0 || data.conflict);
  return (
    <Sheet title={data ? `${data.verb} preview` : 'Preview'} onClose={onClose}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <>
          <div className="note"><b>{data.entry.summary}</b><br />{fmtStamp(data.entry.created_at)}</div>
          {data.conflict && (
            <div className="conflict">
              <b>Changed again since then.</b> {data.verb === 'Undo' ? 'Undoing' : 'Redoing'} now would overwrite these newer changes:
              {data.items.filter((i) => i.conflict).map((i, n) => (
                <div key={n} className="diff"><b>{i.label}</b>
                  {i.conflictDiffs.map((d, k) => <div key={k}>{d.field}: expected <s>{d.expected}</s>, now <b>{d.now}</b></div>)}
                  {!i.conflictDiffs.length && <div>Was deleted, restored or re-created since.</div>}
                </div>
              ))}
            </div>
          )}
          <div className="list-title">What will change</div>
          <div className="list">
            {data.items.map((i, n) => (
              <div className="row" key={n}>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{i.label}</div>
                  <div className="sub">{EFFECT[i.effect]}</div>
                  {i.diffs.map((d, k) => <div className="diff" key={k}>{d.field}: {d.from != null && <><s>{d.from}</s> → </>}<b>{d.to}</b></div>)}
                </div>
              </div>
            ))}
            {!data.items.length && <div className="row"><div className="grow muted">Nothing to change. It already matches.</div></div>}
          </div>
          {strong && (
            <div className="note">
              <b>Extra confirmation needed:</b>
              <ul className="steps">
                {data.strongReasons.map((r) => <li key={r}>{r}</li>)}
                {data.conflict && <li>It overwrites newer changes</li>}
              </ul>
            </div>
          )}
          {busy ? <Spinner /> : strong ? <HoldButton label={`Hold to ${data.verb.toLowerCase()}`} onConfirm={() => go(true)} />
            : <button className="btn" onClick={() => go(false)} disabled={!data.items.length}>Confirm {data.verb.toLowerCase()}</button>}
        </>
      )}
    </Sheet>
  );
}

// ---------- school calendar ----------

const KINDS = [['no_class', 'No class'], ['reading', 'Reading day'], ['finals', 'Finals']];

function School() {
  const { toast, bump } = useApp();
  const today = todayKey();
  const { data, reload } = useLoad(() => api(`/api/school-days?from=${addDays(today, -30)}&to=${addDays(today, 365)}`), []);
  const [f, setF] = useState({ start_date: today, end_date: today, kind: 'no_class', label: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (kind) => run(toast, () => api('/api/admin/school-days', { method: 'PUT', body: { ...f, kind } }), kind === 'clear' ? 'Cleared' : 'Saved').then(() => { reload(); bump(); });
  return (
    <>
      <div className="note" style={{ marginTop: 8 }}>These show as a light background tint on the calendar, not as events.</div>
      <div className="list">
        <label className="row"><div className="grow">From</div><input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: e.target.value > f.end_date ? e.target.value : f.end_date })} style={{ flex: 'none' }} /></label>
        <label className="row"><div className="grow">To</div><input type="date" value={f.end_date} min={f.start_date} onChange={set('end_date')} style={{ flex: 'none' }} /></label>
        <label className="row"><div className="grow">Type</div>
          <select value={f.kind} onChange={set('kind')} style={{ flex: 'none' }}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="row"><div className="grow">Label</div><input value={f.label} onChange={set('label')} placeholder="e.g. Thanksgiving break" maxLength={60} /></label>
      </div>
      <div className="btn-row" style={{ marginBottom: 22 }}>
        <button className="btn secondary" onClick={() => save('clear')}>Clear range</button>
        <button className="btn" onClick={() => save(f.kind)}>Mark days</button>
      </div>
      <div className="list-title">Marked days</div>
      {!data ? <Spinner /> : !data.length ? <div className="empty">None yet</div> : (
        <div className="list">
          {data.map((d) => (
            <div className="row" key={d.date}>
              <span className={`school-tag school-${d.kind}`}>{KINDS.find((k) => k[0] === d.kind)[1]}</span>
              <div className="grow">{fmtDate(d.date, { year: true })}{d.label && <div className="sub">{d.label}</div>}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------- join links ----------

function JoinLinks() {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/join-links'), []);
  const [ask, setAsk] = useState(null);
  const act = async (type, action) => {
    try {
      await api('/api/admin/join-links', { method: 'POST', body: { type, action } });
      reload();
      toast(action === 'off' ? 'Link turned off' : 'New link ready');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const share = async (url, type) => {
    const text = type === 'exec'
      ? 'Exec: join the Delta Chi app. Open this on your iPhone in Safari, create your account and pick your position:'
      : 'Join the Delta Chi app. Open this on your iPhone in Safari and create your account:';
    try {
      if (navigator.share) await navigator.share({ title: 'Delta Chi', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Copied'); }
    } catch {}
  };
  const copy = async (url) => {
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast('Copy failed. Press and hold the link to copy it.', 'error'); }
  };
  const card = (type, title, desc) => {
    const url = data && data[type];
    return (
      <div className="card">
        <h3>{title}</h3>
        <div className="meta">{desc}</div>
        {!data ? <Spinner /> : url ? (
          <>
            <div className="selectable small" style={{ wordBreak: 'break-all', background: 'var(--fill)', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }}>{url}</div>
            <div className="btn-row">
              <button className="btn sm" onClick={() => share(url, type)}><Icon name="share" size={16} />Share</button>
              <button className="btn sm secondary" onClick={() => copy(url)}>Copy</button>
            </div>
            <div className="card-actions">
              <button className="link-btn" onClick={() => setAsk({ type, action: 'new' })}>New link</button>
              <button className="link-btn danger" onClick={() => setAsk({ type, action: 'off' })}>Turn off</button>
            </div>
          </>
        ) : <button className="btn sm" onClick={() => act(type, 'new')}>Create link</button>}
      </div>
    );
  };
  return (
    <>
      <div className="list-title">Invite links</div>
      {card('brother', 'Brother link', 'Anyone with this link can create a brother account. Send it in the chapter group chat.')}
      {card('exec', 'Exec link', 'Exec sign up and pick their position. You approve the position before they get exec access.')}
      {ask && <ActionSheet title={ask.action === 'off' ? 'Turn off this link? Nobody new can join with it.' : 'Make a new link? The old one stops working.'}
        onClose={() => setAsk(null)} options={[{ label: ask.action === 'off' ? 'Turn Off' : 'Make New Link', destructive: true, onClick: () => act(ask.type, ask.action) }]} />}
    </>
  );
}

function SignupApproval() {
  const { me, toast, refreshMe } = useApp();
  const on = me.settings.signup_needs_approval;
  return (
    <>
      <div className="list-title">New sign-ups</div>
      <div className="list">
        <div className="row">
          <div className="grow">Approve new sign-ups<div className="sub">{on ? 'On: people who create an account wait for A, B or C.' : 'Off: anyone with the app link can create an account.'}</div></div>
          <Toggle checked={on} label="Approve new sign-ups"
            onChange={(v) => run(toast, () => api('/api/admin/settings', { method: 'PUT', body: { signup_needs_approval: v } }), 'Saved').then(refreshMe)} />
        </div>
      </div>
    </>
  );
}

// Concern forms (Requests › Concerns) stay hidden until this is on.
function ConcernSwitch() {
  const { me, toast, refreshMe } = useApp();
  const on = !!me.settings.concerns_on;
  return (
    <>
      <div className="list-title">Concern forms</div>
      <div className="list">
        <div className="row">
          <div className="grow">Show concern forms<div className="sub">{on ? 'On: brothers see the Concerns app, and the G reads the forms.' : 'Off: the Concerns app is hidden from everyone, the G included.'}</div></div>
          <Toggle checked={on} label="Show concern forms"
            onChange={(v) => run(toast, () => api('/api/admin/settings', { method: 'PUT', body: { concerns_on: v } }), v ? 'Concern forms are on' : 'Concern forms are hidden').then(refreshMe)} />
        </div>
      </div>
    </>
  );
}

function JoinRequests({ onChanged }) {
  const { toast, refreshMe } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/join-requests'), []);
  const [ask, setAsk] = useState(null);
  if (!data || !data.length) return null;
  const decide = (q, decision, member) => run(toast, () => api(`/api/admin/join-requests/${q.id}`, { method: 'POST', body: { decision, member } }),
    decision === 'approve' ? `${q.name} can log in now (${MEMBER[member]})` : 'Request denied').then(() => { reload(); onChanged(); refreshMe(); });
  return (
    <>
      <div className="list-title">Asking to join ({data.length})</div>
      {data.map((q) => (
        <div className="card" key={q.id}>
          <h3>{q.name} wants to join</h3>
          <div className="meta">{q.email} · {ago(q.created_at)}</div>
          <div className="btn-row">
            <button className="btn sm danger" onClick={() => setAsk({ q, decision: 'deny' })}>Deny</button>
            <button className="btn sm" onClick={() => setAsk({ q, decision: 'approve' })}>Approve</button>
          </div>
        </div>
      ))}
      {ask && <ActionSheet title={ask.decision === 'approve' ? `Let ${ask.q.name} in? Only approve if this is really him. Pick his member status.` : `Deny ${ask.q.name}? He can't log in.`}
        onClose={() => setAsk(null)} options={ask.decision === 'approve'
          ? Object.entries(MEMBER).map(([m, label]) => ({ label: `Approve as ${label}`, onClick: () => decide(ask.q, 'approve', m) }))
          : [{ label: 'Deny', destructive: true, onClick: () => decide(ask.q, 'deny') }]} />}
    </>
  );
}

function RoleRequests({ onChanged }) {
  const { toast, refreshMe } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/role-requests'), []);
  const [ask, setAsk] = useState(null);
  if (!data || !data.length) return null;
  const decide = (q, decision) => run(toast, () => api(`/api/admin/role-requests/${q.id}`, { method: 'POST', body: { decision } }),
    decision === 'approve' ? `${q.name} is now ${q.role_name}` : 'Request denied').then(() => { reload(); onChanged(); refreshMe(); });
  return (
    <>
      <div className="list-title">Waiting for your approval ({data.length})</div>
      {data.map((q) => (
        <div className="card" key={q.id}>
          <h3>{q.name} wants to be {q.role_name}</h3>
          <div className="meta">{q.email}{q.phone ? ` · ${q.phone}` : ''} · {ago(q.created_at)}</div>
          <div className="btn-row">
            <button className="btn sm danger" onClick={() => setAsk({ q, decision: 'deny' })}>Deny</button>
            <button className="btn sm" onClick={() => setAsk({ q, decision: 'approve' })}>Approve</button>
          </div>
        </div>
      ))}
      {ask && <ActionSheet title={ask.decision === 'approve' ? `Make ${ask.q.name} ${ask.q.role_name}? Only approve if this is really him.` : 'Deny? He stays a regular brother.'}
        onClose={() => setAsk(null)} options={[{ label: ask.decision === 'approve' ? 'Approve' : 'Deny', destructive: ask.decision === 'deny', onClick: () => decide(ask.q, ask.decision) }]} />}
    </>
  );
}

// A brother asked to move back to his old account. Show both side by side so it's easy to check it's really him.
function LinkRequests({ onChanged }) {
  const { toast, refreshMe } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/link-requests'), []);
  const [ask, setAsk] = useState(null);
  if (!data || !data.length) return null;
  const decide = (q, decision) => run(toast, () => api(`/api/admin/link-requests/${q.id}`, { method: 'POST', body: { decision } }),
    decision === 'approve' ? 'Linked. He keeps his old history.' : 'Request denied').then(() => { reload(); onChanged(); refreshMe(); });
  const Side = ({ p, label }) => (
    <div className="link-side">
      <div className="small muted">{label}</div>
      <Avatar user={p} size={56} />
      <b>{p.name || '(no name)'}</b>
      <div className="sub">{p.email}</div>
      <div className="sub">{[p.pledge_class, p.grad_year].filter(Boolean).join(' · ') || '—'}</div>
      <div className="sub">Made {ago(p.created_at)}{p.last_seen_at ? ` · opened ${ago(p.last_seen_at)}` : ''}</div>
    </div>
  );
  return (
    <>
      <div className="list-title">Linking an old account ({data.length})</div>
      {data.map((q) => (
        <div className="card" key={q.id}>
          <div className="link-pair"><Side p={q.from} label="New account" /><Side p={q.into} label="Old account (kept)" /></div>
          <div className="btn-row">
            <button className="btn sm danger" onClick={() => setAsk({ q, decision: 'deny' })}>Deny</button>
            <button className="btn sm" onClick={() => setAsk({ q, decision: 'approve' })}>Approve</button>
          </div>
        </div>
      ))}
      {ask && <ActionSheet title={ask.decision === 'approve'
        ? `Link them? ${ask.q.from.name || 'He'} moves onto the old account with its history and logs in with ${ask.q.from.email}. The new account closes. Only approve if it's really him.`
        : 'Deny? Both accounts stay as they are.'}
        onClose={() => setAsk(null)} options={[{ label: ask.decision === 'approve' ? 'Link accounts' : 'Deny', destructive: ask.decision === 'deny', onClick: () => decide(ask.q, ask.decision) }]} />}
    </>
  );
}

// ---------- pledge classes ----------

function PledgeClasses() {
  const { toast } = useApp();
  const classes = useLoad(() => api('/api/admin/pledge-classes/match').then((typed) => api('/api/pledge-classes').then((list) => ({ list, typed }))), []);
  const [name, setName] = useState('');
  const [older, setOlder] = useState(false);
  const [pick, setPick] = useState({});
  const [del, setDel] = useState(null);
  const d = classes.data;

  async function add(e) {
    e.preventDefault();
    if (await run(toast, () => api('/api/admin/pledge-classes', { method: 'POST', body: { name, older } }), `Added ${name}`)) { setName(''); classes.reload(); }
  }
  const apply = (t, id) => run(toast, () => api('/api/admin/pledge-classes/match', { method: 'POST', body: { typed: t.typed, class_id: id } }),
    `Matched ${t.n} ${t.n === 1 ? 'brother' : 'brothers'}`).then(classes.reload);

  if (!d) return <Spinner />;
  return (
    <>
      <p className="small muted" style={{ margin: '0 16px 14px' }}>The one official list. Profiles and setup pick from it. Newest class first.</p>
      <div className="list">
        {d.list.map((c) => (
          <div className="row" key={c.id}>
            <div className="grow">{c.name}<div className="sub">{c.members} {c.members === 1 ? 'brother' : 'brothers'}</div></div>
            {!c.members && <button className="link-btn danger" onClick={() => setDel(c)}>Remove</button>}
          </div>
        ))}
      </div>
      <form className="card" onSubmit={add}>
        <input className="text-input" placeholder="Add a class, e.g. Alpha Xi" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} />
        <div className="row" style={{ padding: '10px 0 0' }}><div className="grow small">It's older than every class above (for alumni)</div><Toggle checked={older} onChange={setOlder} label="Older class" /></div>
        <button className="btn" style={{ marginTop: 12 }}>Add class</button>
      </form>

      <div className="list-title">Typed before the list ({d.typed.length})</div>
      {!d.typed.length ? <p className="list-foot">Every brother's pledge class is matched.</p> : (
        <>
          <p className="small muted" style={{ margin: '0 16px 10px' }}>What brothers typed by hand. Pick the real class and tap Match. Everyone also picks from the list in setup, so anything left here gets fixed then.</p>
          <div className="list">
            {d.typed.map((t) => {
              const val = pick[t.typed] ?? (t.guess ? String(t.guess.id) : '');
              return (
                <div className="row stack" key={t.typed}>
                  <div><b>"{t.typed}"</b> · {t.n} {t.n === 1 ? 'brother' : 'brothers'}{t.guess && !t.guess.sure && val === String(t.guess.id) ? ' · check this guess' : ''}</div>
                  <div className="sub">{t.names}</div>
                  <div className="btn-row" style={{ marginTop: 8 }}>
                    <select className="text-input" value={val} onChange={(e) => setPick({ ...pick, [t.typed]: e.target.value })}>
                      <option value="">Pick the class…</option>
                      {d.list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button className="btn sm" disabled={!val} onClick={() => apply(t, Number(val))}>Match</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {del && <ActionSheet title={`Remove ${del.name} from the list?`} onClose={() => setDel(null)}
        options={[{ label: 'Remove', destructive: true, onClick: () => run(toast, () => api(`/api/admin/pledge-classes/${del.id}`, { method: 'DELETE' }), 'Removed').then(classes.reload) }]} />}
    </>
  );
}

// ---------- committee cleanup ----------

// Committee members typed as plain names (from before committees were tied to accounts). Link each to his account.
function CommitteeCleanup() {
  const { toast } = useApp();
  const rows = useLoad(() => api('/api/admin/committees/unlinked'), []);
  const users = useLoad(() => api('/api/users'), []);
  const [pick, setPick] = useState({});
  if (!rows.data || !users.data) return <Spinner />;
  if (!rows.data.length) return <div className="empty">Every committee member is linked to an account.</div>;
  const link = (r, userId) => run(toast, () => api('/api/admin/committees/link', { method: 'POST', body: { member_id: r.id, user_id: userId } }), 'Linked').then(rows.reload);
  return (
    <>
      <p className="small muted" style={{ margin: '0 16px 10px' }}>These committee members are typed names, not accounts. Pick the right brother and tap Link. Undo from Edit history.</p>
      <div className="list">
        {rows.data.map((r) => {
          const val = pick[r.id] ?? (r.guess ? String(r.guess.id) : '');
          return (
            <div className="row stack" key={r.id}>
              <div><b>{r.name}</b>{r.label ? ` · ${r.label}` : ''}</div>
              <div className="sub">{r.committee}{r.guess ? ` · looks like ${r.guess.name}` : ' · no match found'}</div>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <select className="text-input" value={val} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}>
                  <option value="">Pick the brother…</option>
                  {users.data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                <button className="btn sm" disabled={!val} onClick={() => link(r, Number(val))}>Link</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------- the old calendar address ----------

function OldAddress() {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/admin/legacy'), []);
  const [ask, setAsk] = useState(false);
  if (!data) return <Spinner />;
  const set = (on) => run(toast, () => api('/api/admin/settings', { method: 'PUT', body: { legacy_redirect: on } }), on ? 'The old address now sends everyone here' : 'Turned off').then(reload);
  return (
    <>
      <p className="small muted" style={{ margin: '0 16px 14px' }}>
        Early installs still open the old address (dc-calendar…workers.dev). Those phones see a red “Move to the new app” banner.
        After a week or two, turn on the switch below: the old address then opens this app instead.
      </p>
      <div className="list-title">Opened the old address in the last 14 days ({data.people.length})</div>
      <div className="list">
        {!data.people.length && <div className="row"><div className="grow sub">Nobody. Everyone has moved.</div></div>}
        {data.people.map((p) => (
          <div className="row" key={p.id}><div className="grow">{p.name || p.email}<div className="sub">Last there {ago(p.legacy_seen_at)}</div></div></div>
        ))}
      </div>
      <div className="list">
        <div className="row">
          <div className="grow">Send everyone to the new app<div className="sub">{data.redirect ? 'On: the old address opens this app.' : 'Off: the old address still works, with the banner.'}</div></div>
          <Toggle checked={data.redirect} label="Send everyone to the new app" onChange={(v) => (v ? setAsk(true) : set(false))} />
        </div>
      </div>
      <p className="list-foot">Accounts and history live in the shared database, so nobody loses anything. On the new address each brother logs in once and allows notifications again.</p>
      {ask && <ActionSheet title="Send the old address to the new app? Brothers still on it will have to log in again there." onClose={() => setAsk(false)}
        options={[{ label: 'Send everyone over', onClick: () => set(true) }]} />}
    </>
  );
}

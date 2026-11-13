import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Page, Sheet, ActionSheet, Avatar, HoldButton, Row, Spinner, Toggle, useLoad } from '../../ui.jsx';
import { ROLES, roleName, interviewRooms, roomTitle } from '../../../../shared/rush.js';
import { MapEditor } from './Map.jsx';

// Top admins only. "Prepare for Rush" is the checklist that has to be finished before rush can start:
// the house map, everyone's role, each room's interviewers and runner, and the rules.
export default function Setup({ s, reload, act, onBack }) {
  const { toast, refreshMe } = useApp();
  const [page, setPage] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const deleted = useLoad(() => api('/api/rush/deleted'), []);

  const rooms = interviewRooms(s.layout);
  const has = (role, room) => s.roles.filter((r) => r.role === role && (!room || r.room === room));
  const checks = [
    ...rooms.map((r) => {
      const iv = has('interviewer', r.id), lead = iv.some((x) => x.lead), runner = has('runner', r.id).length;
      const need = r.use === 'tiebreak' ? 1 : 2;
      const missing = [iv.length < need && `${need - iv.length} more interviewer${need - iv.length > 1 ? 's' : ''}`, !lead && 'a lead', !runner && 'a runner'].filter(Boolean);
      return { label: roomTitle(r), ok: !missing.length, sub: missing.length ? `Needs ${missing.join(', ')}` : `${iv.map((x) => x.name + (x.lead ? ' (lead)' : '')).join(', ')} · runner ${has('runner', r.id)[0].name}` };
    }),
    { label: 'Interview rooms on the map', ok: rooms.some((r) => r.use === 'screening'), sub: `${rooms.filter((r) => r.use === 'screening').length} screening, ${rooms.filter((r) => r.use === 'tiebreak').length} tiebreak` },
    { label: 'Holding room on the map', ok: s.layout.some((r) => r.use === 'holding'), sub: (s.layout.find((r) => r.use === 'holding') || {}).label ? `Room ${s.layout.find((r) => r.use === 'holding').label}` : 'Mark one room as the holding room' },
    { label: 'Bid giver', ok: has('bidder').length > 0, sub: has('bidder').map((x) => x.name).join(', ') || 'Nobody yet' },
    { label: 'Walk-out committee', ok: has('walkout').length > 0, sub: `${has('walkout').length} brothers` },
    { label: 'Admins', ok: true, sub: `${has('top').length} top, ${has('admin').length} admin` },
  ];
  const missing = checks.filter((c) => !c.ok).length;
  const prepare = (prepared) => act('/api/rush/prepared', { prepared }).then(() => toast(prepared ? 'Rush is prepared. You can start it now.' : 'Back to preparing'));
  const saveMap = (layout) => {
    setSaving(true);
    return api('/api/rush/layout', { method: 'PUT', body: { layout } }).then(() => { toast('Map saved'); reload(); return true; })
      .catch((e) => { toast(e.message, 'error'); return false; }).finally(() => setSaving(false));
  };
  const link = `${location.origin}/desk`;

  return (
    <Page title={s.prepared ? 'Rush setup' : 'Prepare for Rush'} back="Board" onBack={onBack}>
      {!s.launched && !s.practice && (
        <>
          <div className="rnote">Rush is private. Only top admins can see it. Set everything up, then launch it to the chapter.</div>
          <HoldButton label="Launch Rush to the chapter" onConfirm={() => act('/api/rush/launch', { launched: true }).then(() => toast('Rush is on every brother’s Home screen now'))} />
          <div style={{ height: 18 }} />
        </>
      )}
      {!s.practice && (
        <>
          <div className="rnote" style={{ display: 'block' }}>
            <b>Practice alone.</b> Adds 12 pretend PNMs and lets you act as any role: runner, interviewer, bid giver, brother. Rush is hidden from the chapter and nobody is notified until you end it.
            <button className="btn sm" style={{ display: 'block', marginTop: 10 }} onClick={() => act('/api/rush/practice', { on: true }).then(() => { refreshMe(); onBack(); })}>Start practice</button>
          </div>
        </>
      )}
      <div className="list-title">1 · Set it up</div>
      <div className="list">
        <Row label="House map" sub="Move rooms and pick the interview, tiebreak and holding rooms" icon="map" chevron onClick={() => setPage('map')} />
        <Row label="Roles" sub="Top admins, admins, interviewers, runners, walk-out committee, bid giver" icon="users" chevron onClick={() => setPage('roles')} />
        <Row label="Rules" sub={`Ready for a room at ${s.config.min_ratings} ratings and ★ ${s.config.min_avg} · reminder after ${s.config.nudge_min} min`} icon="settings" chevron onClick={() => setPage('rules')} />
      </div>

      <div className="list-title">2 · Check it</div>
      <div className="list">
        {checks.map((c) => (
          <div key={c.label} className="row"><span className={cls('rcheckmark', c.ok && 'ok')}>{c.ok ? '✓' : '!'}</span><div className="grow">{c.label}<div className="sub">{c.sub}</div></div></div>
        ))}
        <Row label="Send a test notification" sub="Goes to everyone with a rush role" icon="bell" onClick={() => api('/api/rush/test-push', { method: 'POST', body: {} }).then((r) => toast(`Sent to ${r.recipients} brothers (${r.pushed} phones)`)).catch((e) => toast(e.message, 'error'))} />
      </div>

      <div className="list-title">3 · Run it</div>
      {!s.prepared ? (
        <button className="btn" onClick={() => (missing ? setConfirm(true) : prepare(true))}>Finish preparing{missing ? ` (${missing} missing)` : ''}</button>
      ) : s.open ? (
        <HoldButton label="End rush for tonight" className="btn danger" onConfirm={() => act('/api/rush/open', { open: false }).then(() => toast('Rush ended. The house list is empty; nobody was deleted.'))} />
      ) : (
        <>
          <HoldButton label="Start rush" onConfirm={() => act('/api/rush/open', { open: true }).then(() => toast('Rush is on'))} />
          <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => prepare(false)}>Go back to preparing</button>
        </>
      )}
      <div className="list-foot" style={{ margin: '10px 4px 22px' }}>
        {s.open ? 'Sign-ups at the door are marked as in the house. Ending the night only empties that list.' : 'Hold the button to start. Every sign-up after that is marked as in the house tonight.'}
      </div>

      <div className="list-title">Sign-up form for the door</div>
      <div className="list">
        <Row label={link} sub="Make the QR code from this exact address. Once printed it can never change." icon="link"
          onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied')).catch(() => toast(link))} />
      </div>

      <div className="list-title">Deleted PNMs</div>
      <div className="list">
        {!deleted.data ? <Spinner /> : !deleted.data.length ? <div className="row"><div className="grow sub">None.</div></div> : deleted.data.map((p) => (
          <div key={p.id} className="row"><div className="grow">{p.first_name} {p.last_name}</div>
            <button className="pill-btn" onClick={() => act(`/api/rush/pnms/${p.id}/restore`).then(deleted.reload)}>Restore</button></div>
        ))}
      </div>
      {deleted.data && deleted.data.length > 0 && (
        <HoldButton label={`Erase all ${deleted.data.length} forever`} className="btn danger" onConfirm={() => act('/api/rush/erase').then(deleted.reload)} />
      )}

      {s.launched && <button className="btn secondary" style={{ marginTop: 22 }} onClick={() => act('/api/rush/launch', { launched: false }).then(() => toast('Rush is hidden from the chapter again'))}>Hide Rush from the chapter</button>}
      {confirm && <ActionSheet title={`${missing} thing${missing > 1 ? 's are' : ' is'} still missing. Rush will work, but those jobs won't have anyone.`} onClose={() => setConfirm(false)}
        options={[{ label: 'Finish anyway', onClick: () => prepare(true) }]} />}
      {page === 'map' && <Page title="House map" back="Setup" onBack={() => setPage(null)}><MapEditor initial={s.layout} onSave={saveMap} saving={saving} /></Page>}
      {page === 'roles' && <Roles s={s} reload={reload} onBack={() => setPage(null)} />}
      {page === 'rules' && <Rules s={s} act={act} onBack={() => setPage(null)} />}
    </Page>
  );
}

// The first thing a top admin sees: fix the house map, save it, and the board opens.
export function FirstMap({ s, reload }) {
  const { toast } = useApp();
  const [saving, setSaving] = useState(false);
  const save = (layout) => {
    setSaving(true);
    return api('/api/rush/layout', { method: 'PUT', body: { layout } }).then(() => { toast('Map saved. Next: roles and rules in Prepare for Rush.'); reload(); return true; })
      .catch((e) => { toast(e.message, 'error'); return false; }).finally(() => setSaving(false));
  };
  return (
    <div className="rboard">
      <div className="rboard-head"><h1>First, set up the house</h1><span className="rpill warn">Private: only top admins see Rush</span></div>
      <div className="rboard-body" style={{ display: 'block', overflowY: 'auto' }}>
        <div className="rnote">Move and resize rooms until this matches the house, and mark the interview, tiebreak and holding rooms. You can change it again later in Setup.
          <button className="pill-btn" disabled={saving} onClick={() => save(s.layout)}>It’s right, continue</button></div>
        <MapEditor initial={s.layout} onSave={save} saving={saving} />
      </div>
    </div>
  );
}

function Roles({ s, reload, onBack }) {
  const { toast } = useApp();
  const { data, reload: again } = useLoad(() => api('/api/rush/roles'), []);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const rooms = interviewRooms(s.layout);
  const text = q.trim().toLowerCase();
  const list = (data || []).filter((b) => !text || b.name.toLowerCase().includes(text) || roleName(b.role).toLowerCase().includes(text));
  // Brothers with a job float to the top so the roster of roles reads at a glance.
  const sorted = [...list].sort((a, b) => (a.role === 'brother') - (b.role === 'brother') || a.name.localeCompare(b.name));
  const save = () => api('/api/rush/roles', { method: 'PUT', body: { user_id: edit.id, role: edit.role, room: edit.room, lead: edit.lead } })
    .then(() => { toast(`${edit.name} is now ${roleName(edit.role)}`); setEdit(null); again(); reload(); }).catch((e) => toast(e.message, 'error'));
  const needsRoom = edit && (edit.role === 'interviewer' || edit.role === 'runner');
  return (
    <Page title="Roles" back="Setup" onBack={onBack}>
      <input className="rsearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a brother or a role" />
      {!data ? <Spinner /> : (
        <div className="list">
          {sorted.map((b) => {
            const room = b.room && rooms.find((r) => r.id === b.room);
            return (
              <button key={b.id} className="row" onClick={() => setEdit({ ...b })}>
                <Avatar user={b} size={36} />
                <div className="grow">{b.name}{b.role !== 'brother' && <div className="sub">{roleName(b.role)}{room ? ` · ${roomTitle(room)}` : ''}{b.lead ? ' · lead' : ''}</div>}</div>
              </button>
            );
          })}
        </div>
      )}
      {edit && (
        <Sheet title={edit.name} onClose={() => setEdit(null)} right="Save" onRight={save} rightDisabled={needsRoom && !edit.room}>
          <div className="list">
            {ROLES.map(([k, label]) => (
              <button key={k} className="row" onClick={() => setEdit({ ...edit, role: k })}><div className="grow">{label}</div>{edit.role === k && <span className="val">✓</span>}</button>
            ))}
          </div>
          {needsRoom && (
            <>
              <div className="list-title">Which room</div>
              <div className="list">
                {rooms.map((r) => (
                  <button key={r.id} className="row" onClick={() => setEdit({ ...edit, room: r.id })}><div className="grow">{roomTitle(r)}</div>{edit.room === r.id && <span className="val">✓</span>}</button>
                ))}
                {edit.role === 'interviewer' && <div className="row"><div className="grow">Lead of the room<div className="sub">Runs the room in the app. In the tiebreak room, the lead decides.</div></div><Toggle checked={edit.lead} onChange={(lead) => setEdit({ ...edit, lead })} label="Lead" /></div>}
              </div>
            </>
          )}
        </Sheet>
      )}
    </Page>
  );
}

function Rules({ s, act, onBack }) {
  const { toast } = useApp();
  const [f, setF] = useState({ ...s.config, grad_years: s.config.grad_years.join(', ') });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = () => act('/api/rush/config', { ...f, grad_years: f.grad_years.split(',').map((x) => x.trim()).filter(Boolean) }, 'PUT').then((r) => r && (toast('Rules saved'), onBack()));
  return (
    <Page title="Rules" back="Setup" onBack={onBack}>
      <div className="list-title">Ready for a room</div>
      <div className="list">
        <label className="row"><span className="label">At least this many ratings</span><input value={f.min_ratings} onChange={set('min_ratings')} inputMode="numeric" /></label>
        <label className="row"><span className="label">And an average of at least</span><input value={f.min_avg} onChange={set('min_avg')} inputMode="decimal" /></label>
      </div>
      <div className="list-foot">It only puts a green Ready tag on him. You still drag him to a room yourself.</div>
      <div className="list-title">Reminders</div>
      <div className="list">
        <label className="row"><span className="label">Remind a brother after (minutes)</span><input value={f.nudge_min} onChange={set('nudge_min')} inputMode="numeric" /></label>
      </div>
      <div className="list-foot">Brothers who opened Rush tonight and haven't rated anyone in that long get a notification. Admins, interviewers, runners and the bid giver don't.</div>
      <div className="list-title">Sign-up form</div>
      <div className="list">
        <label className="row"><span className="label">Grad year choices</span><input value={f.grad_years} onChange={set('grad_years')} /></label>
      </div>
      <div className="list-foot">Instant bid is fixed: two interviewers give 5 and 4, or three give 5, 5 and 4. Anything else goes to the top admins.</div>
      <button className="btn" onClick={save}>Save rules</button>
    </Page>
  );
}

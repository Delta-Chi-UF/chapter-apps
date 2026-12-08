import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Page, Sheet, Avatar, HoldButton, Row, Spinner, Toggle, useLoad } from '../../ui.jsx';
import { ROLES, BID_RUNNER, roleName, interviewRooms, roomTitle } from '../../../../shared/rush.js';
import { MapEditor } from './Map.jsx';

// Top admins only: launch, practice, the house map, everyone's role, the rules, and the setup check.
// Rush itself is started from the board (Start rush asks for the password, then a time).
export default function Setup({ s, reload, act, onBack }) {
  const { toast, refreshMe } = useApp();
  const [page, setPage] = useState(null);
  const [saving, setSaving] = useState(false);
  const deleted = useLoad(() => api('/api/rush/deleted'), []);
  const checks = s.checks || [];
  const missing = checks.filter((c) => !c.ok).length;
  const saveMap = (layout) => {
    setSaving(true);
    return api('/api/rush/layout', { method: 'PUT', body: { layout } }).then(() => { toast('Map saved'); reload(); return true; })
      .catch((e) => { toast(e.message, 'error'); return false; }).finally(() => setSaving(false));
  };
  const link = `${location.origin}/desk`;

  return (
    <Page title="Rush setup" back="Board" onBack={onBack}>
      {!s.launched && !s.practice && (
        <>
          <div className="rnote">Rush is private. Only top admins can see it. Set everything up, then launch it to the chapter.</div>
          <HoldButton label="Launch Rush to the chapter" onConfirm={() => act('/api/rush/launch', { launched: true }).then(() => toast('Rush is on every brother’s Home screen now'))} />
          <div style={{ height: 18 }} />
        </>
      )}
      {!s.practice && !s.open && (
        <div className="rnote" style={{ display: 'block' }}>
          <b>Practice alone.</b> Adds 12 pretend PNMs and lets you act as any role: runner, interviewer, bid giver, brother. Rush is hidden from the chapter and nobody is notified until you end it.
          <button className="btn sm" style={{ display: 'block', marginTop: 10 }} onClick={() => act('/api/rush/practice', { on: true }).then(() => { refreshMe(); onBack(); })}>Start practice</button>
        </div>
      )}
      <div className="list-title">Set it up</div>
      <div className="list">
        <Row label="House map" sub="Move rooms and pick the interview, tiebreak, waiting and bid rooms" icon="map" chevron onClick={() => setPage('map')} />
        <Row label="Roles" sub="Top admins, admins, interviewers, runners, walk-out committee, bid giver" icon="users" chevron onClick={() => setPage('roles')} />
        <Row label="Rules" sub={`Bell every ${s.config.bell_min} min · ready at ${s.config.min_ratings} ratings and ★ ${s.config.min_avg}`} icon="settings" chevron onClick={() => setPage('rules')} />
      </div>

      <div className="list-title">Check it{missing ? ` · ${missing} missing` : ''}</div>
      <div className="list">
        {checks.map((c) => (
          <div key={c.key} className="row"><span className={cls('rcheckmark', c.ok && 'ok')}>{c.ok ? '✓' : '!'}</span><div className="grow">{c.label}<div className="sub">{c.detail}</div></div></div>
        ))}
        <Row label="Send a test notification" sub="Goes to everyone with a rush role" icon="bell" onClick={() => api('/api/rush/test-push', { method: 'POST', body: {} }).then((r) => toast(`Sent to ${r.recipients} brothers (${r.pushed} phones)`)).catch((e) => toast(e.message, 'error'))} />
      </div>
      <div className="list-foot">Start rush from the board. Missing jobs won't stop it, but nobody will be doing them.</div>

      {s.open && !s.practice && (
        <>
          <div className="list-title">Tonight</div>
          <HoldButton label="End rush for tonight" className="btn danger" onConfirm={() => act('/api/rush/open', { open: false }).then(() => toast('Rush ended. The house list is empty; nobody was deleted.'))} />
          <div className="list-foot" style={{ margin: '10px 4px 22px' }}>Ending the night only empties the in-the-house list and stops the bells.</div>
        </>
      )}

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
    return api('/api/rush/layout', { method: 'PUT', body: { layout } }).then(() => { toast('Map saved. Next: roles and rules in Setup.'); reload(); return true; })
      .catch((e) => { toast(e.message, 'error'); return false; }).finally(() => setSaving(false));
  };
  return (
    <div className="rxpage">
      <div className="rxhead"><div><h1>First, set up the house</h1><div className="rxsub">Private: only top admins see Rush</div></div></div>
      <div className="rnote">Move and resize rooms until this matches the house, and mark the interview, tiebreak, waiting and bid rooms. You can change it again later in Setup.
        <button className="pill-btn" disabled={saving} onClick={() => save(s.layout)}>It’s right, continue</button></div>
      <MapEditor initial={s.layout} onSave={save} saving={saving} />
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
            const room = b.room === BID_RUNNER ? { title: 'Bid and waiting rooms' } : b.room && rooms.find((r) => r.id === b.room);
            return (
              <button key={b.id} className="row" onClick={() => setEdit({ ...b })}>
                <Avatar user={b} size={36} />
                <div className="grow">{b.name}{b.role !== 'brother' && <div className="sub">{roleName(b.role)}{room ? ` · ${room.title || roomTitle(room)}` : ''}{b.lead ? ' · lead' : ''}</div>}</div>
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
                {edit.role === 'runner' && <button className="row" onClick={() => setEdit({ ...edit, room: BID_RUNNER })}><div className="grow">Bid and waiting rooms<div className="sub">Walks each PNM who earns a bid to the bid room</div></div>{edit.room === BID_RUNNER && <span className="val">✓</span>}</button>}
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
      <div className="list-title">Rush night</div>
      <div className="list">
        <label className="row"><span className="label">Minutes between bells</span><input value={f.bell_min} onChange={set('bell_min')} inputMode="numeric" /></label>
        <label className="row"><span className="label">Interview runs long after (minutes)</span><input value={f.room_over_min} onChange={set('room_over_min')} inputMode="numeric" /></label>
        <label className="row"><span className="label">Flag a bid not in the bid room after (minutes)</span><input value={f.bid_wait_min} onChange={set('bid_wait_min')} inputMode="numeric" /></label>
      </div>
      <div className="list-foot">The first bell rings this long after rush starts. Top admins can move any bell on the board.</div>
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

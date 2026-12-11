import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, haptic } from '../../lib.js';
import { Icon, Page, ActionSheet, Spinner, Avatar, Segmented, useLoad } from '../../ui.jsx';
import { PeoplePicker } from './Events.jsx';
import { getLocation } from '../../Scan.jsx';
import { qrSvg } from '../../qr.js';
import { ExcuseRow } from '../../Money.jsx';
import { dateKey, fmtDate, fmtTime, todayKey } from '../../../../shared/time.js';

// Spring update phase 5: an event's Check-in section (worker/apps/calendar/attendance.js).
// Everyone: his own status, Check in, who's expected. Runners, the owner, A, B, C, D: Run check-in (QR + 4 digits,
// live list, mark by hand, where the location check counts). D and F also see who's in and who's missing.

export function QRCode({ text, size = 240 }) {
  const { n, d } = useMemo(() => qrSvg(text), [text]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label="Check-in code">
      <rect width={n} height={n} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  );
}

const statusText = (p) => (p.status === 'present' ? `Here · ${fmtTime(p.checked_in_at)}`
  : p.status === 'late' ? `Late · ${p.minutes_late} min`
    : p.status === 'missed' ? 'Missed' : p.status === 'excused' ? 'Excused' : p.expected ? 'Not yet' : '');

export function Attendance({ ev }) {
  const { me, openScan, dataVersion } = useApp();
  const { data: a, reload } = useLoad(() => api(`/api/events/${ev.id}/attendance`), [ev.id, dataVersion]);
  const [page, setPage] = useState(null);
  const [pick, setPick] = useState(false);
  const { toast } = useApp();
  if (!a) return null;
  const mine = a.me;
  const saveRunners = async (ids) => {
    setPick(false);
    try { await api(`/api/events/${ev.id}/runners`, { method: 'PUT', body: { user_ids: ids } }); toast('Runners saved'); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const total = a.in_count + a.extra_count;
  const excuse = (mine.excuse || mine.can_excuse) && <ExcuseRow ev={ev} x={mine.excuse} canEdit={mine.can_excuse} onChanged={reload} />;
  // Mandatory events without check-in: only the excuse part.
  if (!a.checkin) return excuse ? <><div className="list-title">Can't make it?</div><div className="list">{excuse}</div></> : null;
  return (
    <>
      <div className="list-title">Check-in</div>
      <div className="list">
        {mine.status ? (
          <div className="row"><Icon name="check" className={`ico ${mine.status === 'late' ? 'ck-late' : 'ck-ok'}`} />
            <div className="grow">{mine.status === 'late' ? `Checked in, ${mine.minutes_late} min late` : "You're checked in"}<div className="sub">{fmtTime(mine.checked_in_at)}</div></div></div>
        ) : a.open && me.user.member === 'active' ? (
          <div className="row"><button className="btn ck-btn" onClick={() => openScan({ event: ev.id })}><Icon name="qr" size={20} />Check in</button></div>
        ) : a.ended ? (
          mine.expected && !(mine.excuse && mine.excuse.status === 'approved') && <div className="row"><Icon name="x" className="ico ck-bad" /><div className="grow">You didn't check in</div></div>
        ) : (
          <div className="row"><Icon name="clock" className="ico" /><div className="grow">
            Check-in opens {dateKey(a.opens_at) !== todayKey() ? `${fmtDate(dateKey(a.opens_at))}, ` : ''}{fmtTime(a.opens_at)}
            <div className="sub">{mine.expected ? "You're expected. " : ''}Scan the runner's code when you get there.</div>
          </div></div>
        )}
        {!mine.status && excuse}
        {a.can_run && (
          <button className="row" onClick={() => setPage('run')}><Icon name="qr" className="ico" />
            <div className="grow">Run check-in<div className="sub">Show the code, mark brothers by hand</div></div><Icon name="right" className="chev" /></button>
        )}
        {(a.expected_count > 0 || a.can_see) && (
          <button className="row" onClick={() => setPage('list')}><Icon name="users" className="ico" />
            <div className="grow">
              {a.can_see ? (a.expected_count ? `${a.in_count} of ${a.expected_count} checked in` : `${total} checked in`) : `Who's expected (${a.expected_count})`}
              {a.can_see && a.extra_count > 0 && a.expected_count > 0 && <div className="sub">+{a.extra_count} who weren't expected</div>}
            </div><Icon name="right" className="chev" /></button>
        )}
        {a.can_see && (
          <button className="row" onClick={() => a.can_assign && setPick(true)} disabled={!a.can_assign}><Icon name="person" className="ico" />
            <div className="grow">Check-in runners<div className="sub">{a.runners.length ? a.runners.map((r) => r.name).join(', ') : 'None yet'}</div></div>
            {a.can_assign && <Icon name="right" className="chev" />}</button>
        )}
      </div>
      {page === 'run' && <RunPage ev={ev} onClose={() => { setPage(null); reload(); }} />}
      {page === 'list' && (
        <Page title={a.can_see ? 'Attendance' : "Who's expected"} back="Event" onBack={() => setPage(null)}>
          <People ev={ev} a={a} onChanged={reload} />
        </Page>
      )}
      {pick && <PeoplePicker title="Check-in runners" value={a.runners.map((r) => r.id)} allowEmpty onClose={() => setPick(false)} onDone={saveRunners} />}
    </>
  );
}

// The list of people. Staff see statuses and (runners) mark by hand.
function People({ ev, a, onChanged }) {
  const { me, toast } = useApp();
  const [show, setShow] = useState('missing');
  const [act, setAct] = useState(null);
  const [adding, setAdding] = useState(false);
  if (!a) return <Spinner />;
  const mark = async (p, status) => {
    haptic();
    try { await api(`/api/events/${ev.id}/attendance/${p.id}`, { method: 'PUT', body: { status } }); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const addByHand = async (ids) => {
    setAdding(false);
    for (const id of ids) {
      try { await api(`/api/events/${ev.id}/attendance/${id}`, { method: 'PUT', body: { status: 'present' } }); } catch (e) { toast(e.message, 'error'); break; }
    }
    onChanged();
  };
  const isIn = (p) => p.status === 'present' || p.status === 'late';
  const people = a.can_see
    ? a.people.filter((p) => (show === 'missing' ? p.expected && !isIn(p) : isIn(p)))
    : a.people;
  const missing = a.people.filter((p) => p.expected && !isIn(p)).length;
  const here = a.people.filter(isIn).length;
  const ask = (p) => a.can_run && setAct({
    title: p.name,
    options: [
      ...(p.status !== 'present' ? [{ label: 'Mark here', onClick: () => mark(p, 'present') }] : []),
      ...(p.status !== 'late' ? [{ label: 'Mark late', onClick: () => mark(p, 'late') }] : []),
      ...(isIn(p) ? [{ label: 'Take away check-in', destructive: true, onClick: () => mark(p, null) }] : []),
    ],
  });
  return (
    <>
      {a.can_see && <div className="ck-seg"><Segmented options={[['missing', `Not in (${missing})`], ['here', `Here (${here})`]]} value={show} onChange={setShow} /></div>}
      <div className="list">
        {people.map((p) => (
          <button key={p.id} className="row" onClick={() => ask(p)} disabled={!a.can_run}>
            <Avatar user={p} size={34} />
            <div className="grow">{p.id === me.user.id ? `${p.name} (you)` : p.name}
              {(p.status !== undefined) && <div className={`sub ${p.status === 'late' ? 'ck-late' : p.status === 'missed' ? 'ck-bad' : ''}`}>
                {statusText(p)}{!p.expected && isIn(p) ? ' · not expected' : ''}{p.how === 'hand' && p.marked_by ? ` · marked by ${p.marked_by}` : ''}</div>}
            </div>
            {isIn(p) && <Icon name="check" className={p.status === 'late' ? 'ck-late' : 'ck-ok'} size={20} />}
          </button>
        ))}
        {!people.length && <div className="row"><div className="grow muted">{a.can_see && show === 'missing' ? (a.expected_count ? 'Everyone expected is here' : 'No one is expected at this event') : a.can_see ? 'No one yet' : 'No one'}</div></div>}
      </div>
      {a.can_run && <div className="list"><button className="row" onClick={() => setAdding(true)}><Icon name="plus" className="ico" /><div className="grow">Mark someone here by hand</div></button></div>}
      {act && <ActionSheet {...act} onClose={() => setAct(null)} />}
      {adding && <PeoplePicker title="Mark here" value={[]} onClose={() => setAdding(false)} onDone={addByHand} />}
    </>
  );
}

// The runner's screen: the QR code and its 4 digits (new every 30 seconds) and the live list.
function RunPage({ ev, onClose }) {
  const { toast } = useApp();
  const [c, setC] = useState(null);
  const [err, setErr] = useState(null);
  const [left, setLeft] = useState(0);
  const [a, setA] = useState(null);
  const [spotSheet, setSpotSheet] = useState(false);

  useEffect(() => {
    let t, live = true;
    const get = () => api(`/api/events/${ev.id}/checkin/code`)
      .then((r) => { if (!live) return; setC(r); setErr(null); t = setTimeout(get, r.expires_in * 1000 + 300); })
      .catch((e) => { if (live) { setErr(e.message); t = setTimeout(get, 5000); } });
    get();
    return () => { live = false; clearTimeout(t); };
  }, [ev.id]);

  useEffect(() => {
    if (!c) return undefined;
    const end = Date.now() + c.expires_in * 1000;
    const tick = () => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    const i = setInterval(tick, 250);
    return () => clearInterval(i);
  }, [c]);

  const load = useCallback(() => api(`/api/events/${ev.id}/attendance`).then(setA).catch(() => {}), [ev.id]);
  useEffect(() => { load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, [load]);

  // Keep the screen on while the code is up.
  useEffect(() => {
    let lock = null;
    const get = () => navigator.wakeLock && navigator.wakeLock.request('screen').then((l) => { lock = l; }).catch(() => {});
    get();
    const onVis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); if (lock) lock.release().catch(() => {}); };
  }, []);

  const setSpot = async (where) => {
    setSpotSheet(false);
    let body = { where };
    if (where !== 'house') {
      const l = await getLocation();
      if (l.error) return toast(l.error === 'denied' ? 'Allow Location for this app first' : "Couldn't find your location. Try again.", 'error');
      body = { where, lat: l.lat, lng: l.lng };
    }
    try { await api(`/api/events/${ev.id}/checkin/spot`, { method: 'PUT', body }); toast(where === 'save_house' ? 'House location saved' : 'Check-in spot saved'); load(); } catch (e) { toast(e.message, 'error'); }
  };

  const spot = a && a.spot;
  return (
    <Page title="Run check-in" back="Event" onBack={onClose}>
      <div className="ck-code">
        {err ? <div className="empty">{err}</div> : !c ? <Spinner /> : (
          <>
            <QRCode text={c.url} />
            <div className="ck-digits">{c.code}</div>
            <div className="ck-bar"><i style={{ width: `${(left / 30) * 100}%` }} /></div>
            <div className="sub">New code in {left}s. Brothers tap the scan button on Home, or type the 4 digits.</div>
          </>
        )}
      </div>
      {a && (
        <div className="list">
          <button className="row" onClick={() => setSpotSheet(true)}><Icon name="pin" className="ico" />
            <div className="grow">Location check<div className="sub">{!spot ? "Off: the house's location isn't saved yet" : spot.where === 'event' ? 'Within 150 m of where you set it' : 'Within 150 m of the house'}</div></div>
            <Icon name="right" className="chev" /></button>
        </div>
      )}
      {a ? <People ev={ev} a={a} onChanged={load} /> : <Spinner />}
      {spotSheet && a && (
        <ActionSheet title="Where brothers must be to check in" onClose={() => setSpotSheet(false)} options={[
          { label: 'Where I am standing (this event only)', onClick: () => setSpot('here') },
          ...(spot && spot.where === 'event' ? [{ label: 'The house', onClick: () => setSpot('house') }] : []),
          ...(a.can_set_house ? [{ label: 'Save where I am standing as the house', onClick: () => setSpot('save_house') }] : []),
        ]} />
      )}
    </Page>
  );
}

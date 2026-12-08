import React, { useState } from 'react';
import { Sheet, ActionSheet } from '../../ui.jsx';
import { interviewRooms, roomTitle, BID_RUNNER } from '../../../../shared/rush.js';
import { Face, fullName, fmt, secsSince, clock } from './parts.jsx';

// Screening rooms in name order (Screening 1, 2, 3…), then the tiebreak room.
export const sortedRooms = (layout) => interviewRooms(layout).sort((a, b) => (a.use === b.use ? (a.title || a.label).localeCompare(b.title || b.label, undefined, { numeric: true }) : a.use === 'screening' ? -1 : 1));

const first = (name) => (name || '').split(' ')[0];

// Room tiles in rows of two: Screening 1 | 2, Screening 3 | Tiebreak, Waiting room | Bid room.
// Color by state (blue busy, red running over, green waiting and bid), a big timer, and a drop target for top admins.
export function RoomTiles({ s, now, byId, top, onSend, onOpen }) {
  const [over, setOver] = useState(null);
  const rooms = sortedRooms(s.layout);
  const team = (id, role) => s.roles.filter((r) => r.room === id && r.role === role);
  const overMin = s.config.room_over_min || 6;
  const drop = (r) => top && r.kind !== 'extra' ? {
    onDragOver: (e) => { e.preventDefault(); setOver(r.id); },
    onDragLeave: () => setOver(null),
    onDrop: (e) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData('text/plain')); if (id) onSend(r, id); },
  } : {};
  const waiting = s.pnms.filter((p) => p.st === 'waiting');
  const bids = s.pnms.filter((p) => p.st === 'bid');
  const inBid = bids.filter((p) => p.bid_in_at).sort((a, b) => a.bid_in_at.localeCompare(b.bid_in_at))[0];
  const bidRoom = s.layout.find((r) => r.use === 'bid'), waitRoom = s.layout.find((r) => r.use === 'waiting');
  const bidders = s.roles.filter((r) => r.role === 'bidder').map((r) => first(r.name));
  const bidRunner = s.roles.filter((r) => r.role === 'runner' && r.room === BID_RUNNER).map((r) => first(r.name));

  return (
    <div className="rxrooms">
      {rooms.map((r) => {
        const q = s.queue.filter((x) => x.room === r.id);
        const a = q.find((x) => x.state === 'active'), rt = q.find((x) => x.state === 'rating');
        const wait = q.filter((x) => x.state === 'queued' || x.state === 'fetching');
        const cur = a || rt;
        const secs = a ? secsSince(a.started_at, now) : rt ? secsSince(rt.done_at, now) : 0;
        const state = a ? (secs > overMin * 60 ? 'over' : 'live') : rt ? 'live' : '';
        const p = cur && byId.get(cur.pnm_id);
        const iv = team(r.id, 'interviewer').map((x) => first(x.name)).join(' · ');
        const run = team(r.id, 'runner').map((x) => first(x.name)).join(', ');
        return (
          <button key={r.id} type="button" className={`rxroom ${state} ${over === r.id ? 'drop' : ''}`} onClick={() => onOpen(r.id)} {...drop(r)}>
            <span className="rxroom-k">{(r.title || r.label).toUpperCase()}<span>{wait.length ? `${wait.length} queued` : `Rm ${r.label}`}</span></span>
            <span className="rxroom-m">
              {p ? <Face p={p} /> : <span className="rf" style={{ background: '#222a37' }} />}
              <span className="rxroom-n">{p ? fullName(p) : 'Empty'}</span>
              <span className="num rxroom-t" style={{ color: cur ? '#eef1f5' : '#7c8796' }}>{cur ? clock(secs) : '—'}</span>
            </span>
            <span className="rxroom-p">{rt ? `Rating · ${rt.rated} in` : [iv || 'No interviewers', run && `runner ${run}`].filter(Boolean).join(' · ')}</span>
          </button>
        );
      })}
      <button type="button" className="rxroom bid" onClick={() => onOpen('waiting')}>
        <span className="rxroom-k">WAITING ROOM<span>{waitRoom ? `Rm ${waitRoom.label}` : ''}</span></span>
        <span className="rxroom-m"><span className="rxroom-n">{waiting.length} waiting</span><span className="num rxroom-t" style={{ color: '#6ee7b7' }}>{waiting.length || ''}</span></span>
        {waiting.length > 0 ? <span className="rxroom-faces">{waiting.slice(0, 6).map((p) => <Face key={p.id} p={p} />)}</span>
          : <span className="rxroom-p">Accepted, until the bell</span>}
      </button>
      <button type="button" className="rxroom bid" onClick={() => onOpen('bid')}>
        <span className="rxroom-k">BID ROOM<span>{bidRoom ? bidRoom.label : ''}</span></span>
        <span className="rxroom-m">
          {inBid ? <Face p={inBid} /> : <span className="rf" style={{ background: '#222a37' }} />}
          <span className="rxroom-n">{inBid ? fullName(inBid) : bids.length ? `${bids.length} coming` : 'Empty'}</span>
          <span className="num rxroom-t">{inBid ? clock(secsSince(inBid.bid_in_at, now)) : '—'}</span>
        </span>
        <span className="rxroom-p">{[bidders.length ? `Rush Chair ${bidders.join(', ')}` : 'No bid giver', bidRunner.length && `runner ${bidRunner.join(', ')}`].filter(Boolean).join(' · ')}</span>
      </button>
    </div>
  );
}

// A room's queue and team. Queued PNMs can be taken out (then dragged somewhere else).
export function RoomSheet({ id, s, byId, now, onClose, act, onPnm }) {
  const label = { queued: 'Waiting', fetching: 'Runner is bringing him', active: 'In the interview', rating: 'Being rated' };
  const row = (p, sub, btn) => (
    <div key={p.id} className="row"><Face p={p} size={44} /><button type="button" className="grow" style={{ textAlign: 'left' }} onClick={() => { onClose(); onPnm(p.id); }}>{fullName(p)}<div className="sub">{sub}</div></button>{btn}</div>
  );
  if (id === 'waiting' || id === 'bid') {
    const list = s.pnms.filter((p) => p.st === id);
    return (
      <Sheet title={id === 'waiting' ? 'Waiting room' : 'Bid room'} onClose={onClose} left="Done">
        <div className="rxsub" style={{ margin: '0 4px 10px' }}>{id === 'waiting' ? 'Took his bid. Accepted at the next bell.' : 'Earned a bid. The bid runner brings him in; the Rush Chair gives it.'}</div>
        <div className="list">
          {!list.length && <div className="row"><div className="grow sub">Nobody right now.</div></div>}
          {list.map((p) => row(p, id === 'bid' ? (p.bid_in_at ? `In the bid room · ${clock(secsSince(p.bid_in_at, now))}` : `Waiting for the runner · ${clock(secsSince(p.st_at, now))}`) : `Since ${clock(secsSince(p.st_at, now))} ago`))}
        </div>
      </Sheet>
    );
  }
  const room = s.layout.find((r) => r.id === id);
  const team = s.roles.filter((r) => r.room === id);
  const names = (role) => team.filter((r) => r.role === role).map((r) => r.name + (r.lead ? ' (lead)' : '')).join(', ') || 'Nobody yet';
  const queue = s.queue.filter((q) => q.room === id);
  return (
    <Sheet title={roomTitle(room)} onClose={onClose} left="Done">
      <div className="list">
        <div className="row"><div className="grow">Interviewers</div><span className="val">{names('interviewer')}</span></div>
        <div className="row"><div className="grow">Runner</div><span className="val">{names('runner')}</span></div>
      </div>
      <div className="list-title">Queue</div>
      <div className="list">
        {!queue.length && <div className="row"><div className="grow sub">Empty. Drag a PNM onto this room, or open him and tap the room.</div></div>}
        {queue.map((q) => {
          const p = byId.get(q.pnm_id);
          return p && row(p, `${label[q.state]}${q.state === 'active' ? ` · ${clock(secsSince(q.started_at, now))}` : ''}`,
            (q.state === 'queued' || q.state === 'fetching') && <button type="button" className="rxbtn ghost sm" onClick={() => act(`/api/rush/queue/${q.id}`, undefined, 'DELETE')}>Remove</button>);
        })}
      </div>
    </Sheet>
  );
}

// Action needed: decisions and the walk-out list, beside the rooms. It never pushes the PNM list down.
export function ActionPanel({ s, now, top, act, onPnm, compact }) {
  const [all, setAll] = useState(false);
  const [pickFor, setPickFor] = useState(null);
  const rooms = interviewRooms(s.layout);
  const roomName = (id) => { const r = s.layout.find((x) => x.id === id); return r ? r.title || r.label : 'Interview'; };
  const status = (p, st) => act(`/api/rush/pnms/${p.id}/status`, { status: st, from: p.st });
  const flag = (p, f) => act(`/api/rush/pnms/${p.id}/flag`, { flag: f });
  const waitMin = s.config.bid_wait_min || 10;
  const decisions = [
    ...s.pnms.filter((p) => p.st === 'decision').map((p) => ({ p, note: `${p.iv ? `${roomName(p.iv.room)} done · ${p.iv.outcome}` : 'Needs a decision'}${p.flag === 'interview' ? ` · ${p.flag_by} suggests an interview` : ''}`, kind: 'decision' })),
    ...s.pnms.filter((p) => p.st === 'chapter').map((p) => ({ p, note: 'Chapter decision', kind: 'chapter' })),
    ...s.pnms.filter((p) => p.st === 'active' && p.flag === 'interview' && !p.q).map((p) => ({ p, note: `${p.flag_by} suggests an interview`, kind: 'suggest' })),
    ...s.pnms.filter((p) => p.st === 'bid' && secsSince(p.st_at, now) > waitMin * 60).map((p) => ({ p, note: `Waiting ${Math.floor(secsSince(p.st_at, now) / 60)} min for his bid`, kind: 'stuck' })),
  ];
  const walks = [
    ...s.pnms.filter((p) => p.flag === 'walkout' && ['active', 'decision', 'chapter'].includes(p.st)).map((p) => ({ p, note: `Suggested by ${p.flag_by}`, kind: 'flag' })),
    ...s.pnms.filter((p) => p.st === 'walkout').map((p) => ({ p, note: 'The walk-out committee is on it', kind: 'list' })),
  ];
  const total = decisions.length + walks.length;
  const btns = (d) => {
    if (!top) return null;
    const { p } = d;
    if (d.kind === 'decision' || d.kind === 'suggest') return (<>
      <button type="button" className="rxbtn white sm" onClick={() => status(p, 'bid')}>Bid</button>
      <button type="button" className="rxbtn sm" disabled={!s.open} onClick={() => setPickFor(p)}>Interview</button>
      <button type="button" className="rxbtn sm" onClick={() => (d.kind === 'suggest' ? flag(p, '') : status(p, 'active'))}>Floor</button>
    </>);
    if (d.kind === 'chapter') return (<>
      <button type="button" className="rxbtn white sm" onClick={() => status(p, 'bid')}>Bid</button>
      <button type="button" className="rxbtn red sm" onClick={() => status(p, 'walkout')}>Walk out</button>
      <button type="button" className="rxbtn sm" onClick={() => status(p, 'active')}>Floor</button>
    </>);
    if (d.kind === 'flag') return (<>
      <button type="button" className="rxbtn red sm" onClick={() => status(p, 'walkout')}>Walk out</button>
      <button type="button" className="rxbtn sm" onClick={() => flag(p, '')}>Keep</button>
    </>);
    if (d.kind === 'list') return <button type="button" className="rxbtn sm" onClick={() => status(p, 'walked_out')}>He's out</button>;
    return null;
  };
  const item = (d, tone) => (
    <div key={`${d.kind}${d.p.id}`} className="rxact-item">
      <Face p={d.p} />
      <div className="grow">
        <button type="button" className="rxact-who" onClick={() => onPnm(d.p.id)}>{fullName(d.p)} <span className="num" style={{ marginLeft: 4 }}>{fmt(d.p.avg)}</span></button>
        <div className={`rxact-note ${compact ? tone : ''}`}>{d.note}</div>
      </div>
      <div className="rxact-btns">{btns(d)}</div>
    </div>
  );
  const ago = s.last ? Math.max(0, Math.round((now + (s.skew || 0) - Date.parse(s.last.at)) / 1000)) : 0;
  const shownD = compact && !all ? decisions.slice(0, 1) : decisions;
  const shownW = compact && !all ? walks.slice(0, 1) : walks;
  return (
    <div className="rxpanel">
      <div className="rxrow"><h2 className="num">ACTION NEEDED</h2><span className="rxsub" style={{ fontSize: 13 }}>{decisions.length} decision{decisions.length === 1 ? '' : 's'} · {walks.length} walk-out{walks.length === 1 ? '' : 's'}</span></div>
      {!total && <div className="rxsub" style={{ marginTop: 8 }}>Nothing right now.</div>}
      {decisions.length > 0 && <div className="rxact-k amber">DECISIONS · {decisions.length}</div>}
      {shownD.map((d) => item(d, 'amber'))}
      {walks.length > 0 && <div className="rxact-k red">WALK-OUT LIST · {walks.length}</div>}
      {shownW.map((d) => item(d, 'red'))}
      {!top && total > 0 && <div className="rxwarn">Top admins decide. Open a PNM to suggest.</div>}
      {compact && total > shownD.length + shownW.length && <button type="button" className="rxbtn ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => setAll(true)}>See all {total}</button>}
      {s.last && (
        <div className="rxlast">
          <span>{s.last.summary} · {ago < 60 ? `${ago}s` : `${Math.floor(ago / 60)} min`} ago</span>
          {top && s.last.can_undo && <button type="button" className="rxbtn ghost sm" onClick={() => act(`/api/rush/actions/${s.last.id}/undo`)}>Undo</button>}
        </div>
      )}
      {pickFor && <ActionSheet title={`Send ${pickFor.first} to`} onClose={() => setPickFor(null)}
        options={[...rooms].sort((a, b) => (a.use === 'tiebreak' ? -1 : b.use === 'tiebreak' ? 1 : 0)).map((r) => ({ label: r.title || roomTitle(r), onClick: () => act('/api/rush/queue', { pnm_id: pickFor.id, room: r.id }) }))} />}
    </div>
  );
}

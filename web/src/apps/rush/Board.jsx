import React, { useCallback, useMemo, useState } from 'react';
import { BellButton, useApp } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Page, Spinner, useLoad } from '../../ui.jsx';

import { Card, fmt, useNow, secsSince, clock, dayLabel } from './parts.jsx';
import { HouseMap } from './Map.jsx';
import Setup, { FirstMap } from './Setup.jsx';
import PracticeBar from './Practice.jsx';
import Profile from './Profile.jsx';
import { Landed } from './Rush.jsx';
import { RoomTiles, RoomSheet, ActionPanel } from './Rooms.jsx';
import { BellStrip, StartPanel, StartPage, Activity, Recap } from './Night.jsx';

const SORTS = [['high', 'Highest avg'], ['few', 'Fewest ratings'], ['new', 'Newest']];
const FLOOR = ['active', 'decision', 'chapter', 'bid', 'walkout'];

// The admin board. Phone: bell, counts, rooms, Action needed, then the PNMs, 3 per row.
// Computer: the PNM grid fills the left (as many per row as fit); rooms and Action needed sit on the right.
// Top admins drag a PNM card onto a room tile to queue him (or open him and tap the room); admins suggest; Undo is on every decision.
export default function Board({ s, reload, act }) {
  const { goHome } = useApp();
  const top = s.me.role === 'top';
  const now = useNow();
  const [sort, setSort] = useState('high');
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [page, setPage] = useState(null);
  const [landed, setLanded] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [roomId, setRoomId] = useState(null);
  const [ring, setRing] = useState(false);
  const onRing = useCallback(() => { setRing(true); setTimeout(() => { setRing(false); reload(); }, 3200); }, [reload]);
  const byId = useMemo(() => new Map(s.pnms.map((p) => [p.id, p])), [s]);
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches;

  // A top admin's first visit starts with the house map, before anything else.
  if (top && !s.map_done) return <FirstMap s={s} reload={reload} />;

  const pre = !s.night;
  const avgOf = (p) => (pre ? p.pre_avg : p.avg);
  const nOf = (p) => (pre ? p.pre_n : p.n);
  const pool = s.pnms.filter((p) => FLOOR.includes(p.st) && (!s.open || p.house));
  const text = q.trim().toLowerCase();
  const list = pool.filter((p) => !text || `${p.first} ${p.last} ${p.ig || ''} ${p.hometown || ''} ${p.tags.join(' ')}`.toLowerCase().includes(text));
  list.sort(sort === 'high' ? (a, b) => (avgOf(b) ?? -1) - (avgOf(a) ?? -1) || nOf(b) - nOf(a)
    : sort === 'few' ? (a, b) => nOf(a) - nOf(b) || (avgOf(b) ?? 0) - (avgOf(a) ?? 0) : (a, b) => b.id - a.id);
  const count = (...st) => s.pnms.filter((p) => st.includes(p.st)).length;
  const send = (room, pnmId) => act('/api/rush/queue', { pnm_id: pnmId, room: room.id });
  const canDrag = top && s.open;

  // The tag along the bottom of a card says where he is; its color matches the room tiles and Action needed.
  const tagOf = (p) => {
    if (p.q) return [p.q.state === 'active' || p.q.state === 'rating' ? 'IN ROOM' : 'QUEUED', 'blue'];
    if (p.st === 'decision' || p.st === 'chapter') return [p.st === 'chapter' ? 'CHAPTER' : 'DECISION', 'amber'];
    if (p.st === 'walkout') return ['WALK OUT', 'walk'];
    if (p.flag === 'walkout') return ['WALK?', 'walk'];
    if (p.st === 'bid') return [p.bid_in_at ? 'IN BID ROOM' : 'BID', 'bid'];
    if (p.flag === 'interview') return ['INTERVIEW?', 'amber'];
    if (p.ready) return ['READY', 'bid'];
    return [null, null];
  };
  const night = s.open && s.open_at ? `Night ${s.night} · ${dayLabel(s.open_at)}` : s.start_at ? `Starts ${dayLabel(s.start_at)}` : pre ? 'Pre-rush' : `After night ${s.night}`;
  const openPnm = openId && byId.get(openId);

  return (
    <div className={cls('rxboard', ring && 'ring')}>
      <div className="rxtop">
        <div className="rxbrandrow">
          <button type="button" className="rxsq" aria-label="Back to Home" onClick={goHome} style={{ width: 36, height: 36, alignSelf: 'center' }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <span className="rxbrand">ΔΧ</span><span className="num">RUSH</span><span className="rxsub">{night}</span>
        </div>
        <div style={{ flex: '1 1 300px', minWidth: 0 }}><BellStrip s={s} now={now} top={top} act={act} onRing={onRing} /></div>
        <div className="rxcounts">
          <button type="button" onClick={() => setSort('high')}><span className="num">{pool.length}</span><small>{s.open ? 'In house' : 'Rushing'}</small></button>
          <button type="button" className="g" onClick={() => setLanded('accepted')}><span className="num">{count('waiting', 'accepted')}</span><small>Accepted</small></button>
          <button type="button" className="b" onClick={() => setLanded('holding')}><span className="num">{count('holding')}</span><small>Holding</small></button>
          <button type="button" className="r" onClick={() => setLanded('walked_out')}><span className="num">{count('walked_out')}</span><small>Walked out</small></button>
        </div>
        <div className="rxtools">
          <button type="button" className="rxbtn ghost" onClick={() => setPage('activity')}>Activity &amp; undo</button>
          <button type="button" className="rxbtn ghost" onClick={() => setPage('map')}>House map</button>
          <button type="button" className="rxbtn ghost" onClick={() => setPage('brothers')}>Brothers</button>
          {s.night > 0 && <button type="button" className="rxbtn ghost" onClick={() => setPage('recap')}>Recap</button>}
          <a className="rxbtn ghost" href="/api/rush/export" download>Spreadsheet</a>
          {top && <button type="button" className="rxbtn ghost" onClick={() => setPage('setup')}>Setup</button>}
          <BellButton />
        </div>
      </div>
      <PracticeBar s={s} />
      {!s.launched && !s.practice && <div className="rnote warn" style={{ margin: 0 }}>Private: only top admins see Rush. Launch it in Setup.</div>}

      <div className="rxbody">
        <section className="rxmain">
          <div className="rxlisthead">
            <h1 className="num">{s.open ? 'IN THE HOUSE' : 'PNMS'}</h1>
            {narrow && !searching ? <button type="button" className="rxsq" aria-label="Search" onClick={() => setSearching(true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg></button> : (
              <label className="rxsearch" style={{ flex: '1 1 220px', maxWidth: 320, height: 40 }}>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, Instagram, interest" aria-label="Search PNMs" autoFocus={searching} />
              </label>
            )}
            <div className="rxseg">{SORTS.map(([k, l]) => <button key={k} type="button" className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>)}</div>
          </div>
          {pre && <div className="rxsub">Pre-rush ratings from admins. Brothers rate once rush starts.</div>}
          {!list.length ? <div className="rxempty">{text ? 'Nobody matches.' : s.open ? 'Nobody in the house yet.' : 'No PNMs yet.'}</div> : (
            <div className="rxgrid">
              {list.map((p) => {
                const [tag, tone] = tagOf(p);
                return (
                  <Card key={p.id} p={p} badge={fmt(avgOf(p))} star={p.starred} tag={tag} tone={tone} onClick={() => setOpenId(p.id)}
                    sub={`${nOf(p)} rating${nOf(p) === 1 ? '' : 's'}${p.looks != null ? ` · L ${fmt(p.looks)}` : ''}`}
                    draggable={canDrag && ['active', 'decision', 'chapter'].includes(p.st) && (!p.q || p.q.state === 'queued')}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(p.id)); e.dataTransfer.effectAllowed = 'move'; }} />
                );
              })}
            </div>
          )}
        </section>
        <aside className="rxside">
          <StartPanel s={s} now={now} top={top} act={act} onStart={() => setPage('start')} />
          {s.open && <RoomTiles s={s} now={now} byId={byId} top={top} onSend={send} onOpen={setRoomId} />}
          <ActionPanel s={s} now={now} top={top} act={act} onPnm={setOpenId} compact={narrow} />
          {top && s.open && <div className="rxsub" style={{ fontSize: 13 }}>Drag a PNM onto a room to queue him, or open him and tap the room.</div>}
        </aside>
      </div>

      {page === 'setup' && <Setup s={s} reload={reload} act={act} onBack={() => setPage(null)} />}
      {page === 'start' && <StartPage s={s} reload={reload} onBack={() => setPage(null)} onSetup={() => setPage('setup')} />}
      {page === 'activity' && <Activity s={s} act={act} onBack={() => setPage(null)} />}
      {page === 'recap' && <Recap onBack={() => setPage(null)} />}
      {page === 'brothers' && <Brothers onBack={() => setPage(null)} />}
      {page === 'map' && <MapPage s={s} now={now} top={top} send={send} onRoom={setRoomId} onBack={() => setPage(null)} />}
      {landed && <Landed s={s} start={landed} onBack={() => setLanded(null)} onOpen={setOpenId} />}
      {roomId && <RoomSheet id={roomId} s={s} byId={byId} now={now} act={act} onPnm={setOpenId} onClose={() => setRoomId(null)} />}
      {openPnm && <Profile p={openPnm} s={s} onBack={() => setOpenId(null)} reload={reload} />}
    </div>
  );
}

// The house, live: rooms show who's in them and for how long. Top admins can drop a PNM on a room here too.
function MapPage({ s, now, top, send, onRoom, onBack }) {
  const badge = (r) => {
    if (r.use === 'waiting') { const n = s.pnms.filter((p) => p.st === 'waiting').length; return n ? <span className="rroom-n hold">{n} waiting</span> : null; }
    if (r.use === 'bid') { const n = s.pnms.filter((p) => p.st === 'bid').length; return n ? <span className="rroom-n hold">{n} bid</span> : null; }
    if (r.use !== 'screening' && r.use !== 'tiebreak') return null;
    const q = s.queue.filter((x) => x.room === r.id), a = q.find((x) => x.state === 'active'), wait = q.filter((x) => x.state === 'queued' || x.state === 'fetching').length;
    if (a) { const secs = secsSince(a.started_at, now); return <span className={cls('rroom-n busy', secs > (s.config.room_over_min || 6) * 60 && 'late')}>{clock(secs)}{wait ? ` +${wait}` : ''}</span>; }
    return <span className="rroom-n free">{wait ? `${wait} queued` : 'free'}</span>;
  };
  return (
    <Page title="House map" back="Board" onBack={onBack}>
      <HouseMap layout={s.layout} onDrop={top && s.open ? send : undefined} canDrop={(r) => r.use === 'screening' || r.use === 'tiebreak'}
        onPick={(r) => { if (r.use === 'screening' || r.use === 'tiebreak') onRoom(r.id); else if (r.use === 'waiting' || r.use === 'bid') onRoom(r.use); }}>{badge}</HouseMap>
      <div className="list-foot">The map's rooms and their jobs are set in Setup › House map.</div>
    </Page>
  );
}

// Ratings per brother tonight. Zeros from brothers who opened the app are the ones to call out.
function Brothers({ onBack }) {
  const { data, error } = useLoad(() => api('/api/rush/brothers'), []);
  return (
    <Page title="Brothers tonight" back="Board" onBack={onBack}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <div className="list">
          {data.map((b) => (
            <div key={b.id} className="row">
              <span className={cls('status-dot', !b.seen && 'off')} />
              <div className="grow">{b.name}<div className="sub">{b.seen ? 'Opened Rush tonight' : 'Not on the app tonight'} · {b.total} all rush</div></div>
              <span className={cls('rcount', b.tonight === 0 && b.seen && 'zero')}>{b.tonight}</span>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}


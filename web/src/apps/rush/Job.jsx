import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, Spinner } from '../../ui.jsx';
import { BID_RUNNER } from '../../../../shared/rush.js';
import { useRush } from './data.js';
import { Face, Stars, ProfileFacts, FullScreen, Locked, fullName, useNow, secsSince, clock, clockTime, bellLeft, bellText, holdUntil } from './parts.jsx';
import Board from './Board.jsx';
import PracticeBar from './Practice.jsx';

// The second Rush tab is a brother's job for the night. Brothers and the walk-out committee have no second tab.
const LABELS = { top: 'Board', admin: 'Board', interviewer: 'Room', runner: 'Runner', bidder: 'Bids' };
export function jobLabel(me) { return (me.rush && LABELS[me.rush.role]) || null; }

export default function RushJob({ active }) {
  const { me, toast } = useApp();
  const role = me.rush ? me.rush.role : 'brother';
  const board = role === 'top' || role === 'admin';
  const { s, error, reload } = useRush(active, board ? 5000 : 4000);
  if (!s) return <div className="rxjob">{error ? <div className="rxempty">{error.message}</div> : <Spinner />}</div>;
  // Every button goes through here: do it, refresh, and say why if it failed.
  const act = (path, body, method = 'POST') => api(path, { method, body }).then((r) => { reload(); return r; })
    .catch((e) => { toast(e.message, 'error'); reload(); });
  const props = { s, reload, act };
  const r = s.me.role;
  if (r === 'top' || r === 'admin') return <Board {...props} />;
  // Rush night screens stay locked for everyone until rush starts.
  if (!s.open) return <div className="rxjob"><PracticeBar s={s} /><Locked s={s} /></div>;
  if (r === 'interviewer') return <RoomView {...props} />;
  if (r === 'runner') return s.me.room === BID_RUNNER ? <BidRunnerView {...props} /> : <RunnerView {...props} />;
  if (r === 'bidder') return <BidView {...props} />;
  return <div className="rxjob"><PracticeBar s={s} /><div className="rxempty">You don't have a rush job right now.</div></div>;
}

function Head({ s, k, color, sub, right }) {
  const now = useNow();
  return (
    <div className="rxjob-head">
      <div style={{ minWidth: 0 }}><div className="rxjob-k" style={{ color }}>{k}</div>{sub && <div className="rxsub">{sub}</div>}</div>
      {right || <div className="rxjob-clock"><div className="rxjob-k" style={{ color: '#9aa4b2' }}>BELL</div><div className="num">{bellText(bellLeft(s, now))}</div></div>}
    </div>
  );
}
const NoRoom = ({ s }) => <div className="rxjob"><PracticeBar s={s} /><div className="rxempty">A top admin hasn't put you in a room yet.</div></div>;
const names = (list, role) => list.filter((x) => x.role === role).map((x) => x.name.split(' ')[0]);

// Interviewers go in blind: they see their room's queue and each PNM's photo, name and profile. Nothing else.
function RoomView({ s, act }) {
  const [openId, setOpenId] = useState(null);
  const now = useNow();
  if (!s.room) return <NoRoom s={s} />;
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const queue = s.queue || [];
  const active = queue.find((q) => q.state === 'active');
  const rating = queue.filter((q) => q.state === 'rating');
  const waiting = queue.filter((q) => q.state === 'fetching' || q.state === 'queued');
  const tiebreak = s.room.use === 'tiebreak';
  const title = s.room.title || s.room.label;

  // During an interview the app is one red button.
  if (active) {
    return (
      <FullScreen className="red">
        <div className="rfull-top">{fullName(pn(active.pnm_id))} · <span className="num">{clock(secsSince(active.started_at, now))}</span></div>
        <button type="button" className="rhuge red" onClick={() => act(`/api/rush/queue/${active.id}/done`)}>DONE</button>
      </FullScreen>
    );
  }
  const mineToRate = rating.find((q) => (tiebreak ? s.me.lead : !q.i_rated));
  if (mineToRate) {
    const p = pn(mineToRate.pnm_id);
    return (
      <FullScreen>
        <Face p={p} size={150} />
        <div className="rfull-name">{fullName(p)}</div>
        {tiebreak ? (
          <div className="rverdict">
            <button type="button" className="rxbtn white" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'bid' })}>BID</button>
            <button type="button" className="rxbtn red" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'walkout' })}>WALK OUT</button>
            <button type="button" className="rxbtn" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'chapter' })}>CHAPTER DECISION</button>
          </div>
        ) : (<><div className="sub">Your rating</div><Stars value={0} size={56} onPick={(value) => act(`/api/rush/queue/${mineToRate.id}/rate`, { value })} /></>)}
      </FullScreen>
    );
  }
  const next = waiting[0];
  const open = openId && pn(openId);
  return (
    <div className="rxjob">
      <PracticeBar s={s} />
      <Head s={s} k={`YOUR ROOM · ${title.toUpperCase()}`} color="#60a5fa" sub={`Room ${s.room.label} · runner ${names(s.team, 'runner').join(', ') || 'none yet'}`} />
      {rating.map((q) => (
        <div key={q.id} className="rnote">
          {tiebreak ? `The room lead is deciding on ${fullName(pn(q.pnm_id))}.` : `Waiting for the other ratings on ${fullName(pn(q.pnm_id))} (${q.rated} in).`}
          {!tiebreak && s.me.lead && <button type="button" className="rxbtn sm" onClick={() => act(`/api/rush/queue/${q.id}/rate`, { close: true })}>Finish without them</button>}
        </div>
      ))}
      {next ? (
        <button type="button" className="rhuge green" onClick={() => act(`/api/rush/queue/${next.id}/start`)}>
          START<small>{fullName(pn(next.pnm_id))} · the runner taps "He's in the room" too</small>
        </button>
      ) : <div className="rxempty">Nobody in your queue yet. The runner brings each PNM in.</div>}
      {waiting.length > 0 && (<>
        <span className="lbl">QUEUE</span>
        <div className="list">
          {waiting.map((q) => {
            const p = pn(q.pnm_id);
            return (
              <button key={q.id} type="button" className="row" onClick={() => setOpenId(q.pnm_id)}>
                <Face p={p} size={52} />
                <div className="grow"><div style={{ fontWeight: 600 }}>{fullName(p)}</div><div className="sub">Waiting</div></div>
              </button>
            );
          })}
        </div>
      </>)}
      {open && <Page title={fullName(open)} back={title} onBack={() => setOpenId(null)}><Face p={open} big /><div style={{ height: 14 }} /><ProfileFacts p={open} /></Page>}
    </div>
  );
}

// Runners: bring the next PNM into the room ("He's in the room" starts the clock), or skip him if he can't be found.
function RunnerView({ s, act }) {
  const now = useNow();
  if (!s.room) return <NoRoom s={s} />;
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const queue = s.queue || [];
  const active = queue.find((q) => q.state === 'active'), rating = queue.find((q) => q.state === 'rating');
  const waiting = queue.filter((q) => q.state === 'queued' || q.state === 'fetching');
  const next = waiting[0], p = next && pn(next.pnm_id);
  const busy = active || rating, inRoom = busy && pn(busy.pnm_id);
  const secs = active ? secsSince(active.started_at, now) : 0, long = secs > (s.config.room_over_min || 6) * 60;
  const title = s.room.title || s.room.label;
  return (
    <div className="rxjob">
      <PracticeBar s={s} />
      <Head s={s} k={`YOU RUN · ${title.toUpperCase()}`} color="#60a5fa" sub={`Room ${s.room.label} · ${names(s.team, 'interviewer').join(' and ') || 'no interviewers yet'} interviewing`} />
      {p ? (
        <div className="rxbring">
          <div className="rxjob-k" style={{ color: '#93c5fd' }}>{busy ? 'UP NEXT · WAIT FOR THE ROOM' : 'BRING HIM IN'}</div>
          <div className="rxperson">
            <Face p={p} big />
            <div><h1>{fullName(p)}</h1>{p.hometown && <div className="rxsub">{p.hometown}</div>}{p.contact && <div className="rxsub">Contact: {p.contact}</div>}</div>
          </div>
          <button type="button" className="rxhuge white" disabled={!!busy} onClick={() => act(`/api/rush/queue/${next.id}/in`)}>He's in the room</button>
          <button type="button" className="rxhuge dim" onClick={() => act(`/api/rush/queue/${next.id}/skip`)}>Can't find him · skip</button>
          {waiting.length > 1 && <div className="rxsub">Then {waiting.slice(1).map((q) => fullName(pn(q.pnm_id))).join(', ')}</div>}
        </div>
      ) : <div className="rxempty">Your queue is empty. You'll get a notification when a top admin adds someone.</div>}
      {inRoom && (
        <div className="rxpanel">
          <span className="lbl" style={{ marginTop: 0 }}>IN THE ROOM NOW</span>
          <div className="rxact-item" style={{ borderTop: 0 }}>
            <Face p={inRoom} /><div className="grow" style={{ fontSize: 16, fontWeight: 600 }}>{fullName(inRoom)}</div>
            <span className="num" style={{ fontSize: 26, color: long ? '#fb7185' : undefined }}>{active ? clock(secs) : 'Rating'}</span>
          </div>
          {long && <div className="rxact-note red">Running long. Top admins can see it.</div>}
        </div>
      )}
      <div className="rxpanel">
        <span className="lbl" style={{ marginTop: 0 }}>WHEN HE COMES OUT</span>
        <div className="rxsub" style={{ color: '#c3cad4' }}>Walk {inRoom ? inRoom.first : 'him'} back to the floor. Top admins decide what's next; the bid runner brings him to the bid room if he gets a bid.</div>
      </div>
    </div>
  );
}

// The runner who covers the bid room and the waiting room: walks each PNM who earned a bid to the bid room.
function BidRunnerView({ s, act }) {
  const now = useNow();
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const bids = (s.bids || []).map((b) => ({ ...b, p: pn(b.id) })).filter((b) => b.p);
  const coming = bids.filter((b) => !b.in_at), inside = bids.filter((b) => b.in_at);
  const waiting = (s.waiting || []).map(pn).filter(Boolean);
  const next = coming[0];
  return (
    <div className="rxjob">
      <PracticeBar s={s} />
      <Head s={s} k="YOU RUN · BID AND WAITING ROOMS" color="#6ee7b7" sub={`Rush Chair: ${names(s.bid_team || [], 'bidder').join(', ') || 'none yet'}`} />
      {next ? (
        <div className="rxbring green">
          <div className="rxjob-k" style={{ color: '#6ee7b7' }}>BRING HIM TO THE BID ROOM</div>
          <div className="rxperson"><Face p={next.p} big /><div><h1>{fullName(next.p)}</h1>{next.p.hometown && <div className="rxsub">{next.p.hometown}</div>}{next.p.contact && <div className="rxsub">Contact: {next.p.contact}</div>}
            <div className="rxsub">Earned his bid {clock(secsSince(next.at, now))} ago</div></div></div>
          <button type="button" className="rxhuge green" disabled={inside.length > 0} onClick={() => act(`/api/rush/pnms/${next.id}/bid-in`)}>He's in the bid room</button>
          {inside.length > 0 && <div className="rxsub">Wait until {fullName(inside[0].p)} comes out.</div>}
          {coming.length > 1 && <div className="rxsub">Then {coming.slice(1).map((b) => fullName(b.p)).join(', ')}</div>}
        </div>
      ) : <div className="rxempty">Nobody to bring right now. You'll get a notification when someone earns a bid.</div>}
      {inside.map((b) => (
        <div key={b.id} className="rxpanel"><span className="lbl" style={{ marginTop: 0 }}>IN THE BID ROOM</span>
          <div className="rxact-item" style={{ borderTop: 0 }}><Face p={b.p} /><div className="grow" style={{ fontSize: 16, fontWeight: 600 }}>{fullName(b.p)}</div><span className="num" style={{ fontSize: 26 }}>{clock(secsSince(b.in_at, now))}</span></div>
          <button type="button" className="rxbtn ghost sm" onClick={() => act(`/api/rush/pnms/${b.id}/bid-in`, { in: false })}>Not in yet</button>
        </div>
      ))}
      <div className="rxpanel">
        <div className="rxrow"><span className="lbl" style={{ margin: 0 }}>WAITING ROOM</span><span className="num" style={{ fontSize: 22 }}>{waiting.length}</span></div>
        <div className="rxsub" style={{ margin: '4px 0 8px' }}>Took his bid. Keep him here until the bell.</div>
        <div className="rxnext">{waiting.slice(0, 6).map((p) => <div key={p.id}><Face p={p} /><div>{fullName(p)}</div></div>)}</div>
      </div>
    </div>
  );
}

// The bid giver (Rush Chair) in the bid room: who's in front of him, Accepted or Holding, who's next, Undo last.
function BidView({ s, act }) {
  const now = useNow();
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const bids = (s.bids || []).map((b) => ({ ...b, p: pn(b.id) })).filter((b) => b.p);
  const cur = bids.filter((b) => b.in_at).sort((a, b) => a.in_at.localeCompare(b.in_at))[0] || bids[0];
  const rest = bids.filter((b) => b !== cur);
  const waiting = (s.waiting || []).map(pn).filter(Boolean);
  const set = (b, status) => act(`/api/rush/pnms/${b.id}/status`, { status, from: 'bid' });
  const runner = names(s.bid_team || [], 'runner').join(', ');
  return (
    <div className="rxjob" style={{ backgroundImage: 'radial-gradient(#6ee7b714 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
      <PracticeBar s={s} />
      <Head s={s} k="BID ROOM" color="#6ee7b7" sub={`You're the bid giver${runner ? ` · runner ${runner}` : ''}`}
        right={cur && cur.in_at ? <div className="rxjob-clock"><div className="rxjob-k" style={{ color: '#9aa4b2' }}>IN ROOM</div><div className="num">{clock(secsSince(cur.in_at, now))}</div></div> : null} />
      {cur ? (<>
        <div className="rxperson" style={{ alignItems: 'flex-end' }}>
          <Face p={cur.p} big />
          <div style={{ paddingBottom: 6 }}><h1>{fullName(cur.p)}</h1>{cur.p.hometown && <div className="rxsub">{cur.p.hometown}</div>}{cur.p.contact && <div className="rxsub">Contact: {cur.p.contact}</div>}
            {!cur.in_at && <div className="rxsub" style={{ color: '#fbbf24' }}>The runner is bringing him</div>}</div>
        </div>
        <span className="lbl">WHAT DID HE SAY?</span>
        <button type="button" className="rxhuge green" onClick={() => set(cur, 'waiting')}>Accepted<small>He took the bid · to the waiting room</small></button>
        <button type="button" className="rxhuge blue" onClick={() => set(cur, 'holding')}>Holding<small>Has the bid, deciding by {holdUntil(new Date().toISOString())}</small></button>
      </>) : <div className="rxempty">Nobody is getting a bid right now. You'll get a notification when someone earns one.</div>}
      <div className="rxpanel" style={{ marginTop: 'auto' }}>
        <div className="rxrow" style={{ marginBottom: 8 }}><span className="lbl" style={{ margin: 0 }}>{rest.length ? 'UP NEXT · COMING FOR A BID' : 'WAITING ROOM'}</span><span className="rxsub">{rest.length || waiting.length}</span></div>
        <div className="rxnext">{(rest.length ? rest.map((b) => b.p) : waiting).slice(0, 3).map((p) => <div key={p.id}><Face p={p} /><div>{fullName(p)}</div></div>)}</div>
        {!rest.length && !waiting.length && <div className="rxsub">Empty.</div>}
      </div>
      {s.last && <button type="button" className="rxbtn ghost" onClick={() => act(`/api/rush/actions/${s.last.id}/undo`)}>Undo last ({s.last.summary.replace(/^[^:]+: /, '')})</button>}
      <div className="rxsub" style={{ textAlign: 'center', fontSize: 13 }}>Next bell at {s.bell && s.bell.at ? clockTime(s.bell.at) : '—'}</div>
    </div>
  );
}

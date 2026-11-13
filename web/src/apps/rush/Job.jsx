import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import { Screen, Page, Spinner } from '../../ui.jsx';
import { roomTitle, nextBell } from '../../../../shared/rush.js';
import { useRush } from './data.js';
import { Face, Stars, ProfileFacts, FullScreen, fullName, useNow, secsSince, clock } from './parts.jsx';
import Board from './Board.jsx';
import PracticeBar from './Practice.jsx';

// The second Rush tab is a brother's job for the night. Brothers and the walk-out committee have no second tab.
const LABELS = { top: 'Board', admin: 'Board', interviewer: 'Room', runner: 'Queue', bidder: 'Bids' };
export function jobLabel(me) { return (me.rush && LABELS[me.rush.role]) || null; }

export default function RushJob({ active }) {
  const { me, toast } = useApp();
  const role = me.rush ? me.rush.role : 'brother';
  const board = role === 'top' || role === 'admin';
  const { s, error, reload } = useRush(active, board ? 5000 : 4000);
  if (!s) return <Screen title="Rush" right={<BellButton />}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;
  // Every button goes through here: do it, refresh, and say why if it failed.
  const act = (path, body, method = 'POST') => api(path, { method, body }).then((r) => { reload(); return r; })
    .catch((e) => { toast(e.message, 'error'); reload(); });
  const props = { s, reload, act };
  const r = s.me.role;
  if (r === 'top' || r === 'admin') return <Board {...props} />;
  if (r === 'interviewer') return <RoomView {...props} />;
  if (r === 'runner') return <RunnerView {...props} />;
  if (r === 'bidder') return <BidView {...props} />;
  return <Screen title="Rush" right={<BellButton />}><PracticeBar s={s} /><div className="empty">You don't have a rush job right now.</div></Screen>;
}

const NoRoom = ({ s }) => <Screen title="Rush" right={<BellButton />}><PracticeBar s={s} /><div className="empty">A top admin hasn't put you in a room yet.</div></Screen>;

// Interviewers go in blind: they see their room's queue and each PNM's photo, name and profile. Nothing else.
function RoomView({ s, act }) {
  const [openId, setOpenId] = useState(null);
  const now = useNow();
  if (!s.room) return <NoRoom s={s} />;
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const queue = s.queue || [];
  const active = queue.find((q) => q.state === 'active');
  const rating = queue.filter((q) => q.state === 'rating');
  const waiting = queue.filter((q) => q.state === 'fetching' || q.state === 'queued').sort((a, b) => (a.state === b.state ? a.id - b.id : a.state === 'fetching' ? -1 : 1));
  const tiebreak = s.room.use === 'tiebreak';
  const title = roomTitle(s.room);

  // During an interview the app is one red button.
  if (active) {
    return (
      <FullScreen className="red">
        <div className="rfull-top">{fullName(pn(active.pnm_id))} · {clock(secsSince(active.started_at, now))}</div>
        <button className="rhuge red" onClick={() => act(`/api/rush/queue/${active.id}/done`)}>DONE</button>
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
            <button className="btn good" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'bid' })}>BID</button>
            <button className="btn bad" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'walkout' })}>WALK OUT</button>
            <button className="btn secondary" onClick={() => act(`/api/rush/queue/${mineToRate.id}/verdict`, { verdict: 'chapter' })}>CHAPTER DECISION</button>
          </div>
        ) : (
          <>
            <div className="sub">Your rating</div>
            <Stars value={0} size={56} onPick={(value) => act(`/api/rush/queue/${mineToRate.id}/rate`, { value })} />
          </>
        )}
      </FullScreen>
    );
  }

  const next = waiting[0];
  const open = openId && pn(openId);
  return (
    <Screen title={title} right={<BellButton />}>
      <PracticeBar s={s} />
      {rating.map((q) => (
        <div key={q.id} className="rnote">
          {tiebreak ? `The room lead is deciding on ${fullName(pn(q.pnm_id))}.` : `Waiting for the other ratings on ${fullName(pn(q.pnm_id))} (${q.rated} in).`}
          {!tiebreak && s.me.lead && <button className="pill-btn" onClick={() => act(`/api/rush/queue/${q.id}/rate`, { close: true })}>Finish without them</button>}
        </div>
      ))}
      {next ? (
        <button className="rhuge green" onClick={() => act(`/api/rush/queue/${next.id}/start`)}>
          START<small>{fullName(pn(next.pnm_id))}{next.state === 'fetching' ? ' · on his way' : ''}</small>
        </button>
      ) : <div className="empty">Nobody in your queue yet. You'll get a notification when the runner is bringing someone.</div>}
      {waiting.length > 0 && (
        <>
          <div className="list-title">Queue</div>
          <div className="list">
            {waiting.map((q) => {
              const p = pn(q.pnm_id);
              return (
                <button key={q.id} className="row" onClick={() => setOpenId(q.pnm_id)}>
                  <Face p={p} size={52} />
                  <div className="grow"><div style={{ fontWeight: 600 }}>{fullName(p)}</div><div className="sub">{q.state === 'fetching' ? 'Runner is bringing him' : 'Waiting'}</div></div>
                </button>
              );
            })}
          </div>
        </>
      )}
      {open && <Page title={fullName(open)} back={title} onBack={() => setOpenId(null)}><Face p={open} big className="rhero" /><ProfileFacts p={open} /></Page>}
    </Screen>
  );
}

// Runners: tap the next name, see him full screen, tap Go and fetch him.
function RunnerView({ s, act }) {
  const [showId, setShowId] = useState(null);
  const now = useNow();
  if (!s.room) return <NoRoom s={s} />;
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const queue = s.queue || [];
  const active = queue.find((q) => q.state === 'active');
  const waiting = queue.filter((q) => q.state === 'queued' || q.state === 'fetching');
  const show = showId && waiting.find((q) => q.id === showId);
  const p = show && pn(show.pnm_id);
  return (
    <Screen title={roomTitle(s.room)} right={<BellButton />}>
      <PracticeBar s={s} />
      <div className={`rnote ${active ? '' : 'good'}`}>
        {active ? `In an interview with ${fullName(pn(active.pnm_id))} · ${clock(secsSince(active.started_at, now))}` : 'The room is free.'}
      </div>
      {!waiting.length ? <div className="empty">Your queue is empty. You'll get a notification when someone is added.</div> : (
        <div className="list">
          {waiting.map((q, i) => {
            const x = pn(q.pnm_id);
            return (
              <button key={q.id} className="row rbig" onClick={() => setShowId(q.id)}>
                <Face p={x} size={84} />
                <div className="grow"><div className="rname-xl">{fullName(x)}</div><div className="sub">{q.state === 'fetching' ? "You're getting him" : i === 0 ? 'Next' : `#${i + 1}`}</div></div>
              </button>
            );
          })}
        </div>
      )}
      {show && (
        <FullScreen>
          <button className="rfull-x" onClick={() => setShowId(null)} aria-label="Close">✕</button>
          <Face p={p} big className="rfull-face" />
          <div className="rfull-name">{fullName(p)}</div>
          <div className="sub">{[p.hometown, p.grad].filter(Boolean).join(' · ')}</div>
          {show.state === 'queued'
            ? <button className="rhuge green small" onClick={() => act(`/api/rush/queue/${show.id}/go`).then(() => setShowId(null))}>GO</button>
            : <div className="rnote good">The room knows you're bringing him.</div>}
        </FullScreen>
      )}
    </Screen>
  );
}

// The bid giver sees who is coming, gives the bid, and taps Done when he's taken to the holding room.
function BidView({ s, act }) {
  const now = useNow();
  const pn = (id) => s.pnms.find((p) => p.id === id);
  const bids = (s.bids || []).map(pn).filter(Boolean);
  const set = (p, status) => act(`/api/rush/pnms/${p.id}/status`, { status });
  return (
    <Screen title="Bids" right={<BellButton />}>
      <PracticeBar s={s} />
      <div className="rnote">{(s.holding || []).length} in the holding room · next bell in {clock(Math.floor((nextBell(now) - now) / 1000))}</div>
      {!bids.length ? <div className="empty">Nobody is waiting for a bid. You'll get a notification when someone earns one.</div> : bids.map((p) => (
        <div key={p.id} className="rbidcard">
          <Face p={p} big className="rhero" />
          <div className="rname-xl">{fullName(p)}</div>
          <div className="sub">{[p.hometown, p.major].filter(Boolean).join(' · ')}</div>
          <button className="rhuge red small" onClick={() => set(p, 'holding')}>DONE<small>Accepted, taken to the holding room</small></button>
          <button className="btn secondary" onClick={() => set(p, 'declined')}>He declined</button>
        </div>
      ))}
    </Screen>
  );
}

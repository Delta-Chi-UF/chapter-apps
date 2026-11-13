import React, { useMemo, useState } from 'react';
import { BellButton, useApp } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Page, Sheet, ActionSheet, Segmented, Spinner, useLoad } from '../../ui.jsx';
import { interviewRooms, roomTitle, nextBell, STATUS_LABEL } from '../../../../shared/rush.js';
import { Face, fullName, useNow, secsSince, clock } from './parts.jsx';
import { HouseMap } from './Map.jsx';
import Setup, { FirstMap } from './Setup.jsx';
import PracticeBar from './Practice.jsx';

const fmt = (n, d = 2) => (n == null ? '–' : Number(n).toFixed(d));
const LISTS = [['high', 'Highest rated'], ['most', 'Most rated'], ['low', 'Lowest rated']];

// The admin board: one sortable PNM list on the left and the live house filling the rest. A top admin drags a PNM onto a room to queue him;
// admins suggest with a green (interview) or red (walk out) flag and a top admin decides.
export default function Board({ s, reload, act }) {
  const top = s.me.role === 'top';
  const now = useNow();
  const [sel, setSel] = useState(null);
  const [roomSel, setRoomSel] = useState(null);
  const [view, setView] = useState('list');
  const [sort, setSort] = useState('high');
  const [houseOnly, setHouseOnly] = useState(false);
  const [page, setPage] = useState(null);

  const byId = useMemo(() => new Map(s.pnms.map((p) => [p.id, p])), [s]);
  const rooms = interviewRooms(s.layout);
  const tiebreak = rooms.find((r) => r.use === 'tiebreak');
  const pool = s.pnms.filter((p) => p.st === 'active' && !p.q && (!houseOnly || p.house));
  const lists = {
    high: [...pool].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || b.n - a.n),
    most: [...pool].sort((a, b) => b.n - a.n || (b.avg ?? 0) - (a.avg ?? 0)),
    low: pool.filter((p) => p.n > 0).sort((a, b) => a.avg - b.avg || b.n - a.n),
  };
  const withStatus = (st) => s.pnms.filter((p) => p.st === st);
  const decisions = withStatus('decision'), chapter = withStatus('chapter'), walkouts = withStatus('walkout'), bids = withStatus('bid'), holding = withStatus('holding');
  const inRoom = (id) => s.queue.filter((q) => q.room === id);
  const flagged = s.pnms.filter((p) => p.flag && p.st === 'active');
  const flag = (p, f) => act(`/api/rush/pnms/${p.id}/flag`, { flag: f });
  const list = lists[sort];
  const send = (room, pnmId) => act('/api/rush/queue', { pnm_id: pnmId, room: room.id });
  const status = (p, st) => act(`/api/rush/pnms/${p.id}/status`, { status: st });
  const bellIn = clock(Math.floor((nextBell(now) - now) / 1000));
  const count = (st) => s.pnms.filter((p) => p.st === st).length;

  // What a room shows on the map: red with a timer while busy, flashing when it sits empty with a queue.
  const roomBadge = (r) => {
    if (r.use === 'holding') return holding.length ? <span className="rroom-n hold">{holding.length}</span> : null;
    if (r.use === 'bell') return <span className="rroom-n bell">{bellIn}</span>;
    if (r.use !== 'screening' && r.use !== 'tiebreak') return null;
    const q = inRoom(r.id), a = q.find((x) => x.state === 'active'), wait = q.filter((x) => x.state === 'queued' || x.state === 'fetching').length;
    if (a) { const secs = secsSince(a.started_at, now); return <span className={cls('rroom-n busy', secs > 360 && 'late')}>{clock(secs)}{wait ? ` +${wait}` : ''}</span>; }
    return <span className={cls('rroom-n free', wait && 'flash')}>{wait ? `${wait} waiting` : 'free'}</span>;
  };

  // A top admin's first visit starts with the house map, before anything else.
  if (top && !s.map_done) return <FirstMap s={s} reload={reload} />;

  const selected = sel && byId.get(sel);
  const room = roomSel && s.layout.find((r) => r.id === roomSel);

  return (
    <div className="rboard">
      <PracticeBar s={s} />
      <div className="rboard-head">
        <h1>Rush board</h1>
        <span className={cls('rpill', s.open ? 'good' : '')}>{s.open ? 'Rush is on' : s.prepared ? 'Rush is off' : 'Not prepared'}</span>
        {!s.launched && !s.practice && <span className="rpill warn">Private: only top admins see Rush</span>}
        <span className="rboard-counts">{s.pnms.length} PNMs · {s.pnms.filter((p) => p.house).length} in the house · {count('holding') + count('accepted')} accepted · {count('walked_out')} walked out</span>
        <span className="grow" />
        {chapter.length > 0 && <button className="pill-btn" onClick={() => setPage('chapter')}>Chapter decisions · {chapter.length}</button>}
        <button className="pill-btn" onClick={() => setPage('brothers')}>Brothers</button>
        <a className="pill-btn" href="/api/rush/export" download>Spreadsheet</a>
        {top && <button className="pill-btn" onClick={() => setPage('setup')}>{s.prepared ? 'Setup' : 'Prepare for Rush'}</button>}
        <BellButton />
      </div>
      <div className="rboard-switch"><Segmented value={view} onChange={setView} options={[['list', 'PNMs'], ['map', 'House']]} /></div>

      <div className="rboard-body" data-view={view}>
        <div className="rboard-left">
          {(decisions.length > 0 || walkouts.length > 0 || bids.length > 0 || flagged.length > 0) && (
            <div className="rneeds">
              {flagged.map((p) => (
                <div key={p.id} className="rneed">
                  <button className="rneed-who" onClick={() => setSel(p.id)}><Face p={p} size={36} /><span><b><i className={cls('rflag', p.flag)}>⚑</i> {fullName(p)}</b>
                    <small>{p.flag_by} suggests {p.flag === 'interview' ? 'an interview' : 'a walk-out'}{top && p.flag === 'interview' ? ' · drag him to a room' : ''}</small></span></button>
                  {top && p.flag === 'walkout' && <button className="pill-btn bad" onClick={() => status(p, 'walkout')}>Walk out</button>}
                  <button className="pill-btn" onClick={() => flag(p, '')}>{top ? 'Dismiss' : 'Clear'}</button>
                </div>
              ))}
              {decisions.map((p) => (
                <div key={p.id} className="rneed">
                  <button className="rneed-who" onClick={() => setSel(p.id)}><Face p={p} size={36} /><span><b>{fullName(p)}</b><small>Interview: {p.iv ? p.iv.outcome : '–'} · needs a decision</small></span></button>
                  {top ? (<>
                    <button className="pill-btn good" onClick={() => status(p, 'bid')}>Bid</button>
                    {tiebreak && <button className="pill-btn" onClick={() => send(tiebreak, p.id)}>Tiebreak</button>}
                    <button className="pill-btn" onClick={() => status(p, 'chapter')}>Chapter</button>
                    <button className="pill-btn bad" onClick={() => status(p, 'walkout')}>Walk out</button>
                  </>) : <small className="sub">Top admins decide</small>}
                </div>
              ))}
              {bids.map((p) => (
                <div key={p.id} className="rneed">
                  <button className="rneed-who" onClick={() => setSel(p.id)}><Face p={p} size={36} /><span><b>{fullName(p)}</b><small>Getting his bid</small></span></button>
                </div>
              ))}
              {walkouts.map((p) => (
                <div key={p.id} className="rneed">
                  <button className="rneed-who" onClick={() => setSel(p.id)}><Face p={p} size={36} /><span><b>{fullName(p)}</b><small>On the walk-out list</small></span></button>
                  <button className="pill-btn" onClick={() => status(p, 'active')}>Undo</button>
                </div>
              ))}
            </div>
          )}
          <label className="rcheck"><input type="checkbox" checked={houseOnly} onChange={(e) => setHouseOnly(e.target.checked)} /> Only PNMs in the house tonight</label>
          <Segmented value={sort} onChange={setSort} options={LISTS} />
          <div className="rcol on">
            <div className="rcol-list">
              {list.map((p) => (
                <button key={p.id} className={cls('rrow', p.ready && 'ready', p.flag && `flag-${p.flag}`)} draggable={top} onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(p.id)); e.dataTransfer.effectAllowed = 'move'; }}
                  onClick={() => setSel(p.id)}>
                  <Face p={p} size={44} />
                  <span className="rrow-main">
                    <b>{fullName(p)}</b>
                    <small>★ {fmt(p.avg)} · {p.n} rating{p.n === 1 ? '' : 's'}{p.n > 1 ? ` · ${p.lo}–${p.hi}` : ''}{p.looks != null ? ` · looks ${fmt(p.looks, 1)}` : ''}</small>
                  </span>
                  {p.flag && <i className={cls('rflag', p.flag)} title={`${p.flag_by} suggests ${p.flag === 'interview' ? 'an interview' : 'a walk-out'}`}>⚑</i>}
                  {p.ready && <span className="rpill good">Ready</span>}
                </button>
              ))}
              {!list.length && <div className="sub rcol-empty">Nobody yet</div>}
            </div>
          </div>
        </div>

        <div className={cls('rboard-right', view === 'map' && 'on')}>
          <HouseMap layout={s.layout} onDrop={top ? send : undefined} canDrop={(r) => r.use === 'screening' || r.use === 'tiebreak'} onPick={(r) => r.use && setRoomSel(r.id)}>{roomBadge}</HouseMap>
          <div className="rrooms">
            {rooms.map((r) => {
              const q = inRoom(r.id), a = q.find((x) => x.state === 'active'), rating = q.filter((x) => x.state === 'rating');
              const wait = q.filter((x) => x.state === 'queued' || x.state === 'fetching');
              return (
                <button key={r.id} className={cls('rroomcard', a && 'busy')} onClick={() => setRoomSel(r.id)}
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = Number(e.dataTransfer.getData('text/plain')); if (id && top) send(r, id); }}>
                  <b>{roomTitle(r)}</b>
                  <small>{a ? `${fullName(byId.get(a.pnm_id))} · ${clock(secsSince(a.started_at, now))}` : rating.length ? 'Rating…' : 'Free'}</small>
                  <span className="rqueue">{wait.map((x, i) => (
                    <span key={x.id} className={x.state === 'fetching' ? 'fetching' : ''}><em>{i + 1}</em><Face p={byId.get(x.pnm_id)} size={34} /><span>{fullName(byId.get(x.pnm_id))}{x.state === 'fetching' ? ' · on his way' : ''}</span></span>
                  ))}</span>
                </button>
              );
            })}
            <button className="rroomcard hold" onClick={() => holding.length && act('/api/rush/bell')} disabled={!holding.length}>
              <b>Holding room · {holding.length}</b>
              <small>Next bell in {bellIn}{holding.length ? ' · tap when they ring it' : ''}</small>
              <span className="rfaces">{holding.map((p) => <Face key={p.id} p={p} size={26} />)}</span>
            </button>
          </div>
        </div>
      </div>

      {selected && <PnmPanel p={selected} s={s} top={top} rooms={rooms} onClose={() => setSel(null)} act={act} send={send} status={status} flag={flag} />}
      {page === 'chapter' && (
        <Sheet title="Chapter decisions" onClose={() => setPage(null)} left="Done">
          <div className="list">
            {!chapter.length && <div className="row"><div className="grow sub">Nobody is waiting on a chapter decision.</div></div>}
            {chapter.map((p) => (
              <div key={p.id} className="row">
                <Face p={p} size={44} />
                <div className="grow">{fullName(p)}<div className="sub">★ {fmt(p.avg)} from {p.n}{p.iv ? ` · interview ${p.iv.outcome}` : ''}</div></div>
                {top && <><button className="pill-btn good" onClick={() => status(p, 'bid')}>Bid</button><button className="pill-btn bad" onClick={() => status(p, 'walkout')}>Walk out</button></>}
              </div>
            ))}
          </div>
        </Sheet>
      )}
      {room && <RoomSheet room={room} s={s} byId={byId} queue={inRoom(room.id)} holding={holding} onClose={() => setRoomSel(null)} act={act} now={now} />}
      {page === 'brothers' && <Brothers onBack={() => setPage(null)} />}
      {page === 'setup' && <Setup s={s} reload={reload} act={act} onBack={() => setPage(null)} />}
    </div>
  );
}

function RoomSheet({ room, s, byId, queue, holding, onClose, act, now }) {
  const team = s.roles.filter((r) => r.room === room.id);
  const names = (role) => team.filter((r) => r.role === role).map((r) => r.name + (r.lead ? ' (lead)' : '')).join(', ') || 'Nobody yet';
  const label = { queued: 'Waiting', fetching: 'Runner is bringing him', active: 'In the interview', rating: 'Being rated' };
  return (
    <Sheet title={roomTitle(room)} onClose={onClose} left="Done">
      {room.use === 'holding' ? (
        <div className="list">
          {!holding.length && <div className="row"><div className="grow sub">Nobody is holding.</div></div>}
          {holding.map((p) => <div key={p.id} className="row"><Face p={p} size={44} /><div className="grow">{fullName(p)}</div></div>)}
        </div>
      ) : room.use === 'bell' ? <div className="empty">The bell rings here every 20 minutes for everyone in the holding room.</div> : (
        <>
          <div className="list">
            <div className="row"><div className="grow">Interviewers</div><span className="val">{names('interviewer')}</span></div>
            <div className="row"><div className="grow">Runner</div><span className="val">{names('runner')}</span></div>
          </div>
          <div className="list-title">Queue</div>
          <div className="list">
            {!queue.length && <div className="row"><div className="grow sub">Empty. Drag a PNM onto this room.</div></div>}
            {queue.map((q) => (
              <div key={q.id} className="row">
                <Face p={byId.get(q.pnm_id)} size={44} />
                <div className="grow">{fullName(byId.get(q.pnm_id))}<div className="sub">{label[q.state]}{q.state === 'active' ? ` · ${clock(secsSince(q.started_at, now))}` : ''}</div></div>
                {(q.state === 'queued' || q.state === 'fetching') && <button className="pill-btn" onClick={() => act(`/api/rush/queue/${q.id}`, undefined, 'DELETE')}>Remove</button>}
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

// Everything an admin knows about one PNM, and everything he can do with him.
function PnmPanel({ p, s, top, rooms, onClose, act, send, status, flag }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api(`/api/rush/pnms/${p.id}`), [p.id, p.n, p.notes, p.looks_n]);
  const [confirm, setConfirm] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const assigned = s.assignments.filter((a) => a.pnm === p.id);
  const looks = (value) => act(`/api/rush/pnms/${p.id}/looks`, { value }, 'PUT').then(reload);
  const where = p.q ? `${roomTitle(s.layout.find((r) => r.id === p.q.room))} queue` : STATUS_LABEL[p.st];
  const go = (fn) => { fn(); onClose(); };
  return (
    <Sheet title={fullName(p)} onClose={onClose} left="Done" full>
      <div className="rpanel-top">
        <Face p={p} big size={132} />
        <div>
          <div className="rname-xl">{fullName(p)}</div>
          <div className="sub">{[p.hometown, p.major, p.grad].filter(Boolean).join(' · ')}</div>
          <div className="sub">{[p.phone, p.ig && `@${p.ig}`, p.hs].filter(Boolean).join(' · ')}</div>
          <div className="rpanel-stats"><b>★ {fmt(p.avg)}</b> from {p.n}{p.n > 1 ? ` (${p.lo}–${p.hi})` : ''} · <span className="rpill">{where}</span>{p.house && <span className="rpill good">In the house</span>}</div>
        </div>
      </div>

      {p.flag && <div className={cls('rnote', p.flag === 'interview' && 'good')}><span><i className={cls('rflag', p.flag)}>⚑</i> {p.flag_by} suggests {p.flag === 'interview' ? 'sending him to an interview' : 'walking him out'}.</span>
        <button className="pill-btn" onClick={() => flag(p, '')}>{top ? 'Dismiss' : 'Clear'}</button></div>}
      <div className="list-title">{top ? 'Send him' : 'Suggest to the top admins'}</div>
      <div className="rbtns">
        {!top && p.st === 'active' && !p.q && p.flag !== 'interview' && <button className="pill-btn good" onClick={() => go(() => flag(p, 'interview'))}>⚑ Suggest an interview</button>}
        {!top && p.st === 'active' && p.flag !== 'walkout' && <button className="pill-btn bad" onClick={() => go(() => flag(p, 'walkout'))}>⚑ Suggest a walk-out</button>}
        {top && ['active', 'decision', 'chapter'].includes(p.st) && (!p.q || p.q.state === 'queued') && rooms.map((r) => (
          <button key={r.id} className="pill-btn" onClick={() => go(() => send(r, p.id))}>{roomTitle(r)}</button>
        ))}
        {top && !['bid', 'holding', 'accepted'].includes(p.st) && <button className="pill-btn good" onClick={() => go(() => status(p, 'bid'))}>Give a bid</button>}
        {top && ['active', 'decision'].includes(p.st) && <button className="pill-btn" onClick={() => go(() => status(p, 'chapter'))}>Chapter decision</button>}
        {top && !['walkout', 'walked_out'].includes(p.st) && <button className="pill-btn bad" onClick={() => go(() => status(p, 'walkout'))}>Walk out</button>}
        {p.st === 'bid' && <button className="pill-btn" onClick={() => go(() => status(p, 'holding'))}>Accepted, in holding</button>}
        {p.st !== 'active' && <button className="pill-btn" onClick={() => go(() => status(p, 'active'))}>Back to rushing</button>}
        <button className="pill-btn" onClick={() => setAssigning(true)}>Assign a brother</button>
      </div>
      {assigned.length > 0 && (
        <div className="chips rtags">{assigned.map((a) => (
          <button key={a.user} className="chip" onClick={() => act('/api/rush/assign', { pnm_id: p.id, user_id: a.user, active: false })}>{a.name} ✕</button>
        ))}</div>
      )}

      <div className="list-title">Looks (only admins see this){p.looks != null ? ` · average ${fmt(p.looks, 1)} from ${p.looks_n}` : ''}</div>
      <div className="rlooks">{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <button key={n} className={p.my_looks === n ? 'on' : ''} onClick={() => looks(n)}>{n}</button>)}</div>

      {p.tags.length > 0 && (<>
        <div className="list-title">Interests (tap to remove one)</div>
        <div className="chips rtags">{p.tags.map((t) => <button key={t} className="chip" onClick={() => act(`/api/rush/pnms/${p.id}/hide-interest`, { tag: t })}>{t} ✕</button>)}</div>
      </>)}

      {!data ? <Spinner /> : (<>
        {data.interviews.length > 0 && (<>
          <div className="list-title">Interviews</div>
          <div className="list">{data.interviews.map((i) => (
            <div key={i.id} className="row"><div className="grow">{roomTitle(s.layout.find((r) => r.id === i.room))}<div className="sub">{i.votes || i.outcome || i.state}</div></div><span className="val">{i.outcome}</span></div>
          ))}</div>
        </>)}
        <div className="list-title">Ratings · {data.ratings.length}</div>
        <div className="list">
          {!data.ratings.length && <div className="row"><div className="grow sub">No ratings yet.</div></div>}
          {data.ratings.map((r) => <div key={r.user_id} className="row"><div className="grow">{r.name}</div><span className="val">{'★'.repeat(r.value)}</span></div>)}
        </div>
        <div className="list-title">Notes · {data.comments.length}</div>
        <div className="list">
          {!data.comments.length && <div className="row"><div className="grow sub">No notes yet.</div></div>}
          {data.comments.map((c) => <div key={c.user_id} className="row"><div className="grow"><div className="sub">{c.name}</div><div className="selectable" style={{ whiteSpace: 'pre-wrap' }}>{c.body}</div></div></div>)}
        </div>
      </>)}
      <button className="btn danger" onClick={() => setConfirm(true)}>Delete this PNM</button>
      {confirm && <ActionSheet title={`Delete ${fullName(p)}? His ${p.n} ratings and ${p.notes} notes go with him. A top admin can restore him from Setup.`} onClose={() => setConfirm(false)}
        options={[{ label: `Delete ${p.first}`, destructive: true, onClick: () => go(() => act(`/api/rush/pnms/${p.id}`, undefined, 'DELETE').then(() => toast(`${p.first} deleted`))) }]} />}
      {assigning && <AssignSheet p={p} onClose={() => setAssigning(false)} act={act} />}
    </Sheet>
  );
}

function AssignSheet({ p, onClose, act }) {
  const { data } = useLoad(() => api('/api/rush/brothers'), []);
  const [q, setQ] = useState('');
  const list = (data || []).filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Sheet title={`Who should meet ${p.first}?`} onClose={onClose}>
      <input className="rsearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brothers" autoFocus />
      {!data ? <Spinner /> : (
        <div className="list">{list.map((b) => (
          <button key={b.id} className="row" onClick={() => { act('/api/rush/assign', { pnm_id: p.id, user_id: b.id }); onClose(); }}>
            <div className="grow">{b.name}</div><span className="val">{b.seen ? 'here' : ''}</span>
          </button>
        ))}</div>
      )}
    </Sheet>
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

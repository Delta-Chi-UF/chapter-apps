import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, Sheet, ActionSheet, Spinner, useLoad } from '../../ui.jsx';
import { isAdminRole, roomTitle, STATUS_LABEL } from '../../../../shared/rush.js';
import { sortedRooms } from './Rooms.jsx';
import { useOutbox, rateLocal, myRating, unsent, refreshRush } from './data.js';
import { Face, StarLine, ProfileFacts, PhotoViewer, fullName, fmt, holdUntil } from './parts.jsx';

const TONE = { waiting: '#6ee7b7', accepted: '#6ee7b7', holding: '#93c5fd', walked_out: '#fb7185', walkout: '#fb7185', decision: '#fbbf24', chapter: '#fbbf24', bid: '#6ee7b7', declined: '#9aa4b2' };

// One PNM, for everyone. Brothers: photo, facts, their own stars and note. Admins add ratings by name, looks, suggestions;
// top admins add the star, the contact and every decision. The walk-out committee sees ratings and suggests walk-outs.
export default function Profile({ p, s, onBack, reload }) {
  const { toast } = useApp();
  const box = useOutbox();
  const me = s.me, adm = isAdminRole(me.role), top = me.role === 'top', walk = me.role === 'walkout';
  const seesRatings = adm || walk;
  const [photo, setPhoto] = useState(false);
  const [pre, setPre] = useState(!s.night);
  const [pick, setPick] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const { data, reload: again } = useLoad(() => (seesRatings ? api(`/api/rush/pnms/${p.id}`) : Promise.resolve(null)), [p.id, p.n, p.pre_n, p.notes, p.looks_n]);
  const [note, setNote] = useState(p.note || '');
  const v = myRating(p, box);
  const canRate = s.night > 0 || adm;
  const act = (path, body, method = 'POST', msg) => api(path, { method, body })
    .then((r) => { if (msg) toast(msg); refreshRush(); reload && reload(); again(); return r; })
    .catch((e) => { toast(e.message, 'error'); refreshRush(); });
  const status = (st, after) => act(`/api/rush/pnms/${p.id}/status`, { status: st, from: p.st }, 'POST', `${p.first}: ${STATUS_LABEL[st]}`).then((r) => r && after && after());
  const flag = (f) => act(`/api/rush/pnms/${p.id}/flag`, { flag: f }, 'POST', f ? 'Sent to the top admins' : 'Suggestion cleared');
  const send = (room) => act('/api/rush/queue', { pnm_id: p.id, room: room.id }, 'POST', `${p.first} is queued for ${room.title || room.label}`);
  const saveNote = () => act(`/api/rush/pnms/${p.id}/comment`, { body: note }, 'PUT', 'Note saved');

  // Where he is right now, in words.
  const room = p.q && s.layout && s.layout.find((r) => r.id === p.q.room);
  const where = room ? [`${p.q.state === 'active' ? 'IN' : 'QUEUED ·'} ${(room.title || room.label).toUpperCase()}`, '#60a5fa']
    : adm ? (p.st !== 'active' ? [STATUS_LABEL[p.st].toUpperCase(), TONE[p.st]] : p.house ? ['IN THE HOUSE', '#9aa4b2'] : null)
      : p.st === 'accepted' ? ['ACCEPTED', TONE.accepted] : p.st === 'holding' ? ['HOLDING', TONE.holding] : p.st === 'walked_out' ? ['WALKED OUT', TONE.walked_out] : null;
  const avg = pre ? p.pre_avg : p.avg, n = pre ? p.pre_n : p.n;
  const ratings = data ? (pre ? data.pre : data.ratings) : [];
  const [all, setAll] = useState(false);
  const rooms = s.layout ? sortedRooms(s.layout) : [];
  const onFloor = ['active', 'decision', 'chapter'].includes(p.st);

  return (
    <Page title={fullName(p)} back="Back" onBack={onBack}>
      <div className="rxprof">
        <div className="rxhero">
          <img src={`/api/rush/pnms/${p.id}/photo?v=${p.pv}`} alt="" onClick={() => setPhoto(true)} />
          <button type="button" className="rxhero-btn l" aria-label="Back" onClick={onBack}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <button type="button" className="rxhero-btn r" aria-label="View photo full screen" onClick={() => setPhoto(true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg></button>
          <div className="rxhero-foot">
            <div style={{ flex: 1, minWidth: 0 }}>
              {where && <span className="rxpill" style={{ '--tone': where[1] }}>{where[0]}</span>}
              <h1>{fullName(p)}</h1>
              <div className="rxsub">{[p.ig && `@${p.ig}`, p.hometown, p.hs].filter(Boolean).join(' · ')}</div>
            </div>
            {seesRatings && <div className="rxavgbox"><span className="num">{fmt(avg)}</span><small>{n} rating{n === 1 ? '' : 's'}{pre ? ' · pre' : ''}</small></div>}
          </div>
        </div>

        <div className="rxprof-body">
          {adm && (
            <div className="rxtwo">
              {top ? <button type="button" className={`rxtoggle ${p.starred ? 'on' : ''}`} onClick={() => act(`/api/rush/pnms/${p.id}/star`, { on: !p.starred })}>{p.starred ? '★ Starred' : '☆ Star him'}</button>
                : <div className={`rxtoggle ${p.starred ? 'on' : ''}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{p.starred ? '★ Starred' : 'Not starred'}</div>}
              <button type="button" className={`rxtoggle blue ${pre ? 'on' : ''}`} onClick={() => setPre(!pre)} disabled={!s.night}>{pre ? 'Pre-rush view' : 'Pre-rush view: off'}</button>
            </div>
          )}

          {canRate && (<>
            <div className="lbl">{!s.night ? 'YOUR PRE-RUSH RATING' : 'YOUR RATING'}</div>
            <div className="rxstars">
              {[1, 2, 3, 4, 5].map((x) => <button key={x} type="button" className={x <= v ? 'on' : ''} aria-label={`${x} star${x > 1 ? 's' : ''}`} onClick={() => rateLocal(p.id, x)}>★</button>)}
            </div>
            {unsent(p, box) && <div className="rxwarn">Not sent yet. It sends itself when you have signal.</div>}
          </>)}
          {!canRate && <div className="rxwarn" style={{ marginTop: 12 }}>Rating opens when rush starts.</div>}

          {adm && (<>
            <div className="rxrow" style={{ marginTop: 18 }}>
              <span className="lbl">LOOKS · ADMINS ONLY</span>
              <span className="rxsub">Avg <span className="num">{fmt(p.looks)}</span> · {p.looks_n} admin{p.looks_n === 1 ? '' : 's'}</span>
            </div>
            <div className="rxlooks" style={{ marginTop: 8 }}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => <button key={x} type="button" className={p.my_looks === x ? 'on' : ''} onClick={() => act(`/api/rush/pnms/${p.id}/looks`, { value: x }, 'PUT')}>{x}</button>)}
            </div>
          </>)}

          {(top || p.contact) && (
            <div className="rxpanel" style={{ marginTop: 16 }}>
              <span className="lbl" style={{ marginTop: 0 }}>CONTACT</span>
              <div className="rxrow" style={{ alignItems: 'center' }}>
                <div style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>{p.contact || 'Nobody yet'}</div>
                {top && <button type="button" className="rxbtn ghost sm" onClick={() => setPick('contact')}>{p.contact ? 'Change' : 'Set'}</button>}
              </div>
              {top && <div className="rxwarn">Shows here only. Sends no notification.</div>}
            </div>
          )}

          {seesRatings && (<>
            <div className="lbl">{pre ? 'PRE-RUSH RATINGS' : 'RATINGS'} · {ratings.length}</div>
            {!data ? <Spinner /> : (
              <div className="rxlist">
                {!ratings.length && <div><span className="rxsub">No ratings yet.</span></div>}
                {(all ? ratings : ratings.slice(0, 5)).map((r) => <div key={r.user_id}><span>{r.name}</span><StarLine value={r.value} label={`${r.value} of 5`} /></div>)}
                {ratings.length > 5 && !all && <button type="button" className="rxbtn ghost sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} onClick={() => setAll(true)}>See all {ratings.length}</button>}
              </div>
            )}
          </>)}

          <label className="lbl" htmlFor={`note${p.id}`}>YOUR NOTE · ONLY YOU AND ADMINS SEE IT</label>
          <textarea id={`note${p.id}`} className="rxnote" rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          {note.trim() !== (p.note || '').trim() && <button type="button" className="rxbtn white" style={{ marginTop: 8 }} onClick={saveNote}>Save note</button>}

          {(adm || walk) && !top && onFloor && (
            <div className="rxtwo" style={{ marginTop: 16 }}>
              {adm && <button type="button" className="rxbtn amber" disabled={p.flag === 'interview'} onClick={() => flag('interview')}>Suggest interview</button>}
              <button type="button" className="rxbtn rose" disabled={p.flag === 'walkout'} onClick={() => flag('walkout')}>Suggest walk-out</button>
              {p.flag && <button type="button" className="rxbtn ghost" onClick={() => flag('')}>Clear suggestion</button>}
            </div>
          )}
          {adm && p.flag && <div className="rxwarn">{p.flag_by} suggests {p.flag === 'interview' ? 'an interview' : 'a walk-out'}.</div>}

          {top && (<>
            <div className="lbl">SEND HIM</div>
            <div className="rxsend">
              {onFloor && (!p.q || p.q.state === 'queued') && rooms.map((r) => <button key={r.id} type="button" className="rxbtn" disabled={!s.open} onClick={() => send(r)}>{r.title || roomTitle(r)}</button>)}
              {onFloor && <button type="button" className="rxbtn white" onClick={() => status('bid')}>Give a bid</button>}
              {['active', 'decision'].includes(p.st) && <button type="button" className="rxbtn" onClick={() => status('chapter')}>Chapter decision</button>}
              {onFloor && <button type="button" className="rxbtn red" onClick={() => status('walkout')}>Walk out</button>}
              {p.st === 'walkout' && <button type="button" className="rxbtn red" onClick={() => status('walked_out')}>He's walked out</button>}
              {p.st === 'bid' && <><button type="button" className="rxbtn" onClick={() => status('waiting')}>Accepted</button><button type="button" className="rxbtn" onClick={() => status('holding')}>Holding</button></>}
              {(p.st === 'holding' || p.st === 'waiting') && <button type="button" className="rxbtn" onClick={() => status('accepted')}>Accepted (rang in)</button>}
              {p.st === 'holding' && <button type="button" className="rxbtn" onClick={() => status('declined')}>He declined</button>}
              {p.st !== 'active' && <button type="button" className="rxbtn ghost" onClick={() => status('active')}>Back to the floor</button>}
              {p.flag && <button type="button" className="rxbtn ghost" onClick={() => flag('')}>Dismiss suggestion</button>}
            </div>
            {!s.open && onFloor && <div className="rxwarn">Rooms open when rush starts.</div>}
            {p.st === 'holding' && p.st_at && <div className="rxwarn">Holding until {holdUntil(p.st_at)}.</div>}
          </>)}

          {adm && data && (<>
            {data.interviews.length > 0 && (<>
              <div className="lbl">INTERVIEWS</div>
              <div className="rxlist">{data.interviews.map((i) => {
                const r = s.layout.find((x) => x.id === i.room);
                return <div key={i.id}><span>{r ? r.title || r.label : 'Room'}<small className="rxsub" style={{ display: 'block' }}>{i.votes || i.state}</small></span><span className="num">{i.outcome}</span></div>;
              })}</div>
            </>)}
            <div className="lbl">NOTES · {data.comments.length}</div>
            <div className="rxlist">
              {!data.comments.length && <div><span className="rxsub">No notes yet.</span></div>}
              {data.comments.map((c) => <div key={c.user_id}><span><small className="rxsub" style={{ display: 'block' }}>{c.name}</small><span className="selectable" style={{ whiteSpace: 'pre-wrap' }}>{c.body}</span></span></div>)}
            </div>
            {p.tags.length > 0 && (<>
              <div className="lbl">INTERESTS · TAP TO REMOVE ONE</div>
              <div className="chips rtags">{p.tags.map((t) => <button key={t} type="button" className="chip" onClick={() => act(`/api/rush/pnms/${p.id}/hide-interest`, { tag: t })}>{t} ✕</button>)}</div>
            </>)}
            <div className="rxtwo" style={{ marginTop: 12 }}>
              <button type="button" className="rxbtn ghost" onClick={() => setPick('assign')}>Ask a brother to meet him</button>
              <button type="button" className="rxbtn ghost" style={{ color: '#fb7185' }} onClick={() => setConfirm(true)}>Delete PNM</button>
            </div>
          </>)}

          <div className="lbl">ABOUT HIM</div>
          <ProfileFacts p={{ ...p, tags: adm ? [] : p.tags }} />
        </div>
      </div>
      {photo && <PhotoViewer p={p} onClose={() => setPhoto(false)} />}
      {pick && <BrotherPicker title={pick === 'contact' ? `Contact for ${p.first}` : `Who should meet ${p.first}?`} onClose={() => setPick(null)}
        onClear={pick === 'contact' && p.contact ? () => act(`/api/rush/pnms/${p.id}/contact`, { user_id: null }, 'PUT', 'Contact removed') : null}
        onPick={(b) => (pick === 'contact' ? act(`/api/rush/pnms/${p.id}/contact`, { user_id: b.id }, 'PUT', `${b.name} is his contact`)
          : act('/api/rush/assign', { pnm_id: p.id, user_id: b.id }, 'POST', `${b.name} was asked to meet him`))} />}
      {confirm && <ActionSheet title={`Delete ${fullName(p)}? His ratings and notes go with him. A top admin can restore him from Setup.`} onClose={() => setConfirm(false)}
        options={[{ label: `Delete ${p.first}`, destructive: true, onClick: () => act(`/api/rush/pnms/${p.id}`, undefined, 'DELETE', `${p.first} deleted`).then(onBack) }]} />}
    </Page>
  );
}

export function BrotherPicker({ title, onClose, onPick, onClear }) {
  const { data } = useLoad(() => api('/api/rush/brothers'), []);
  const [q, setQ] = useState('');
  const list = (data || []).filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Sheet title={title} onClose={onClose}>
      <input className="rsearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brothers" />
      {onClear && <button type="button" className="rxbtn ghost" style={{ width: '100%', marginBottom: 10 }} onClick={() => { onClear(); onClose(); }}>Remove the contact</button>}
      {!data ? <Spinner /> : (
        <div className="list">{list.map((b) => (
          <button key={b.id} type="button" className="row" onClick={() => { onPick(b); onClose(); }}>
            <div className="grow">{b.name}</div><span className="val">{b.seen ? 'here' : ''}</span>
          </button>
        ))}</div>
      )}
    </Sheet>
  );
}


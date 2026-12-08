import React, { useMemo, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, Spinner } from '../../ui.jsx';
import { useRush, useOutbox, myRating, unsent } from './data.js';
import { Card, StarLine, RxHead, Face, fullName, fmt, useNow, bellLeft, bellText, dayLabel, clockTime, holdUntil } from './parts.jsx';
import Profile from './Profile.jsx';
import PracticeBar from './Practice.jsx';
import Outreach from './Outreach.jsx';

// The Rush tab. Outreach committee members open to their outreach list except on a rush night (phase 12);
// top admins and launched brothers can switch to the PNMs.
export default function RushTab({ active }) {
  const { me } = useApp();
  const r = me.rush || {};
  const top = (r.real || r.role) === 'top';
  const canPnms = !!r.launched || top;
  const canOut = !!r.outreach || top;
  const [view, setView] = useState(null);
  const v = view || (canOut && (!canPnms || (r.outreach && !r.open)) ? 'out' : 'pnms');
  if (v === 'out' && canOut) return <Outreach active={active} onPnms={canPnms ? () => setView('pnms') : null} />;
  return <Rush active={active} onOutreach={canOut ? () => setView('out') : null} />;
}

// The PNMs tab every brother sees: photo cards with his own stars only, the full profile, and where everyone landed.
function Rush({ active, onOutreach }) {
  const { toast, go, goHome } = useApp();
  const { s, error, reload } = useRush(active, 15000);
  const box = useOutbox();
  const now = useNow();
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [landed, setLanded] = useState(false);
  const byId = useMemo(() => new Map((s ? s.pnms : []).map((p) => [p.id, p])), [s]);
  if (!s) return <div className="rxpage">{error ? <div className="rxempty">{error.message}</div> : <Spinner />}</div>;

  // Admins get real statuses from the server; this tab only ever uses the public ones.
  const pub = (p) => (p.st === 'waiting' || p.st === 'accepted' ? 'accepted' : p.st === 'holding' || p.st === 'walked_out' ? p.st : 'active');
  const walk = s.me.role === 'walkout';
  const text = q.trim().toLowerCase();
  // On a rush night: only the PNMs in the house, the ones to rate. Otherwise everyone who's been here and is still rushing.
  const pool = s.pnms.filter((p) => pub(p) === 'active' && (!s.open || p.house));
  const shown = pool.filter((p) => !text || `${p.first} ${p.last} ${p.ig || ''} ${p.hometown || ''} ${p.tags.join(' ')}`.toLowerCase().includes(text));
  const todo = s.assigned.map((id) => byId.get(id)).filter((p) => p && pub(p) === 'active' && !myRating(p, box));
  const walkouts = (s.walkouts || []).map((id) => byId.get(id)).filter(Boolean);
  const walked = (p) => api(`/api/rush/pnms/${p.id}/status`, { method: 'POST', body: { status: 'walked_out' } })
    .then(() => { toast(`${p.first} marked as walked out`); reload(); }).catch((e) => toast(e.message, 'error'));
  const left = bellLeft(s, now);
  const sub = s.open ? <>Night {s.night} · next bell {s.bell && !s.bell.at ? 'paused at' : 'in'} <span className="num">{bellText(left)}</span></>
    : s.start_at ? `Starts ${dayLabel(s.start_at)} at ${clockTime(s.start_at)}` : s.night ? 'Between rush nights' : 'Pre-rush';
  const open = openId && byId.get(openId);

  return (
    <div className="rxpage">
      <RxHead title="Rush" sub={sub} onBack={goHome}
        right={<button type="button" className="rxsq" aria-label="Accepted, holding and walked out" onClick={() => setLanded(true)}>···</button>} />
      <PracticeBar s={s} />
      {onOutreach && !s.open && <button type="button" className="rnote" style={{ width: '100%', textAlign: 'left' }} onClick={onOutreach}>Outreach lists ›</button>}
      {!s.launched && !s.practice && <button type="button" className="rnote warn" style={{ width: '100%', textAlign: 'left' }} onClick={() => go('rush-job')}>Rush is private: only top admins can see it. Set it up on the Board, then launch it. ›</button>}

      {walk && (
        <div className="rxpanel">
          <h2 className="num">WALK OUT NOW</h2>
          {!walkouts.length && <div className="rxsub" style={{ marginTop: 6 }}>Nobody right now. You'll get a notification.</div>}
          {walkouts.map((p) => (
            <div key={p.id} className="rxact-item">
              <Face p={p} />
              <div className="grow"><button type="button" className="rxact-who" onClick={() => setOpenId(p.id)}>{fullName(p)}</button><div className="rxact-note red">On the walk-out list</div></div>
              <button type="button" className="rxbtn red sm" onClick={() => walked(p)}>Walked out</button>
            </div>
          ))}
        </div>
      )}

      {todo.length > 0 && (
        <button type="button" className="rxbring" style={{ textAlign: 'left' }} onClick={() => setOpenId(todo[0].id)}>
          <div className="rxjob-k" style={{ color: '#93c5fd' }}>GO MEET{todo.length > 1 ? ` · 1 OF ${todo.length}` : ''}</div>
          <div className="rxperson"><Face p={todo[0]} /><div><h1>{fullName(todo[0])}</h1><div className="rxsub">{[todo[0].hometown, ...todo[0].tags.slice(0, 2)].filter(Boolean).join(', ')}</div><div className="rxsub">Rate him after you talk.</div></div></div>
        </button>
      )}

      <label className="rxsearch">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, Instagram, interest" aria-label="Search PNMs" />
      </label>
      <div className="rxrow">
        <span className="lbl">{s.open ? 'IN THE HOUSE' : 'PNMS'} · {pool.length}</span>
        <span className="rxsub" style={{ fontSize: 13 }}>{s.night || ['top', 'admin'].includes(s.me.role) ? 'Your stars show on each card' : 'Rating opens when rush starts'}</span>
      </div>
      {!pool.length ? <div className="rxempty">{s.open ? 'Nobody has signed in tonight yet.' : "No PNMs yet. They show up here after they sign in at the door."}</div> : (
        <div className="rxgrid">
          {shown.map((p) => (
            <Card key={p.id} p={p} onClick={() => setOpenId(p.id)} className={unsent(p, box) ? 'unsent' : ''} badge={walk && p.avg != null ? fmt(p.avg) : undefined}>
              <StarLine value={myRating(p, box)} />
            </Card>
          ))}
        </div>
      )}
      {pool.length > 0 && !shown.length && <div className="rxempty">Nobody matches.</div>}

      {landed && <Landed s={s} onBack={() => setLanded(false)} onOpen={(id) => setOpenId(id)} />}
      {open && <Profile p={open} s={s} onBack={() => setOpenId(null)} reload={reload} />}
    </div>
  );
}

const LANDED = {
  accepted: { label: 'Accepted', tone: 'good', tag: 'ACCEPTED', blurb: 'Took his bid. Newest first.' },
  holding: { label: 'Holding', tone: 'hold', tag: 'HOLDING', blurb: 'Has his bid, looking at other houses until the end of the week.' },
  walked_out: { label: 'Walked out', tone: 'red', tag: 'WALKED OUT', blurb: 'Walked out by the top admins.' },
};
// Where each PNM landed: Accepted, Holding, Walked out. Full lists, color coded. Admins see when it happened.
export function Landed({ s, onBack, onOpen, start = 'accepted' }) {
  const [tab, setTab] = useState(start);
  const adm = s.me.role === 'top' || s.me.role === 'admin';
  const pub = (p) => (p.st === 'waiting' || p.st === 'accepted' ? 'accepted' : p.st);
  const of = (k) => s.pnms.filter((p) => pub(p) === k).sort((a, b) => (b.st_at || '').localeCompare(a.st_at || '') || b.id - a.id);
  const cur = LANDED[tab], list = of(tab);
  const blurb = tab === 'holding' && adm && list[0] && list[0].st_at ? `Has his bid, looking at other houses. Until ${holdUntil(list[0].st_at)}.` : cur.blurb;
  return (
    <Page title="Where they landed" back="Back" onBack={onBack}>
      <div className="rxpage" style={{ padding: 0, background: 'none', height: 'auto' }}>
        <div className="rxhead"><h1 className="num rxtitle" style={{ fontSize: 28 }}>WHERE THEY LANDED</h1></div>
        <div role="tablist" className="rxcounts" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          {Object.entries(LANDED).map(([k, x]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? { accepted: 'g', holding: 'b', walked_out: 'r' }[k] : ''}
              style={{ minHeight: 60, border: `1px solid ${tab === k ? 'currentColor' : '#2c3544'}`, borderRadius: 12 }} onClick={() => setTab(k)}>
              <span className="num">{of(k).length}</span><small>{x.label}</small>
            </button>
          ))}
        </div>
        <div className="rxsub">{blurb}</div>
        {!list.length ? <div className="rxempty">Nobody yet.</div> : (
          <div className="rxgrid">
            {list.map((p) => <Card key={p.id} p={p} tone={cur.tone} tag={cur.tag} onClick={() => onOpen(p.id)}
              sub={adm && p.st_at ? `${p.st === 'waiting' ? 'Waiting room · ' : ''}${dayLabel(p.st_at)} · ${clockTime(p.st_at)}` : p.hometown || ' '} />)}
          </div>
        )}
      </div>
    </Page>
  );
}

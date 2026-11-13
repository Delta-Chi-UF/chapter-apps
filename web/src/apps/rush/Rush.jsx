import React, { useMemo, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Screen, Page, Sheet, Segmented, Spinner } from '../../ui.jsx';
import { useRush, useOutbox, rateLocal, myRating, unsent } from './data.js';
import { Face, Stars, ProfileFacts, fullName } from './parts.jsx';
import PracticeBar from './Practice.jsx';

// The PNMs tab every brother sees: faces, names and profiles, his own stars and his own note. Never anyone else's.
export default function Rush({ active }) {
  const { toast, go } = useApp();
  const { s, error, reload } = useRush(active, 15000);
  const box = useOutbox();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [rateId, setRateId] = useState(null);

  const byId = useMemo(() => new Map((s ? s.pnms : []).map((p) => [p.id, p])), [s]);
  if (!s) return <Screen title="Rush" right={<BellButton />}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;

  // Admins get real statuses from the server; this tab only ever shows the two a brother may know.
  const pub = (p) => (p.st === 'holding' || p.st === 'accepted' ? 'accepted' : p.st === 'walked_out' ? 'walked_out' : 'active');
  const mineOf = (p) => myRating(p, box);
  const text = q.trim().toLowerCase();
  const shown = s.pnms.filter((p) =>
    (filter === 'all' || (filter === 'house' && p.house) || (filter === 'todo' && !mineOf(p) && pub(p) === 'active')) &&
    (!text || `${p.first} ${p.last} ${p.hometown || ''} ${p.ig || ''} ${p.tags.join(' ')}`.toLowerCase().includes(text)));
  const strip = s.pnms.filter((p) => p.house && pub(p) === 'active' && !mineOf(p));
  const todo = s.assigned.map((id) => byId.get(id)).filter((p) => p && pub(p) === 'active' && !mineOf(p));
  const walkouts = (s.walkouts || []).map((id) => byId.get(id)).filter(Boolean);
  const walked = (p) => api(`/api/rush/pnms/${p.id}/status`, { method: 'POST', body: { status: 'walked_out' } })
    .then(() => { toast(`${p.first} marked as walked out`); reload(); }).catch((e) => toast(e.message, 'error'));
  const open = openId && byId.get(openId), rating = rateId && byId.get(rateId);

  return (
    <Screen title="Rush" right={<BellButton />}>
      <PracticeBar s={s} />
      {!s.launched && !s.practice && <button className="rnote" style={{ width: '100%', textAlign: 'left' }} onClick={() => go('rush-job')}>Rush is private: only top admins can see it. Set it up on the Board tab, then launch it. ›</button>}
      {s.me.role === 'walkout' && (
        <>
          <div className="list-title">Walk out now</div>
          <div className="list">
            {!walkouts.length && <div className="row"><div className="grow sub">Nobody right now. You'll get a notification.</div></div>}
            {walkouts.map((p) => (
              <div key={p.id} className="row">
                <Face p={p} size={64} />
                <div className="grow"><div className="rname-lg">{fullName(p)}</div><div className="sub">{p.hometown}</div></div>
                <button className="btn sm" onClick={() => walked(p)}>Walked out</button>
              </div>
            ))}
          </div>
        </>
      )}

      {todo.length > 0 && (
        <div className="rbanner">
          <Face p={todo[0]} size={96} />
          <div className="grow">
            <div className="sub">Go meet{todo.length > 1 ? ` · 1 of ${todo.length}` : ''}</div>
            <div className="rname-lg">{fullName(todo[0])}</div>
            <div className="sub">{[todo[0].hometown, ...todo[0].tags.slice(0, 2)].filter(Boolean).join(', ')}</div>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setRateId(todo[0].id)}>Rate him</button>
          </div>
        </div>
      )}

      {strip.length > 0 && (
        <>
          <div className="list-title">In the house, you haven't rated</div>
          <div className="rstrip">
            {strip.map((p) => (
              <button key={p.id} onClick={() => setRateId(p.id)}><Face p={p} size={68} /><span>{p.first}</span></button>
            ))}
          </div>
        </>
      )}

      {!s.pnms.length ? <div className="empty">{s.open ? 'No PNMs have signed in yet.' : "Rush hasn't started. PNMs show up here when they sign in at the door."}</div> : (
        <>
          <input className="rsearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, hometown or interest" />
          <Segmented value={filter} onChange={setFilter} options={[['all', `All ${s.pnms.length}`], ['house', 'In the house'], ['todo', 'Not rated']]} />
          <div className="rgrid">
            {shown.map((p) => {
              const v = mineOf(p), st = pub(p);
              return (
                <button key={p.id} className={cls('rcard', st)} onClick={() => setOpenId(p.id)}>
                  <Face p={p} />
                  {v > 0 && <span className={cls('rbadge', unsent(p, box) && 'unsent')}>★{v}</span>}
                  <span className="rcard-name">{fullName(p)}</span>
                  <span className="rcard-sub">{st === 'accepted' ? 'Bid accepted' : st === 'walked_out' ? 'Walked out' : p.hometown || ' '}</span>
                </button>
              );
            })}
          </div>
          {!shown.length && <div className="empty">Nobody matches.</div>}
        </>
      )}

      {open && <Profile p={open} box={box} onBack={() => setOpenId(null)} reload={reload} />}
      {rating && <RateSheet p={rating} box={box} onClose={() => setRateId(null)} reload={reload} />}
    </Screen>
  );
}

function useNote(p, reload, after) {
  const { toast } = useApp();
  const [note, setNote] = useState(p.note || '');
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api(`/api/rush/pnms/${p.id}/comment`, { method: 'PUT', body: { body: note } })
      .then(() => { toast('Note saved'); reload(); if (after) after(); })
      .catch((e) => toast(e.message, 'error')).finally(() => setBusy(false));
  };
  return { note, setNote, save, busy, changed: note.trim() !== (p.note || '').trim() };
}

const NOTE_HINT = 'What is he into? Sports, hobbies, where he is from. It fills in his Interests for every brother.';

function Profile({ p, box, onBack, reload }) {
  const n = useNote(p, reload);
  const v = myRating(p, box);
  return (
    <Page title={fullName(p)} back="PNMs" onBack={onBack}>
      <Face p={p} big className="rhero" />
      <div className="rcenter">
        <Stars value={v} onPick={(x) => rateLocal(p.id, x)} size={44} />
        <div className="sub">{unsent(p, box) ? 'Not sent yet. It sends itself when you have signal.' : v ? 'Your rating' : 'Tap to rate him'}</div>
      </div>
      <div className="list-title">Your note</div>
      <div className="list">
        <label className="row stack">
          <textarea value={n.note} onChange={(e) => n.setNote(e.target.value)} placeholder={NOTE_HINT} maxLength={2000} />
        </label>
      </div>
      {n.changed && <button className="btn" disabled={n.busy} onClick={n.save}>Save note</button>}
      <div style={{ height: 14 }} />
      <ProfileFacts p={p} />
    </Page>
  );
}

// One tap to rate, then a note he can skip.
function RateSheet({ p, box, onClose, reload }) {
  const [step, setStep] = useState(0);
  const n = useNote(p, reload, onClose);
  const v = myRating(p, box);
  return (
    <Sheet title={fullName(p)} onClose={onClose} left={step ? 'Skip' : 'Cancel'} right={step ? 'Save' : undefined} onRight={n.save} rightDisabled={n.busy || !n.note.trim()}>
      <div className="rcenter">
        <Face p={p} size={150} />
        <Stars value={v} onPick={(x) => { rateLocal(p.id, x); setStep(1); }} size={48} />
      </div>
      {step === 1 && (
        <>
          <div className="list-title">Add a note</div>
          <div className="list"><label className="row stack"><textarea value={n.note} onChange={(e) => n.setNote(e.target.value)} placeholder={NOTE_HINT} maxLength={2000} autoFocus /></label></div>
        </>
      )}
    </Sheet>
  );
}

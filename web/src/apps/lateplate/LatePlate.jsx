import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { ActionSheet, Icon, Sheet, Spinner } from '../../ui.jsx';
import { api, haptic } from '../../lib.js';
import { nyParts } from '../../../../shared/time.js';
import { DkPage, DkHead, DkLabel, DkEmpty, DkSeg, useLive, since } from '../rides/look.jsx';

// Late Plate: ask for a plate from today's lunch or dinner; whoever is in the kitchen marks it Saved.
// One list per New York day. Server: worker/apps/lateplate/lateplate.js.

const MEALS = [['lunch', 'Lunch'], ['dinner', 'Dinner']];
const mealNow = () => (nyParts(new Date()).h < 15 ? 'lunch' : 'dinner');
const first = (n) => (n || '').split(' ')[0];

function Face({ p }) {
  return p.photo_url ? <img className="dkavatar" src={p.photo_url} alt="" /> : <span className="dkavatar">{(p.name || '?')[0]}</span>;
}

export default function LatePlate({ active }) {
  const { toast } = useApp();
  const { data: d, error, set } = useLive('/api/lateplates', active, 20000);
  const [meal, setMeal] = useState(mealNow);
  const [asking, setAsking] = useState(false);
  const [menuFor, setMenuFor] = useState(null);
  const [busy, setBusy] = useState(null);

  const act = async (key, path, opts, ok) => {
    setBusy(key);
    try { set(await api(path, { method: 'POST', ...opts })); haptic(); if (ok) toast(ok); return true; }
    catch (e) { toast(e.message, 'error'); return false; }
    finally { setBusy(null); }
  };

  const list = d ? d[meal] : [];
  const waiting = list.filter((p) => p.status === 'waiting');
  const saved = list.filter((p) => p.status === 'ready');
  const allWaiting = d ? d.lunch.concat(d.dinner).filter((p) => p.status === 'waiting').length : 0;
  const mine = list.find((p) => p.mine);

  return (
    <DkPage foot={<button className="dkbig" onClick={() => setAsking(true)}>{mine && mine.status === 'waiting' ? 'Change my late plate' : '+ Request a Late Plate'}</button>}>
      <DkHead title="Late Plate" sub="Delta Chi · University of Florida" busy={allWaiting > 0}
        pill={d ? (allWaiting ? `${allWaiting} waiting for a plate` : 'All caught up') : 'Loading…'} />
      <div className="dkbody">
        <DkSeg options={MEALS} value={meal} onChange={(v) => { haptic(); setMeal(v); }} />
        {!d && !error && <Spinner />}
        {error && !d && <DkEmpty>{error.message}</DkEmpty>}
        {d && (
          <>
            <DkLabel n={waiting.length}>Needs a plate</DkLabel>
            {waiting.length === 0 && <DkEmpty>All clear. Nobody needs a late plate right now.</DkEmpty>}
            {waiting.map((p) => (
              <div key={p.id} className="dkcard live">
                <div className="dkcard-top">
                  <Face p={p} />
                  <div className="grow">
                    <div className="dkname">{p.name}{p.mine ? ' (you)' : ''}</div>
                    <div className="dkmeta">Asked {since(p.created_at)}</div>
                    {p.note && <div className="dknote">“{p.note}”</div>}
                  </div>
                  {p.mine && <button className="dkmore" aria-label="More" onClick={() => setMenuFor(p)}>···</button>}
                </div>
                <div className="dkbtns">
                  <button className="dkgo" disabled={!!busy} onClick={() => act(`s${p.id}`, `/api/lateplates/${p.id}/ready`, {}, p.mine ? 'Saved' : `Saved. ${first(p.name)} gets a push.`)}>
                    <Icon name="check" />{busy === `s${p.id}` ? 'Saving…' : 'Plate saved'}
                  </button>
                </div>
              </div>
            ))}

            {saved.length > 0 && (
              <>
                <DkLabel n={saved.length}>Saved</DkLabel>
                {saved.map((p) => (
                  <div key={p.id} className="dkcard">
                    <div className="dkcard-top">
                      <Face p={p} />
                      <div className="grow">
                        <div className="dkname">{p.name}{p.mine ? ' (you)' : ''}</div>
                        <div className="dkmeta">Saved{p.made_by ? ` by ${p.made_by}` : ''} {since(p.made_at)}</div>
                        {p.note && <div className="dknote">“{p.note}”</div>}
                      </div>
                      <button className="dkmore" aria-label="More" onClick={() => setMenuFor(p)}>···</button>
                    </div>
                    {p.mine && (
                      <div className="dkbtns">
                        <button className="dkgo" disabled={!!busy} onClick={() => act(`g${p.id}`, `/api/lateplates/${p.id}/picked`, {}, 'Enjoy')}>Got it</button>
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>

      {asking && <AskSheet meal={meal} mine={d ? { lunch: d.lunch.find((p) => p.mine), dinner: d.dinner.find((p) => p.mine) } : {}}
        onClose={() => setAsking(false)}
        onSend={async (m, note) => {
          if (await act('ask', '/api/lateplates', { body: { meal: m, note } }, `You're on the ${m} list`)) { setMeal(m); setAsking(false); }
        }} busy={busy === 'ask'} />}

      {menuFor && (
        <ActionSheet title={`${menuFor.name}'s plate`} onClose={() => setMenuFor(null)} options={[
          ...(menuFor.status === 'ready' ? [{ label: 'Not saved yet (put back on the list)', onClick: () => act(`u${menuFor.id}`, `/api/lateplates/${menuFor.id}/unready`, {}, 'Back on the list') }] : []),
          ...(menuFor.mine ? [{ label: 'Cancel my late plate', destructive: true, onClick: () => act(`c${menuFor.id}`, `/api/lateplates/${menuFor.id}`, { method: 'DELETE' }, 'Canceled') }] : []),
        ]} />
      )}
    </DkPage>
  );
}

function AskSheet({ meal: start, mine, onClose, onSend, busy }) {
  const [meal, setMeal] = useState(start);
  const had = mine[meal];
  const [note, setNote] = useState(had ? had.note : '');
  const pick = (m) => { setMeal(m); setNote(mine[m] ? mine[m].note : ''); };
  return (
    <Sheet title="Late plate" onClose={onClose}>
      <div className="dkform">
        <label className="dkf">Which meal</label>
        <DkSeg options={MEALS} value={meal} onChange={pick} />
        <label className="dkf" htmlFor="lp-note">Anything special?</label>
        <textarea id="lp-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Optional. No onions, extra rice, back by 9…" />
        {had && had.status === 'ready' && <p className="dkhint">Your {meal} plate is already saved. Asking again puts you back on the list.</p>}
        <button className="dkbig" disabled={busy} onClick={() => onSend(meal, note)}>{busy ? 'Sending…' : had ? 'Update my plate' : `Save me a ${meal} plate`}</button>
        <p className="dkhint">For today only. Whoever's in the kitchen marks it saved and you get a push.</p>
      </div>
    </Sheet>
  );
}

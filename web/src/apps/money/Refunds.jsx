import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, resizePhoto, haptic } from '../../lib.js';
import { Icon, PullRefresh, Screen, Segmented, Sheet, Spinner, SwipeRow, useLoad } from '../../ui.jsx';
import { fmtDate, todayKey } from '../../../../shared/time.js';
import { budgetColor, cents, PurchasePage, sum, termName, Tracker } from './shared.jsx';

// Money app › Refunds (the second tab, id 'requests' so old notification links land here; Dec 2026).
// Top: Request a refund (receipt first, then amount and what for, then the budget: three steps on one sheet).
// Approvers: Waiting on you, swipe right to approve, left to deny (a denial needs a reason, so it opens a sheet).
// The D: To pay back, swipe right for Paid and pick how in one tap (it remembers the last way).
// Everyone: his own requests, each with a Sent → Approved → Paid back tracker.
// Rules live in worker/apps/requests/requests.js: the D or an approver he names decides, nobody decides his own.

const LAST_HOW = 'dc-paid-how', LAST_BUDGET = 'dc-last-budget';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

export default function Refunds({ active }) {
  const { refreshMe, toast } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/requests'), [active]);
  const [send, setSend] = useState(false);
  const [open, setOpen] = useState(null);
  const [deny, setDeny] = useState(null);
  const [pay, setPay] = useState(null);
  const refresh = () => { reload(); refreshMe(); return new Promise((r) => setTimeout(r, 700)); };
  const after = () => { reload(); refreshMe(); };
  const approve = async (r) => {
    try { await api(`/api/receipts/${r.id}/decide`, { method: 'POST', body: { approve: true } }); toast(`Approved ${r.user_name.split(' ')[0]}'s ${cents(r.cost_cents)}`); after(); }
    catch (e) { toast(e.message, 'error'); throw e; }
  };
  const owed = d ? sum(d.mine.filter((r) => r.status === 'approved' && r.method === 'personal'), 'cost_cents') : 0;
  return (
    <Screen title="Refunds" right={<BellButton />}>
      <PullRefresh onRefresh={refresh}>
        <div className="rq m">
          {error ? <div className="empty">{error.message}</div> : !d ? <Spinner /> : (
            <>
              <button className="m-cta press" onClick={() => setSend(true)} disabled={!d.budget_names.length}>
                <span className="m-cta-icon"><Icon name="camera" /></span>
                <span className="grow"><b>Request a refund</b><span>Snap the receipt, say what it was for.</span></span>
                <Icon name="right" className="chev" />
              </button>
              {!d.budget_names.length && <p className="m-foot">No budgets are set up for {termName(d.term)} yet, so there's nothing to charge it to.</p>}

              {d.waiting.length > 0 && (
                <>
                  <div className="m-head"><h3>Waiting on you <span className="m-count">{d.waiting.length}</span></h3></div>
                  <div className="list">
                    {d.waiting.map((r) => (
                      <SwipeRow key={r.id}
                        right={{ label: 'Approve', icon: 'check', tone: 'good', run: () => approve(r) }}
                        left={{ label: 'Deny', icon: 'x', tone: 'bad', keep: true, run: () => setDeny(r) }}>
                        <ReqLine r={r} who onOpen={() => setOpen(r)} />
                      </SwipeRow>
                    ))}
                  </div>
                  <p className="m-foot">Swipe right to approve, left to deny. Tap one to see the receipt first.</p>
                </>
              )}

              {d.reimburse.length > 0 && (
                <>
                  <div className="m-head"><h3>To pay back <span className="m-count">{cents(sum(d.reimburse, 'cost_cents'))}</span></h3></div>
                  <div className="list">
                    {d.reimburse.map((r) => d.me.pays ? (
                      <SwipeRow key={r.id} right={{ label: 'Paid', icon: 'money', tone: 'good', keep: true, run: () => setPay(r) }}>
                        <ReqLine r={r} who onOpen={() => setOpen(r)} />
                      </SwipeRow>
                    ) : <ReqLine key={r.id} r={r} who onOpen={() => setOpen(r)} />)}
                  </div>
                  <p className="m-foot">{d.me.pays ? 'Pay him back, then swipe right and pick how.' : 'The D pays these back and marks them paid.'}</p>
                </>
              )}

              <div className="m-head"><h3>Yours</h3>{owed > 0 && <span className="m-owed">{cents(owed)} coming to you</span>}</div>
              {!d.mine.length ? (
                <div className="m-empty"><p>Bought something for the chapter with your own money? Request it back here.</p></div>
              ) : (
                <div className="m-mine">
                  {d.mine.map((r) => (
                    <button key={r.id} className="m-req press" onClick={() => setOpen(r)} style={{ '--c': budgetColor(r.budget_name) }}>
                      <div className="m-req-head">
                        <div className="grow"><div className="m-line-title">{r.item}</div><div className="sub"><span className="m-dot" /> {r.budget_name || 'No budget'} · {fmtDate(r.purchased_on, { dow: false })}</div></div>
                        <span className="m-line-amt">{cents(r.cost_cents)}</span>
                      </div>
                      <Tracker r={r} />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </PullRefresh>
      {send && d && <RequestSheet d={d} onClose={() => setSend(false)} onSent={() => { setSend(false); after(); }} />}
      {open && d && <PurchasePage back="Refunds" r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); after(); }} />}
      {deny && <DenySheet r={deny} onClose={() => setDeny(null)} onDone={() => { setDeny(null); after(); }} />}
      {pay && d && <PaySheet r={pay} d={d} onClose={() => setPay(null)} onDone={() => { setPay(null); after(); }} />}
    </Screen>
  );
}

function ReqLine({ r, who, onOpen }) {
  return (
    <button className="row m-line" onClick={onOpen} style={{ '--c': budgetColor(r.budget_name) }}>
      <span className="m-avatar">{(who ? r.user_name : r.budget_name || '?').slice(0, 1).toUpperCase()}</span>
      <div className="grow">
        <div className="m-line-title">{r.item}</div>
        <div className="sub">{who ? `${r.user_name} · ` : ''}{r.budget_name || 'No budget'} · {r.method === 'personal' ? 'own money' : 'chapter card'}{r.has_photo ? '' : ' · no receipt'}</div>
      </div>
      <span className="m-line-amt">{cents(r.cost_cents)}</span>
    </button>
  );
}

// Three steps on one sheet: receipt, then amount and what for, then the budget. The steps slide sideways.
function RequestSheet({ d, onClose, onSent }) {
  const { toast } = useApp();
  const [step, setStep] = useState(0);
  const [method, setMethod] = useState('personal');
  const [photo, setPhoto] = useState(null);
  const [cost, setCost] = useState('');
  const [item, setItem] = useState('');
  const [day, setDay] = useState(todayKey());
  const [budget, setBudget] = useState(() => {
    const last = Number(store.get(LAST_BUDGET));
    return d.budget_names.some((b) => b.id === last) ? last : null;
  });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const costCents = Math.round(parseFloat(cost.replace(/[$,]/g, '')) * 100);
  const ok = [method === 'card' || !!photo, costCents > 0 && item.trim().length >= 2 && !!day, !!budget];
  const go = (n) => { haptic(); setStep(n); };
  const pick = (file) => resizePhoto(file, 1600).then((p) => { setPhoto(p); go(1); }, () => toast("Couldn't read that photo", 'error'));
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/receipts', { method: 'POST', body: { item, cost_cents: costCents, budget_id: budget, method, purchased_on: day, note, photo } });
      store.set(LAST_BUDGET, String(budget));
      toast(method === 'personal' ? 'Sent. You\'ll get a notification when it\'s approved.' : 'Logged for approval');
      onSent();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const names = [...d.budget_names].sort((a, b) => (b.id === budget) - (a.id === budget));
  return (
    <Sheet title={['Receipt', 'What was it?', 'Which budget?'][step]} onClose={onClose}
      left={step ? 'Back' : 'Cancel'} onLeft={step ? () => go(step - 1) : undefined}
      right={step < 2 ? 'Next' : busy ? 'Sending…' : 'Send'} rightDisabled={!ok[step] || busy}
      onRight={step < 2 ? () => go(step + 1) : send}>
      <div className="m-dots" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
      <div className="m-steps-wrap">
        <div className="m-steps" style={{ transform: `translateX(${-step * 100}%)` }}>
          <div className="m-step" aria-hidden={step !== 0}>
            <Segmented options={[['personal', 'My own money'], ['card', 'Chapter card']]} value={method} onChange={setMethod} />
            <label className={`rq-photo m-snap${photo ? ' on' : ''}`}>
              {photo ? <img src={photo} alt="Receipt" /> : <><Icon name="camera" size={34} /><span>Take a photo of the receipt</span></>}
              <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files[0] && pick(e.target.files[0])} />
            </label>
            {photo && <button className="link-btn" onClick={() => setPhoto(null)}>Retake</button>}
            {method === 'personal'
              ? <p className="m-foot">The D pays you back from this receipt, so it's required.</p>
              : !photo && <button className="link-btn" onClick={() => go(1)}>No receipt? Skip it</button>}
          </div>
          <div className="m-step" aria-hidden={step !== 1}>
            <label className="m-amount">
              <span className={cost ? '' : 'empty'}>${cost || '0'}</span>
              <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, '').replace(/(\.\d{0,2}).*$/, '$1'))} aria-label="Amount" />
            </label>
            <div className="list">
              <label className="row stack"><span className="sub">What it was for</span><input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Ice and cups for the mixer" maxLength={120} /></label>
              <label className="row"><span className="label">Bought on</span><input type="date" value={day} max={todayKey()} onChange={(e) => setDay(e.target.value)} /></label>
            </div>
          </div>
          <div className="m-step" aria-hidden={step !== 2}>
            <div className="m-pick">
              {names.map((b) => (
                <button key={b.id} className={`m-pick-chip press${budget === b.id ? ' on' : ''}`} style={{ '--c': budgetColor(b.name) }} onClick={() => { haptic(); setBudget(b.id); }}>
                  <span className="m-dot" />{b.name}
                </button>
              ))}
            </div>
            <div className="list"><label className="row stack"><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else the D should know (optional)" maxLength={400} /></label></div>
            {budget && costCents > 0 && <p className="m-foot">{cents(costCents)} to {d.budget_names.find((b) => b.id === budget).name}. The D or an approver he names approves it.</p>}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

function DenySheet({ r, onClose, onDone }) {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const save = async () => {
    try { await api(`/api/receipts/${r.id}/decide`, { method: 'POST', body: { approve: false, note } }); toast('Denied'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={`Deny ${cents(r.cost_cents)}?`} onClose={onClose} right="Deny" onRight={save} rightDisabled={note.trim().length < 2}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{r.user_name} · {r.item}. He gets a notification with your reason.</p>
      <textarea className="input" rows={3} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why?" maxLength={200} />
    </Sheet>
  );
}

function PaySheet({ r, d, onClose, onDone }) {
  const { toast } = useApp();
  const [how, setHow] = useState(() => { const h = store.get(LAST_HOW); return d.paid_how.includes(h) ? h : ''; });
  const [note, setNote] = useState('');
  const save = async () => {
    try {
      await api(`/api/receipts/${r.id}/paid`, { method: 'POST', body: { how, note: note || undefined } });
      store.set(LAST_HOW, how); toast(`Marked paid back by ${how}`); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={`Pay ${r.user_name.split(' ')[0]} back ${cents(r.cost_cents)}`} onClose={onClose} right="Mark paid" onRight={save} rightDisabled={!how}>
      <div className="m-pick">
        {d.paid_how.map((h) => <button key={h} className={`m-pick-chip press${how === h ? ' on' : ''}`} onClick={() => { haptic(); setHow(h); }}>{h}</button>)}
      </div>
      <div className="list"><label className="row stack"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Check number or note (optional)" maxLength={120} /></label></div>
      <p className="muted small" style={{ margin: '0 4px' }}>He gets a notification.</p>
    </Sheet>
  );
}

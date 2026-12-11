import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, resizePhoto } from '../../lib.js';
import { ActionSheet, Icon, Page, Screen, Segmented, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { PeoplePicker } from '../calendar/Events.jsx';
import { fmtDate, todayKey } from '../../../../shared/time.js';
import BankPage from './Bank.jsx';
import './requests.css';

// Requests app › Budgets (Dec 2026; replaced Reimbursements; worker/apps/requests/requests.js and bank.js).
// Everyone: budget progress bars, the public spending list (date, amount, budget, what it was for), log a purchase
// (budget required; chapter card or his own money, and his own money needs a receipt), his own purchases and paybacks.
// The D and the approvers he names: approve or deny. The D: pay back, name approvers, the discrepancy queue.
// A, B and D: add and change budgets, every purchase with names, CSV.

export const cents = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
const STATUS = { pending: 'Waiting', approved: 'Approved', denied: 'Denied', paid: 'Paid back' };
const termName = (t) => `${t.endsWith('S') ? 'Spring' : 'Fall'} ${t.slice(0, 4)}`;

function Chip({ r }) {
  // His own money, approved but not paid yet: say so plainly.
  const label = r.status === 'approved' && r.method === 'personal' ? 'Approved, D to pay you' : STATUS[r.status];
  return <span className={`rq-chip ${r.status}`}>{label}</span>;
}

function PurchaseRow({ r, who, onOpen }) {
  return (
    <button className="row rq-row" onClick={() => onOpen(r)}>
      <div className="grow">
        <div className="rq-item">{r.item}</div>
        <div className="sub">{who ? `${r.user_name} · ` : ''}{r.budget_name || 'No budget'} · {r.method === 'personal' ? 'Own money' : r.method === 'card' ? 'Chapter card' : 'Other'} · {fmtDate(r.purchased_on, { dow: false })}</div>
        <Chip r={r} />
        {!r.has_photo && <span className="rq-chip none">No receipt</span>}
      </div>
      <span className="rq-amt">{cents(r.cost_cents)}</span>
    </button>
  );
}

function SpendRow({ s }) {
  return (
    <div className="row rq-row">
      <div className="grow"><div className="rq-item">{s.item}</div><div className="sub">{s.budget} · {fmtDate(s.date, { dow: false })}</div></div>
      <span className="rq-amt">{cents(s.amount_cents)}</span>
    </div>
  );
}

export function BudgetRow({ b, onClick }) {
  const pct = b.pct ?? 0;
  const level = pct >= 100 ? 'over' : pct >= 90 ? 'near' : '';
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="row rq-budget" onClick={onClick}>
      <div className="grow">
        <div className="rq-bhead"><span>{b.name}</span><span className={`rq-amt ${level}`}>{cents(b.spent_cents)} <span className="sub">of {cents(b.allocated_cents)}</span></span></div>
        <div className="rq-meter" role="progressbar" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}><i className={level} style={{ width: `${Math.min(100, pct)}%` }} /></div>
        <div className="sub">{b.remaining_cents >= 0 ? `${cents(b.remaining_cents)} left` : `${cents(-b.remaining_cents)} over`} · {pct}% used{b.pending_cents ? ` · ${cents(b.pending_cents)} waiting` : ''}</div>
      </div>
    </Tag>
  );
}

export default function Budgets({ active }) {
  const { refreshMe, toast } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/requests'), [active]);
  const [send, setSend] = useState(false);
  const [open, setOpen] = useState(null);
  const [page, setPage] = useState(null); // 'all' | 'spending' | 'bank' | 'approvers'
  const [budget, setBudget] = useState(null);
  const refresh = () => { reload(); refreshMe(); };
  const copy = async () => {
    try { const r = await api('/api/budgets/copy', { method: 'POST' }); toast(`Copied the ${termName(r.from)} budgets`); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const owed = d ? d.mine.filter((r) => r.status === 'approved' && r.method === 'personal').reduce((s, r) => s + r.cost_cents, 0) : 0;
  return (
    <Screen title="Budgets" right={<BellButton />}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !d ? <Spinner /> : (
          <>
            <button className="btn rq-send" onClick={() => setSend(true)} disabled={!d.budget_names.length}><Icon name="plus" size={20} />Log a purchase</button>
            {!d.budget_names.length && <p className="list-foot">No budgets are set up for {termName(d.term)} yet.</p>}

            {d.me.d && (
              <div className="list">
                <button className="row" onClick={() => setPage('bank')}><Icon name="flag" className="ico" /><div className="grow">Discrepancies<div className="sub">Bank vs. purchases. Only you see this.</div></div><Icon name="right" className="chev" /></button>
              </div>
            )}

            {d.waiting.length > 0 && (
              <>
                <div className="list-title">Waiting on you ({d.waiting.length})</div>
                <div className="list">{d.waiting.map((r) => <PurchaseRow key={r.id} r={r} who onOpen={setOpen} />)}</div>
              </>
            )}

            {d.reimburse.length > 0 && (
              <>
                <div className="list-title">To pay back ({d.reimburse.length} · {cents(d.reimburse.reduce((s, r) => s + r.cost_cents, 0))})</div>
                <div className="list">{d.reimburse.map((r) => <PurchaseRow key={r.id} r={r} who onOpen={setOpen} />)}</div>
                <p className="list-foot">{d.me.pays ? 'Pay him back, then open it and tap Paid back.' : 'The D pays these back and marks them paid.'}</p>
              </>
            )}

            <div className="list-title">{termName(d.term)} budgets</div>
            <div className="list">
              {!d.budgets.length && <div className="row"><div className="grow sub">No budgets yet this semester.</div></div>}
              {d.budgets.map((b) => <BudgetRow key={b.id} b={b} onClick={d.me.manages ? () => setBudget(b) : undefined} />)}
              {d.me.manages && <button className="row" onClick={() => setBudget({})}><Icon name="plus" className="ico" /><div className="grow rq-link">Add a budget</div></button>}
              {d.me.manages && !d.budgets.length && <button className="row" onClick={copy}><Icon name="repeat" className="ico" /><div className="grow rq-link">Copy last semester's budgets</div></button>}
              {d.me.manages && <button className="row" onClick={() => setPage('all')}><Icon name="list" className="ico" /><div className="grow">Every purchase and CSV</div><Icon name="right" className="chev" /></button>}
              {d.me.d && <button className="row" onClick={() => setPage('approvers')}><Icon name="users" className="ico" /><div className="grow">Who approves</div><Icon name="right" className="chev" /></button>}
            </div>
            <p className="list-foot">Spent counts approved purchases. Everyone in the chapter sees these bars.</p>

            <div className="list-title">Recent spending</div>
            <div className="list">
              {!d.spending.length && <div className="row"><div className="grow sub">Nothing approved yet this semester.</div></div>}
              {d.spending.map((s) => <SpendRow key={s.id} s={s} />)}
              <button className="row" onClick={() => setPage('spending')}><Icon name="list" className="ico" /><div className="grow">All spending</div><Icon name="right" className="chev" /></button>
            </div>
            <p className="list-foot">Shows the date, amount, budget and what it was for. Never who bought it.</p>

            <div className="list-title">Your purchases{owed ? ` · ${cents(owed)} owed to you` : ''}</div>
            <div className="list">
              {!d.mine.length && <div className="row"><div className="grow sub">None yet. Bought something for the chapter? Log it here.</div></div>}
              {d.mine.map((r) => <PurchaseRow key={r.id} r={r} onOpen={setOpen} />)}
            </div>
            <p className="list-foot">The D or an approver he names approves it. Paid with your own money? The D pays you back once it's approved.</p>
          </>
        )}
      </div>
      {send && d && <SendSheet d={d} onClose={() => setSend(false)} onSent={() => { setSend(false); refresh(); }} />}
      {open && <PurchasePage r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); refresh(); }} />}
      {page === 'all' && <AllPage onBack={() => { setPage(null); reload(); }} />}
      {page === 'spending' && <SpendingPage onBack={() => setPage(null)} />}
      {page === 'bank' && <BankPage onBack={() => { setPage(null); refresh(); }} />}
      {page === 'approvers' && <ApproversPage onBack={() => { setPage(null); reload(); }} />}
      {budget && <BudgetSheet b={budget} onClose={() => setBudget(null)} onDone={() => { setBudget(null); reload(); }} />}
    </Screen>
  );
}

function SendSheet({ d, onClose, onSent }) {
  const { toast } = useApp();
  const [f, setF] = useState({ item: '', cost: '', budget_id: '', method: '', purchased_on: todayKey(), note: '' });
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (o) => setF({ ...f, ...o });
  const costCents = Math.round(parseFloat(f.cost.replace(/[$,]/g, '')) * 100);
  const needPhoto = f.method === 'personal' && !photo;
  const ok = f.item.trim().length >= 2 && costCents > 0 && f.purchased_on && f.budget_id && f.method && !needPhoto;
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/receipts', { method: 'POST', body: { ...f, cost_cents: costCents, photo } });
      toast('Sent for approval');
      onSent();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Log a purchase" onClose={onClose} right={busy ? 'Sending…' : 'Send'} onRight={send} rightDisabled={busy || !ok}>
      <div className="list">
        <label className="row stack"><span className="sub">What it was for</span><input value={f.item} onChange={(e) => set({ item: e.target.value })} placeholder="Ice and cups for the mixer" maxLength={120} /></label>
        <label className="row"><span className="label">Cost</span><input inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value.replace(/[^\d.$,]/g, '') })} placeholder="$0.00" /></label>
        <label className="row"><span className="label">Budget</span>
          <select value={f.budget_id} onChange={(e) => set({ budget_id: e.target.value })}>
            <option value="" disabled>Pick one</option>
            {d.budget_names.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="row"><span className="label">Bought on</span><input type="date" value={f.purchased_on} max={todayKey()} onChange={(e) => set({ purchased_on: e.target.value })} /></label>
      </div>
      <div className="list-title">How you paid</div>
      <Segmented options={[['card', 'Chapter card'], ['personal', 'My own money']]} value={f.method} onChange={(v) => set({ method: v })} />
      <div className="list-title" style={{ marginTop: 14 }}>{f.method === 'personal' ? 'Receipt photo (required)' : 'Receipt photo, if you have one'}</div>
      <label className={`rq-photo small${photo ? ' on' : ''}`}>
        {photo ? <img src={photo} alt="Receipt" /> : <><Icon name="camera" size={24} /><span>Take or pick a photo</span></>}
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && resizePhoto(e.target.files[0], 1600).then(setPhoto, () => toast("Couldn't read that photo", 'error'))} />
      </label>
      {photo && <button className="link-btn" style={{ margin: '0 4px 8px' }} onClick={() => setPhoto(null)}>Remove photo</button>}
      {f.method === 'personal' && <p className="muted small" style={{ margin: '0 4px 8px' }}>Paid with your own money: add the receipt so the D can pay you back once it's approved.</p>}
      <div className="list" style={{ marginTop: 14 }}>
        <label className="row stack"><textarea value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="Anything else (optional)" maxLength={400} /></label>
      </div>
      <p className="muted small" style={{ margin: '0 4px' }}>The D or an approver he names approves it. Nothing is approved automatically.</p>
    </Sheet>
  );
}

function PurchasePage({ r, d, onBack, onChanged }) {
  const { me, toast } = useApp();
  const [deny, setDeny] = useState(false);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState(null);
  const [how, setHow] = useState('');
  const [payNote, setPayNote] = useState('');
  const mine = r.user_id === me.user.id;
  const [adding, setAdding] = useState(false);
  const addPhoto = async (file) => {
    setAdding(true);
    try { await api(`/api/receipts/${r.id}/photo`, { method: 'PUT', body: { photo: await resizePhoto(file, 1600) } }); toast('Receipt photo added'); onChanged(); }
    catch (e) { toast(e.message || "Couldn't read that photo", 'error'); } finally { setAdding(false); }
  };
  const canDecide = r.status === 'pending' && !mine && d && d.me.approves;
  const b = d && d.budgets && d.budgets.find((x) => x.id === r.budget_id);
  const after = b && r.status === 'pending' ? b.spent_cents + r.cost_cents : null;
  const run = async (path, body, msg, method = 'POST') => {
    try { await api(path, { method, body }); toast(msg); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title="Purchase" back="Budgets" onBack={onBack}>
      <div className="rq">
        {r.has_photo && <a href={`/api/receipts/${r.id}/photo`} target="_blank" rel="noopener noreferrer"><img className="rq-full" src={`/api/receipts/${r.id}/photo`} alt="Receipt" /></a>}
        {!r.has_photo && mine && r.status === 'pending' && (
          <label className="rq-photo small"><Icon name="camera" size={24} /><span>{adding ? 'Adding…' : 'Add the receipt photo'}</span>
            <input type="file" accept="image/*" hidden disabled={adding} onChange={(e) => e.target.files[0] && addPhoto(e.target.files[0])} /></label>
        )}
        <div className="rq-head"><div><div className="rq-item big">{r.item}</div><Chip r={r} />{!r.has_photo && <span className="rq-chip none">No receipt</span>}</div><div className="rq-amt big">{cents(r.cost_cents)}</div></div>
        <div className="list">
          <div className="row"><div className="grow">Logged by</div><span className="val">{r.user_name}</span></div>
          <div className="row"><div className="grow">Budget</div><span className="val">{r.budget_name || 'None'}</span></div>
          <div className="row"><div className="grow">Paid with</div><span className="val">{d.methods[r.method] || r.method}</span></div>
          <div className="row"><div className="grow">Bought on</div><span className="val">{fmtDate(r.purchased_on)}</span></div>
          {r.note && <div className="row stack"><span className="sub">Note</span><div>{r.note}</div></div>}
        </div>
        <div className="list-title">Approval</div>
        <div className="list">
          {r.approvals.map((a) => (
            <div key={a.key} className="row"><span className={`rq-key ${a.decision}`}>{a.key === 'AP' ? '✓' : a.key}</span>
              <div className="grow">{a.decision === 'approve' ? 'Approved' : 'Denied'} by {a.by}{a.note ? <div className="sub">{a.note}</div> : null}</div></div>
          ))}
          {r.status === 'pending' && <div className="row"><div className="grow sub">Waiting for the D or an approver.</div></div>}
          {r.method === 'personal' && r.status === 'approved' && <div className="row"><Icon name="clock" className="ico" /><div className="grow">Waiting for the D to pay {mine ? 'you' : 'him'} back</div></div>}
          {r.status === 'paid' && <div className="row"><Icon name="check" className="ico" /><div className="grow">Paid back{r.paid_how ? ` by ${r.paid_how}` : ''}{r.paid_by ? ` (${r.paid_by})` : ''}<div className="sub">{fmtDate(r.paid_at.slice(0, 10))}{r.paid_note ? ` · ${r.paid_note}` : ''}</div></div></div>}
        </div>
        {after !== null && canDecide && (
          <p className={`rq-warn${after > b.allocated_cents ? ' over' : after > b.allocated_cents * 0.9 ? ' near' : ''}`}>
            Approving puts {b.name} at {cents(after)} of {cents(b.allocated_cents)} ({b.allocated_cents ? Math.round((after / b.allocated_cents) * 100) : 0}%).</p>
        )}
        {canDecide && (
          <div className="btn-row">
            <button className="btn" onClick={() => run(`/api/receipts/${r.id}/decide`, { approve: true }, 'Approved')}>Approve</button>
            <button className="btn danger" onClick={() => setDeny(true)}>Deny</button>
          </div>
        )}
        {mine && r.status === 'pending' && <button className="btn danger" onClick={() => setAsk('back')}>Take back this purchase</button>}
        {d.me.pays && r.status === 'approved' && r.method === 'personal' && <button className="btn" onClick={() => setAsk('paid')}>Paid back {cents(r.cost_cents)}</button>}
      </div>
      {deny && (
        <Sheet title="Deny purchase" onClose={() => setDeny(false)} right="Deny" onRight={() => run(`/api/receipts/${r.id}/decide`, { approve: false, note }, 'Denied')} rightDisabled={note.trim().length < 2}>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>{r.user_name} gets a notification with your reason.</p>
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why?" maxLength={200} />
        </Sheet>
      )}
      {ask === 'back' && <ActionSheet title="Take back this purchase?" onClose={() => setAsk(null)} options={[{ label: 'Take it back', destructive: true, onClick: () => run(`/api/receipts/${r.id}`, undefined, 'Taken back', 'DELETE') }]} />}
      {ask === 'paid' && (
        <Sheet title={`Pay ${r.user_name.split(' ')[0]} back ${cents(r.cost_cents)}`} onClose={() => setAsk(null)} right="Mark paid" rightDisabled={!how}
          onRight={() => run(`/api/receipts/${r.id}/paid`, { how, note: payNote || undefined }, 'Marked paid back')}>
          <div className="list-title">How you paid him</div>
          <div className="list">
            {d.paid_how.map((h) => (
              <label key={h} className="row check-row"><div className="grow">{h}</div><input type="radio" name="how" checked={how === h} onChange={() => setHow(h)} /></label>
            ))}
          </div>
          <div className="list"><label className="row stack"><input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Check number or note (optional)" maxLength={120} /></label></div>
          <p className="muted small" style={{ margin: '0 4px' }}>He gets a notification.</p>
        </Sheet>
      )}
    </Page>
  );
}

// Everyone: a semester's budgets and every approved purchase (no names).
function SpendingPage({ onBack }) {
  const [term, setTerm] = useState('');
  const { data: a, error } = useLoad(() => api(`/api/requests/public${term ? `?term=${term}` : ''}`), [term]);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const list = a ? a.spending.filter((s) => (!only || s.budget === only) && (!q || `${s.item} ${s.budget}`.toLowerCase().includes(q.toLowerCase()))) : [];
  return (
    <Page title="Spending" back="Budgets" onBack={onBack}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : (
          <>
            <div className="list">
              <label className="row"><span className="label">Semester</span>
                <select value={a.term} onChange={(e) => { setTerm(e.target.value); setOnly(''); }}>{a.terms.map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select>
              </label>
            </div>
            {a.budgets.length > 0 && <div className="list">{a.budgets.map((b) => <BudgetRow key={b.id} b={b} onClick={() => setOnly(only === b.name ? '' : b.name)} />)}</div>}
            {only && <p className="list-foot">Showing {only}. <button className="link-btn" onClick={() => setOnly('')}>Show all</button></p>}
            <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search spending" />
            <div className="list">
              {!list.length && <div className="row"><div className="grow sub">Nothing here.</div></div>}
              {list.map((s) => <SpendRow key={s.id} s={s} />)}
            </div>
          </>
        )}
      </div>
    </Page>
  );
}

// A, B and D: every purchase with names.
function AllPage({ onBack }) {
  const [term, setTerm] = useState('');
  const [n, setN] = useState(0);
  const { data: a, error } = useLoad(() => api(`/api/requests/all${term ? `?term=${term}` : ''}`), [term, n]);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const { data: d, reload } = useLoad(() => api('/api/requests'), []);
  const list = a ? a.receipts.filter((r) => !q || `${r.item} ${r.user_name} ${r.budget_name || ''}`.toLowerCase().includes(q.toLowerCase())) : [];
  const spent = a ? a.budgets.reduce((s, b) => s + b.spent_cents, 0) : 0, alloc = a ? a.budgets.reduce((s, b) => s + b.allocated_cents, 0) : 0;
  return (
    <Page title="Every purchase" back="Budgets" onBack={onBack}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : (
          <>
            <div className="list">
              <label className="row"><span className="label">Semester</span>
                <select value={a.term} onChange={(e) => setTerm(e.target.value)}>{a.terms.map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select>
              </label>
              <div className="row"><div className="grow">Spent</div><span className="rq-amt">{cents(spent)} <span className="sub">of {cents(alloc)}</span></span></div>
              <a className="row" href={`/api/requests/csv?term=${a.term}`} download><Icon name="doc" className="ico" /><div className="grow rq-link">Download CSV</div></a>
            </div>
            {a.budgets.length > 0 && <div className="list">{a.budgets.map((b) => <BudgetRow key={b.id} b={b} onClick={() => setQ(b.name)} />)}</div>}
            <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search purchases" />
            <div className="list">
              {!list.length && <div className="row"><div className="grow sub">No purchases.</div></div>}
              {list.map((r) => <PurchaseRow key={r.id} r={r} who onOpen={setOpen} />)}
            </div>
          </>
        )}
      </div>
      {open && d && <PurchasePage r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); setN((x) => x + 1); }} />}
    </Page>
  );
}

// The D: who approves purchases besides him.
function ApproversPage({ onBack }) {
  const { toast } = useApp();
  const { data: a, error, reload } = useLoad(() => api('/api/budgets/approvers'), []);
  const [pick, setPick] = useState(false);
  const save = async (ids) => {
    setPick(false);
    try { await api('/api/budgets/approvers', { method: 'PUT', body: { user_ids: ids } }); toast('Approvers saved'); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title="Who approves" back="Budgets" onBack={onBack}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : (
          <>
            <div className="list-title">The D</div>
            <div className="list">{a.d.map((u) => <div key={u.id} className="row"><span className="rq-key approve">D</span><div className="grow">{u.name}</div></div>)}</div>
            <div className="list-title">Approvers you named</div>
            <div className="list">
              {!a.approvers.length && <div className="row"><div className="grow sub">Nobody yet. Only you approve.</div></div>}
              {a.approvers.map((u) => <div key={u.id} className="row"><span className="rq-key">✓</span><div className="grow">{u.name}</div></div>)}
              <button className="row" onClick={() => setPick(true)}><Icon name="edit" className="ico" /><div className="grow rq-link">Change approvers</div></button>
            </div>
            <p className="list-foot">Any one of these approves or denies a purchase. Nobody approves his own, so name at least one approver for yours. Nothing is approved automatically.</p>
          </>
        )}
      </div>
      {pick && a && <PeoplePicker title="Approvers" allowEmpty value={a.approvers.map((u) => u.id)} onClose={() => setPick(false)} onDone={save} />}
    </Page>
  );
}

function BudgetSheet({ b, onClose, onDone }) {
  const { toast } = useApp();
  const [name, setName] = useState(b.name || '');
  const [amt, setAmt] = useState(b.id ? String(b.allocated_cents / 100) : '');
  const [ask, setAsk] = useState(false);
  const c = Math.round(parseFloat(amt.replace(/[$,]/g, '')) * 100);
  const save = async () => {
    try {
      await api(b.id ? `/api/budgets/${b.id}` : '/api/budgets', { method: b.id ? 'PUT' : 'POST', body: { name, allocated_cents: c } });
      toast('Budget saved'); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async () => {
    try { await api(`/api/budgets/${b.id}`, { method: 'DELETE' }); toast('Budget removed'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={b.id ? b.name : 'Add a budget'} onClose={onClose} right="Save" onRight={save} rightDisabled={name.trim().length < 2 || !(c >= 0)}>
      <div className="list">
        <label className="row stack"><span className="sub">Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Social" maxLength={60} /></label>
        <label className="row"><span className="label">Amount for the semester</span><input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.$,]/g, ''))} placeholder="$0" /></label>
      </div>
      <p className="list-foot">Everyone in the chapter sees each budget's name, amount and how much is spent.</p>
      {b.id && <button className="btn danger" onClick={() => setAsk(true)}>Remove budget</button>}
      {ask && <ActionSheet title={`Remove ${b.name}? Its purchases keep the name. Undo from Edit history.`} onClose={() => setAsk(false)} options={[{ label: 'Remove', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, resizePhoto } from '../../lib.js';
import { ActionSheet, Icon, Page, Screen, Segmented, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { fmtDate, todayKey } from '../../../../shared/time.js';
import './requests.css';

// Requests app › Reimbursements (spring update phase 9, renamed in round 2; worker/apps/requests/requests.js).
// Everyone: request a reimbursement (receipt photo optional; he can add it later while it waits), see his own. B and D (A too over $100): approve. The D: pay back reimbursements.
// A, B and D: budgets with live totals, every receipt of a semester, CSV.

export const cents = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
const STATUS = { pending: 'Waiting', approved: 'Approved', denied: 'Denied', paid: 'Paid back' };
const termName = (t) => `${t.endsWith('S') ? 'Spring' : 'Fall'} ${t.slice(0, 4)}`;
const leftKeys = (r) => r.needs.filter((k) => !r.approvals.some((a) => a.key === k));

function Chip({ status }) {
  return <span className={`rq-chip ${status}`}>{STATUS[status]}</span>;
}

function ReceiptRow({ r, who, onOpen }) {
  return (
    <button className="row rq-row" onClick={() => onOpen(r)}>
      <div className="grow">
        <div className="rq-item">{r.item}</div>
        <div className="sub">{who ? `${r.user_name} · ` : ''}{r.budget_name || 'No budget'} · {fmtDate(r.purchased_on, { dow: false })}</div>
        <Chip status={r.status} />
        {!r.has_photo && <span className="rq-chip none">No receipt</span>}
        {r.status === 'pending' && <span className="sub rq-wait"> needs {leftKeys(r).join(', ')}</span>}
      </div>
      <span className="rq-amt">{cents(r.cost_cents)}</span>
    </button>
  );
}

export default function Receipts({ active }) {
  const { me, refreshMe } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/requests'), [active]);
  const [send, setSend] = useState(false);
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const [budget, setBudget] = useState(null);
  const { toast } = useApp();
  const refresh = () => { reload(); refreshMe(); };
  const copy = async () => {
    try { const r = await api('/api/budgets/copy', { method: 'POST' }); toast(`Copied the ${termName(r.from)} budgets`); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Screen title="Reimbursements" right={<BellButton />}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !d ? <Spinner /> : (
          <>
            <button className="btn rq-send" onClick={() => setSend(true)}><Icon name="plus" size={20} />Request a reimbursement</button>

            {d.waiting.length > 0 && (
              <>
                <div className="list-title">Waiting on you ({d.waiting.length})</div>
                <div className="list">{d.waiting.map((r) => <ReceiptRow key={r.id} r={r} who onOpen={setOpen} />)}</div>
              </>
            )}

            {d.reimburse.length > 0 && (
              <>
                <div className="list-title">To pay back ({d.reimburse.length} · {cents(d.reimburse.reduce((s, r) => s + r.cost_cents, 0))})</div>
                <div className="list">{d.reimburse.map((r) => <ReceiptRow key={r.id} r={r} who onOpen={setOpen} />)}</div>
                <p className="list-foot">{d.me.pays ? 'Pay him back, then open it and tap Paid back.' : 'The D pays these back and marks them paid.'}</p>
              </>
            )}

            {d.me.budgets && (
              <>
                <div className="list-title">{termName(d.term)} budgets</div>
                <div className="list">
                  {!d.budgets.length && <div className="row"><div className="grow sub">No budgets yet this semester.</div></div>}
                  {d.budgets.map((b) => <BudgetRow key={b.id} b={b} onClick={() => setBudget(b)} />)}
                  <button className="row" onClick={() => setBudget({})}><Icon name="plus" className="ico" /><div className="grow rq-link">Add a budget</div></button>
                  {!d.budgets.length && <button className="row" onClick={copy}><Icon name="repeat" className="ico" /><div className="grow rq-link">Copy last semester's budgets</div></button>}
                  <button className="row" onClick={() => setAll(true)}><Icon name="list" className="ico" /><div className="grow">Every request and CSV</div><Icon name="right" className="chev" /></button>
                </div>
                <p className="list-foot">Spent counts approved requests. Only A, B and D see budgets.</p>
              </>
            )}

            <div className="list-title">Your requests</div>
            <div className="list">
              {!d.mine.length && <div className="row"><div className="grow sub">None yet. Bought something for the chapter? Ask to be reimbursed here.</div></div>}
              {d.mine.map((r) => <ReceiptRow key={r.id} r={r} onOpen={setOpen} />)}
            </div>
            <p className="list-foot">B and D approve, and A too over $100. If you paid with your own money, the D pays you back once it's approved.</p>
          </>
        )}
      </div>
      {send && d && <SendSheet d={d} onClose={() => setSend(false)} onSent={() => { setSend(false); refresh(); }} />}
      {open && <ReceiptPage r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); refresh(); }} />}
      {all && <AllPage onBack={() => { setAll(false); reload(); }} />}
      {budget && <BudgetSheet b={budget} onClose={() => setBudget(null)} onDone={() => { setBudget(null); reload(); }} />}
    </Screen>
  );
}

function BudgetRow({ b, onClick }) {
  const pct = b.pct ?? 0;
  const level = pct >= 100 ? 'over' : pct >= 90 ? 'near' : '';
  return (
    <button className="row rq-budget" onClick={onClick}>
      <div className="grow">
        <div className="rq-bhead"><span>{b.name}</span><span className={`rq-amt ${level}`}>{cents(b.spent_cents)} <span className="sub">of {cents(b.allocated_cents)}</span></span></div>
        <div className="rq-meter"><i className={level} style={{ width: `${Math.min(100, pct)}%` }} /></div>
        <div className="sub">{b.remaining_cents >= 0 ? `${cents(b.remaining_cents)} left` : `${cents(-b.remaining_cents)} over`} · {pct}% used{b.pending_cents ? ` · ${cents(b.pending_cents)} waiting` : ''}</div>
      </div>
    </button>
  );
}

function SendSheet({ d, onClose, onSent }) {
  const { toast } = useApp();
  const [f, setF] = useState({ item: '', cost: '', budget_id: '', method: 'card', purchased_on: todayKey(), note: '' });
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (o) => setF({ ...f, ...o });
  const costCents = Math.round(parseFloat(f.cost.replace(/[$,]/g, '')) * 100);
  const ok = f.item.trim().length >= 2 && costCents > 0 && f.purchased_on;
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/receipts', { method: 'POST', body: { ...f, budget_id: f.budget_id || null, cost_cents: costCents, photo } });
      toast('Sent for approval');
      onSent();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Request a reimbursement" onClose={onClose} right={busy ? 'Sending…' : 'Send'} onRight={send} rightDisabled={busy || !ok}>
      <div className="list">
        <label className="row stack"><span className="sub">What it was for</span><input value={f.item} onChange={(e) => set({ item: e.target.value })} placeholder="Ice and cups for the mixer" maxLength={120} /></label>
        <label className="row"><span className="label">Cost</span><input inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value.replace(/[^\d.$,]/g, '') })} placeholder="$0.00" /></label>
        <label className="row"><span className="label">Budget</span>
          <select value={f.budget_id} onChange={(e) => set({ budget_id: e.target.value })}>
            <option value="">Not sure</option>
            {d.budget_names.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="row"><span className="label">Bought on</span><input type="date" value={f.purchased_on} max={todayKey()} onChange={(e) => set({ purchased_on: e.target.value })} /></label>
      </div>
      <div className="list-title">Receipt photo, if you have one</div>
      <label className={`rq-photo small${photo ? ' on' : ''}`}>
        {photo ? <img src={photo} alt="Receipt" /> : <><Icon name="camera" size={24} /><span>Take or pick a photo</span></>}
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && resizePhoto(e.target.files[0], 1600).then(setPhoto, () => toast("Couldn't read that photo", 'error'))} />
      </label>
      {photo ? <button className="link-btn" style={{ margin: '0 4px 8px' }} onClick={() => setPhoto(null)}>Remove photo</button>
        : <p className="muted small" style={{ margin: '0 4px 8px' }}>No receipt? Send it anyway. You can add the photo later while it waits.</p>}
      <div className="list-title">How you paid</div>
      <Segmented options={[['card', 'Chapter card'], ['personal', 'My money'], ['other', 'Other']]} value={f.method} onChange={(v) => set({ method: v })} />
      {f.method === 'personal' && <p className="muted small" style={{ margin: '8px 4px 0' }}>Once it's approved, the D pays you back.</p>}
      <div className="list" style={{ marginTop: 14 }}>
        <label className="row stack"><textarea value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="Anything else (optional)" maxLength={400} /></label>
      </div>
      <p className="muted small" style={{ margin: '0 4px' }}>{costCents > d.over_cents ? 'Over $100: A, B and D approve it.' : 'B and D approve it.'}</p>
    </Sheet>
  );
}

function ReceiptPage({ r, d, onBack, onChanged }) {
  const { me, toast } = useApp();
  const [deny, setDeny] = useState(false);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState(null);
  const mine = r.user_id === me.user.id;
  const [adding, setAdding] = useState(false);
  const addPhoto = async (file) => {
    setAdding(true);
    try { await api(`/api/receipts/${r.id}/photo`, { method: 'PUT', body: { photo: await resizePhoto(file, 1600) } }); toast('Receipt photo added'); onChanged(); }
    catch (e) { toast(e.message || "Couldn't read that photo", 'error'); } finally { setAdding(false); }
  };
  const myLeft = r.status === 'pending' && !mine ? leftKeys(r).filter((k) => d && d.me.keys.includes(k)) : [];
  const b = d && d.budgets && d.budgets.find((x) => x.id === r.budget_id);
  const after = b && r.status === 'pending' ? b.spent_cents + r.cost_cents : null;
  const run = async (path, body, msg) => {
    try { await api(path, { method: path.endsWith(`/${r.id}`) ? 'DELETE' : 'POST', body }); toast(msg); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title="Reimbursement" back="Reimbursements" onBack={onBack}>
      <div className="rq">
        {r.has_photo && <a href={`/api/receipts/${r.id}/photo`} target="_blank" rel="noopener noreferrer"><img className="rq-full" src={`/api/receipts/${r.id}/photo`} alt="Receipt" /></a>}
        {!r.has_photo && (mine && r.status === 'pending'
          ? <label className="rq-photo small"><Icon name="camera" size={24} /><span>{adding ? 'Adding…' : 'Add the receipt photo'}</span>
              <input type="file" accept="image/*" hidden disabled={adding} onChange={(e) => e.target.files[0] && addPhoto(e.target.files[0])} /></label>
          : null)}
        <div className="rq-head"><div><div className="rq-item big">{r.item}</div><Chip status={r.status} />{!r.has_photo && <span className="rq-chip none">No receipt</span>}</div><div className="rq-amt big">{cents(r.cost_cents)}</div></div>
        <div className="list">
          <div className="row"><div className="grow">Sent by</div><span className="val">{r.user_name}</span></div>
          <div className="row"><div className="grow">Budget</div><span className="val">{r.budget_name || 'Not sure'}</span></div>
          <div className="row"><div className="grow">Paid with</div><span className="val">{d.methods[r.method]}</span></div>
          <div className="row"><div className="grow">Bought on</div><span className="val">{fmtDate(r.purchased_on)}</span></div>
          {r.note && <div className="row stack"><span className="sub">Note</span><div>{r.note}</div></div>}
        </div>
        <div className="list-title">Approval</div>
        <div className="list">
          {r.needs.map((k) => {
            const a = r.approvals.find((x) => x.key === k);
            return <div key={k} className="row"><span className={`rq-key ${a ? a.decision : ''}`}>{k}</span>
              <div className="grow">{a ? `${a.decision === 'approve' ? 'Approved' : 'Denied'} by ${a.by}` : 'Waiting'}{a && a.note ? <div className="sub">{a.note}</div> : null}</div></div>;
          })}
          {r.status === 'paid' && <div className="row"><Icon name="check" className="ico" /><div className="grow">Paid back{r.paid_by ? ` by ${r.paid_by}` : ''}<div className="sub">{fmtDate(r.paid_at.slice(0, 10))}{r.paid_note ? ` · ${r.paid_note}` : ''}</div></div></div>}
        </div>
        {after !== null && myLeft.length > 0 && (
          <p className={`rq-warn${after > b.allocated_cents ? ' over' : after > b.allocated_cents * 0.9 ? ' near' : ''}`}>
            Approving puts {b.name} at {cents(after)} of {cents(b.allocated_cents)} ({b.allocated_cents ? Math.round((after / b.allocated_cents) * 100) : 0}%).</p>
        )}
        {myLeft.length > 0 && (
          <div className="btn-row">
            <button className="btn" onClick={() => run(`/api/receipts/${r.id}/decide`, { approve: true }, 'Approved')}>Approve as {myLeft.join(' and ')}</button>
            <button className="btn danger" onClick={() => setDeny(true)}>Deny</button>
          </div>
        )}
        {mine && r.status === 'pending' && <button className="btn danger" onClick={() => setAsk('back')}>Take back this request</button>}
        {d.me.pays && r.status === 'approved' && r.method === 'personal' && <button className="btn" onClick={() => setAsk('paid')}>Paid back {cents(r.cost_cents)}</button>}
      </div>
      {deny && (
        <Sheet title="Deny request" onClose={() => setDeny(false)} right="Deny" onRight={() => run(`/api/receipts/${r.id}/decide`, { approve: false, note }, 'Denied')} rightDisabled={note.trim().length < 2}>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>{r.user_name} gets a notification with your reason.</p>
          <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why?" maxLength={200} />
        </Sheet>
      )}
      {ask === 'back' && <ActionSheet title="Take back this request?" onClose={() => setAsk(null)} options={[{ label: 'Take it back', destructive: true, onClick: () => run(`/api/receipts/${r.id}`, undefined, 'Taken back') }]} />}
      {ask === 'paid' && <ActionSheet title={`Paid ${r.user_name} back ${cents(r.cost_cents)}? He gets a notification.`} onClose={() => setAsk(null)}
        options={[{ label: 'Mark paid back', onClick: () => run(`/api/receipts/${r.id}/paid`, {}, 'Marked paid back') }]} />}
    </Page>
  );
}

function AllPage({ onBack }) {
  const [term, setTerm] = useState('');
  const { data: a, error } = useLoad(() => api(`/api/requests/all${term ? `?term=${term}` : ''}`), [term]);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const { data: d, reload } = useLoad(() => api('/api/requests'), []);
  const list = a ? a.receipts.filter((r) => !q || `${r.item} ${r.user_name} ${r.budget_name || ''}`.toLowerCase().includes(q.toLowerCase())) : [];
  const spent = a ? a.budgets.reduce((s, b) => s + b.spent_cents, 0) : 0, alloc = a ? a.budgets.reduce((s, b) => s + b.allocated_cents, 0) : 0;
  return (
    <Page title="Every request" back="Reimbursements" onBack={onBack}>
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
            <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search requests" />
            <div className="list">
              {!list.length && <div className="row"><div className="grow sub">No requests.</div></div>}
              {list.map((r) => <ReceiptRow key={r.id} r={r} who onOpen={setOpen} />)}
            </div>
          </>
        )}
      </div>
      {open && d && <ReceiptPage r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); setTerm((t) => t); }} />}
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
      {b.id && <button className="btn danger" onClick={() => setAsk(true)}>Remove budget</button>}
      {ask && <ActionSheet title={`Remove ${b.name}? Its receipts keep the name. Undo from Edit history.`} onClose={() => setAsk(false)} options={[{ label: 'Remove', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

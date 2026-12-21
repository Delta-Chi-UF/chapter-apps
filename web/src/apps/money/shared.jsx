import React, { useRef, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, resizePhoto, haptic } from '../../lib.js';
import { ActionSheet, Icon, Page, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { PeoplePicker } from '../calendar/Events.jsx';
import { fmtDate, todayKey } from '../../../../shared/time.js';
import './money.css';

// Money app: pieces both tabs use (Dec 2026; split from the Requests app; worker/apps/requests/requests.js and bank.js).
// A request's page (approve, deny, pay back), budget rows, the budget editor, Who approves, and Every request + CSV.

export const cents = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\.00$/, '')}`;
export const STATUS = { pending: 'Waiting', approved: 'Approved', denied: 'Denied', paid: 'Paid back' };
export const termName = (t) => `${t.endsWith('S') ? 'Spring' : 'Fall'} ${t.slice(0, 4)}`;

export function Chip({ r }) {
  // His own money, approved but not paid yet: say so plainly.
  const label = r.status === 'approved' && r.method === 'personal' ? 'Approved, D to pay you' : STATUS[r.status];
  return <span className={`rq-chip ${r.status}`}>{label}</span>;
}

export function PurchaseRow({ r, who, onOpen }) {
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

export function SpendRow({ s }) {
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

export function PurchasePage({ r, d, onBack, onChanged, back = 'Back' }) {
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
    <Page title={r.method === 'personal' ? 'Refund' : 'Purchase'} back={back} onBack={onBack}>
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

// A, B and D: every purchase with names.
export function AllPage({ onBack }) {
  const [term, setTerm] = useState('');
  const [n, setN] = useState(0);
  const { data: a, error } = useLoad(() => api(`/api/requests/all${term ? `?term=${term}` : ''}`), [term, n]);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const { data: d, reload } = useLoad(() => api('/api/requests'), []);
  const list = a ? a.receipts.filter((r) => !q || `${r.item} ${r.user_name} ${r.budget_name || ''}`.toLowerCase().includes(q.toLowerCase())) : [];
  const spent = a ? a.budgets.reduce((s, b) => s + b.spent_cents, 0) : 0, alloc = a ? a.budgets.reduce((s, b) => s + b.allocated_cents, 0) : 0;
  return (
    <Page title="Every request" back="Budgets" onBack={onBack}>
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
      {open && d && <PurchasePage back="Every request" r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); setN((x) => x + 1); }} />}
    </Page>
  );
}

// The D: who approves purchases besides him.
export function ApproversPage({ onBack }) {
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
              {!a.approvers.length && <div className="row"><div className="grow sub">Nobody extra yet.</div></div>}
              {a.approvers.map((u) => <div key={u.id} className="row"><span className="rq-key">✓</span><div className="grow">{u.name}</div></div>)}
              <button className="row" onClick={() => setPick(true)}><Icon name="edit" className="ico" /><div className="grow rq-link">Change approvers</div></button>
            </div>
            <p className="list-foot">A, B, C and D always approve too. Any one of them, or anyone you name here, approves or denies a purchase; only you get the push. Nobody approves his own. Nothing is approved automatically.</p>
          </>
        )}
      </div>
      {pick && a && <PeoplePicker title="Approvers" allowEmpty value={a.approvers.map((u) => u.id)} onClose={() => setPick(false)} onDone={save} />}
    </Page>
  );
}

export function BudgetSheet({ b, term, onClose, onDone }) {
  const { toast } = useApp();
  const [name, setName] = useState(b.name || '');
  const [amt, setAmt] = useState(b.id ? String(b.allocated_cents / 100) : '');
  const [ask, setAsk] = useState(false);
  const c = Math.round(parseFloat(amt.replace(/[$,]/g, '')) * 100);
  const save = async () => {
    try {
      await api(b.id ? `/api/budgets/${b.id}` : '/api/budgets', { method: b.id ? 'PUT' : 'POST', body: { name, allocated_cents: c, ...(b.id || !term ? {} : { term }) } });
      toast('Budget saved'); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async () => {
    try { await api(`/api/budgets/${b.id}`, { method: 'DELETE' }); toast('Budget removed'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={b.id ? b.name : term ? `Add to ${termName(term)}` : 'Add a budget'} onClose={onClose} right="Save" onRight={save} rightDisabled={name.trim().length < 2 || !(c >= 0)}>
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

// ---------- Money app round (Dec 2026) ----------

// Each budget keeps one color (its dot in Activity, its chip in the request sheet). Picked from its name, so it's stable.
const HUES = ['#1d6b55', '#2f6fdb', '#c2410c', '#7c3aed', '#0e7490', '#b4235a', '#a16207', '#4d7c0f'];
export function budgetColor(name) {
  if (!name) return 'var(--text3)';
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

// How far through the semester we are, for the pace tick on the bars. Roughly UF's class weeks:
// spring Jan 12 – Apr 22, fall Aug 24 – Dec 9. Before the start = 0, after the end = 1.
export function termPace(term, today = todayKey()) {
  const y = term.slice(0, 4);
  const [a, b] = term.endsWith('S') ? [`${y}-01-12`, `${y}-04-22`] : [`${y}-08-24`, `${y}-12-09`];
  const t = Date.parse(`${today}T12:00:00Z`), s = Date.parse(`${a}T12:00:00Z`), e = Date.parse(`${b}T12:00:00Z`);
  return { frac: Math.max(0, Math.min(1, (t - s) / (e - s))), daysLeft: Math.max(0, Math.round((e - t) / 86400000)) };
}

export const levelOf = (pct) => (pct >= 100 ? 'over' : pct >= 90 ? 'near' : '');

// A progress bar that grows in when it first shows (staggered by k), with the optional pace tick.
export function Bar({ pct, k = 0, pace, big }) {
  const w = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className={`m-bar${big ? ' big' : ''}`} role="progressbar" aria-valuenow={Math.round(w)} aria-valuemin={0} aria-valuemax={100}>
      <i className={levelOf(pct || 0)} style={{ width: `${w}%`, animationDelay: `${k * 40}ms` }} />
      {pace !== undefined && pace > 0 && pace < 1 && <b className="m-pace" style={{ left: `${pace * 100}%` }} />}
    </div>
  );
}

// Press and hold (exec: edit a budget). Fires once after 480 ms unless the finger moved.
export function useHold(onHold) {
  const t = useRef(0), at = useRef(null), fired = useRef(false);
  if (!onHold) return { fired };
  const stop = () => { clearTimeout(t.current); at.current = null; };
  return {
    fired,
    onPointerDown: (e) => { fired.current = false; at.current = [e.clientX, e.clientY]; t.current = setTimeout(() => { fired.current = true; haptic(); onHold(); }, 480); },
    onPointerMove: (e) => { if (at.current && Math.hypot(e.clientX - at.current[0], e.clientY - at.current[1]) > 8) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    onContextMenu: (e) => e.preventDefault(),
  };
}

// Sent → Approved → Paid back, like a package tracker. Card purchases stop at Approved.
export function Tracker({ r }) {
  const steps = r.method === 'personal' ? ['Sent', 'Approved', 'Paid back'] : ['Sent', 'Approved'];
  const at = r.status === 'paid' ? 2 : r.status === 'approved' ? 1 : r.status === 'denied' ? 1 : 0;
  return (
    <div className="m-track">
      {steps.map((s, i) => {
        const bad = r.status === 'denied' && i === 1;
        const on = i <= at && !(r.status === 'denied' && i > 1);
        return (
          <React.Fragment key={s}>
            {i > 0 && <span className={`m-track-line${on ? ' on' : ''}${bad ? ' bad' : ''}`} />}
            <span className={`m-track-step${on ? ' on' : ''}${bad ? ' bad' : ''}`}><span className="m-track-dot" />{bad ? 'Denied' : s}</span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export const sum = (list, k) => list.reduce((s, x) => s + (x[k] || 0), 0);

export const nextTerm = (t) => (t.endsWith('S') ? `${t.slice(0, 4)}F` : `${Number(t.slice(0, 4)) + 1}S`);

// A, B and D: set next semester's budgets before it starts (they show on the Budgets tab once it does).
export function PlanPage({ term, onBack }) {
  const { data: a, error, reload } = useLoad(() => api(`/api/requests/all?term=${term}`), [term]);
  const [edit, setEdit] = useState(null);
  const total = a ? sum(a.budgets, 'allocated_cents') : 0;
  return (
    <Page title={termName(term)} back="Money" onBack={onBack}>
      <div className="rq m">
        {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : (
          <>
            <p className="rq-intro">These go live on the Budgets tab when {termName(term)} starts. Total planned: <b>{cents(total)}</b>.</p>
            <div className="list">
              {!a.budgets.length && <div className="row"><div className="grow sub">Nothing planned yet.</div></div>}
              {a.budgets.map((b) => (
                <button key={b.id} className="row m-line" onClick={() => setEdit(b)} style={{ '--c': budgetColor(b.name) }}>
                  <span className="m-dot" /><div className="grow m-line-title">{b.name}</div><span className="m-line-amt">{cents(b.allocated_cents)}</span><Icon name="right" className="chev" />
                </button>
              ))}
              <button className="row" onClick={() => setEdit({})}><Icon name="plus" className="ico" /><div className="grow rq-link">Add a budget</div></button>
            </div>
          </>
        )}
      </div>
      {edit && <BudgetSheet b={edit} term={term} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </Page>
  );
}

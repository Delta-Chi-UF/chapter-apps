import React, { useMemo, useState } from 'react';
import { useApp } from './App.jsx';
import { api } from './lib.js';
import { ActionSheet, Icon, Page, Segmented, Sheet, Spinner, Toggle, useLoad } from './ui.jsx';
import { cents, day } from './Money.jsx';
import { fmtDate, todayKey } from '../../shared/time.js';

// Spring update phase 8: Profile › Fines and dues › Manage (worker/fines.js, worker/money.js).
// The C reviews drafts and excuses and posts fines; the Finance Committee decides appeals;
// the D uploads MyGreek's report, marks payments and gives extensions; A and B see everything.

const REASON = { class: 'Class', test: 'Test or quiz', other: 'Other' };
const OUTCOME = { upheld: 'Kept', reduced: 'Lowered', voided: 'Removed' };
const FIELD_LABEL = {
  name: 'Full name', first: 'First name', last: 'Last name', email: 'Email', amount: 'Payment amount',
  date: 'Payment date', desc: 'Charge or what it was for', balance: 'Balance owed', past_due: 'Past due', status: 'Payment status',
};
const sum = (list) => list.reduce((s, f) => s + f.amount, 0);
// MyGreek has no API, so the app links straight to its pages (A, B, C and D are MyGreek admins).
const MG = 'https://app.mygreek.us';
const MG_PAGES = [['balances', 'Balances', 'Who owes what; export Member Charges here'], ['charge-types', 'Charges', 'Create a charge, then Charge Members'], ['payments', 'Payments', 'Every payment, failed ones too']];
const holdsAny = (me, ...keys) => keys.some((k) => (me.perms.pos || []).includes(k));

export default function ManageMoney({ onBack }) {
  const { me, refreshMe } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/fines/manage'), []);
  const [tab, setTab] = useState(null);
  const refresh = () => { reload(); refreshMe(); };
  if (error) return <Page title="Manage" back="Fines" onBack={onBack}><div className="empty">{error.message}</div></Page>;
  if (!d) return <Page title="Manage" back="Fines" onBack={onBack}><Spinner /></Page>;
  const tabs = [
    d.can.see && ['review', 'Review'],
    d.can.appeals && ['appeals', 'Appeals'],
    d.can.see && ['owed', 'Owed'],
    d.can.see && ['mygreek', 'MyGreek'],
    d.can.see && ['more', 'More'],
  ].filter(Boolean);
  const cur = tab && tabs.some(([v]) => v === tab) ? tab : tabs[0][0];
  const pendingAppeals = d.appeals.filter((a) => a.status === 'pending' && !a.mine).length;
  return (
    <Page title="Manage fines" back="Fines" onBack={onBack}>
      {tabs.length > 1 && <div style={{ marginBottom: 16 }}><Segmented options={tabs.map(([v, l]) => [v, v === 'appeals' && pendingAppeals ? `${l} (${pendingAppeals})` : l])} value={cur} onChange={setTab} /></div>}
      {cur === 'review' && <Review d={d} refresh={refresh} />}
      {cur === 'appeals' && <Appeals d={d} refresh={refresh} />}
      {cur === 'owed' && <Owed d={d} refresh={refresh} me={me} />}
      {cur === 'mygreek' && <MyGreek d={d} refresh={refresh} />}
      {cur === 'more' && <More d={d} refresh={refresh} me={me} />}
    </Page>
  );
}

// ---------- Review: excuses waiting on the C, then drafted fines ----------

function Review({ d, refresh }) {
  const { toast } = useApp();
  const c = d.can.c;
  const pendingX = d.excuses.filter((x) => x.status === 'pending');
  const doneX = d.excuses.filter((x) => x.status !== 'pending');
  const waitingOn = new Set(pendingX.map((x) => `${x.event_id}:${x.user_id}`));
  const [skip, setSkip] = useState(() => new Set(d.drafts.filter((f) => f.excuse === 'pending').map((f) => f.id)));
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(false);
  const [deny, setDeny] = useState(null);
  const [proof, setProof] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => {
    const m = new Map();
    for (const f of d.drafts) {
      const k = f.event_id ? `e${f.event_id}` : `k${f.kind}`;
      if (!m.has(k)) m.set(k, { title: f.event_title || (f.kind === 'short' ? 'Cleaning sign-ups' : 'Added by hand'), start: f.event_start, fines: [] });
      m.get(k).fines.push(f);
    }
    return [...m.values()];
  }, [d.drafts]);
  const picked = d.drafts.filter((f) => !skip.has(f.id));
  const toggle = (id) => setSkip((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const decide = async (x, approve, note) => {
    try {
      await api(`/api/excuses/${x.id}/decide`, { method: 'POST', body: { approve, note } });
      toast(approve ? 'Excuse approved' : 'Excuse denied');
      setDeny(null); refresh();
    } catch (e) { toast(e.message, 'error'); }
  };
  const post = async () => {
    setBusy(true);
    try {
      const r = await api('/api/fines/post', { method: 'POST', body: { ids: picked.map((f) => f.id) } });
      toast(`Posted ${r.posted} fine${r.posted === 1 ? '' : 's'}`);
      refresh();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const draftNow = async () => {
    try { const r = await api('/api/fines/draft-now', { method: 'POST' }); toast(r.drafted ? `${r.drafted} new draft${r.drafted === 1 ? '' : 's'}` : 'Nothing new to draft'); refresh(); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="list-title">Excuses waiting{pendingX.length ? ` (${pendingX.length})` : ''}</div>
      <div className="list">
        {!pendingX.length && <div className="row"><div className="grow sub">No excuses waiting.</div></div>}
        {pendingX.map((x) => (
          <div key={x.id} className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div><b>{x.user_name}</b> · {x.event_title}</div>
              <div className="sub">{day(x.event_start)} · {REASON[x.reason]}</div>
              <div style={{ marginTop: 4 }}>{x.note}</div>
              <div className="money-acts">
                {x.has_photo && <button className="pill-btn" onClick={() => setProof(x)}>See proof</button>}
                {c && <button className="pill-btn" onClick={() => decide(x, true, null)}>Approve</button>}
                {c && <button className="pill-btn money-no" onClick={() => setDeny(x)}>Deny</button>}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="list-title">Drafted fines{d.drafts.length ? ` (${d.drafts.length} · $${sum(d.drafts)})` : ''}</div>
      {!groups.length && <div className="list"><div className="row"><div className="grow sub">No drafts. Fines are drafted 3 hours after a mandatory event with check-in ends.</div></div></div>}
      {groups.map((g, i) => (
        <React.Fragment key={i}>
          <div className="money-group">{g.title}{g.start ? ` · ${day(g.start)}` : ''}</div>
          <div className="list">
            {g.fines.map((f) => (
              <div key={f.id} className="row check-row">
                {c && <input type="checkbox" checked={!skip.has(f.id)} onChange={() => toggle(f.id)} aria-label={`Post ${f.user_name}'s fine`} />}
                <button className="grow money-tap" onClick={() => c && setEdit(f)} disabled={!c}>
                  <div>{f.user_name}</div>
                  <div className="sub">{f.reason}{waitingOn.has(`${f.event_id}:${f.user_id}`) ? ' · excuse waiting' : ''}</div>
                </button>
                <span className="money-amt">${f.amount}</span>
              </div>
            ))}
          </div>
        </React.Fragment>
      ))}
      {c && picked.length > 0 && (
        <button className="btn" disabled={busy} onClick={() => setConfirm(true)}>Post {picked.length} fine{picked.length === 1 ? '' : 's'} · ${sum(picked)}</button>
      )}
      {c && (
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn secondary" onClick={() => setAdd(true)}><Icon name="plus" size={18} />Add a fine</button>
          <button className="btn secondary" onClick={draftNow}>Draft now</button>
        </div>
      )}
      <p className="list-foot" style={{ marginTop: 10 }}>{c
        ? 'Unchecked fines stay as drafts. Fines with an excuse waiting start unchecked. Posting tells each brother what he owes.'
        : 'Only the C posts fines and decides excuses.'}</p>

      {doneX.length > 0 && (
        <>
          <div className="list-title">Decided in the last 30 days</div>
          <div className="list">
            {doneX.map((x) => (
              <div key={x.id} className="row"><div className="grow">{x.user_name} · {x.event_title}
                <div className="sub">{x.status === 'approved' ? 'Approved' : 'Denied'}{x.decided_by ? ` by ${x.decided_by}` : ''}{x.decided_note ? ` · ${x.decided_note}` : ''}</div></div></div>
            ))}
          </div>
        </>
      )}

      {confirm && <ActionSheet title={`Post ${picked.length} fines ($${sum(picked)})? Each brother gets a notification.`} onClose={() => setConfirm(false)}
        options={[{ label: 'Post fines', onClick: post }]} />}
      {proof && (
        <Sheet title="Proof" onClose={() => setProof(null)}>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>{proof.user_name} · {proof.event_title}</p>
          <img className="money-proof" src={`/api/excuses/${proof.id}/photo`} alt="Proof" />
        </Sheet>
      )}
      {deny && <NoteSheet title="Deny excuse" intro={`${deny.user_name} · ${deny.event_title}. He gets a notification with your note.`}
        action="Deny" onClose={() => setDeny(null)} onSave={(note) => decide(deny, false, note)} />}
      {edit && <EditFine f={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); refresh(); }} />}
      {add && <AddFine onClose={() => setAdd(false)} onDone={() => { setAdd(false); refresh(); }} />}
    </>
  );
}

function NoteSheet({ title, intro, action, onClose, onSave, required }) {
  const [note, setNote] = useState('');
  return (
    <Sheet title={title} onClose={onClose} right={action} onRight={() => onSave(note.trim() || null)} rightDisabled={required && note.trim().length < 2}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{intro}</p>
      <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={required ? 'Note' : 'Note (optional)'} maxLength={200} />
    </Sheet>
  );
}

function EditFine({ f, onClose, onDone }) {
  const { toast } = useApp();
  const [amount, setAmount] = useState(String(f.amount));
  const [reason, setReason] = useState(f.reason);
  const [ask, setAsk] = useState(false);
  const save = async () => {
    try { await api(`/api/fines/${f.id}`, { method: 'PUT', body: { amount: Number(amount), reason } }); toast('Fine saved'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async () => {
    try { await api(`/api/fines/${f.id}`, { method: 'DELETE' }); toast('Fine removed'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={f.user_name} onClose={onClose} right="Save" onRight={save} rightDisabled={!(Number(amount) >= 1) || reason.trim().length < 2}>
      <div className="list">
        <label className="row"><span className="label">Amount ($)</span><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></label>
        <label className="row stack"><span className="sub">Reason</span><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} /></label>
      </div>
      <button className="btn danger" onClick={() => setAsk(true)}>Remove this fine</button>
      {ask && <ActionSheet title={f.status === 'posted' ? 'Remove this fine? He gets a notification.' : 'Remove this draft?'} onClose={() => setAsk(false)}
        options={[{ label: 'Remove fine', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

function AddFine({ onClose, onDone }) {
  const { toast } = useApp();
  const { data: people } = useLoad(() => api('/api/money/house'), []);
  const [q, setQ] = useState('');
  const [who, setWho] = useState(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const save = async () => {
    try {
      await api('/api/fines', { method: 'POST', body: { user_id: who.id, amount: Number(amount), reason } });
      toast('Added to the drafts'); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  const list = (people || []).filter((u) => u.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30);
  return (
    <Sheet title="Add a fine" onClose={onClose} right="Add" onRight={save} rightDisabled={!who || !(Number(amount) >= 1) || reason.trim().length < 2}>
      {who ? (
        <div className="list"><button className="row" onClick={() => setWho(null)}><div className="grow">{who.name}</div><span className="link-btn">Change</span></button></div>
      ) : (
        <>
          <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a brother" />
          <div className="list">
            {!people ? <Spinner /> : list.map((u) => <button key={u.id} className="row" onClick={() => setWho(u)}><div className="grow">{u.name}</div></button>)}
          </div>
        </>
      )}
      <div className="list">
        <label className="row"><span className="label">Amount ($)</span><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="10" /></label>
        <label className="row stack"><span className="sub">Reason</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What it's for" maxLength={120} /></label>
      </div>
      <p className="muted small" style={{ margin: '0 4px' }}>It goes into the drafts. Post it from Review.</p>
    </Sheet>
  );
}

// ---------- Appeals: the Finance Committee decides ----------

function Appeals({ d, refresh }) {
  const { toast } = useApp();
  const [open, setOpen] = useState(null);
  const [outcome, setOutcome] = useState('upheld');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const decide = async () => {
    try {
      await api(`/api/appeals/${open.id}/decide`, { method: 'POST', body: { outcome, amount: Number(amount), note: note.trim() || null } });
      toast('Appeal decided'); setOpen(null); refresh();
    } catch (e) { toast(e.message, 'error'); }
  };
  const pending = d.appeals.filter((a) => a.status === 'pending');
  const done = d.appeals.filter((a) => a.status !== 'pending');
  return (
    <>
      {!d.finance_committee && <p className="muted small" style={{ margin: '0 4px 12px' }}>No Finance Committee is set up in Resources, so the C decides appeals.</p>}
      <div className="list-title">Waiting</div>
      <div className="list">
        {!pending.length && <div className="row"><div className="grow sub">No appeals waiting.</div></div>}
        {pending.map((a) => (
          <button key={a.id} className="row" disabled={a.mine} onClick={() => { setOpen(a); setOutcome('upheld'); setAmount(''); setNote(''); }}>
            <div className="grow"><div><b>{a.user_name}</b> · ${a.amount}</div><div className="sub">{a.reason}</div><div style={{ marginTop: 4 }}>{a.text}</div>
              {a.mine && <div className="sub">Your own appeal. The rest of the committee decides.</div>}</div>
            {!a.mine && <Icon name="right" className="chev" />}
          </button>
        ))}
      </div>
      {done.length > 0 && (
        <>
          <div className="list-title">Decided in the last 30 days</div>
          <div className="list">
            {done.map((a) => (
              <div key={a.id} className="row"><div className="grow">{a.user_name} · {a.reason}
                <div className="sub">{OUTCOME[a.status]}{a.status === 'reduced' ? ` to $${a.new_amount}` : ''}{a.decided_by ? ` by ${a.decided_by}` : ''}{a.decided_note ? ` · ${a.decided_note}` : ''}</div></div></div>
            ))}
          </div>
        </>
      )}
      {open && (
        <Sheet title="Decide appeal" onClose={() => setOpen(null)} right="Save" onRight={decide}
          rightDisabled={outcome === 'reduced' && !(Number(amount) >= 1 && Number(amount) < open.amount)}>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>{open.user_name} · {open.reason} · ${open.amount}</p>
          <div className="money-quote">{open.text}</div>
          <Segmented options={[['upheld', 'Keep'], ['reduced', 'Lower'], ['voided', 'Remove']]} value={outcome} onChange={setOutcome} />
          <div className="list" style={{ marginTop: 12 }}>
            {outcome === 'reduced' && <label className="row"><span className="label">New amount ($)</span><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder={String(Math.max(1, Math.floor(open.amount / 2)))} /></label>}
            <label className="row stack"><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to him (optional)" maxLength={200} /></label>
          </div>
          <p className="muted small" style={{ margin: '0 4px' }}>He gets a notification with the result.</p>
        </Sheet>
      )}
    </>
  );
}

// ---------- Owed: unpaid fines and MyGreek flags, by brother ----------

function Owed({ d, refresh, me }) {
  const { data: flags } = useLoad(() => api('/api/money/flags'), [d]);
  const { data: people } = useLoad(() => api('/api/money/house'), []);
  const [open, setOpen] = useState(null);
  const names = useMemo(() => new Map((people || []).map((u) => [u.id, u.name])), [people]);
  const rows = useMemo(() => {
    const m = new Map();
    for (const f of d.owed) {
      if (!m.has(f.user_id)) m.set(f.user_id, { id: f.user_id, name: f.user_name, fines: [] });
      m.get(f.user_id).fines.push(f);
    }
    for (const id of Object.keys(flags || {})) {
      const uid = Number(id);
      if (!m.has(uid) && names.has(uid)) m.set(uid, { id: uid, name: names.get(uid), fines: [] });
    }
    return [...m.values()].map((r) => ({ ...r, flag: flags && flags[r.id] }))
      .sort((a, b) => ((b.flag && b.flag.level === 'red') - (a.flag && a.flag.level === 'red')) || a.name.localeCompare(b.name));
  }, [d.owed, flags, names]);
  const total = sum(d.owed);
  const sel = open && rows.find((r) => r.id === open);
  return (
    <>
      <div className="money-card" style={{ marginBottom: 16 }}>
        <div className="money-big">${total}</div>
        <div className="sub">in unpaid fines from {new Set(d.owed.map((f) => f.user_id)).size} brothers</div>
      </div>
      <div className="list">
        {!rows.length && <div className="row"><div className="grow sub">Nobody owes anything.</div></div>}
        {rows.map((r) => (
          <button key={r.id} className="row" onClick={() => setOpen(r.id)}>
            <span className={`flag-dot ${r.flag ? r.flag.level : 'none'}`} />
            <div className="grow">{r.name}
              <div className="sub">{[r.fines.length && `${r.fines.length} fine${r.fines.length === 1 ? '' : 's'}`, r.flag && r.flag.balance_cents > 0 && `MyGreek ${cents(r.flag.balance_cents)}`, r.flag && r.flag.extension && `extension to ${day(r.flag.extension)}`].filter(Boolean).join(' · ')}</div></div>
            {r.fines.length > 0 && <span className="money-amt">${sum(r.fines)}</span>}
            <Icon name="right" className="chev" />
          </button>
        ))}
      </div>
      <p className="list-foot">Red: a fine unpaid over 30 days or anything past due in MyGreek. Yellow: owes something. An extension from the D turns red to yellow.</p>
      {sel && <Brother r={sel} d={d} me={me} onBack={() => setOpen(null)} refresh={refresh} />}
    </>
  );
}

function Brother({ r, d, onBack, refresh }) {
  const { toast } = useApp();
  const [act, setAct] = useState(null);
  const [ext, setExt] = useState(false);
  const paid = async (f) => {
    try { await api(`/api/fines/${f.id}/paid`, { method: 'POST', body: { paid: true } }); toast('Marked paid'); refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (f) => {
    try { await api(`/api/fines/${f.id}`, { method: 'DELETE' }); toast('Fine removed'); refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  const endExt = async () => {
    try { await api(`/api/money/extensions/${r.id}`, { method: 'DELETE' }); toast('Extension ended'); refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  const canPay = d.can.c || d.can.d;
  const options = act ? [
    canPay && { label: `Mark paid ($${act.amount})`, onClick: () => paid(act) },
    d.can.c && { label: 'Remove fine', destructive: true, onClick: () => remove(act) },
  ].filter(Boolean) : [];
  return (
    <Page title={r.name} back="Owed" onBack={onBack}>
      {r.flag && (
        <div className={`money-flag ${r.flag.level}`}>
          <b>{r.flag.level === 'red' ? 'Red flag' : 'Yellow flag'}</b>
          {r.flag.why.map((w, i) => <div key={i}>{w}</div>)}
        </div>
      )}
      <div className="list-title">Unpaid fines</div>
      <div className="list">
        {!r.fines.length && <div className="row"><div className="grow sub">No unpaid fines.</div></div>}
        {r.fines.map((f) => (
          <button key={f.id} className="row" disabled={!canPay} onClick={() => setAct(f)}>
            <div className="grow">{f.reason}<div className="sub">Posted {day(f.posted_at)}</div></div>
            <span className="money-amt">${f.amount}</span>
          </button>
        ))}
      </div>
      {d.can.d && (
        <div className="btn-row">
          <button className="btn secondary" onClick={() => setExt(true)}>{r.flag && r.flag.extension ? 'Change extension' : 'Give an extension'}</button>
          {r.flag && r.flag.extension && <button className="btn danger" onClick={endExt}>End extension</button>}
        </div>
      )}
      <a className="btn secondary" style={{ marginTop: 12 }} href={`${MG}/balances`} target="_blank" rel="noopener noreferrer"><Icon name="link" size={18} />Look him up in MyGreek</a>
      <p className="list-foot" style={{ marginTop: 10 }}>Mark paid only for money paid outside MyGreek's report. Uploading the report marks fines paid on its own.</p>
      {act && options.length > 0 && <ActionSheet title={`${act.reason} · $${act.amount}`} onClose={() => setAct(null)} options={options} />}
      {ext && <ExtensionSheet r={r} onClose={() => setExt(false)} onDone={() => { setExt(false); refresh(); }} />}
    </Page>
  );
}

function ExtensionSheet({ r, onClose, onDone }) {
  const { toast } = useApp();
  const [until, setUntil] = useState(r.flag && r.flag.extension ? r.flag.extension : '');
  const [note, setNote] = useState('');
  const save = async () => {
    try { await api(`/api/money/extensions/${r.id}`, { method: 'PUT', body: { until, note: note.trim() || null } }); toast('Extension saved'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title="Extension" onClose={onClose} right="Save" onRight={save} rightDisabled={!until || until < todayKey()}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{r.name} stays off the red list until this day. He gets a notification.</p>
      <div className="list">
        <label className="row"><span className="label">Until</span><input type="date" value={until} min={todayKey()} onChange={(e) => setUntil(e.target.value)} /></label>
        <label className="row stack"><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={160} /></label>
      </div>
    </Sheet>
  );
}

// ---------- MyGreek: upload the payments report ----------

function MyGreek({ d, refresh }) {
  const { toast } = useApp();
  const [file, setFile] = useState(null);
  const [batch, setBatch] = useState(null);
  const canUpload = d.can.c || d.can.d;
  const pick = async (f) => {
    if (!/\.(csv|txt)$/i.test(f.name) && f.type !== 'text/csv') return toast('Save the report as a CSV file first', 'error');
    if (f.size > 1900000) return toast('That file is too big', 'error');
    setFile({ name: f.name, csv: await f.text() });
  };
  return (
    <>
      <div className="list-title">Open in MyGreek</div>
      <div className="list">
        {MG_PAGES.map(([path, label, sub]) => (
          <a key={path} className="row" href={`${MG}/${path}`} target="_blank" rel="noopener noreferrer"><Icon name="link" className="ico" />
            <div className="grow">{label}<div className="sub">{sub}</div></div><Icon name="right" className="chev" /></a>
        ))}
      </div>
      {canUpload && (
        <>
          <label className="btn"><Icon name="doc" size={18} />Upload MyGreek report (CSV)
            <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { if (e.target.files[0]) pick(e.target.files[0]); e.target.value = ''; }} />
          </label>
          <p className="list-foot" style={{ marginTop: 10 }}>In MyGreek, open Balances and tap Export under Member Charges (best: it shows which fine charges are still open), or Export on Member Balances or Payments. Upload that file here. You check the columns and brothers before anything changes.</p>
        </>
      )}
      <div className="list-title">Reports uploaded</div>
      <div className="list">
        {!d.reports.length && <div className="row"><div className="grow sub">None yet.</div></div>}
        {d.reports.map((r) => (
          <div key={r.id} className="row"><div className="grow">{r.file_name || 'Report'} · as of {day(r.as_of)}
            <div className="sub">{r.people} brothers · {r.payments} new payments · {r.fines_paid} fines paid{r.by ? ` · ${r.by}` : ''}</div></div></div>
        ))}
      </div>
      <div className="list-title">Fines posted</div>
      <div className="list">
        {!d.batches.length && <div className="row"><div className="grow sub">None yet.</div></div>}
        {d.batches.map((b) => (
          <div key={b.id} className="row"><button className="grow money-tap" disabled={!canUpload} onClick={() => setBatch(b.id)}>{day(b.posted_at)} · {b.count} fines · ${b.total}
            <div className="sub">{b.by ? `Posted by ${b.by} · ` : ''}{canUpload ? 'Tap to charge in MyGreek' : ''}</div></button>
            {canUpload && <a className="pill-btn money-link" href={`/api/fines/batches/${b.id}/csv`} download>CSV</a>}</div>
        ))}
      </div>
      <p className="list-foot">MyGreek can't import charges from a file. Tap a posting to see who to charge, one charge per amount. Each posting also downloads as a CSV.</p>
      {batch && <ChargeSheet id={batch} onClose={() => setBatch(null)} />}
      {file && <ImportPage file={file} onBack={() => setFile(null)} onDone={() => { setFile(null); refresh(); }} />}
    </>
  );
}

function ChargeSheet({ id, onClose }) {
  const { toast } = useApp();
  const { data: b, error } = useLoad(() => api(`/api/fines/batches/${id}`), [id]);
  const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast("Couldn't copy", 'error'));
  return (
    <Sheet title="Charge in MyGreek" left="Done" onClose={onClose} full>
      {error ? <div className="empty">{error.message}</div> : !b ? <Spinner /> : (
        <>
          <a className="btn secondary" href={`${MG}/charge-types`} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 12 }}><Icon name="link" size={18} />Open Charges in MyGreek</a>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>In MyGreek: Charges › Create Charge, one per amount below, named <b>{b.charge_name}</b> (keep "Fine" in the name so the report can tell fines apart). Then Charge Members and pick these brothers.</p>
          {b.groups.map((g) => (
            <React.Fragment key={g.amount}>
              <div className="list-title">${g.amount} · {g.people.length} brother{g.people.length === 1 ? '' : 's'}</div>
              <div className="list">
                {g.people.map((p, i) => <div key={i} className="row"><div className="grow" style={p.status === 'void' ? { textDecoration: 'line-through', color: 'var(--text3)' } : undefined}>{p.name}<div className="sub">{p.reason}{p.status !== 'posted' ? ` · ${p.status}` : ''}</div></div></div>)}
                <button className="row" onClick={() => copy(g.people.filter((p) => p.status !== 'void').map((p) => p.name).join('\n'))}><Icon name="list" className="ico" /><div className="grow" style={{ color: 'var(--accent)' }}>Copy these names</div></button>
              </div>
            </React.Fragment>
          ))}
        </>
      )}
    </Sheet>
  );
}

function ImportPage({ file, onBack, onDone }) {
  const { toast } = useApp();
  const [map, setMap] = useState(null);
  const { data: p, error } = useLoad(() => api('/api/money/report/preview', { method: 'POST', body: { csv: file.csv, ...(map ? { map } : {}) } }), [map]);
  const [asOf, setAsOf] = useState(todayKey());
  const [apply, setApply] = useState('fine_rows');
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const matchOf = (x) => (x.key in picks ? picks[x.key] : x.match ? x.match.id : '');
  const setField = (k, v) => setMap({ ...(map || p.map), [k]: v === '' ? null : Number(v) });
  const run = async () => {
    const people = p.people.filter((x) => matchOf(x)).map((x) => ({ user_id: Number(matchOf(x)), payments: x.payments, balance_cents: x.balance_cents, past_due_cents: x.past_due_cents, fine_balance_cents: x.fine_balance_cents }));
    setBusy(true);
    try {
      const r = await api('/api/money/report/import', { method: 'POST', body: { people, as_of: asOf, apply, file_name: file.name.slice(0, 120) } });
      toast(`Imported: ${r.payments} new payments, ${r.fines_paid} fines paid`);
      onDone();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const matched = p ? p.people.filter((x) => matchOf(x)).length : 0;
  const dupes = p ? (() => { const s = new Set(); return p.people.some((x) => { const m = matchOf(x); if (!m) return false; if (s.has(m)) return true; s.add(m); return false; }); })() : false;
  return (
    <Page title="Import report" back="MyGreek" onBack={onBack}>
      {error && <div className="money-flag red">{error.message}</div>}
      {!p && !error ? <Spinner /> : p && (
        <>
          <div className="list-title">Columns in {file.name}</div>
          <div className="list">
            {Object.keys(FIELD_LABEL).map((k) => (
              <label key={k} className="row"><span className="label">{FIELD_LABEL[k]}</span>
                <select value={p.map[k] === null ? '' : p.map[k]} onChange={(e) => setField(k, e.target.value)}>
                  <option value="">None</option>
                  {p.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="list">
            <label className="row"><span className="label">Report as of</span><input type="date" value={asOf} max={todayKey()} onChange={(e) => setAsOf(e.target.value)} /></label>
          </div>
          <div className="list-title">Which payments pay fines?</div>
          <Segmented options={[['fine_rows', 'Says "fine"'], ['all', 'All'], ['none', 'None']]} value={apply} onChange={setApply} />
          <p className="list-foot" style={{ marginTop: 8 }}>New payments pay his oldest fines first. A balance of $0 or less marks every fine posted before the report date paid. With Member Charges, fines are marked paid until what's left matches his open fine charges in MyGreek.</p>

          {p.skipped > 0 && <p className="muted small" style={{ margin: '0 4px 12px' }}>{p.skipped} failed or refunded payment{p.skipped === 1 ? '' : 's'} left out.</p>}
          {p.errors.length > 0 && (
            <>
              <div className="list-title">Lines skipped ({p.errors.length})</div>
              <div className="list">{p.errors.slice(0, 20).map((e) => <div key={e.line} className="row"><div className="grow">Line {e.line}: {e.why}<div className="sub">{e.text}</div></div></div>)}</div>
            </>
          )}

          <div className="list-title">Brothers ({matched} of {p.people.length} matched)</div>
          <div className="list">
            {p.people.map((x) => {
              const paidSum = x.payments.reduce((s, y) => s + y.cents, 0);
              return (
                <label key={x.key} className="row stack">
                  <div>{x.name}{x.email ? <span className="sub"> · {x.email}</span> : null}</div>
                  <div className="sub">{[x.payments.length && `${x.payments.length} payment${x.payments.length === 1 ? '' : 's'} (${cents(paidSum)})`, x.balance_cents !== null && `balance ${cents(x.balance_cents)}`, x.past_due_cents > 0 && `${cents(x.past_due_cents)} past due`, x.fine_balance_cents !== null && `fines open ${cents(x.fine_balance_cents)}`].filter(Boolean).join(' · ') || 'Nothing to import'}</div>
                  <select value={matchOf(x)} onChange={(e) => setPicks({ ...picks, [x.key]: e.target.value ? Number(e.target.value) : '' })} className={matchOf(x) ? '' : 'money-unmatched'}>
                    <option value="">Skip this line</option>
                    {p.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </label>
              );
            })}
          </div>
          {dupes && <div className="money-flag red">Two lines point to the same brother. Fix the matches first.</div>}
          <button className="btn" disabled={busy || !matched || dupes} onClick={run}>{busy ? 'Importing…' : `Import ${matched} brother${matched === 1 ? '' : 's'}`}</button>
          <p className="list-foot" style={{ marginTop: 10 }}>Payments already imported are skipped, so uploading the same report twice is safe.</p>
        </>
      )}
    </Page>
  );
}

// ---------- More: reminders, who lives in the house, extensions, settings ----------

function More({ d, refresh, me }) {
  const { toast } = useApp();
  const cd = d.can.c || d.can.d;
  const { data: deadlines, reload: reloadDl } = useLoad(() => api('/api/money/deadlines'), []);
  const { data: exts } = useLoad(() => api('/api/money/extensions'), [d]);
  const [dl, setDl] = useState(null);
  const [house, setHouse] = useState(false);
  const [from, setFrom] = useState(d.settings.fines_from);
  const [url, setUrl] = useState(d.settings.mygreek_url);
  const saveSettings = async () => {
    try { await api('/api/fines/settings', { method: 'PUT', body: { fines_from: from, mygreek_url: url.trim() } }); toast('Saved'); refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  const canHouse = holdsAny(me, 'A', 'B', 'D', 'H');
  return (
    <>
      <div className="list-title">Due date reminders</div>
      <div className="list">
        {!deadlines ? <Spinner /> : !deadlines.length && <div className="row"><div className="grow sub">None.</div></div>}
        {(deadlines || []).map((x) => (
          <button key={x.id} className="row" disabled={!cd} onClick={() => setDl(x)}>
            <Icon name="cal" className="ico" />
            <div className="grow">{x.title}<div className="sub">{fmtDate(x.due_on)}{x.audience === 'house' ? ' · in the house' : ''} · {x.days_before ? `${x.days_before} days before and the day of` : 'the day of'}</div></div>
            {cd && <Icon name="right" className="chev" />}
          </button>
        ))}
        {cd && <button className="row" onClick={() => setDl({})}><Icon name="plus" className="ico" /><div className="grow" style={{ color: 'var(--accent)' }}>Add a due date</div></button>}
      </div>
      <p className="list-foot">Reminders go out at 10 AM. Brothers with unpaid fines also get a reminder Monday at 10 AM.</p>

      <div className="list">
        <button className="row" onClick={() => setHouse(true)}><Icon name="users" className="ico" /><div className="grow">Who lives in the house<div className="sub">For house bill due dates</div></div><Icon name="right" className="chev" /></button>
      </div>

      <div className="list-title">Extensions</div>
      <div className="list">
        {!exts ? <Spinner /> : !exts.length && <div className="row"><div className="grow sub">None. The D gives them from a brother's page under Owed.</div></div>}
        {(exts || []).map((x) => <div key={x.user_id} className="row"><div className="grow">{x.name}<div className="sub">Until {day(x.until)}{x.note ? ` · ${x.note}` : ''}{x.by ? ` · ${x.by}` : ''}</div></div></div>)}
      </div>

      {cd && (
        <>
          <div className="list-title">Settings</div>
          <div className="list">
            <label className="row"><span className="label">Fines start</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="row stack"><span className="sub">MyGreek pay link</span><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" maxLength={300} /></label>
          </div>
          <button className="btn secondary" onClick={saveSettings} disabled={from === d.settings.fines_from && url === d.settings.mygreek_url}>Save settings</button>
          <p className="list-foot" style={{ marginTop: 10 }}>No fines are drafted for events before the start date. The pay link shows on every brother's Fines and dues page.</p>
        </>
      )}
      {dl && <DeadlineSheet x={dl} onClose={() => setDl(null)} onDone={() => { setDl(null); reloadDl(); }} />}
      {house && <HousePage canEdit={canHouse} onBack={() => setHouse(false)} />}
    </>
  );
}

function DeadlineSheet({ x, onClose, onDone }) {
  const { toast } = useApp();
  const [f, setF] = useState({ title: x.title || '', due_on: x.due_on || '', audience: x.audience || 'all', days_before: x.days_before ?? 3 });
  const [ask, setAsk] = useState(false);
  const set = (o) => setF({ ...f, ...o });
  const save = async () => {
    try {
      await api(x.id ? `/api/money/deadlines/${x.id}` : '/api/money/deadlines', { method: x.id ? 'PUT' : 'POST', body: { ...f, days_before: Number(f.days_before) || 0 } });
      toast('Saved'); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async () => {
    try { await api(`/api/money/deadlines/${x.id}`, { method: 'DELETE' }); toast('Removed'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={x.id ? 'Due date' : 'Add a due date'} onClose={onClose} right="Save" onRight={save} rightDisabled={f.title.trim().length < 2 || !f.due_on}>
      <div className="list">
        <label className="row stack"><span className="sub">What's due</span><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Half of your spring dues" maxLength={80} /></label>
        <label className="row"><span className="label">Due</span><input type="date" value={f.due_on} onChange={(e) => set({ due_on: e.target.value })} /></label>
        <label className="row"><span className="label">Remind days before</span><input inputMode="numeric" value={f.days_before} onChange={(e) => set({ days_before: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
      </div>
      <Segmented options={[['all', 'Every brother'], ['house', 'In the house']]} value={f.audience} onChange={(v) => set({ audience: v })} />
      {x.id && <button className="btn danger" style={{ marginTop: 18 }} onClick={() => setAsk(true)}>Remove due date</button>}
      {ask && <ActionSheet title="Remove this due date?" onClose={() => setAsk(false)} options={[{ label: 'Remove', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

function HousePage({ canEdit, onBack }) {
  const { toast } = useApp();
  const { data: people } = useLoad(() => api('/api/money/house'), []);
  const [sel, setSel] = useState(null);
  const [q, setQ] = useState('');
  const cur = sel || new Set((people || []).filter((u) => u.in_house).map((u) => u.id));
  const changed = sel && people && (sel.size !== people.filter((u) => u.in_house).length || people.some((u) => u.in_house !== sel.has(u.id)));
  const toggle = (id, on) => { const n = new Set(cur); on ? n.add(id) : n.delete(id); setSel(n); };
  const save = async () => {
    try { const r = await api('/api/money/house', { method: 'PUT', body: { user_ids: [...cur] } }); toast(`${r.count} in the house`); onBack(); } catch (e) { toast(e.message, 'error'); }
  };
  const list = (people || []).filter((u) => u.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="In the house" back="Manage" onBack={onBack} right={canEdit && changed ? <button className="link-btn" onClick={save}>Save</button> : null}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{cur.size} brothers live in the house. They get the house bill reminders.{canEdit ? '' : ' A, B, D or the H change this list.'}</p>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a brother" />
      <div className="list">
        {!people ? <Spinner /> : list.map((u) => (
          <div key={u.id} className="row"><div className="grow">{u.name}</div>
            <Toggle checked={cur.has(u.id)} disabled={!canEdit} label={u.name} onChange={(v) => toggle(u.id, v)} /></div>
        ))}
      </div>
    </Page>
  );
}

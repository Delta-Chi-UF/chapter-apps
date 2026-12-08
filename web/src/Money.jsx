import React, { useEffect, useState } from 'react';
import { useApp } from './App.jsx';
import { api, resizePhoto } from './lib.js';
import { Icon, Page, Sheet, Spinner, Segmented, Row, useLoad } from './ui.jsx';
import ManageMoney from './MoneyManage.jsx';
import { dateKey, fmtDate } from '../../shared/time.js';

// Spring update phase 8: Profile › Fines and dues (worker/money.js, worker/fines.js).
// His fines with the 1-week appeal window, his MyGreek balance and payment log, due dates and his excuses.
// A, B, C, D and the Finance Committee also get "Manage fines and dues".

export const cents = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
export const day = (isoOrKey) => fmtDate(isoOrKey.length > 10 ? dateKey(isoOrKey) : isoOrKey, { dow: false });
const REASON = { class: 'Class', test: 'Test or quiz', other: 'Other' };
const EXCUSE_STATUS = { pending: 'Waiting on the C', approved: 'Approved', denied: 'Denied' };

function fineStatus(f) {
  const a = f.appeal;
  if (f.status === 'paid') return `Paid ${f.paid_at ? day(f.paid_at) : ''}`;
  if (f.status === 'void') return `Removed${f.note ? ` · ${f.note}` : ''}`;
  if (a && a.status === 'pending') return 'Appeal waiting on the Finance Committee';
  if (a) return `Appeal: ${{ upheld: 'kept', reduced: `lowered to $${a.amount}`, voided: 'removed' }[a.status]}${a.note ? ` · ${a.note}` : ''}`;
  return f.can_appeal ? `Posted ${day(f.posted_at)} · appeal by ${day(f.appeal_until)}` : `Posted ${day(f.posted_at)} · unpaid`;
}

export function MoneyPage({ onBack, back = 'Profile', startManage }) {
  const { me, toast, refreshMe } = useApp();
  const { data: m, error, reload } = useLoad(() => api('/api/money/me'), []);
  const [appeal, setAppeal] = useState(null);
  const [manage, setManage] = useState(false);
  // Opened from a link: open Manage after this page is up, so it stacks on top.
  useEffect(() => { if (startManage && me.money && me.money.manage) setManage(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [text, setText] = useState('');
  const sendAppeal = async () => {
    try {
      await api(`/api/fines/${appeal.id}/appeal`, { method: 'POST', body: { text } });
      toast('Appeal sent to the Finance Committee');
      setAppeal(null); setText(''); reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  const todo = me.money ? me.money.todo : 0;
  return (
    <Page title="Fines and dues" back={back} onBack={onBack}>
      {error ? <div className="empty">{error.message}</div> : !m ? <Spinner /> : (
        <>
          <div className="money-card">
            <div className="money-big">${m.owed}</div>
            <div className="sub">{m.owed ? 'in unpaid fines' : 'No unpaid fines'}</div>
            {m.balance && (
              <div className="money-line">MyGreek balance <b>{cents(m.balance.cents)}</b>
                {m.balance.past_due_cents > 0 && <span className="money-late"> · {cents(m.balance.past_due_cents)} past due</span>}</div>
            )}
            <div className="muted small">{m.updated ? `Updated ${day(m.updated)} from MyGreek` : 'Not updated from MyGreek yet'}</div>
            {m.mygreek_url
              ? <a className="btn" href={m.mygreek_url} target="_blank" rel="noopener noreferrer" style={{ marginTop: 12 }}>Pay in MyGreek</a>
              : <div className="sub" style={{ marginTop: 8 }}>Pay in MyGreek. Ask the D for the link.</div>}
          </div>
          {m.extension && <div className="list"><Row icon="clock" label={`Extension until ${day(m.extension.until)}`} sub={m.extension.note || 'From the D'} /></div>}

          {me.money && me.money.manage && (
            <div className="list">
              <button className="row" onClick={() => setManage(true)}><Icon name="money" className="ico" />
                <div className="grow">Manage fines and dues</div>
                {todo > 0 && <span className="count-pill">{todo}</span>}<Icon name="right" className="chev" /></button>
            </div>
          )}

          <div className="list-title">Your fines</div>
          <div className="list">
            {!m.fines.length && <div className="row"><div className="grow sub">No fines posted.</div></div>}
            {m.fines.map((f) => (
              <div key={f.id} className="row">
                <div className="grow">
                  <div style={f.status === 'void' ? { textDecoration: 'line-through', color: 'var(--text3)' } : undefined}>{f.reason}</div>
                  <div className={`sub${f.status === 'paid' ? ' money-ok' : ''}`}>{fineStatus(f)}</div>
                  {f.can_appeal && <button className="pill-btn" style={{ marginTop: 6 }} onClick={() => { setAppeal(f); setText(''); }}>Appeal</button>}
                </div>
                <span className="money-amt">${f.amount}</span>
              </div>
            ))}
          </div>

          {m.deadlines.length > 0 && (
            <>
              <div className="list-title">Coming due</div>
              <div className="list">
                {m.deadlines.map((d) => <Row key={d.id} icon="cal" label={d.title} sub={`${fmtDate(d.due_on)}${d.audience === 'house' ? ' · brothers in the house' : ''}`} />)}
              </div>
            </>
          )}

          {m.excuses.length > 0 && (
            <>
              <div className="list-title">Your excuses</div>
              <div className="list">
                {m.excuses.map((x) => (
                  <Row key={x.id} label={x.title} sub={`${day(x.start_at)} · ${REASON[x.reason]} · ${EXCUSE_STATUS[x.status]}${x.decided_note ? ` · ${x.decided_note}` : ''}`} />
                ))}
              </div>
            </>
          )}

          <div className="list-title">Payments from MyGreek</div>
          <div className="list">
            {!m.payments.length && <div className="row"><div className="grow sub">None yet.</div></div>}
            {m.payments.map((p, i) => (
              <div key={i} className="row"><div className="grow">{p.description || 'Payment'}<div className="sub">{day(p.paid_on)}</div></div>
                <span className={`money-amt${p.cents < 0 ? ' money-late' : ''}`}>{cents(p.cents)}</span></div>
            ))}
          </div>
          <p className="list-foot">The C posts fines after each event. You have a week to appeal each one; the Finance Committee decides. Payments happen only in MyGreek, and this page updates when the C or D uploads MyGreek's report.</p>
        </>
      )}
      {appeal && (
        <Sheet title="Appeal a fine" onClose={() => setAppeal(null)} right="Send" onRight={sendAppeal} rightDisabled={text.trim().length < 5}>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>{appeal.reason} · ${appeal.amount}. The Finance Committee decides and you get a notification.</p>
          <textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Why should this fine change?" maxLength={600} />
        </Sheet>
      )}
      {manage && <ManageMoney onBack={() => { setManage(false); reload(); refreshMe(); }} />}
    </Page>
  );
}

// On a mandatory event: "Can't make it?" until it starts. The C decides; an approved excuse cancels the fine.
export function ExcuseRow({ ev, x, canEdit, onChanged }) {
  const [open, setOpen] = useState(false);
  if (!x && !canEdit) return null;
  return (
    <>
      {x ? (
        <button className="row" onClick={() => canEdit && x.status === 'pending' && setOpen(true)} disabled={!(canEdit && x.status === 'pending')}>
          <Icon name="doc" className="ico" />
          <div className="grow">Excuse: {EXCUSE_STATUS[x.status]}<div className="sub">{REASON[x.reason]} · {x.note}{x.decided_note ? ` · C: ${x.decided_note}` : ''}</div></div>
          {canEdit && x.status === 'pending' && <Icon name="right" className="chev" />}
        </button>
      ) : (
        <button className="row" onClick={() => setOpen(true)}><Icon name="doc" className="ico" />
          <div className="grow">Can't make it? Send an excuse<div className="sub">Open until the event starts. The C decides.</div></div><Icon name="right" className="chev" /></button>
      )}
      {open && <ExcuseSheet ev={ev} x={x} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onChanged(); }} />}
    </>
  );
}

function ExcuseSheet({ ev, x, onClose, onDone }) {
  const { toast } = useApp();
  const [reason, setReason] = useState(x ? x.reason : 'class');
  const [note, setNote] = useState(x ? x.note : '');
  const [photo, setPhoto] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    try { setPhoto(await resizePhoto(file, 1200)); } catch { toast("Couldn't read that photo", 'error'); }
  };
  const send = async () => {
    setBusy(true);
    try {
      await api(`/api/events/${ev.id}/excuse`, { method: 'PUT', body: { reason, note, ...(photo !== undefined ? { photo } : {}) } });
      toast(x ? 'Excuse updated' : 'Excuse sent to the C');
      onDone();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const takeBack = async () => {
    try { await api(`/api/events/${ev.id}/excuse`, { method: 'DELETE' }); toast('Excuse taken back'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={x ? 'Your excuse' : 'Send an excuse'} onClose={onClose} right={busy ? 'Sending…' : 'Send'} onRight={send} rightDisabled={busy || note.trim().length < 3}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{ev.title}. Class or a test counts with proof (a photo of your schedule or syllabus). Anything else, the C decides.</p>
      <Segmented options={Object.entries(REASON)} value={reason} onChange={setReason} />
      <textarea className="input" rows={4} style={{ marginTop: 12 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's going on?" maxLength={400} />
      <label className="btn secondary" style={{ marginTop: 12 }}>
        <Icon name="camera" size={18} />{photo || (x && x.has_photo && photo === undefined) ? 'Proof added · change it' : 'Add a photo of proof'}
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files[0] && pick(e.target.files[0])} />
      </label>
      {photo && <img src={photo} alt="" className="money-proof" />}
      {x && <button className="btn danger" style={{ marginTop: 18 }} onClick={takeBack}>Take back my excuse</button>}
    </Sheet>
  );
}

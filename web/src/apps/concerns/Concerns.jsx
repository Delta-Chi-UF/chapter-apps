import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, ago } from '../../lib.js';
import { ActionSheet, Icon, Page, Screen, Sheet, Spinner, useLoad } from '../../ui.jsx';
import '../money/money.css';

// Concerns app (spring update phase 9; its own tile since Dec 2026, when Requests split into Money and Concerns;
// worker/apps/requests/concerns.js).
// The brotherhood concern form and the exec complaint form go only to the G, even when they're about the G.

const STATUS = { new: 'Sent', seen: 'Read by the G', closed: 'Closed' };
const KIND_TEXT = {
  brotherhood: 'Something between brothers or in the chapter that isn\'t right.',
  exec: 'A complaint about an exec member or how exec is running things.',
};

export default function Concerns({ active }) {
  const { refreshMe } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/concerns'), [active]);
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(null);
  const refresh = () => { reload(); refreshMe(); };
  return (
    <Screen title="Concerns" right={<BellButton />}>
      <div className="rq cn">
        {error ? <div className="empty">{error.message}</div> : !d ? <Spinner /> : (
          <>
            <p className="rq-intro">Only the G reads these forms, even ones about the G. He can answer you here.</p>
            {!d.has_g && <p className="rq-warn over">Nobody holds the G position right now. Talk to A in person.</p>}
            <div className="rq-forms">
              {Object.entries(d.kinds).map(([k, label]) => (
                <button key={k} className="rq-form" onClick={() => setForm(k)} disabled={!d.has_g}>
                  <Icon name={k === 'exec' ? 'shield' : 'users'} size={26} /><b>{label}</b><span>{KIND_TEXT[k]}</span>
                </button>
              ))}
            </div>

            {d.is_g && (
              <>
                <div className="list-title">Forms sent to you</div>
                <div className="list">
                  {!d.inbox.length && <div className="row"><div className="grow sub">None.</div></div>}
                  {d.inbox.map((c) => (
                    <button key={c.id} className="row" onClick={() => setOpen(c)}>
                      {c.status === 'new' && <span className="rq-dot" />}
                      <div className="grow"><div className={c.status === 'new' ? 'rq-item' : ''}>{c.kind_label}{c.about ? ` · ${c.about}` : ''}</div>
                        <div className="sub">{c.user_name} · {ago(c.created_at)} · {STATUS[c.status]}{c.reply ? ' · answered' : ''}</div></div>
                      <Icon name="right" className="chev" />
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="list-title">Your forms</div>
            <div className="list">
              {!d.mine.length && <div className="row"><div className="grow sub">None sent.</div></div>}
              {d.mine.map((c) => (
                <div key={c.id} className="row stack">
                  <div>{c.kind_label}{c.about ? ` · ${c.about}` : ''}</div>
                  <div className="sub">{ago(c.created_at)} · {STATUS[c.status]}</div>
                  {c.reply && <div className="rq-reply"><b>The G:</b> {c.reply}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {form && <FormSheet kind={form} label={d.kinds[form]} onClose={() => setForm(null)} onSent={() => { setForm(null); refresh(); }} />}
      {open && <GPage c={open} onBack={() => { setOpen(null); refresh(); }} />}
    </Screen>
  );
}

function FormSheet({ kind, label, onClose, onSent }) {
  const { toast } = useApp();
  const [about, setAbout] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api('/api/concerns', { method: 'POST', body: { kind, about, body } }); toast('Sent to the G'); onSent(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title={label} onClose={onClose} right={busy ? 'Sending…' : 'Send'} onRight={send} rightDisabled={busy || body.trim().length < 10}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>Goes only to the G, with your name. Nobody else sees it, and it isn't in Edit history.</p>
      <div className="list">
        <label className="row stack"><span className="sub">Who or what it's about (optional)</span><input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={120} /></label>
        <label className="row stack"><span className="sub">What happened</span><textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder="Say what happened, when, and what you'd like done." /></label>
      </div>
    </Sheet>
  );
}

function GPage({ c, onBack }) {
  const { toast } = useApp();
  const [reply, setReply] = useState(c.reply || '');
  const [ask, setAsk] = useState(false);
  React.useEffect(() => { if (c.status === 'new') api(`/api/concerns/${c.id}/seen`, { method: 'POST' }).catch(() => {}); }, [c.id, c.status]);
  const send = async () => {
    try { await api(`/api/concerns/${c.id}/reply`, { method: 'POST', body: { reply } }); toast('Answer sent'); onBack(); } catch (e) { toast(e.message, 'error'); }
  };
  const close = async (reopen) => {
    try { await api(`/api/concerns/${c.id}/close`, { method: 'POST', body: { reopen } }); toast(reopen ? 'Opened again' : 'Closed'); onBack(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title={c.kind_label} back="Concerns" onBack={onBack}>
      <div className="rq">
        <div className="list">
          <div className="row"><div className="grow">From</div><span className="val">{c.user_name}</span></div>
          <div className="row"><div className="grow">Sent</div><span className="val">{ago(c.created_at)}</span></div>
          {c.about && <div className="row"><div className="grow">About</div><span className="val">{c.about}</span></div>}
        </div>
        <div className="rq-body">{c.body}</div>
        <div className="list-title">Your answer (he sees it)</div>
        <div className="list"><label className="row stack"><textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={1000} placeholder="Thanks for telling me. Let's talk after chapter." /></label></div>
        <button className="btn" onClick={send} disabled={reply.trim().length < 2 || reply === c.reply}>Send answer</button>
        <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => (c.status === 'closed' ? close(true) : setAsk(true))}>{c.status === 'closed' ? 'Open again' : 'Close it'}</button>
      </div>
      {ask && <ActionSheet title="Close this form? It moves to the bottom of your list." onClose={() => setAsk(false)} options={[{ label: 'Close', onClick: () => close(false) }]} />}
    </Page>
  );
}

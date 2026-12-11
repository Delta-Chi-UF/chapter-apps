import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { ActionSheet, Icon, Page, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { fmtDate } from '../../../../shared/time.js';

// Requests › Budgets › Discrepancies: only the D (worker/apps/requests/bank.js).
// Bank rows from MyGreek (the scheduled check every two days, or a CSV he uploads) against logged purchases and paybacks.

const cents = (c) => `$${(Math.abs(c) / 100).toFixed(2).replace(/\.00$/, '')}`;
const ago = (iso) => {
  const h = Math.round((Date.now() - Date.parse(iso)) / 3600000);
  return h < 1 ? 'just now' : h < 48 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
};

export default function BankPage({ onBack }) {
  const { toast } = useApp();
  const { data: q, error, reload } = useLoad(() => api('/api/bank'), []);
  const [txn, setTxn] = useState(null);
  const [rec, setRec] = useState(null);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    setBusy(true);
    try {
      const r = await api('/api/bank/import', { method: 'POST', body: { csv: await file.text() } });
      toast(`${r.added} new of ${r.received} transactions`); reload();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Page title="Discrepancies" back="Budgets" onBack={onBack} right={<button className="link-btn" onClick={() => setSetup(true)}>Setup</button>}>
      <div className="rq">
        {error ? <div className="empty">{error.message}</div> : !q ? <Spinner /> : (
          <>
            <p className={`rq-warn${q.stale ? ' near' : ''}`}>
              {q.last_import ? <>Bank last checked {ago(q.last_import)} ({q.last_source}).</> : <>The bank hasn't been checked yet.</>}
              {q.stale && <> {q.has_key ? 'The every-two-days check may have stopped.' : 'Make a bank feed key in Setup for the every-two-days check.'}</>}
              {' '}Counting from {fmtDate(q.check_from, { dow: false })}.
            </p>

            {!q.count && <div className="list"><div className="row"><Icon name="check" className="ico" /><div className="grow">Nothing to look at. Every charge matches a purchase.</div></div></div>}

            {q.charges.length > 0 && (
              <>
                <div className="list-title">On the bank, no purchase logged ({q.charges.length})</div>
                <div className="list">
                  {q.charges.map((t) => (
                    <button key={t.id} className="row rq-row" onClick={() => setTxn(t)}>
                      <div className="grow"><div className="rq-item">{t.description}</div><div className="sub">{fmtDate(t.posted_on, { dow: false })}</div></div>
                      <span className="rq-amt over">{cents(t.amount_cents)}</span>
                    </button>
                  ))}
                </div>
                <p className="list-foot">Money left the account and nobody logged a purchase. Match it, clear it with a reason, or set aside a bill that's always expected.</p>
              </>
            )}

            {q.unapproved.length > 0 && (
              <>
                <div className="list-title">Charged, but not approved ({q.unapproved.length})</div>
                <div className="list">
                  {q.unapproved.map((t) => (
                    <button key={t.id} className="row rq-row" onClick={() => setTxn({ ...t, matched: true })}>
                      <div className="grow"><div className="rq-item">{t.item}</div>
                        <div className="sub">{t.user_name} · {t.budget_name || 'No budget'} · {t.receipt_status === 'denied' ? 'Denied' : 'Still waiting'} · bank {fmtDate(t.posted_on, { dow: false })}</div></div>
                      <span className="rq-amt near">{cents(t.amount_cents)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {q.missing.length > 0 && (
              <>
                <div className="list-title">Logged, not on the bank after 7 days ({q.missing.length})</div>
                <div className="list">
                  {q.missing.map((r) => (
                    <button key={r.id} className="row rq-row" onClick={() => setRec(r)}>
                      <div className="grow"><div className="rq-item">{r.item}</div>
                        <div className="sub">{r.user_name} · {r.budget_name || 'No budget'} · {r.method === 'card' ? `card, ${fmtDate(r.purchased_on, { dow: false })}` : `paid back ${r.paid_how || ''} ${fmtDate(r.paid_on, { dow: false })}`}</div></div>
                      <span className="rq-amt near">{cents(r.cost_cents)}</span>
                    </button>
                  ))}
                </div>
                <p className="list-foot">An approved card purchase or a payback with no matching bank row. The amount may differ (tip, tax): open a bank row above to match it by hand.</p>
              </>
            )}

            {q.recent.length > 0 && (
              <>
                <div className="list-title">Recently matched or cleared</div>
                <div className="list">
                  {q.recent.map((t) => (
                    <div key={t.id} className="row rq-row">
                      <div className="grow"><div className="rq-item">{t.item || t.description}</div>
                        <div className="sub">{t.status === 'ok' ? `Cleared: ${t.note}` : t.matched_how === 'hand' ? 'Matched by hand' : 'Matched'} · {fmtDate(t.posted_on, { dow: false })}</div></div>
                      <span className="rq-amt">{cents(t.amount_cents)}</span>
                      <button className="link-btn" onClick={async () => { try { await api(`/api/bank/txns/${t.id}/reopen`, { method: 'POST' }); reload(); } catch (e) { toast(e.message, 'error'); } }}>Undo</button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="list">
              <label className="row"><Icon name="doc" className="ico" /><div className="grow rq-link">{busy ? 'Uploading…' : 'Upload a bank CSV'}<div className="sub">MyGreek Transactions export or the Wells Fargo download</div></div>
                <input type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={(e) => e.target.files[0] && upload(e.target.files[0])} /></label>
            </div>
          </>
        )}
      </div>
      {txn && <TxnSheet t={txn} onClose={() => setTxn(null)} onDone={() => { setTxn(null); reload(); }} />}
      {rec && <ClearSheet r={rec} onClose={() => setRec(null)} onDone={() => { setRec(null); reload(); }} />}
      {setup && q && <SetupPage q={q} onBack={() => { setSetup(false); reload(); }} />}
    </Page>
  );
}

function TxnSheet({ t, onClose, onDone }) {
  const { toast } = useApp();
  const { data: c } = useLoad(() => api(`/api/bank/txns/${t.id}/candidates`), [t.id]);
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState(null);
  const run = async (path, body, msg) => { try { await api(path, { method: 'POST', body }); toast(msg); onDone(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <Sheet title={cents(t.amount_cents)} onClose={onClose}>
      <div className="list">
        <div className="row stack"><span className="sub">Bank says</span><div>{t.description}</div></div>
        <div className="row"><div className="grow">Posted</div><span className="val">{fmtDate(t.posted_on)}</span></div>
      </div>
      {t.matched ? (
        <>
          <p className="rq-warn near">Matched to "{t.item}" by {t.user_name}, which is {t.receipt_status === 'denied' ? 'denied' : 'still waiting for approval'}. It drops off once it's approved.</p>
          <button className="btn secondary" onClick={() => run(`/api/bank/txns/${t.id}/reopen`, {}, 'Unmatched')}>Wrong match: unmatch it</button>
        </>
      ) : (
        <>
          <div className="list-title">Match it to a purchase</div>
          <div className="list">
            {!c ? <Spinner /> : !c.purchases.length ? <div className="row"><div className="grow sub">No unmatched purchases near that date.</div></div>
              : c.purchases.map((r) => (
                <button key={r.id} className="row rq-row" onClick={() => setAsk(r)}>
                  <div className="grow"><div className="rq-item">{r.item}</div><div className="sub">{r.user_name} · {r.budget_name || 'No budget'} · {r.status} · {fmtDate(r.purchased_on, { dow: false })}</div></div>
                  <span className={`rq-amt${r.cost_cents === -t.amount_cents ? '' : ' near'}`}>{cents(r.cost_cents)}</span>
                </button>
              ))}
          </div>
        </>
      )}
      <div className="list-title">Or clear it</div>
      <div className="list"><label className="row stack"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's fine (e.g. house bill, refund)" maxLength={200} /></label></div>
      <button className="btn" disabled={note.trim().length < 2} onClick={() => run(`/api/bank/txns/${t.id}/ok`, { note }, 'Cleared')}>Clear with this reason</button>
      {ask && <ActionSheet title={`Match ${cents(t.amount_cents)} to "${ask.item}" (${cents(ask.cost_cents)})?`} onClose={() => setAsk(null)}
        options={[{ label: 'Match', onClick: () => run(`/api/bank/txns/${t.id}/link`, { receipt_id: ask.id }, 'Matched') }]} />}
    </Sheet>
  );
}

function ClearSheet({ r, onClose, onDone }) {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const save = async () => { try { await api(`/api/receipts/${r.id}/bank-ok`, { method: 'POST', body: { note } }); toast('Cleared'); onDone(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <Sheet title={r.item} onClose={onClose} right="Clear" onRight={save} rightDisabled={note.trim().length < 2}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{r.user_name} · {cents(r.cost_cents)} · no bank row matched it. If the bank amount is different, match the bank row by hand instead.</p>
      <div className="list"><label className="row stack"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's fine (e.g. paid with Venmo, refunded)" maxLength={200} /></label></div>
    </Sheet>
  );
}

function SetupPage({ q, onBack }) {
  const { toast } = useApp();
  const [from, setFrom] = useState(q.check_from);
  const [key, setKey] = useState(null);
  const [ask, setAsk] = useState(false);
  const [rule, setRule] = useState({ match: '', note: '' });
  const [rules, setRules] = useState(q.rules);
  const call = async (path, method, body) => api(path, { method, body });
  const makeKey = async () => { try { setKey((await call('/api/bank/key', 'POST')).key); } catch (e) { toast(e.message, 'error'); } };
  const saveFrom = async () => { try { await call('/api/bank/settings', 'PUT', { check_from: from }); toast('Saved'); } catch (e) { toast(e.message, 'error'); } };
  const addRule = async () => {
    try { const r = await call('/api/bank/rules', 'POST', rule); setRules([...rules, { id: r.id, ...rule }]); setRule({ match: '', note: '' }); toast('Set aside'); } catch (e) { toast(e.message, 'error'); }
  };
  const delRule = async (id) => { try { await call(`/api/bank/rules/${id}`, 'DELETE'); setRules(rules.filter((x) => x.id !== id)); } catch (e) { toast(e.message, 'error'); } };
  return (
    <Page title="Bank check setup" back="Discrepancies" onBack={onBack}>
      <div className="rq">
        <div className="list-title">Start counting from</div>
        <div className="list">
          <label className="row"><span className="label">Day</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <button className="row" onClick={saveFrom}><div className="grow rq-link">Save</div></button>
        </div>
        <p className="list-foot">Bank rows and purchases before this day are never flagged.</p>

        <div className="list-title">Always expected (never flagged)</div>
        <div className="list">
          {!rules.length && <div className="row"><div className="grow sub">None. Add bills that never go through a purchase, like the mortgage or lawn care.</div></div>}
          {rules.map((x) => (
            <div key={x.id} className="row"><div className="grow">"{x.match}"{x.note ? <div className="sub">{x.note}</div> : null}</div>
              <button className="link-btn" onClick={() => delRule(x.id)}>Remove</button></div>
          ))}
          <label className="row stack"><input value={rule.match} onChange={(e) => setRule({ ...rule, match: e.target.value })} placeholder="Text in the bank description, e.g. Master's Lawn" maxLength={60} /></label>
          <label className="row stack"><input value={rule.note} onChange={(e) => setRule({ ...rule, note: e.target.value })} placeholder="What it is (optional)" maxLength={120} /></label>
          <button className="row" disabled={rule.match.trim().length < 3} onClick={addRule}><Icon name="plus" className="ico" /><div className="grow rq-link">Add</div></button>
        </div>

        <div className="list-title">Bank feed key</div>
        <div className="list">
          <div className="row"><div className="grow">{q.has_key ? 'A key is set.' : 'No key yet.'}<div className="sub">The every-two-days MyGreek check uses it to send bank rows here.</div></div></div>
          <button className="row" onClick={() => (q.has_key ? setAsk(true) : makeKey())}><Icon name="key" className="ico" /><div className="grow rq-link">{q.has_key ? 'Make a new key' : 'Make a key'}</div></button>
        </div>
        {key && (
          <div className="list">
            <div className="row stack"><span className="sub">Copy it now. It won't be shown again.</span><code style={{ wordBreak: 'break-all', userSelect: 'all' }}>{key}</code></div>
            <button className="row" onClick={() => navigator.clipboard.writeText(key).then(() => toast('Copied'), () => toast('Copy it by hand', 'error'))}><div className="grow rq-link">Copy</div></button>
          </div>
        )}
      </div>
      {ask && <ActionSheet title="Make a new key? The old one stops working, so the scheduled check needs the new one." onClose={() => setAsk(false)}
        options={[{ label: 'Make a new key', destructive: true, onClick: makeKey }]} />}
    </Page>
  );
}

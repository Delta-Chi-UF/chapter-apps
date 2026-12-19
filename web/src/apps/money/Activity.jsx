import React, { useMemo, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, PullRefresh, Sheet, Spinner, SwipeRow, useLoad } from '../../ui.jsx';
import { fmtDate } from '../../../../shared/time.js';
import { Bar, budgetColor, cents, Chip, levelOf, PurchasePage, termName, termPace } from './shared.jsx';
import BankPage, { TxnSheet } from './Bank.jsx';

// Money app › Activity (Dec 2026). One feed, newest first, grouped by day, with search and filter chips.
// A, B and D: every Wells Fargo row of the semester from the bank feed (GET /api/bank/activity), money in and out,
// with what each matched. The D's unmatched charges carry a "Needs a look" pill: swipe right to match it to a
// purchase, left to clear it with a reason. This replaces the old Discrepancies page (still under Bank check).
// Everyone else: the public list of approved purchases (GET /api/requests/public): date, amount, budget, what it was
// for. Never names, never the bank's text.

const ago = (iso) => {
  if (!iso) return null;
  const h = Math.round((Date.now() - Date.parse(iso)) / 3600000);
  return h < 1 ? 'just now' : h < 36 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} days ago`;
};

export function ActivityPage({ d, only: start, onBack }) {
  const bank = !!d.me.manages;
  const [term, setTerm] = useState(d.term);
  const { data: a, error, reload } = useLoad(() => Promise.all([
    api(`/api/requests/public?term=${term}`),
    bank ? api(`/api/bank/activity?term=${term}`) : null,
  ]), [term]);
  const [only, setOnly] = useState(start || '');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [txn, setTxn] = useState(null);
  const [fine, setFine] = useState(null);
  const [check, setCheck] = useState(false);
  const refresh = () => { reload(); return new Promise((r) => setTimeout(r, 700)); };

  const [pub, feed] = a || [];
  // One shape for both feeds.
  const rows = useMemo(() => {
    if (!a) return [];
    if (feed) {
      return feed.rows.map((t) => ({
        key: `t${t.id}`, t, date: t.date, amount: t.amount_cents, budget: t.budget || null,
        title: t.item || t.merchant, sub: [t.item ? t.merchant : null, t.budget, t.user_name ? t.user_name.split(' ')[0] : null].filter(Boolean).join(' · ') || (t.amount_cents > 0 ? 'Money in' : t.status === 'ignored' ? 'Set aside by a rule' : t.status === 'ok' ? 'Cleared by the D' : 'Not matched'),
        needs: t.needs,
      }));
    }
    return pub.spending.map((s) => ({ key: `s${s.id}`, s, date: s.date, amount: -s.amount_cents, budget: s.budget, title: s.item, sub: s.budget }));
  }, [a]);
  const budgets = useMemo(() => [...new Set(rows.map((r) => r.budget).filter(Boolean))], [rows]);
  const needN = rows.filter((r) => r.needs).length;
  const shown = rows.filter((r) => {
    if (only === 'needs' && !r.needs) return false;
    if (only === 'in' && r.amount <= 0) return false;
    if (only && !['needs', 'in'].includes(only) && r.budget !== only) return false;
    return !q || `${r.title} ${r.sub} ${r.t ? r.t.description : ''}`.toLowerCase().includes(q.toLowerCase());
  });
  const days = [];
  for (const r of shown) {
    if (!days.length || days.at(-1).date !== r.date) days.push({ date: r.date, rows: [] });
    days.at(-1).rows.push(r);
  }
  const terms = pub ? pub.terms : [d.term];
  const chip = (v, label, n) => (
    <button key={v || 'all'} className={`chip${only === v ? ' on' : ''}`} onClick={() => setOnly(only === v && v ? '' : v)}>
      {v && !['needs', 'in'].includes(v) && <span className="m-dot" style={{ '--c': budgetColor(v) }} />}{label}{n ? ` ${n}` : ''}
    </button>
  );
  return (
    <Page title="Activity" back="Money" onBack={onBack} right={feed && feed.d ? <button className="nav-btn" onClick={() => setCheck(true)}>Bank check</button> : null}>
      <PullRefresh onRefresh={refresh}>
        <div className="rq m">
          {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : (
            <>
              <div className="m-act-top">
                {terms.length > 1 ? (
                  <select className="m-term" value={term} onChange={(e) => { setTerm(e.target.value); setOnly(''); }}>
                    {terms.map((t) => <option key={t} value={t}>{termName(t)}</option>)}
                  </select>
                ) : <span className="m-term">{termName(term)}</span>}
                <span className="m-fresh">{feed ? (feed.last_import ? `Wells Fargo · updated ${ago(feed.last_import)}` : 'No bank feed yet') : 'Approved purchases'}</span>
              </div>
              <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={feed ? 'Search activity' : 'Search purchases'} />
              <div className="chips hscroll m-chips">
                {chip('', 'All')}
                {needN > 0 && chip('needs', 'Needs a look', needN)}
                {feed && chip('in', 'Money in')}
                {budgets.map((b) => chip(b, b))}
              </div>
              {!shown.length && <div className="m-empty"><p>{q || only ? 'Nothing matches.' : feed ? 'No bank activity this semester yet.' : 'Nothing approved yet this semester.'}</p></div>}
              {days.map((g) => (
                <div key={g.date}>
                  <div className="m-day">{fmtDate(g.date)}</div>
                  <div className="list">
                    {g.rows.map((r) => r.needs ? (
                      <SwipeRow key={r.key}
                        right={{ label: 'Match', icon: 'link', tone: 'accent', keep: true, run: () => setTxn(r.t) }}
                        left={{ label: "It's fine", icon: 'check', tone: 'good', keep: true, run: () => setFine(r.t) }}>
                        <Line r={r} onOpen={() => setTxn(r.t)} />
                      </SwipeRow>
                    ) : <Line key={r.key} r={r} onOpen={() => setOpen(r)} />)}
                  </div>
                </div>
              ))}
              {needN > 0 && <p className="m-foot">Swipe a charge right to match it to a purchase, or left if it's fine.</p>}
            </>
          )}
        </div>
      </PullRefresh>
      {open && <DetailSheet r={open} onClose={() => setOpen(null)} />}
      {txn && <TxnSheet t={txn} onClose={() => setTxn(null)} onDone={() => { setTxn(null); reload(); }} />}
      {fine && <FineSheet t={fine} onClose={() => setFine(null)} onDone={() => { setFine(null); reload(); }} />}
      {check && <BankPage onBack={() => { setCheck(false); reload(); }} />}
    </Page>
  );
}

function Line({ r, onOpen }) {
  const out = r.amount < 0;
  return (
    <button className="row m-line" onClick={onOpen} style={{ '--c': budgetColor(r.budget) }}>
      <span className={`m-avatar${r.budget ? '' : ' none'}`}>{r.budget ? r.budget.slice(0, 1).toUpperCase() : out ? '?' : '+'}</span>
      <div className="grow">
        <div className="m-line-title">{r.title}</div>
        <div className="sub">{r.sub}</div>
        {r.needs && <span className="rq-chip pending">Needs a look</span>}
      </div>
      <span className={`m-line-amt${out ? '' : ' in'}`}>{out ? '−' : '+'}{cents(Math.abs(r.amount))}</span>
    </button>
  );
}

function DetailSheet({ r, onClose }) {
  const t = r.t;
  return (
    <Sheet title={t ? t.merchant : r.title} onClose={onClose} left="Done">
      <div className="rq m">
        <div className={`m-detail-amt${r.amount > 0 ? ' in' : ''}`}>{r.amount < 0 ? '−' : '+'}{cents(Math.abs(r.amount))}</div>
        <div className="list">
          {(t ? t.item : r.title) && <div className="row"><div className="grow">For</div><span className="val">{t ? t.item : r.title}</span></div>}
          {r.budget && <div className="row"><div className="grow">Budget</div><span className="val"><span className="m-dot" style={{ '--c': budgetColor(r.budget) }} /> {r.budget}</span></div>}
          {t && t.user_name && <div className="row"><div className="grow">{t.method === 'personal' ? 'Paid back to' : 'Logged by'}</div><span className="val">{t.user_name}</span></div>}
          <div className="row"><div className="grow">{t ? 'Posted' : 'Bought on'}</div><span className="val">{fmtDate(r.date)}</span></div>
          {t && t.note && <div className="row stack"><span className="sub">D's note</span><div>{t.note}</div></div>}
          {t && <div className="row stack"><span className="sub">Bank says</span><div className="selectable">{t.description}</div></div>}
        </div>
        {!t && <p className="m-foot">Approved purchases show the date, amount, budget and what it was for. Never who bought it.</p>}
      </div>
    </Sheet>
  );
}

// The D clears an unmatched charge with a reason (house bill, refund, transfer).
function FineSheet({ t, onClose, onDone }) {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const save = async () => {
    try { await api(`/api/bank/txns/${t.id}/ok`, { method: 'POST', body: { note } }); toast('Cleared'); onDone(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title={`${t.merchant} · ${cents(Math.abs(t.amount_cents))}`} onClose={onClose} right="Clear" onRight={save} rightDisabled={note.trim().length < 2}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>Bank says: {t.description}</p>
      <div className="list"><label className="row stack"><input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's fine (house bill, refund, transfer)" maxLength={200} /></label></div>
      <p className="muted small" style={{ margin: '0 4px' }}>Goes in Edit history with your reason. Bills that come every month are better as a rule under Bank check.</p>
    </Sheet>
  );
}

// One budget: its bar and everything logged against it. A, B and D see waiting ones and names; everyone else sees
// the public list.
export function BudgetPage({ b, d, onBack }) {
  const mgr = !!d.me.manages;
  const { data: a, error, reload } = useLoad(() => api(mgr ? `/api/requests/all?term=${d.term}` : `/api/requests/public?term=${d.term}`), []);
  const [open, setOpen] = useState(null);
  const items = !a ? [] : mgr
    ? a.receipts.filter((r) => r.budget_id === b.id && r.status !== 'denied')
    : a.spending.filter((s) => s.budget === b.name).map((s) => ({ id: s.id, item: s.item, cost_cents: s.amount_cents, purchased_on: s.date, status: 'approved' }));
  const months = [];
  for (const r of items) {
    const m = r.purchased_on.slice(0, 7);
    if (!months.length || months.at(-1).m !== m) months.push({ m, rows: [] });
    months.at(-1).rows.push(r);
  }
  const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  const pct = b.pct ?? 0;
  return (
    <Page title={b.name} back="Money" onBack={onBack}>
      <div className="rq m" style={{ '--c': budgetColor(b.name) }}>
        <div className="m-hero small">
          <div className="m-hero-term"><span className="m-dot" /> {b.name} · {termName(d.term)}</div>
          <div className={`m-hero-amt ${levelOf(pct)}`}>{cents(b.spent_cents)}</div>
          <div className="m-hero-of">spent of {cents(b.allocated_cents)}</div>
          <Bar pct={pct} pace={termPace(d.term).frac} big />
          <div className="m-hero-foot"><span>{b.remaining_cents >= 0 ? `${cents(b.remaining_cents)} left` : `${cents(-b.remaining_cents)} over`}</span><span>{b.pct === null ? '' : `${pct}% used`}</span></div>
        </div>
        {error ? <div className="empty">{error.message}</div> : !a ? <Spinner /> : !items.length ? (
          <div className="m-empty"><p>Nothing logged against {b.name} yet.</p></div>
        ) : months.map((g) => (
          <div key={g.m}>
            <div className="m-day">{monthName(g.m)}</div>
            <div className="list">
              {g.rows.map((r) => {
                const Tag = mgr ? 'button' : 'div';
                return (
                  <Tag key={r.id} className={`row m-line${r.status === 'pending' ? ' dim' : ''}`} onClick={mgr ? () => setOpen(r) : undefined}>
                    <div className="grow">
                      <div className="m-line-title">{r.item}</div>
                      <div className="sub">{mgr ? `${r.user_name} · ` : ''}{fmtDate(r.purchased_on, { dow: false })}</div>
                      {mgr && r.status !== 'approved' && <Chip r={r} />}
                    </div>
                    <span className="m-line-amt">{cents(r.cost_cents)}</span>
                  </Tag>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {open && mgr && <PurchasePage back={b.name} r={open} d={d} onBack={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </Page>
  );
}


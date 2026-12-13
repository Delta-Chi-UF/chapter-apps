import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import { Icon, PullRefresh, Screen, Spinner, useCountUp, useLoad } from '../../ui.jsx';
import { fmtDate } from '../../../../shared/time.js';
import { AllPage, ApproversPage, Bar, BudgetSheet, budgetColor, cents, levelOf, nextTerm, PlanPage, sum, termName, termPace, useHold } from './shared.jsx';
import { ActivityPage, BudgetPage } from './Activity.jsx';

// Money app › Budgets (the first tab; Dec 2026, split from Requests). worker/apps/requests/requests.js (GET /api/requests).
// The semester at a glance: one hero total with a pace tick, a card per budget (over-budget ones first), and the last
// few purchases with See all (the Activity page). A, B and D long-press a card to edit it. The D gets a "needs a look"
// card when bank charges are waiting.

export default function Budgets({ active }) {
  const { me, refreshMe, toast } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/requests'), [active]);
  const [page, setPage] = useState(null); // { kind: 'budget', b } | { kind: 'activity', only } | 'all' | 'approvers'
  const [edit, setEdit] = useState(null);
  const refresh = () => { reload(); refreshMe(); return new Promise((r) => setTimeout(r, 700)); };
  const copy = async () => {
    try { const r = await api('/api/budgets/copy', { method: 'POST' }); toast(`Copied the ${termName(r.from)} budgets`); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const needs = me.badges.bank || 0;
  const list = d ? [...d.budgets].sort((a, b) => (b.pct >= 100) - (a.pct >= 100)) : [];
  return (
    <Screen title="Money" right={<BellButton />}>
      <PullRefresh onRefresh={refresh}>
        <div className="rq m">
          {error ? <div className="empty">{error.message}</div> : !d ? <Spinner /> : (
            <>
              <Hero d={d} />

              {d.me.d && needs > 0 && (
                <button className="m-alert press" onClick={() => setPage({ kind: 'activity', only: 'needs' })}>
                  <Icon name="flag" /><div className="grow"><b>{needs} bank {needs === 1 ? 'charge needs' : 'charges need'} a look</b><span>Money left the account and nobody logged it.</span></div><Icon name="right" className="chev" />
                </button>
              )}

              <div className="m-head"><h3>Budgets</h3>{d.me.manages && <button className="link-btn" onClick={() => setEdit({})}>Add</button>}</div>
              {!list.length ? (
                <div className="m-empty">
                  <p>{d.me.manages ? `No budgets for ${termName(d.term)} yet.` : `Exec hasn't set ${termName(d.term)} budgets yet.`}</p>
                  {d.me.manages && <button className="btn" onClick={() => setEdit({})}>Add the first budget</button>}
                  {d.me.manages && <button className="link-btn" onClick={copy}>Copy last semester's budgets</button>}
                </div>
              ) : (
                <div className="m-cards">
                  {list.map((b, k) => <BudgetCard key={b.id} b={b} k={k} pace={termPace(d.term).frac}
                    onOpen={() => setPage({ kind: 'budget', b })} onHold={d.me.manages ? () => setEdit(b) : null} />)}
                </div>
              )}
              {d.me.manages && list.length > 0 && <p className="m-foot">Press and hold a budget to change it. Every brother sees these bars.</p>}

              <div className="m-head"><h3>Recent activity</h3><button className="link-btn" onClick={() => setPage({ kind: 'activity' })}>See all</button></div>
              <div className="list">
                {!d.spending.length && <div className="row"><div className="grow sub">Nothing approved yet this semester.</div></div>}
                {d.spending.slice(0, 5).map((s) => <SpendLine key={s.id} s={s} />)}
              </div>

              {d.me.manages && (
                <div className="list">
                  <button className="row" onClick={() => setPage('plan')}><Icon name="cal" className="ico" /><div className="grow">Plan {termName(nextTerm(d.term))}</div><Icon name="right" className="chev" /></button>
                  <button className="row" onClick={() => setPage('all')}><Icon name="list" className="ico" /><div className="grow">Every request and CSV</div><Icon name="right" className="chev" /></button>
                  {d.me.d && <button className="row" onClick={() => setPage('approvers')}><Icon name="users" className="ico" /><div className="grow">Who approves</div><Icon name="right" className="chev" /></button>}
                </div>
              )}
            </>
          )}
        </div>
      </PullRefresh>
      {page && page.kind === 'budget' && <BudgetPage b={page.b} d={d} onBack={() => setPage(null)} />}
      {page && page.kind === 'activity' && <ActivityPage d={d} only={page.only} onBack={() => { setPage(null); refreshMe(); }} />}
      {page === 'all' && <AllPage onBack={() => { setPage(null); reload(); }} />}
      {page === 'plan' && <PlanPage term={nextTerm(d.term)} onBack={() => setPage(null)} />}
      {page === 'approvers' && <ApproversPage onBack={() => { setPage(null); reload(); }} />}
      {edit && <BudgetSheet b={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </Screen>
  );
}

// The one big number: spent this semester, of the total, with the pace tick and days left.
function Hero({ d }) {
  const spent = sum(d.budgets, 'spent_cents'), alloc = sum(d.budgets, 'allocated_cents');
  const shown = useCountUp(spent);
  const pace = termPace(d.term);
  const pct = alloc ? (spent / alloc) * 100 : 0;
  const ahead = alloc && pace.frac > 0.05 && pct > pace.frac * 100 + 10;
  return (
    <div className="m-hero">
      <div className="m-hero-term">{termName(d.term)}</div>
      <div className={`m-hero-amt ${levelOf(pct)}`}>{cents(shown)}</div>
      <div className="m-hero-of">spent of {cents(alloc)} budgeted</div>
      <Bar pct={pct} pace={pace.frac} big />
      <div className="m-hero-foot">
        <span>{alloc - spent >= 0 ? `${cents(alloc - spent)} left` : `${cents(spent - alloc)} over`}</span>
        <span>{pace.daysLeft ? `${pace.daysLeft} days of classes left` : 'Semester over'}</span>
      </div>
      {ahead ? <div className="m-hero-note">Spending is ahead of the semester's pace (the tick on the bar).</div> : null}
    </div>
  );
}

function BudgetCard({ b, k, pace, onOpen, onHold }) {
  const hold = useHold(onHold);
  const { fired, ...events } = hold;
  const pct = b.pct ?? 0;
  return (
    <button className="m-card press" {...events} onClick={() => { if (!fired.current) onOpen(); }} style={{ '--c': budgetColor(b.name) }}>
      <div className="m-card-head">
        <span className="m-dot" /><span className="m-card-name">{b.name}</span>
        <span className={`m-card-amt ${levelOf(pct)}`}>{cents(b.spent_cents)} <span>of {cents(b.allocated_cents)}</span></span>
      </div>
      <Bar pct={pct} k={k} pace={pace} />
      <div className="m-card-foot">
        <span className={levelOf(pct)}>{b.remaining_cents >= 0 ? `${cents(b.remaining_cents)} left` : `${cents(-b.remaining_cents)} over`}</span>
        <span>{b.pct === null ? 'No amount set' : `${pct}%`}{b.pending_cents ? ` · ${cents(b.pending_cents)} waiting` : ''}</span>
      </div>
    </button>
  );
}

// One line of the public list: what it was for, its budget's dot, the date and the amount. Never who bought it.
export function SpendLine({ s, onOpen }) {
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className="row m-line" onClick={onOpen} style={{ '--c': budgetColor(s.budget) }}>
      <span className="m-avatar">{(s.budget || '?').slice(0, 1).toUpperCase()}</span>
      <div className="grow"><div className="m-line-title">{s.item}</div><div className="sub">{s.budget} · {fmtDate(s.date, { dow: false })}</div></div>
      <span className="m-line-amt">−{cents(s.amount_cents)}</span>
    </Tag>
  );
}

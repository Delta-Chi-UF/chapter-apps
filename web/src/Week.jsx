import React, { useState } from 'react';
import { MoneyPage } from './Money.jsx';
import { useApp } from './App.jsx';
import { api } from './lib.js';
import { Icon, Page, Spinner, useLoad } from './ui.jsx';
import { dateKey, fmtDate, fmtTime } from '../../shared/time.js';

// Your week: what this brother has to do from Monday to Sunday. Home shows a small card (WeekCard) that opens it;
// Profile has a row too. It lists mandatory events, cleaning, polls waiting, repairs and unpaid fines.

export function weekSummary(w) {
  if (!w) return '';
  const parts = [];
  const must = w.events.length;
  if (must) parts.push(`${must} ${must === 1 ? 'event' : 'events'} to be at`);
  if (w.cleaning) parts.push(`Cleaning: ${w.cleaning.rooms.join(', ')}`);
  if (w.waiting) parts.push(`${w.waiting} to answer`);
  if (w.repairs.length) parts.push(`${w.repairs.length} ${w.repairs.length === 1 ? 'repair' : 'repairs'}`);
  if (w.fines) parts.push(`${w.fines.total} in fines`);
  return parts.join(' · ') || 'Nothing due this week';
}

export function WeekCard({ week, onOpen }) {
  const busy = week && (week.events.length || week.cleaning || week.waiting || week.repairs.length || week.fines);
  return (
    <button className="hm-card hm-week" onClick={onOpen}>
      <span className={`hm-week-icon${busy ? ' on' : ''}`}><Icon name="check" size={20} /></span>
      <span className="grow">
        <span className="hm-week-title">Your week</span>
        <span className="hm-week-sub">{week ? weekSummary(week) : 'Loading…'}</span>
      </span>
      <Icon name="right" className="chev" />
    </button>
  );
}

export function YourWeek({ onBack, back = 'Home' }) {
  const { openApp, openEvent, go } = useApp();
  const [money, setMoney] = useState(false);
  const { data: w, error } = useLoad(() => api('/api/me/week'), []);
  const open = (fn) => { onBack(); setTimeout(fn, 280); };
  return (
    <Page title="Your Week" back={back} onBack={onBack}>
      {error ? <div className="empty">{error.message}</div> : !w ? <Spinner /> : (
        <>
          <p className="muted small" style={{ margin: '0 4px 14px' }}>Week of {fmtDate(w.from, { long: true })}</p>

          <div className="list-title">Events you need to be at</div>
          <div className="list">
            {!w.events.length && <div className="row"><div className="grow sub">No mandatory events left this week.</div></div>}
            {w.events.map((e) => (
              <button key={e.id} className="row" onClick={() => open(() => { openApp('calendar'); openEvent(e.id); })}>
                <span className="up-dot" style={{ '--c': `var(--cat-${e.category_id})` }} />
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{e.title}</div>
                  <div className="sub">
                    {fmtDate(dateKey(e.start_at))}{e.all_day ? '' : ` · ${fmtTime(e.start_at)}`}{e.location ? ` · ${e.location}` : ''}
                    {e.mandatory ? ` · Mandatory${e.fine_amount ? ` ($${e.fine_amount} fine)` : ''}` : ' · Picked for you'}
                  </div>
                </div>
                <Icon name="right" className="chev" />
              </button>
            ))}
          </div>

          <div className="list-title">Cleaning</div>
          <div className="list">
            {w.cleaning ? (
              <button className="row" onClick={() => open(() => go('housing'))}>
                <div className="grow">{w.cleaning.rooms.join(', ')}<div className="sub">{w.cleaning.class} · posted until {fmtTime(w.cleaning.expires_at)} {fmtDate(dateKey(w.cleaning.expires_at))}</div></div>
                <Icon name="right" className="chev" />
              </button>
            ) : <div className="row"><div className="grow sub">No cleaning for your pledge class right now.</div></div>}
          </div>

          {w.waiting > 0 && (
            <>
              <div className="list-title">Waiting on you</div>
              <div className="list">
                <button className="row" onClick={() => open(() => go('mine', { polls: true }))}>
                  <div className="grow">{w.waiting} {w.waiting === 1 ? 'poll or availability request' : 'polls and availability requests'}</div>
                  <Icon name="right" className="chev" />
                </button>
              </div>
            </>
          )}

          {w.repairs.length > 0 && (
            <>
              <div className="list-title">Repairs assigned to you</div>
              <div className="list">
                {w.repairs.map((r) => (
                  <button key={r.id} className="row" onClick={() => open(() => go('housing-repairs'))}>
                    <div className="grow">{r.body}</div>
                    <Icon name="right" className="chev" />
                  </button>
                ))}
              </div>
            </>
          )}
          {w.fines && (
            <>
              <div className="list-title">Unpaid fines</div>
              <div className="list">
                <button className="row" onClick={() => setMoney(true)}>
                  <div className="grow">{w.fines.count} {w.fines.count === 1 ? 'fine' : 'fines'} · ${w.fines.total}<div className="sub">Pay in MyGreek</div></div>
                  <Icon name="right" className="chev" />
                </button>
              </div>
            </>
          )}
          <p className="list-foot" style={{ marginTop: 0 }}>Mandatory events, your cleaning, sober monitor shifts and unpaid fines show up here.</p>
        </>
      )}
      {money && <MoneyPage back="Your Week" onBack={() => setMoney(false)} />}
    </Page>
  );
}

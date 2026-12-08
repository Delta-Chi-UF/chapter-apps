import React, { useEffect, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, fmtStamp } from '../../lib.js';
import { Icon, Screen, Spinner, useLoad } from '../../ui.jsx';
import { EventItem } from './Calendar.jsx';
import { EventDetail, EventForm } from './Events.jsx';
import Polls from './Polls.jsx';
import { todayKey, dateKey, addDays, fmtDate } from '../../../../shared/time.js';

// Calendar's second tab: only what he's expected at (mandatory events meant for him, events he was picked for,
// sober monitor shifts, the ones he said Yes to), his cleaning, and Polls that are waiting on him.
export default function MyEvents({ active }) {
  const { me, cats, focus, clearFocus, dataVersion, bump } = useApp();
  const [days, setDays] = useState(28);
  const { data, error } = useLoad(() => api(`/api/me/events?days=${days}`), [days, dataVersion, active]);
  const [polls, setPolls] = useState(false);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);

  // Poll links (?poll=, ?availability=) and Your week's "waiting" row open Polls here.
  useEffect(() => {
    if (!focus) return;
    if (focus.poll || focus.availability) setPolls(true);
    else if (focus.polls) { setPolls(true); clearFocus(); }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = todayKey();
  const groups = new Map();
  for (const e of (data && data.events) || []) {
    const k = dateKey(e.start_at) < today ? today : dateKey(e.start_at);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const waiting = me.badges.polls;
  const why = (e) => [
    e.sober_me && 'Sober monitor',
    e.mandatory && 'Mandatory',
    !e.mandatory && e.for_me && 'Picked for you',
    e.my_rsvp === 'yes' && 'You said yes',
  ].filter(Boolean).join(' · ');

  return (
    <>
      <Screen title="My events" right={<BellButton />}>
        <div className="list">
          <button className="row" onClick={() => setPolls(true)}>
            <Icon name="poll" className="ico" />
            <div className="grow">Polls<div className="sub">{waiting ? `${waiting} waiting on you` : 'Nothing waiting on you'}</div></div>
            {waiting > 0 && <span className="count-pill">{waiting}</span>}
            <Icon name="right" className="chev" />
          </button>
        </div>
        {data && data.cleaning && (
          <div className="list">
            <div className="row"><Icon name="broom" className="ico" /><div className="grow">
              Cleaning: {data.cleaning.rooms.join(', ')}
              <div className="sub">{data.cleaning.class} · posted until {fmtStamp(data.cleaning.expires_at)}</div>
            </div></div>
          </div>
        )}
        {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
          <div className="mine-list">
            {!groups.size && <div className="empty">Nothing you're expected at in the next {days / 7} weeks.</div>}
            {[...groups.keys()].sort().map((k) => (
              <div className="list-day" key={k}>
                <h4 className={k === today ? 'today' : ''}>{k === today ? 'Today' : k === addDays(today, 1) ? 'Tomorrow' : fmtDate(k, { long: true })}</h4>
                {groups.get(k).map((e) => (
                  <div key={e.id}>
                    <EventItem ev={e} day={k} onOpen={setOpen} />
                    {why(e) && <div className="mine-why">{why(e)}</div>}
                  </div>
                ))}
              </div>
            ))}
            {days < 180 && <div style={{ padding: '8px 16px' }}><button className="btn secondary" onClick={() => setDays(Math.min(180, days + 28))}>Show more</button></div>}
            <p className="list-foot">Mandatory events, events you were picked for, your sober monitor shifts and the events you said yes to.</p>
          </div>
        )}
      </Screen>
      {polls && <Polls active asPage onClose={() => setPolls(false)} />}
      {open && (
        <EventDetail id={open} back="My events" onClose={() => setOpen(null)} onChanged={bump}
          onEdit={(ev) => { setOpen(null); setForm({ event: ev }); }} onDuplicate={(ev) => { setOpen(null); setForm({ duplicate: ev }); }} />
      )}
      {form && <EventForm initial={form} cats={cats} onClose={() => setForm(null)} onSaved={() => { setForm(null); bump(); }} />}
    </>
  );
}

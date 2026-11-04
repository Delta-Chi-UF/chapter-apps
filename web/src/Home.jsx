import React from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, catStyle } from './lib.js';
import { Icon, Screen, useLoad } from './ui.jsx';
import { APPS } from './apps.jsx';
import { todayKey, addDays, dateKey, fmtDate, fmtTime } from '../../shared/time.js';

export default function Home() {
  const { me, openApp, openEvent, dataVersion } = useApp();
  const first = (me.user.name || '').split(' ')[0];

  // Next 10 events (looking up to two months ahead), so Home is useful before you even open the calendar.
  const today = todayKey();
  const { data: events } = useLoad(() => api(`/api/events?from=${today}&to=${addDays(today, 60)}`), [today, dataVersion]);
  const now = Date.now();
  const next = (events || []).filter((e) => new Date(e.end_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 10);

  return (
    <Screen title="Delta Chi" right={<BellButton />}>
      <p className="home-hi">{first ? `Hey ${first}.` : 'Welcome.'}</p>

      <div className="list-title">Apps</div>
      <div className="app-grid">
        {APPS.map((a) => {
          const n = a.badge ? a.badge(me) : 0;
          return (
            <button key={a.id} className="app-tile" onClick={() => openApp(a.id)}>
              <span className="app-icon">
                <img src={a.icon} alt="" />
                {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
              </span>
              <span className="app-name">{a.name}</span>
              <span className="app-blurb">{a.blurb}</span>
            </button>
          );
        })}
      </div>

      <div className="list-title">Up next</div>
      <div className="list">
        {!events ? <div className="row"><div className="grow sub">Loading…</div></div>
          : !next.length ? <div className="row"><div className="grow sub">Nothing on the calendar for the next two months.</div></div>
          : next.map((e) => (
            <button key={e.id} className="row" onClick={() => { openApp('calendar'); openEvent(e.id); }}>
              <span className="up-dot" style={catStyle(e.category_id)} />
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{e.title}</div>
                <div className="sub">{fmtDate(dateKey(e.start_at))}{e.all_day ? '' : ` · ${fmtTime(e.start_at)}`}{e.location ? ` · ${e.location}` : ''}</div>
              </div>
              <Icon name="right" className="chev" />
            </button>
          ))}
      </div>
      <p className="small muted center">Delta Chi · Florida Chapter</p>
    </Screen>
  );
}

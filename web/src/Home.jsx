import React, { useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, catStyle } from './lib.js';
import { Icon, Screen, Sheet, useLoad } from './ui.jsx';
import { APPS } from './apps.jsx';
import { todayKey, addDays, dateKey, fmtDate, fmtTime } from '../../shared/time.js';

export default function Home() {
  const { me, openApp, openEvent, dataVersion } = useApp();
  const first = (me.user.name || '').split(' ')[0];
  const [moreOpen, setMoreOpen] = useState(false);
  const visible = APPS.filter((a) => !a.show || a.show(me));
  const main = visible.filter((a) => !a.more);
  const more = visible.filter((a) => a.more);
  const moreBadge = more.reduce((n, a) => n + badgeOf(a, me), 0);

  // Next 10 events (looking up to two months ahead), so Home is useful before you even open the calendar.
  const today = todayKey();
  const { data: events } = useLoad(() => api(`/api/events?from=${today}&to=${addDays(today, 60)}`), [today, dataVersion]);
  const now = Date.now();
  const next = (events || []).filter((e) => new Date(e.end_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 10);

  return (
    <Screen title="Delta Chi" right={<BellButton />}>
      <p className="home-hi">{first ? `Hey ${first}.` : 'Welcome.'}</p>

      {/* Apps take one row of small icons, like an iPhone home screen, so "Up next" sits near the top.
          Less important apps (more: true) live in a "More" folder at the end of the row. */}
      <div className="app-row">
        {main.map((a) => <AppIcon key={a.id} app={a} me={me} onOpen={() => openApp(a.id)} />)}
        {more.length > 0 && (
          <button className="app-btn" onClick={() => setMoreOpen(true)}>
            <span className="app-icon folder">
              {more.slice(0, 4).map((a) => <img key={a.id} src={a.icon} alt="" />)}
              {moreBadge > 0 && <span className="badge-dot">{moreBadge > 9 ? '9+' : moreBadge}</span>}
            </span>
            <span className="app-label">More</span>
          </button>
        )}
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
      {moreOpen && (
        <Sheet title="More" left="Done" onClose={() => setMoreOpen(false)}>
          <div className="list">
            {more.map((a) => {
              const n = badgeOf(a, me);
              return (
                <button key={a.id} className="row" onClick={() => { setMoreOpen(false); if (a.href) window.open(a.href, '_blank', 'noopener'); else openApp(a.id); }}>
                  <img className="more-icon" src={a.icon} alt="" />
                  <div className="grow">{a.name}<div className="sub">{a.blurb}</div></div>
                  {n > 0 && <span className="badge-dot static">{n > 9 ? '9+' : n}</span>}
                  <Icon name="right" className="chev" />
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
    </Screen>
  );
}

const badgeOf = (a, me) => (a.badge ? a.badge(me) : 0);

function AppIcon({ app, me, onOpen }) {
  const n = badgeOf(app, me);
  return (
    <button className="app-btn" onClick={onOpen}>
      <span className="app-icon">
        <img src={app.icon} alt="" />
        {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
      </span>
      <span className="app-label">{app.name}</span>
    </button>
  );
}

import React, { useState } from 'react';
import { useApp, BellButton } from './App.jsx';
import { api, catStyle } from './lib.js';
import { Icon, Screen, Sheet, useLoad } from './ui.jsx';
import { APPS } from './apps.jsx';
import { todayKey, addDays, dateKey, fmtDate, fmtTime } from '../../shared/time.js';

export default function Home() {
  const { me, openApp, openEvent, dataVersion } = useApp();
  const first = (me.user.name || '').split(' ')[0];
  const [openFolder, setOpenFolder] = useState(null);
  const visible = APPS.filter((a) => !a.show || a.show(me));
  const main = visible.filter((a) => !folderOf(a));
  const folders = FOLDERS.map((f) => ({ ...f, apps: visible.filter((a) => folderOf(a) === f.id) })).filter((f) => f.apps.length);
  const folder = folders.find((f) => f.id === openFolder);
  const open = (a) => {
    setOpenFolder(null);
    if (a.href) window.open(a.href, '_blank', 'noopener');
    else if (a.link) location.assign(a.link);
    else openApp(a.id);
  };

  // Next 10 events (looking up to two months ahead), so Home is useful before you even open the calendar.
  const today = todayKey();
  const active = me.user.member === 'active';
  const { data: events } = useLoad(() => (active ? api(`/api/events?from=${today}&to=${addDays(today, 60)}`) : Promise.resolve([])), [today, dataVersion, active]);
  const now = Date.now();
  const next = (events || []).filter((e) => new Date(e.end_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 10);

  return (
    <Screen title="Delta Chi" right={<BellButton />}>
      <p className="home-hi">{first ? `Hey ${first}.` : 'Welcome.'}</p>

      {/* Apps take one row of small icons, like an iPhone home screen, so "Up next" sits near the top.
          Other apps live in folders (Games, More) at the end of the row. */}
      <div className="app-row">
        {main.map((a) => <AppIcon key={a.id} app={a} me={me} onOpen={() => open(a)} />)}
        {folders.map((f) => {
          const n = f.apps.reduce((sum, a) => sum + badgeOf(a, me), 0);
          return (
            <button key={f.id} className="app-btn" onClick={() => setOpenFolder(f.id)}>
              <span className="app-icon folder">
                {f.apps.slice(0, 4).map((a) => <img key={a.id} src={a.icon} alt="" />)}
                {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
              </span>
              <span className="app-label">{f.name}</span>
            </button>
          );
        })}
      </div>

      {active && <div className="list-title">Up next</div>}
      {active && <div className="list">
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
      </div>}

      <p className="small muted center">Delta Chi · Florida Chapter</p>
      {folder && (
        <Sheet title={folder.name} left="Done" onClose={() => setOpenFolder(null)}>
          <div className="list">
            {folder.apps.map((a) => {
              const n = badgeOf(a, me);
              return (
                <button key={a.id} className="row" onClick={() => open(a)}>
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

// Folders at the end of the Home icon row, in this order. An app joins one with folder: '<id>' in apps.jsx (more: true = 'more').
const FOLDERS = [
  { id: 'games', name: 'Games' },
  { id: 'more', name: 'More' },
];
const folderOf = (a) => a.folder || (a.more ? 'more' : null);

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

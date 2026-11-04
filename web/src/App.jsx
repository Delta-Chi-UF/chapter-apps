import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, syncPush, ago } from './lib.js';
import { Icon, Sheet, Spinner } from './ui.jsx';
import Auth, { ProfileSetup } from './Auth.jsx';
import Calendar from './Calendar.jsx';
import Polls from './Polls.jsx';
import Profile from './Profile.jsx';
import Admin from './Admin.jsx';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export default function App() {
  const [me, setMe] = useState(undefined);
  const [fatal, setFatal] = useState(null);

  const load = useCallback(() => api('/api/me').then((m) => { setMe(m); setFatal(null); }).catch((e) => {
    if (e.status === 401) setMe(null);
    else setFatal(e.message);
  }), []);

  useEffect(() => {
    load();
    const out = () => setMe(null);
    window.addEventListener('dc-logout', out);
    return () => window.removeEventListener('dc-logout', out);
  }, [load]);

  if (me === undefined) {
    return (
      <div className="splash">
        {fatal ? <div className="empty">{fatal}<br /><br /><button className="btn sm" onClick={load}>Try again</button></div> : <img src="/icons/icon-192.png" alt="" />}
      </div>
    );
  }
  if (!me) return <Auth onDone={load} />;
  if (!me.user.name) return <ProfileSetup me={me} onDone={load} />;
  return <Main me={me} refreshMe={load} />;
}

function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`toast ${toast.kind || ''}`} role="status">{toast.msg}</div>;
}

function readLink(href) {
  const u = new URL(href, location.origin);
  const q = u.searchParams;
  return {
    event: q.get('event'), poll: q.get('poll'), availability: q.get('availability'),
    admin: q.get('admin'), inbox: q.get('inbox'), tab: q.get('tab'),
  };
}

function Main({ me, refreshMe }) {
  const [tab, setTab] = useState('calendar');
  const [toast, setToast] = useState(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [openEventId, setOpenEventId] = useState(null);
  const [focus, setFocus] = useState(null); // {poll|availability|admin}
  const [dataVersion, setDataVersion] = useState(0);
  const timer = useRef();

  const showToast = useCallback((msg, kind) => {
    clearTimeout(timer.current);
    setToast({ msg, kind });
    timer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const follow = useCallback((href) => {
    const l = readLink(href);
    if (l.event) { setTab('calendar'); setOpenEventId(Number(l.event)); }
    else if (l.poll) { setTab('polls'); setFocus({ poll: Number(l.poll) }); }
    else if (l.availability) { setTab('polls'); setFocus({ availability: Number(l.availability) }); }
    else if (l.admin && me.perms.admin) { setTab('admin'); setFocus({ admin: l.admin }); }
    else if (l.inbox) setInboxOpen(true);
    else if (l.tab) setTab(l.tab);
  }, [me.perms.admin]);

  useEffect(() => {
    if (location.search) {
      follow(location.href);
      history.replaceState(null, '', '/');
    }
    syncPush();
    const onMsg = (e) => e.data && e.data.type === 'navigate' && follow(e.data.url);
    navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', onMsg);
    // Refresh counts when the app comes back to the foreground.
    const onVis = () => document.visibilityState === 'visible' && refreshMe();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      navigator.serviceWorker && navigator.serviceWorker.removeEventListener('message', onMsg);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [follow, refreshMe]);

  const ctx = useMemo(() => ({
    me, refreshMe, toast: showToast,
    cats: new Map(me.categories.map((c) => [c.id, c])),
    canEdit: new Set(me.perms.editCats),
    openInbox: () => setInboxOpen(true),
    openEvent: setOpenEventId, openEventId,
    focus, clearFocus: () => setFocus(null),
    dataVersion, bump: () => setDataVersion((v) => v + 1),
    go: (t, f) => { setTab(t); if (f) setFocus(f); },
  }), [me, refreshMe, showToast, openEventId, focus, dataVersion]);

  const tabs = [
    ['calendar', 'Calendar', 'cal'],
    ['polls', 'Polls', 'poll'],
    ['profile', 'Profile', 'person'],
    ...(me.perms.admin ? [['admin', 'Admin', 'shield']] : []),
  ];

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <div className="screen">
          {tab === 'calendar' && <Calendar />}
          {tab === 'polls' && <Polls />}
          {tab === 'profile' && <Profile />}
          {tab === 'admin' && me.perms.admin && <Admin />}
        </div>
        <nav className="tabbar">
          {tabs.map(([id, label, icon]) => (
            <button key={id} className={`tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={tab === id}>
              <Icon name={icon} />
              {label}
              {id === 'admin' && me.pendingResets > 0 && <span className="badge-dot">{me.pendingResets}</span>}
            </button>
          ))}
        </nav>
      </div>
      {inboxOpen && <Inbox onClose={() => { setInboxOpen(false); refreshMe(); }} follow={(l) => { setInboxOpen(false); follow(l); }} />}
      <Toast toast={toast} />
    </AppCtx.Provider>
  );
}

export function BellButton() {
  const { me, openInbox } = useApp();
  return (
    <button className="icon-btn" onClick={openInbox} aria-label="Notifications">
      <Icon name="bell" />
      {me.unread > 0 && <span className="badge-dot">{me.unread > 9 ? '9+' : me.unread}</span>}
    </button>
  );
}

function Inbox({ onClose, follow }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    api('/api/inbox').then((r) => {
      setItems(r);
      if (r.some((n) => !n.read_at)) api('/api/inbox/read', { method: 'POST', body: {} }).catch(() => {});
    }).catch(() => setItems([]));
  }, []);
  return (
    <Sheet title="Notifications" onClose={onClose} left="Done">
      {!items ? <Spinner /> : !items.length ? <div className="empty">Nothing here yet. Notifications from exec show up here, even if push is off.</div> : (
        <div className="list">
          {items.map((n) => (
            <button key={n.id} className="row" onClick={() => n.link && follow(n.link)}>
              {!n.read_at && <span className="status-dot" style={{ background: 'var(--accent)' }} />}
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{n.title}</div>
                {n.body && <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{n.body}</div>}
                <div className="sub">{n.sent_by_name ? `${n.sent_by_name} · ` : ''}{ago(n.sent_at)}</div>
              </div>
              {n.link && <Icon name="right" className="chev" />}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

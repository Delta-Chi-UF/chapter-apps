import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, ago, pushStatus, setAppBadge } from './lib.js';
import { Icon, Sheet, Spinner, LayerContext, Tap } from './ui.jsx';
import Auth, { ProfileSetup, NotifyGate } from './Auth.jsx';
import Home from './Home.jsx';
import { APPS, appById, appByPath, appForTab } from './apps.jsx';
import Profile from './Profile.jsx';
import Admin from './Admin.jsx';
import { AlarmBar } from './Alarm.jsx';
import { useBanners, EventBar } from './apps/calendar/Extras.jsx';
import { ScanSheet, CheckinLanding, parseCheckin } from './Scan.jsx';
import { bindSwipe, setStyle, rubber, commits, after, MS, NO_DRAG } from './gesture.js';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// Local development has no push service in the preview browser.
const SKIP_PUSH_GATE = ['localhost', '127.0.0.1'].includes(location.hostname);

export default function App() {
  const [me, setMe] = useState(undefined);
  const [fatal, setFatal] = useState(null);
  const [push, setPush] = useState(SKIP_PUSH_GATE ? 'on' : null);
  const [landing, setLanding] = useState(() => !!parseCheckin(location.search));

  const load = useCallback(() => api('/api/me').then((m) => { setMe(m); setFatal(null); }).catch((e) => {
    if (e.status === 401) setMe(null);
    else setFatal(e.message);
  }), []);
  const checkPush = useCallback(() => (SKIP_PUSH_GATE ? Promise.resolve() : pushStatus().then(setPush)), []);

  useEffect(() => {
    load();
    checkPush();
    const out = () => setMe(null);
    // Re-check every time the app comes back: turning notifications off in Settings locks the app again.
    const onVis = () => document.visibilityState === 'visible' && checkPush();
    window.addEventListener('dc-logout', out);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('dc-logout', out);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load, checkPush]);

  if (me === undefined || (me && push === null)) {
    return (
      <div className="splash">
        {fatal ? <div className="empty">{fatal}<br /><br /><button className="btn sm" onClick={load}>Try again</button></div> : <img src="/icons/icon-192.png" alt="" />}
      </div>
    );
  }
  // A check-in code scanned with the phone's normal camera opens here: point him to the app instead.
  const outside = !me || (push !== 'on' && me.user.member === 'active');
  if (landing && outside) return <CheckinLanding onLogin={() => { history.replaceState(null, '', '/'); setLanding(false); }} />;
  if (!me) return <Auth onDone={load} />;
  if (!me.user.name || me.setup.needed) return <ProfileSetup me={me} onDone={load} />;
  // Inactive and alumni brothers get no notifications, so they aren't asked to turn them on.
  if (push !== 'on' && me.user.member === 'active') return <NotifyGate me={me} status={push} recheck={checkPush} />;
  return <Main me={me} refreshMe={load} />;
}

function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`toast ${toast.kind || ''}`} role="status">{toast.msg}</div>;
}

function readLink(href) {
  const q = new URL(href, location.origin).searchParams;
  return {
    event: q.get('event'), poll: q.get('poll'), availability: q.get('availability'),
    admin: q.get('admin'), inbox: q.get('inbox'), tab: q.get('tab'), resource: q.get('resource'),
    dodgegame: q.get('dodgegame'), diegame: q.get('diegame'), post: q.get('post'), alarm: q.get('alarm'), money: q.get('money'),
    checkin: parseCheckin(q.toString()),
  };
}

// Hub-wide tabs that sit next to whichever app is open.
const SHARED_TABS = [{ id: 'profile', label: 'Profile', icon: 'person' }, { id: 'admin', label: 'Admin', icon: 'shield' }];

function Main({ me, refreshMe }) {
  // appId = the app that is open (null = hub Home). Opening /calendar directly works like the old calendar link.
  const [appId, setAppId] = useState(() => (appByPath(oldPath(location.pathname)) || {}).id || null);
  const [tab, setTab] = useState(() => { const a = appById(appId); return a ? a.tabs[0].id : 'home'; });
  const [opened, setOpened] = useState(() => new Set(appId ? [appId] : []));
  const [toast, setToast] = useState(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [openEventId, setOpenEventId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [alarmOpen, setAlarmOpen] = useState(false);
  const [scan, setScan] = useState(null);
  const [banners, dismissBanner] = useBanners(me);
  const [dataVersion, setDataVersion] = useState(0);
  const timer = useRef();

  const showToast = useCallback((msg, kind) => {
    clearTimeout(timer.current);
    setToast({ msg, kind });
    timer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const openApp = useCallback((id, t) => {
    const a = appById(id);
    if (!a || !a.tabs.length) return; // link-only apps (href) open in the browser instead
    setOpened((s) => (s.has(id) ? s : new Set([...s, id])));
    setAppId(id);
    setTab(t || a.tabs[0].id);
  }, []);
  const goHome = useCallback(() => { setAppId(null); setTab('home'); }, []);
  // Apps open instantly (the zoom from the icon was removed on Dec 20 as too distracting).
  const openAppFrom = useCallback((id) => openApp(id), [openApp]);
  // Switch to any tab: an app's tab opens that app; Profile/Admin keep the current app.
  const go = useCallback((t, f) => {
    const a = appForTab(t);
    if (a) openApp(a.id, t); else if (t === 'home') goHome(); else setTab(t);
    if (f) setFocus(f);
  }, [openApp, goHome]);

  // Keep the address bar on the open app, so a copied link or a Home Screen install lands in the same place.
  useEffect(() => {
    const path = (appById(appId) || { path: '/' }).path;
    if (location.pathname !== path) history.replaceState(null, '', path + location.search);
  }, [appId]);

  const follow = useCallback((href) => {
    const u = new URL(href, location.origin);
    const l = readLink(href);
    const a = appByPath(oldPath(u.pathname));
    if (l.checkin) setScan(l.checkin);
    else if (l.event) { go('calendar'); setOpenEventId(Number(l.event)); }
    else if (l.poll) go('mine', { poll: Number(l.poll) });
    else if (l.availability) go('mine', { availability: Number(l.availability) });
    else if (l.resource) go('resources', { resource: Number(l.resource) });
    else if (l.post) go('important', { post: Number(l.post) });
    else if (l.dodgegame) go('dodge-games', { dodgegame: Number(l.dodgegame) });
    else if (l.diegame) go('die-games', { diegame: l.diegame });
    else if (l.admin && me.perms.admin) go('admin', { admin: l.admin });
    else if (l.money) go('profile', { money: l.money });
    else if (l.alarm) refreshMe().then(() => setAlarmOpen(true));
    else if (l.inbox) setInboxOpen(true);
    else if (l.tab) go(l.tab);
    else if (a) openApp(a.id);
  }, [me.perms.admin, go, openApp, refreshMe]);

  useEffect(() => {
    if (location.search) {
      follow(location.href);
      history.replaceState(null, '', location.pathname);
    }
    const onMsg = (e) => e.data && e.data.type === 'navigate' && follow(e.data.url);
    navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', onMsg);
    const onVis = () => document.visibilityState === 'visible' && refreshMe();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      navigator.serviceWorker && navigator.serviceWorker.removeEventListener('message', onMsg);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [follow, refreshMe]);

  // Home Screen icon badge: unread notifications + polls waiting on you.
  useEffect(() => { setAppBadge(me.unread + me.badges.polls); }, [me.unread, me.badges.polls]);

  const ctx = useMemo(() => ({
    me, refreshMe, toast: showToast,
    cats: new Map(me.categories.map((c) => [c.id, c])),
    canEdit: new Set(me.perms.editCats),
    openInbox: () => setInboxOpen(true),
    openEvent: setOpenEventId, openEventId,
    focus, clearFocus: () => setFocus(null),
    dataVersion, bump: () => setDataVersion((v) => v + 1),
    go, openApp, openAppFrom, goHome, appId,
    openScan: (p) => setScan(p || {}),
  }), [me, refreshMe, showToast, openEventId, focus, dataVersion, go, openApp, openAppFrom, goHome, appId]);

  const app = appById(appId);
  // Inside an app with 2 tabs they get their own bigger row on top; Apps, Profile and Admin sit smaller underneath.
  // An app with one tab (Late Plate, Resources) has nothing to switch between, so only the bottom row shows.
  const own = app ? app.tabs.filter((t) => !t.show || t.show(me)) : [];
  // Home sits in the middle of the bottom bar when there are three (Profile · Home · Admin); with two it comes first.
  const homeTab = { id: 'home', label: app ? 'Apps' : 'Home', icon: 'grid' };
  const shared = me.perms.admin ? [SHARED_TABS[0], homeTab, SHARED_TABS[1]] : [homeTab, SHARED_TABS[0]];
  const two = own.length > 1;
  useEffect(() => { document.documentElement.classList.toggle('in-app', two); }, [two]);
  const badge = (t) => (t.badge ? t.badge(me) : t.id === 'admin' ? me.pendingResets + me.pendingRoles : 0);
  const tabButton = (t, kind) => {
    const n = badge(t);
    return (
      <Tap key={t.id} className={`tab ${kind} ${tab === t.id ? 'on' : ''}`} onClick={() => pick(t.id)} aria-current={tab === t.id}>
        <Icon name={t.icon} />
        <span className="tab-label">{typeof t.label === 'function' ? t.label(me) : t.label}</span>
        {n > 0 && <span className="badge-dot">{n > 9 ? '9+' : n}</span>}
      </Tap>
    );
  };
  const pick = (id) => {
    if (id === 'home') { goHome(); } else setTab(id);
  };
  const appEl = useRef(null);
  const live = useRef(null);
  live.current = { app, own, shared, tab, two, pick };
  useTabSwipe(appEl, live);
  const pillAt = own.findIndex((t) => t.id === tab);
  // The tabs a sideways swipe reaches from here stay laid out and painted just off screen ("parked"), so a swipe
  // only moves layers that are already drawn instead of building a whole screen on its first frame.
  const swipeList = two && own.some((t) => t.id === tab) ? (app.swipeTabs === false ? [] : own) : shared;
  const at = swipeList.findIndex((t) => t.id === tab);
  const parkOf = (id) => (at < 0 ? 0 : swipeList[at - 1] && swipeList[at - 1].id === id ? -1 : swipeList[at + 1] && swipeList[at + 1].id === id ? 1 : 0);
  useParkBox(appEl, tab);

  // Every tab stays mounted so switching back keeps your place, like a native tab bar.
  return (
    <AppCtx.Provider value={ctx}>
      <div className="app" ref={appEl}>
        {me.alarm ? <AlarmBar alarm={me.alarm} refreshMe={refreshMe} toast={showToast} open={alarmOpen} setOpen={setAlarmOpen} />
          : banners.length > 0 && tab !== 'home' ? <EventBar banner={banners[0]} onDismiss={dismissBanner} onOpen={(id) => { openApp('calendar'); setOpenEventId(id); }} />
            : me.legacy && <LegacyBar mainUrl={me.legacy.mainUrl} />}
        <TabScreen hidden={tab !== 'home'} park={parkOf('home')} tab="home"><Home /></TabScreen>
        {APPS.filter((a) => opened.has(a.id)).map((a) => a.tabs.map((t) => (
          <TabScreen key={`${a.id}:${t.id}`} tab={t.id} className={a.className} hidden={appId !== a.id || tab !== t.id} park={appId === a.id ? parkOf(t.id) : 0}>{t.render(appId === a.id && tab === t.id)}</TabScreen>
        )))}
        <TabScreen hidden={tab !== 'profile'} park={parkOf('profile')} tab="profile"><Profile /></TabScreen>
        {me.perms.admin && <TabScreen hidden={tab !== 'admin'} park={parkOf('admin')} tab="admin"><Admin /></TabScreen>}
        <nav className={`tabbar${two ? ' two' : ''}`}>
          {two && (
            <div className="tabbar-app pill" aria-label={app.name} style={{ '--n': own.length, '--i': Math.max(0, pillAt) }}>
              <span className="tab-track" /><span className="tab-pill" style={pillAt < 0 ? { opacity: 0 } : undefined} />
              {own.map((t) => tabButton(t, 'app'))}
            </div>
          )}
          <div className="tabbar-main">{shared.map((t) => tabButton(t, ''))}</div>
        </nav>
      </div>
      {scan && <ScanSheet key={JSON.stringify(scan)} {...scan} onClose={() => setScan(null)} />}
      {inboxOpen && <Inbox onClose={() => { setInboxOpen(false); refreshMe(); }} follow={(l) => { setInboxOpen(false); follow(l); }} />}
      <Toast toast={toast} />
    </AppCtx.Provider>
  );
}

// The Requests app split in two (Dec 2026): /requests links now open Money.
const oldPath = (p) => (p === '/requests' || p.startsWith('/requests/') ? '/money' : p);

// Drag sideways anywhere on a screen and it slides over to the next tab, like Pool: inside an app with two tabs
// between its own tabs (the tab bar's pill follows along), otherwise between the bottom bar's tabs in their order
// (Profile · Home · Admin). Let go past 30% of the width, or flick, and it switches. Apps with swipeTabs: false
// (Calendar pages months sideways, Rush drags names) opt out of their own tabs. Pages, sheets, swipe rows and
// sideways scrollers keep their own gestures.
function useTabSwipe(appEl, live) {
  useEffect(() => {
    const root = appEl.current;
    if (!root) return undefined;
    let g = null;
    const clear = (el) => el && Object.assign(el.style, { position: '', top: '', left: '', width: '', height: '', zIndex: '', transform: '', transition: '' });
    return bindSwipe(root, {
      axis: 'x',
      start: (t, e) => {
        const { app, own, tab, two } = live.current;
        if (two && own.some((t) => t.id === tab) && app.swipeTabs === false) return false;
        return !e.target.closest(`${NO_DRAG}, [data-swipe], .swipe, [data-pager], .drag-handle, .hscroll, .layer > *, .tabbar, input:focus, .overlay, .folder-overlay`);
      },
      allow: (dx) => {
        const { own: ownTabs, shared, tab, two } = live.current;
        const inOwn = two && ownTabs.some((t) => t.id === tab);
        const own = inOwn ? ownTabs : shared;
        const i = own.findIndex((t) => t.id === tab);
        const cur = root.querySelector(`.screen[data-tab="${tab}"]`);
        if (i < 0 || !cur) return false;
        const n = own[i + (dx < 0 ? 1 : -1)];
        const next = n ? root.querySelector(`.screen[data-tab="${n.id}"]`) : null;
        g = { i, cur, next, nextId: n && n.id, dir: dx < 0 ? -1 : 1, w: cur.offsetWidth || 1, pill: inOwn ? root.querySelector('.tab-pill') : null };
        if (next && !next.classList.contains('parked')) {
          next.removeAttribute('hidden');
          Object.assign(next.style, { position: 'absolute', top: `${cur.offsetTop}px`, left: '0px', width: `${g.w}px`, height: `${cur.offsetHeight}px`, zIndex: '1' });
        }
        return true;
      },
      move: (d) => {
        if (!g) return;
        const ok = g.next && Math.sign(d) === g.dir;
        setStyle(g.cur, { transform: `translateX(${ok ? d : rubber(d, 50)}px)` });
        if (g.next) setStyle(g.next, { transform: `translateX(${(ok ? d : 0) - g.dir * g.w}px)` });
        if (g.pill && ok) { g.pill.style.transition = 'none'; g.pill.style.setProperty('--i', String(g.i - d / g.w)); }
      },
      end: (d, v) => {
        if (!g) return;
        const { cur, next, w, dir, pill, i, nextId } = g;
        g = null;
        if (next && Math.sign(d) === dir && commits(d, v, w, 0.3)) {
          setStyle(cur, { transform: `translateX(${dir * w}px)` }, 300);
          setStyle(next, { transform: 'translateX(0px)' }, 300);
          if (pill) { pill.style.transition = ''; pill.style.setProperty('--i', String(i - dir)); }
          after(300, () => {
            flushSync(() => live.current.pick(nextId));
            clear(cur); clear(next);
            if (pill) pill.style.removeProperty('--i');
          });
        } else {
          setStyle(cur, { transform: '' }, MS);
          if (next) setStyle(next, { transform: `translateX(${-dir * w}px)` }, MS);
          if (pill) { pill.style.transition = ''; pill.style.removeProperty('--i'); }
          after(MS, () => { if (next) { if (!next.classList.contains('parked')) next.setAttribute('hidden', ''); clear(next); } clear(cur); });
        }
      },
    });
  }, [appEl, live]);
}

// Parked screens sit exactly where the open screen is (below any top bar, above the tab bar).
function useParkBox(appEl, tab) {
  useLayoutEffect(() => {
    const root = appEl.current;
    if (!root) return undefined;
    const set = () => {
      const cur = root.querySelector('.screen:not([hidden]):not(.parked)');
      if (!cur) return;
      root.style.setProperty('--scr-top', `${cur.offsetTop}px`);
      root.style.setProperty('--scr-h', `${cur.offsetHeight}px`);
    };
    set();
    window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  });
}

// Shown only on the old calendar address: this phone should move to the main app's address.
function LegacyBar({ mainUrl }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="legacy-bar" onClick={() => setOpen(true)}>This app moved. Tap to switch to the new one.</button>
      {open && (
        <Sheet title="Move to the new app" left="Done" onClose={() => setOpen(false)}>
          <p style={{ margin: '0 4px 14px' }}>You're on the old address. It stops working soon. Your account, history and everything else come with you.</p>
          <ol className="steps" style={{ marginBottom: 18 }}>
            <li>Tap <b>Open the new app</b> below (on iPhone it opens in Safari)</li>
            <li>Log in with the same email and password</li>
            <li>iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b>, and open it from there</li>
            <li>Allow notifications</li>
            <li>Delete this old icon from your Home Screen</li>
          </ol>
          {mainUrl && <a className="btn" href={mainUrl} target="_blank" rel="noopener noreferrer">Open the new app</a>}
        </Sheet>
      )}
    </>
  );
}

function TabScreen({ hidden, park = 0, children, className, tab }) {
  const [layer, setLayer] = useState(null);
  const parked = hidden && park !== 0;
  const cls = ['screen', className, parked && (park < 0 ? 'parked left' : 'parked right')].filter(Boolean).join(' ');
  return (
    <div className={cls} hidden={hidden && !parked} inert={parked ? '' : undefined} aria-hidden={parked || undefined} data-tab={tab}>
      <LayerContext.Provider value={layer}>{children}</LayerContext.Provider>
      <div className="layer" ref={setLayer} />
    </div>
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
      {!items ? <Spinner /> : !items.length ? <div className="empty">Nothing here yet. Notifications from exec show up here too.</div> : (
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

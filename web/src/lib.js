export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') headers['x-dc-csrf'] = '1';
  let res;
  try {
    res = await fetch(path, { method, headers, credentials: 'same-origin', body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, "You're offline. Check your connection and try again.");
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth')) window.dispatchEvent(new Event('dc-logout'));
    throw new ApiError(res.status, (data && data.error) || 'Something went wrong');
  }
  return data;
}

export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// --cbg: a category's solid fill (School events is orange and blue); falls back to its color.
export const catStyle = (id) => ({ '--c': `var(--cat-${id})`, '--cbg': `var(--cat-${id}-bg, var(--cat-${id}))`, '--c2': `var(--cat-${id}-2, var(--cat-${id}))` });
export const cls = (...a) => a.filter(Boolean).join(' ');

export function store(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return null;
  }
}

export function deviceId() {
  let id = store('dc_device');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    store('dc_device', id);
  }
  return id;
}

export function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
}

export function fmtStamp(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
}

// ---------- push ----------

export const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export async function enablePush(vapidKey) {
  if (!pushSupported) throw new Error(isIOS && !isStandalone ? 'Add the app to your Home Screen first, then open it from there.' : 'This browser does not support notifications.');
  if (!vapidKey) throw new Error('Notifications are not configured on the server yet.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Turn them on in Settings › Notifications › Delta Chi.');
  const reg = await swReady();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) });
  await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
}

const swReady = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), 6000)),
]);

// 'on' | 'off' | 'denied' | 'needs-install' | 'unsupported' | 'error'. When 'on', the
// subscription is re-registered with the server (covers account switches and DB resets).
export async function pushStatus() {
  if (!pushSupported) return isIOS && !isStandalone ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  try {
    const sub = await (await swReady()).pushManager.getSubscription();
    if (!sub) return 'off';
    api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() }).catch(() => {});
    return 'on';
  } catch {
    return 'error';
  }
}

// iPhone haptics come from the native switch control (<input type="checkbox" switch>, iOS 17.4+).
// One hidden switch lives on <body>; <Tap> in ui.jsx renders controls as labels for it, so the finger's
// own tap toggles it and the phone ticks. That's the only way that still works on iOS 26.5+.
const HAPTIC_ID = 'dc-haptic';
export function hapticSwitch() {
  if (!document.getElementById(HAPTIC_ID)) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = HAPTIC_ID;
    input.setAttribute('switch', '');
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    input.style.cssText = 'position:fixed;left:0;bottom:0;opacity:0;pointer-events:none;z-index:-1;margin:0';
    document.body.appendChild(input);
  }
  return HAPTIC_ID;
}

// Light tap from script: a short vibration on Android; on iPhones before iOS 26.5, clicking the
// hidden switch from script. Newer iPhones ignore script clicks, so prefer <Tap> for controls.
let hapticLabel;
export function haptic() {
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    if (!isIOS) return;
    if (!hapticLabel) {
      hapticLabel = document.createElement('label');
      hapticLabel.setAttribute('aria-hidden', 'true');
      hapticLabel.htmlFor = hapticSwitch();
      hapticLabel.style.display = 'none';
      document.body.appendChild(hapticLabel);
    }
    hapticLabel.click();
  } catch {}
}

export function setAppBadge(n) {
  try {
    if (!('setAppBadge' in navigator)) return;
    n ? navigator.setAppBadge(n) : navigator.clearAppBadge();
  } catch {}
}

export async function resizeImage(file, size = 320) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const s = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Shrinks a photo to fit in max x max, keeping its shape (post photos).
export async function resizePhoto(file, max = 1200) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * k);
    canvas.height = Math.round(img.height * k);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Committees come from the Resources app: "people" entries in a section named like "Committees".
// A/B/C keep the members there, so event pickers and profiles stay in sync with it.
export async function loadCommittees() {
  const items = await api('/api/resources');
  return items
    .filter((i) => i.kind === 'people' && /committee/i.test(i.section))
    .map((i) => ({ id: i.id, title: i.title, members: i.members.filter((m) => m.user_id).map((m) => ({ user_id: m.user_id, label: m.label })) }))
    .filter((c) => c.members.length);
}

// Appearance (Profile › Appearance): 'auto' follows the phone, 'light' or 'dark' forces it. Saved on this device.
export function getTheme() {
  const t = store('theme');
  return t === 'light' || t === 'dark' ? t : 'auto';
}
export function applyTheme(t = getTheme()) {
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  // The status bar color follows the choice too.
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
    const own = /dark/.test(m.media) ? '#000000' : '#ffffff';
    m.content = t === 'auto' ? own : t === 'dark' ? '#000000' : '#ffffff';
  }
}
export function setTheme(t) {
  store('theme', t);
  applyTheme(t);
}

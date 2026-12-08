import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cls, haptic } from '../../lib.js';
import { nyParts } from '../../../../shared/time.js';
// The two fonts from the approved rush screens (self-hosted: Latin letters, only the weights rush.css uses).
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/big-shoulders-display/latin-900';
import '@fontsource/barlow-semi-condensed/latin-400';
import '@fontsource/barlow-semi-condensed/latin-500';
import '@fontsource/barlow-semi-condensed/latin-600';
import '@fontsource/barlow-semi-condensed/latin-700';
import '@fontsource/barlow-semi-condensed/latin-800';
import './rush.css';

export const thumbUrl = (p) => `/api/rush/pnms/${p.id}/thumb?v=${p.pv}`;
export const photoUrl = (p) => `/api/rush/pnms/${p.id}/photo?v=${p.pv}`;
export const fullName = (p) => (p ? `${p.first} ${p.last}` : 'Removed');
export const fmt = (n, d = 1) => (n == null ? '–' : Number(n).toFixed(d));

export function Face({ p, size, big, className }) {
  const style = size ? { width: size, height: size } : undefined;
  if (!p) return <span className={cls('rf', className)} style={style} />;
  return <img className={cls('rf', className)} src={big ? photoUrl(p) : thumbUrl(p)} alt="" loading="lazy" draggable={false} style={style} />;
}

// State colors, always with a word: green Accepted, blue Holding (and "in a room"), amber needs a decision, red walk-out.
export const TONES = { good: '#6ee7b7', blue: '#60a5fa', hold: '#93c5fd', amber: '#fbbf24', red: '#fb7185', idle: '#7c8796' };

// A photo card: the brothers' grid, the board's grid and the "where they landed" lists all use it.
export function Card({ p, onClick, badge, star, tag, tone, sub, children, draggable, onDragStart, className }) {
  return (
    <button type="button" className={cls('rxcard', tone && `t-${tone}`, className)} onClick={onClick} draggable={draggable} onDragStart={onDragStart}>
      <span className="rxcard-ph">
        <Face p={p} />
        {badge != null && <span className="rxcard-avg num">{badge}</span>}
        {star && <span className="rxcard-star" aria-label="Starred">★</span>}
        {tag && <span className="rxcard-tag">{tag}</span>}
      </span>
      <span className="rxcard-name">{fullName(p)}</span>
      {sub != null && <span className="rxcard-sub">{sub}</span>}
      {children}
    </button>
  );
}

export function StarLine({ value, label }) {
  return <span className="rxstarline" aria-label={label || (value ? `You rated ${value} of 5` : 'Not rated by you')}>{'★'.repeat(value)}<i>{'★'.repeat(5 - value)}</i></span>;
}

export function Stars({ value, onPick, size = 36 }) {
  return (
    <div className="rstars" style={{ fontSize: size }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={n <= value ? 'on' : ''} aria-label={`${n} star${n > 1 ? 's' : ''}`}
          onClick={() => { haptic(); onPick(n); }}>★</button>
      ))}
    </div>
  );
}

export function useNow(ms = 1000) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setT(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return t;
}
export const secsSince = (iso, t) => (iso ? Math.max(0, Math.floor((t - Date.parse(iso)) / 1000)) : 0);
export const clock = (secs) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
export const longClock = (secs) => (secs >= 3600 ? `${Math.floor(secs / 3600)}:${clock(secs % 3600)}` : clock(secs));

// "8:40 PM" in New York time.
export function clockTime(iso) {
  const { h, mi } = nyParts(new Date(iso));
  return `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayLabel(iso) {
  const { y, m, d } = nyParts(new Date(iso));
  return `${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${MON[m - 1]} ${d}`;
}
// Holding: he has until the end of that week (Saturday).
export function holdUntil(iso) {
  const { y, m, d } = nyParts(new Date(iso));
  const day = new Date(Date.UTC(y, m - 1, d));
  day.setUTCDate(day.getUTCDate() + ((6 - day.getUTCDay() + 7) % 7));
  return `${DOW[6]} ${MON[day.getUTCMonth()]} ${day.getUTCDate()}`;
}

// Milliseconds to the next bell on the server's clock (s.skew corrects this phone's clock), or null.
export function bellLeft(s, now) {
  if (!s || !s.bell) return null;
  if (!s.bell.at) return (s.bell.left || 0) * 1000;
  return Math.max(0, Date.parse(s.bell.at) - (now + (s.skew || 0)));
}
export const bellText = (ms) => (ms == null ? '--:--' : clock(Math.ceil(ms / 1000)));

// Covers the whole phone, above the tab bar: one face, one name, one or two buttons.
export function FullScreen({ children, className }) {
  return createPortal(<div className={cls('rfull', className)}>{children}</div>, document.body);
}

// Tap a profile photo: the full photo, black around it. Tap anywhere to close.
export function PhotoViewer({ p, onClose }) {
  return createPortal(
    <button type="button" className="rxphoto" onClick={onClose} aria-label="Close photo">
      <img src={photoUrl(p)} alt={fullName(p)} />
      <span className="rxphoto-name">{fullName(p)}</span>
    </button>, document.body);
}

// The dark header used on every rush tab: back to Home, a big title, a line under it, buttons on the right.
export function RxHead({ title, sub, onBack, right }) {
  return (
    <div className="rxhead">
      {onBack && <button type="button" className="rxsq" aria-label="Back to Home" onClick={onBack}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>}
      <div className="grow">
        <h1 className="num rxtitle">{title}</h1>
        {sub && <div className="rxsub">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

// What a brother may know about a PNM: his form answers and the interests pulled from notes.
export function ProfileFacts({ p }) {
  const rows = [['Hometown', p.hometown], ['High school', p.hs], ['Major', p.major], ['Grad year', p.grad]].filter(([, v]) => v);
  return (
    <>
      <div className="list">
        {rows.map(([k, v]) => <div key={k} className="row"><div className="grow">{k}</div><span className="val">{v}</span></div>)}
        {p.ig && <a className="row" href={`https://instagram.com/${p.ig}`} target="_blank" rel="noreferrer"><div className="grow">Instagram</div><span className="val">@{p.ig}</span></a>}
      </div>
      {p.tags.length > 0 && (<><div className="lbl">INTERESTS</div><div className="chips rtags">{p.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div></>)}
    </>
  );
}

// Locked until rush starts (and between nights): who sees this has a job that only exists on rush night.
export function Locked({ s, children }) {
  const now = useNow();
  const left = s.start_at ? Math.max(0, Math.floor((Date.parse(s.start_at) - now - (s.skew || 0)) / 1000)) : null;
  return (
    <div className="rxlocked">
      <div className="lbl">RUSH NIGHT</div>
      {s.start_at ? (<>
        <div className="rxsub">Rush starts {dayLabel(s.start_at)} at {clockTime(s.start_at)}</div>
        <div className="num rxbig">{longClock(left)}</div>
      </>) : <div className="rxsub">Rush night screens open when rush starts.</div>}
      {children}
    </div>
  );
}

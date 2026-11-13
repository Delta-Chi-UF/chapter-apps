import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cls, haptic } from '../../lib.js';
import './rush.css';

export const thumbUrl = (p) => `/api/rush/pnms/${p.id}/thumb?v=${p.pv}`;
export const photoUrl = (p) => `/api/rush/pnms/${p.id}/photo?v=${p.pv}`;
export const fullName = (p) => (p ? `${p.first} ${p.last}` : 'Removed');

export function Face({ p, size, big, className }) {
  const style = size ? { width: size, height: size } : undefined;
  if (!p) return <span className={cls('rf', className)} style={style} />;
  return <img className={cls('rf', className)} src={big ? photoUrl(p) : thumbUrl(p)} alt="" loading="lazy" draggable={false} style={style} />;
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
export const clock = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

// What a brother may know about a PNM: his form answers and the interests pulled from notes.
export function ProfileFacts({ p }) {
  const rows = [['Hometown', p.hometown], ['High school', p.hs], ['Major', p.major], ['Grad year', p.grad]].filter(([, v]) => v);
  return (
    <>
      <div className="list">
        {rows.map(([k, v]) => <div key={k} className="row"><div className="grow">{k}</div><span className="val">{v}</span></div>)}
        {p.ig && <a className="row" href={`https://instagram.com/${p.ig}`} target="_blank" rel="noreferrer"><div className="grow">Instagram</div><span className="val">@{p.ig}</span></a>}
      </div>
      {p.tags.length > 0 && (<><div className="list-title">Interests</div><div className="chips rtags">{p.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div></>)}
    </>
  );
}

// Covers the whole phone, above the tab bar: one face, one name, one or two buttons.
export function FullScreen({ children, className }) {
  return createPortal(<div className={cls('rfull', className)}>{children}</div>, document.body);
}

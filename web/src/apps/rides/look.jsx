import React, { useCallback, useEffect, useState } from 'react';
import { BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/big-shoulders-display/latin-900';
import './look.css';

// The dark crimson-and-gold look shared by Rides and Late Plate (every tab is a .screen.dk; see look.css).

export function DkPage({ children, foot }) {
  return (
    <div className="dkpage">
      <div className="dkscroll">{children}</div>
      {foot && <div className="dkfoot">{foot}</div>}
    </div>
  );
}

// Crimson header: ΔΧ seal, big title, gold subtitle, a status pill and an optional button on the right.
export function DkHead({ title, sub, pill, busy, right }) {
  return (
    <header className="dkhead">
      <div className="dkhead-top">
        <span className="dkseal">ΔΧ</span>
        <div className="grow">
          <h1>{title}</h1>
          <div className="dksub">{sub}</div>
        </div>
        <div className="dkhead-right">{right}<BellButton /></div>
      </div>
      {pill && <span className={`dkpill${busy ? ' busy' : ''}`}><i />{pill}</span>}
    </header>
  );
}

export function DkLabel({ children, n }) {
  return (
    <div className="dklabel">
      <span>{children}</span>
      {n != null && <span className="dkcount">{n}</span>}
    </div>
  );
}

export function DkEmpty({ children }) {
  return <div className="dkempty"><b>ΔΧ</b><p>{children}</p></div>;
}

export function DkSeg({ options, value, onChange }) {
  return (
    <div className="dkseg" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

// Loads a list and keeps it fresh every `ms` while the tab is open. Actions that return the list call set().
export function useLive(path, active, ms = 15000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => api(path).then((d) => { setData(d); setError(null); }).catch(setError), [path]);
  useEffect(() => {
    if (!active) return undefined;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, ms);
    const vis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [active, load, ms]);
  return { data, error, set: setData, reload: load };
}

export function since(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} hr${h > 1 ? 's' : ''} ago`;
}

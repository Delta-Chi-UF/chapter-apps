import React, { useEffect, useRef, useState, useCallback } from 'react';
import { cls } from './lib.js';
import { fmtMinutes } from '../../shared/time.js';

const P = {
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  bell: 'M18 16v-5a6 6 0 10-12 0v5l-2 2h16zM10 20a2 2 0 004 0',
  cal: 'M4 7a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 10h16M8 3v4M16 3v4',
  poll: 'M5 20V10M12 20V4M19 20v-7',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  history: 'M3 12a9 9 0 103-6.7M3 4v5h5M12 7v5l3 2',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 018 0v3',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M18 14a7 7 0 014 7',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
  money: 'M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  key: 'M14 10a4 4 0 11-8 0 4 4 0 018 0zM13 12l8 8M18 17l2-2M16 15l2-2',
  school: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  share: 'M12 3v12M8 7l4-4 4 4M5 12v8h14v-8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
};

export function Icon({ name, className, size }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className={className} width={size} height={size} aria-hidden="true">
      <path d={P[name]} />
    </svg>
  );
}

export function Sheet({ title, onClose, children, full, left = 'Cancel', right, onRight, rightDisabled }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cls('sheet', full && 'full')} role="dialog" aria-label={title}>
        <div className="sheet-head">
          <div className="grabber" />
          <button className="left" onClick={onClose}>{left}</button>
          <h2>{title}</h2>
          {right && <button className="right" onClick={onRight} disabled={rightDisabled}>{right}</button>}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function ActionSheet({ title, options, onClose }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="action-sheet">
        <div className="action-group">
          {title && <div className="title">{title}</div>}
          {options.map((o) => (
            <button key={o.label} className={o.destructive ? 'destructive' : ''} onClick={() => { onClose(); o.onClick(); }}>{o.label}</button>
          ))}
        </div>
        <div className="action-group"><button className="cancel" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  return <button type="button" role="switch" aria-checked={!!checked} aria-label={label} className={cls('toggle', checked && 'on')} disabled={disabled} onClick={() => onChange(!checked)} />;
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function Avatar({ user, size = 40 }) {
  const initials = (user && user.name ? user.name : '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {user && user.photo_url ? <img src={user.photo_url} alt="" /> : initials}
    </span>
  );
}

// Press and hold to confirm risky actions.
export function HoldButton({ label, onConfirm, ms = 1500, className = 'btn' }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef();
  const start = (e) => {
    e.preventDefault();
    setHolding(true);
    timer.current = setTimeout(() => { setHolding(false); onConfirm(); }, ms);
  };
  const stop = () => { clearTimeout(timer.current); setHolding(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button className={cls(className, 'hold', holding && 'holding')} style={{ '--ms': `${ms}ms` }}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>
      <span className="prog" />
      <span>{holding ? 'Keep holding…' : label}</span>
    </button>
  );
}

export function Spinner() {
  return <div className="spinner" />;
}

export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: undefined, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState((s) => ({ data: s.data, error, loading: false })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, reload };
}

export function Row({ label, children, onClick, sub, chevron, className, icon }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={cls('row', className)} onClick={onClick} type={onClick ? 'button' : undefined}>
      {icon && <Icon name={icon} className="ico" />}
      <div className="grow">
        <div>{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
      {chevron && <Icon name="right" className="chev" />}
    </Tag>
  );
}

export function timeOptions(from = 0, to = 1440, step = 30) {
  const out = [];
  for (let m = from; m <= to; m += step) out.push([m, m === 1440 ? 'Midnight' : fmtMinutes(m)]);
  return out;
}

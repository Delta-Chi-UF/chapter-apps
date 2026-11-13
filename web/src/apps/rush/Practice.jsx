import React from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { ROLES } from '../../../../shared/rush.js';
import { refreshRush } from './data.js';

// Shown on every rush screen during a practice run. The top admin who started it can switch to any role
// and see exactly what that brother would see, then end practice to delete the pretend PNMs.
export default function PracticeBar({ s }) {
  const { refreshMe, toast, go } = useApp();
  if (!s || !s.practice) return null;
  if (!s.practice.mine) return <div className="rpractice"><b>Practice mode.</b> Another top admin is practising. Rush is hidden from the chapter until he ends it.</div>;
  const { role, room } = s.me;
  const post = (path, body) => api(path, { method: 'POST', body }).then(() => Promise.resolve(refreshMe())).then(refreshRush);
  const act = (r, rm) => post('/api/rush/practice/as', { role: r, room: rm })
    // Jump straight to that role's own screen. Brothers and the walk-out committee only have the PNMs tab.
    .then(() => go(r === 'brother' || r === 'walkout' ? 'rush' : 'rush-job'))
    .catch((e) => toast(e.message, 'error'));
  const end = () => post('/api/rush/practice', { on: false }).then(() => toast('Practice ended. The pretend PNMs are gone.')).catch((e) => toast(e.message, 'error'));
  const hasRoom = role === 'interviewer' || role === 'runner';
  return (
    <div className="rpractice">
      <b>Practice mode.</b> Only you can see Rush. Nothing here is real and nobody is notified.
      <div className="rpractice-row">
        {ROLES.map(([k, label]) => <button key={k} className={k === role ? 'on' : ''} onClick={() => k !== role && act(k, room)}>{label}</button>)}
      </div>
      <div className="rpractice-row">
        {hasRoom && s.practice.rooms.map((r) => <button key={r.id} className={r.id === room ? 'on' : ''} onClick={() => r.id !== room && act(role, r.id)}>{r.name}</button>)}
        <button className="end" onClick={end}>End practice</button>
      </div>
    </div>
  );
}

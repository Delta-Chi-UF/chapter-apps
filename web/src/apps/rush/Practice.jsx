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
    // Brothers and the walk-out committee have no second tab, so go back to the PNMs tab.
    .then(() => { if (r === 'brother' || r === 'walkout') go('rush'); })
    .catch((e) => toast(e.message, 'error'));
  const end = () => post('/api/rush/practice', { on: false }).then(() => toast('Practice ended. The pretend PNMs are gone.')).catch((e) => toast(e.message, 'error'));
  const hasRoom = role === 'interviewer' || role === 'runner';
  return (
    <div className="rpractice">
      <b>Practice mode.</b> Only you can see Rush. Nothing here is real and nobody is notified.
      <div className="rpractice-row">
        <span>Act as</span>
        <select value={role} onChange={(e) => act(e.target.value, room)}>
          {ROLES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        {hasRoom && (
          <select value={room || ''} onChange={(e) => act(role, e.target.value)}>
            {s.practice.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        <button className="btn sm" onClick={end}>End practice</button>
      </div>
    </div>
  );
}

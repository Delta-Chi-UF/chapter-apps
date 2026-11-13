// Delta Die "Games" tab: your availability for the week, then the schedule (coming up) and results.
import React, { useEffect, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import { Screen, Segmented, Sheet, Spinner } from '../../ui.jsx';
import { addDays } from '../../../../shared/time.js';
import { decided } from '../../../../shared/deltadie.js';
import { byTime, byTimeDesc, changed, noteFor, thisMonday, useDie, weekLabel, whenText } from './data.js';
import { GameRow, GameSheet, StackPages, useStack } from './parts.jsx';

export default function Games({ active }) {
  const { L, error } = useDie(active);
  const { focus, clearFocus } = useApp();
  const nav = useStack();
  const [view, setView] = useState('upcoming');
  const [adding, setAdding] = useState(false);
  const [writing, setWriting] = useState(null);

  useEffect(() => {
    if (L && focus && focus.diegame) { nav.reset(); nav.push({ kind: 'game', id: focus.diegame }); clearFocus(); }
  }, [focus, L]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!L) return <Screen title="Games" right={<BellButton />}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;
  const open = (id) => nav.push({ kind: 'game', id });
  const upcoming = L.games.filter((g) => !decided(g) && g.status !== 'cancelled').sort(byTime);
  const results = L.games.filter(decided).sort(byTimeDesc);
  const cancelled = L.games.filter((g) => g.status === 'cancelled');
  const list = view === 'upcoming' ? upcoming : results;

  // Group by week, playoffs on their own.
  const groups = [];
  for (const g of list) {
    const key = g.isPlayoff ? 'Playoffs' : g.week ? `Week ${g.week}` : 'Unscheduled';
    let grp = groups.find((x) => x.key === key);
    if (!grp) groups.push((grp = { key, games: [] }));
    grp.games.push(g);
  }

  return (
    <>
      <Screen title="Games" right={<BellButton />}>
        {L.me && <WeekCard L={L} onWrite={setWriting} />}
        <div style={{ marginBottom: 12 }}>
          <Segmented options={[['upcoming', `Coming Up${upcoming.length ? ` (${upcoming.length})` : ''}`], ['results', 'Results']]} value={view} onChange={setView} />
        </div>
        {L.commish && <button className="btn sm" style={{ marginBottom: 14 }} onClick={() => setAdding(true)}>Add Game</button>}
        {groups.length ? groups.map((grp) => (
          <React.Fragment key={grp.key}>
            <div className="list-title">{grp.key}</div>
            <div className="list">{grp.games.map((g) => <GameRow key={g.id} L={L} g={g} onOpen={open} showWeek={false} />)}</div>
          </React.Fragment>
        )) : <div className="empty">{view === 'upcoming' ? 'Nothing on the schedule.' : 'No results yet.'}</div>}
        {view === 'upcoming' && cancelled.length > 0 && L.commish && (
          <><div className="list-title">Cancelled</div><div className="list">{cancelled.map((g) => <GameRow key={g.id} L={L} g={g} onOpen={open} />)}</div></>
        )}
      </Screen>
      <StackPages L={L} nav={nav} rootTitle="Games" />
      {adding && <GameSheet L={L} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); open(id); }} />}
      {writing && <NoteSheet L={L} player={L.me} monday={writing} onClose={() => setWriting(null)} />}
    </>
  );
}

function WeekCard({ L, onWrite }) {
  const mon = thisMonday();
  const n = noteFor(L, L.me.id, mon);
  const nextN = noteFor(L, L.me.id, addDays(mon, 7));
  return (
    <button className="card dd-week" onClick={() => onWrite(mon)}>
      <div className="small muted">Your week · {weekLabel(mon)}</div>
      {n && n.body.trim() ? <div className="dd-note">{n.body}</div> : <div className="dd-note empty-note">When can you play this week? Tap to write it.</div>}
      {n && n.by_admin ? <div className="small muted">Filled in by the commissioner</div> : null}
      {!nextN && <div className="small link-btn" style={{ marginTop: 6 }} onClick={(e) => { e.stopPropagation(); onWrite(addDays(mon, 7)); }}>Write next week ›</div>}
    </button>
  );
}

// One week's availability note. Commissioners can write it for anyone (Commissioner › Availability).
export function NoteSheet({ L, player, monday, onClose }) {
  const { toast } = useApp();
  const [mon, setMon] = useState(monday);
  const cur = noteFor(L, player.id, mon);
  const [body, setBody] = useState(cur ? cur.body : '');
  const [err, setErr] = useState('');
  const prev = L.notes.filter((x) => x.player_id === player.id && x.week_start < mon && x.body.trim()).sort((a, b) => b.week_start.localeCompare(a.week_start))[0];
  const go = (d) => { const m = addDays(mon, d); const n = noteFor(L, player.id, m); setMon(m); setBody(n ? n.body : ''); setErr(''); };
  async function save() {
    try {
      await api('/api/deltadie/notes', { method: 'PUT', body: { player_id: player.id, week_start: mon, body } });
      toast('Saved.'); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  const mine = L.me && L.me.id === player.id;
  return (
    <Sheet title={mine ? 'Your Week' : player.name} onClose={onClose} right="Save" onRight={save}>
      <div className="dd-weeknav">
        <button className="link-btn" onClick={() => go(-7)}>‹</button>
        <b>{weekLabel(mon)}</b>
        <button className="link-btn" onClick={() => go(7)}>›</button>
      </div>
      <div className="list"><div className="row stack">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} autoFocus
          placeholder={mine ? 'e.g. Weekdays after 6, Saturday all day, not Sunday' : 'When can he play?'} />
      </div></div>
      {prev && !body.trim() && (
        <div className="card small">
          <div className="muted">Week of {weekLabel(prev.week_start)}:</div>
          <div style={{ margin: '4px 0 8px' }}>{prev.body}</div>
          <button className="btn sm secondary" onClick={() => setBody(prev.body)}>Same as that week</button>
        </div>
      )}
      {cur && cur.updated_at && <p className="small muted">Last saved {whenText(cur.updated_at)}{cur.by_admin ? ' by the commissioner' : ''}.</p>}
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

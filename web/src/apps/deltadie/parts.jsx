// Pieces both Delta Die tabs use: the page stack, game/team/player pages, and the sheets that change things.
import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls, haptic, resizeImage } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Sheet, Toggle } from '../../ui.jsx';
import { isoToLocal, localToIso } from '../../../../shared/time.js';
import {
  GAME_TO, WIN_BY, STAT_COLS, approvalState, decided, gameTime, lineOf, participantsOf, playerById, playerTotals, rosterOf,
  scoreProblem, teamById, teamName, winnerOf,
} from '../../../../shared/deltadie.js';
import { byTime, byTimeDesc, canCaptain, changed, plural, statusText, whenText } from './data.js';

// ---------- a stack of pushed pages inside one tab ----------

export function useStack() {
  const [stack, setStack] = useState([]);
  return {
    stack,
    push: (p) => setStack((s) => [...s, p]),
    pop: () => setStack((s) => s.slice(0, -1)),
    reset: () => setStack([]),
  };
}

const TITLES = { game: 'Game', team: 'Team', player: 'Player', history: 'History', season: 'Season', rules: 'How It Runs' };
export function StackPages({ L, nav, rootTitle, extra = {} }) {
  if (!L) return null;
  return nav.stack.map((p, i) => {
    const back = i === 0 ? rootTitle : (TITLES[nav.stack[i - 1].kind] || extra.titles?.[nav.stack[i - 1].kind] || 'Back');
    const props = { key: `${i}-${p.kind}-${p.id || ''}`, L, nav, back, onBack: nav.pop, id: p.id, data: p.data };
    if (p.kind === 'game') return <GamePage {...props} />;
    if (p.kind === 'team') return <TeamPage {...props} />;
    if (p.kind === 'player') return <PlayerPage {...props} />;
    const Comp = extra[p.kind];
    return Comp ? <Comp {...props} /> : null;
  });
}

// ---------- small pieces ----------

export function TeamDot({ team, size = 12 }) {
  if (!team) return <span className="dd-dot" style={{ width: size, height: size }} />;
  if (team.hasPhoto) return <img className="dd-dot photo" src={`/api/deltadie/photos/${team.id}`} alt="" style={{ width: size, height: size }} />;
  const bg = team.color2 ? `linear-gradient(135deg, ${team.color || 'var(--text3)'} 50%, ${team.color2} 50%)` : team.color || 'var(--text3)';
  return <span className="dd-dot" style={{ width: size, height: size, background: bg }} />;
}

export function Tag({ kind, children }) {
  return <span className={cls('dd-tag', kind)}>{children}</span>;
}

function statusKind(g) {
  if (decided(g)) return 'done';
  if (g.status === 'scheduled') return 'ok';
  if (g.status === 'cancelled' || g.status === 'disputed') return 'no';
  return 'wait';
}

export function GameRow({ L, g, onOpen, showWeek = true }) {
  const fin = decided(g);
  const w = winnerOf(g);
  const side = (tid, score) => (
    <div className={cls('dd-gside', fin && w !== tid && 'lost')}>
      <TeamDot team={teamById(L, tid)} />
      <span className="dd-gname">{teamName(L, tid)}</span>
      {fin && <span className="dd-gscore">{score}</span>}
    </div>
  );
  const mine = L.me && L.me.teamId && (g.homeId === L.me.teamId || g.awayId === L.me.teamId);
  return (
    <button className={cls('row dd-grow', mine && 'dd-mine')} onClick={() => onOpen(g.id)}>
      <div className="grow">
        {side(g.homeId, g.homeScore)}
        {side(g.awayId, g.awayScore)}
        <div className="sub">
          {showWeek && (g.isPlayoff ? 'Playoffs · ' : g.week ? `Week ${g.week} · ` : '')}
          {fin ? (g.status === 'forfeit' ? 'Forfeit' : whenText(gameTime(g) || g.enteredAt)) : `${whenText(gameTime(g))}`}
        </div>
      </div>
      {!fin && <Tag kind={statusKind(g)}>{statusText(g)}</Tag>}
      <Icon name="right" className="chev" />
    </button>
  );
}

function Stepper({ value, onChange, label, max = 99 }) {
  const set = (v) => { haptic(); onChange(Math.max(0, Math.min(max, v))); };
  return (
    <div className="db-step">
      <button type="button" onClick={() => set(value - 1)} disabled={!value} aria-label={`${label}: one less`}>−</button>
      <span>{value}</span>
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label={`${label}: one more`}>+</button>
    </div>
  );
}

export function PhotoButton({ id, label = 'Change Photo' }) {
  const { toast } = useApp();
  const input = useRef(null);
  async function pick(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = await resizeImage(f, 240);
      await api(`/api/deltadie/photos/${id}`, { method: 'PUT', body: { data } });
      toast('Photo saved');
      changed();
    } catch (err) {
      toast(err.message || 'That photo could not be used', 'error');
    }
  }
  return (
    <>
      <button className="btn sm secondary" onClick={() => input.current.click()}><Icon name="camera" size={16} /> {label}</button>
      <input ref={input} type="file" accept="image/*" hidden onChange={pick} />
    </>
  );
}

// A table that scrolls sideways on a phone, first column stuck.
export function Table({ head, rows, empty = 'Nothing yet.' }) {
  return (
    <div className="dd-table">
      <table>
        <thead><tr>{head.map((h, i) => <th key={i} className={i === 0 ? 'l' : ''} title={h.title}>{h.label ?? h}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows : <tr><td className="l muted" colSpan={head.length}>{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ---------- a game ----------

export function GamePage({ L, nav, id, back, onBack }) {
  const { toast } = useApp();
  const [sheet, setSheet] = useState(null); // 'result' | 'edit' | 'counter' | 'propose' | 'delete' | 'clear'
  const g = L.games.find((x) => x.id === id);
  if (!g) return <Page title="Game" back={back} onBack={onBack}><div className="empty">This game was deleted.</div></Page>;
  const fin = decided(g);
  const ap = L.approvals[g.id] || {};
  const people = participantsOf(L, g);
  const iAmIn = L.me && L.me.active && (g.homeId === L.me.teamId || g.awayId === L.me.teamId);
  const myR = L.me ? ap[L.me.id] : null;
  const st = approvalState(L, L.approvals, g);
  const lines = L.stats[g.id] || {};
  const listed = new Set([...rosterOf(L, g.homeId), ...rosterOf(L, g.awayId)].map((p) => p.id));
  const others = Object.keys(lines).filter((pid) => !listed.has(pid)).map((pid) => playerById(L, pid) || { id: pid, name: 'Removed player' });

  async function run(fn, ok) {
    try { await fn(); if (ok) toast(ok); changed(); return true; } catch (e) { toast(e.message, 'error'); return false; }
  }
  const answer = (yes) => run(() => api(`/api/deltadie/games/${g.id}/answer`, { method: 'POST', body: { approved: yes } }), yes ? "You're in." : 'Marked you out.');

  const box = (title, players, tid) => (
    <>
      <div className="list-title dd-team-head">{tid && <TeamDot team={teamById(L, tid)} />}{title}</div>
      <Table head={['Player', { label: 'PTS' }, { label: 'AST' }, { label: 'ERR', title: 'Bad taps and drops he should have had' }, { label: 'FIFA', title: 'FIFAs kicked up' }]}
        empty="No roster"
        rows={players.map((p) => {
          const ln = lines[p.id];
          return (
            <tr key={p.id}>
              <td className="l"><button className="link-btn" onClick={() => nav.push({ kind: 'player', id: p.id })}>{p.name}</button></td>
              {STAT_COLS.map((c) => <td key={c.k} className={cls(!ln && 'muted', c.k === 'points' && 'b')}>{ln ? ln[c.k] || 0 : '–'}</td>)}
            </tr>
          );
        })} />
    </>
  );

  return (
    <Page title={g.isPlayoff ? 'Playoff Game' : g.week ? `Week ${g.week}` : 'Game'} back={back} onBack={onBack}
      right={L.commish && <button className="link-btn" onClick={() => setSheet('edit')}>Edit</button>}>
      <div className="card dd-gamecard">
        <div className="dd-vs">
          {[g.homeId, g.awayId].map((tid, i) => {
            const won = fin && winnerOf(g) === tid;
            return (
              <button key={tid} className={cls('dd-vs-side', fin && !won && 'lost')} onClick={() => nav.push({ kind: 'team', id: tid })}>
                <TeamDot team={teamById(L, tid)} size={28} />
                <div className="dd-vs-name">{teamName(L, tid)}</div>
                {fin && <div className="dd-vs-score">{i === 0 ? g.homeScore : g.awayScore}</div>}
                {won && <div className="small dd-won">Won</div>}
              </button>
            );
          })}
        </div>
        <div className="small muted center" style={{ marginTop: 10 }}>
          {fin ? (g.status === 'forfeit' ? 'Forfeit · ' : 'Final · ') : `${statusText(g)} · `}
          {whenText(gameTime(g))}{g.location ? ` · ${g.location}` : ''}
          {g.playBy && !fin ? ` · play by ${g.playBy.slice(5).replace('-', '/')}` : ''}
        </div>
        {g.notes && <p className="small center" style={{ margin: '8px 0 0' }}>{g.notes}</p>}
      </div>

      {g.proposedHome != null && !fin && (
        <div className="card">
          <b>Score reported.</b>{' '}
          {(playerById(L, g.proposedBy) || {}).name || 'A captain'} says {teamName(L, g.homeId)} {g.proposedHome}–{g.proposedAway} {teamName(L, g.awayId)}.
          {L.commish ? (
            <div style={{ marginTop: 10 }}>
              <button className="btn sm" onClick={() => run(() => api(`/api/deltadie/games/${g.id}/result`, {
                method: 'PUT', body: { home_score: g.proposedHome, away_score: g.proposedAway, forfeit: false, lines },
              }), 'Made it official.')}>Make It Official</button>
            </div>
          ) : <div className="small muted">Waiting on the commissioner.</div>}
        </div>
      )}

      {!fin && g.status !== 'cancelled' && iAmIn && gameTime(g) && (
        <div className="card">
          <h3>{myR && myR.approved != null ? (myR.approved ? "You're in." : "You said this time doesn't work.") : 'Can you make this time?'}</h3>
          <div className="small muted" style={{ marginBottom: 10 }}>All six yeses confirm the game automatically.</div>
          <div className="btn-row">
            <button className={cls('btn sm', !(myR && myR.approved === true) && 'secondary')} onClick={() => answer(true)}>I'm In</button>
            <button className={cls('btn sm', myR && myR.approved === false ? 'danger' : 'secondary')} onClick={() => answer(false)}>Can't</button>
            <button className="btn sm secondary" onClick={() => setSheet('counter')}>Other Time</button>
          </div>
        </div>
      )}
      {!fin && canCaptain(L, g) && (
        <div className="card">
          <b>You're a captain.</b> <span className="small muted">Report the final once you've played. The commissioner signs off before it counts.</span>
          <div style={{ marginTop: 10 }}><button className="btn sm secondary" onClick={() => setSheet('propose')}>Report Score</button></div>
        </div>
      )}

      {L.commish && (
        <div className="btn-row" style={{ marginBottom: 18 }}>
          <button className="btn sm" onClick={() => setSheet('result')}>{fin ? 'Fix Result' : 'Enter Result'}</button>
        </div>
      )}

      {box(teamName(L, g.homeId), rosterOf(L, g.homeId), g.homeId)}
      {box(teamName(L, g.awayId), rosterOf(L, g.awayId), g.awayId)}
      {others.length > 0 && box('Others in this game', others, null)}

      {!fin && g.status !== 'cancelled' && (
        <>
          <div className="list-title">Who's confirmed · {st.yes} of {st.total}</div>
          <div className="list">
            {people.length ? people.map((p) => {
              const r = ap[p.id];
              return (
                <div key={p.id} className="row">
                  <Avatar user={p} size={30} />
                  <div className="grow">{p.name}<div className="sub">{teamName(L, p.teamId)}{r && r.counterTime ? ` · suggests ${whenText(r.counterTime)}` : ''}</div></div>
                  {!r || r.approved == null ? <Tag kind="wait">No answer</Tag> : r.approved ? <Tag kind="ok">In</Tag> : <Tag kind="no">Out</Tag>}
                </div>
              );
            }) : <div className="empty">Neither team has players yet.</div>}
          </div>
        </>
      )}

      {L.commish && (
        <div className="btn-row" style={{ marginTop: 6 }}>
          {fin && <button className="btn sm secondary" onClick={() => setSheet('clear')}>Take Result Back</button>}
          <button className="btn sm danger" onClick={() => setSheet('delete')}>Delete Game</button>
        </div>
      )}

      {sheet === 'result' && <ResultSheet L={L} g={g} onClose={() => setSheet(null)} />}
      {sheet === 'edit' && <GameSheet L={L} game={g} onClose={() => setSheet(null)} />}
      {sheet === 'counter' && <TimeSheet title="Suggest a Time" onClose={() => setSheet(null)}
        onSave={(iso) => api(`/api/deltadie/games/${g.id}/answer`, { method: 'POST', body: { approved: false, counter_time: iso } }).then(() => { toast('Sent to the commissioner.'); changed(); })} />}
      {sheet === 'propose' && <ProposeSheet L={L} g={g} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && <ActionSheet title="Delete this game, its score and its stat lines?" onClose={() => setSheet(null)}
        options={[{ label: 'Delete Game', destructive: true, onClick: () => run(() => api(`/api/deltadie/games/${g.id}`, { method: 'DELETE' }), 'Game deleted.').then((ok) => ok && onBack()) }]} />}
      {sheet === 'clear' && <ActionSheet title="Take this result off the standings? The score and stat lines are removed." onClose={() => setSheet(null)}
        options={[{ label: 'Take Result Back', destructive: true, onClick: () => run(() => api(`/api/deltadie/games/${g.id}/result`, { method: 'DELETE' }), 'Result removed.') }]} />}
    </Page>
  );
}

function TimeSheet({ title, onClose, onSave }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    if (!v) return setErr('Pick a time.');
    try { await onSave(localToIso(v)); onClose(); } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet title={title} onClose={onClose} right="Send" onRight={save}>
      <div className="list"><div className="row"><div className="grow">When</div><input type="datetime-local" value={v} onChange={(e) => setV(e.target.value)} /></div></div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

function ProposeSheet({ L, g, onClose }) {
  const { toast } = useApp();
  const [h, setH] = useState('');
  const [a, setA] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    const bad = scoreProblem(Number(h), Number(a));
    if (h === '' || a === '' || bad) return setErr(bad || 'Both scores, please.');
    try {
      await api(`/api/deltadie/games/${g.id}/propose`, { method: 'POST', body: { home: Number(h), away: Number(a) } });
      toast('Sent to the commissioner.'); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet title="Report Score" onClose={onClose} right="Send" onRight={save}>
      <div className="list">
        <div className="row"><div className="grow">{teamName(L, g.homeId)}</div><input type="number" inputMode="numeric" value={h} onChange={(e) => setH(e.target.value)} placeholder="0" /></div>
        <div className="row"><div className="grow">{teamName(L, g.awayId)}</div><input type="number" inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} placeholder="0" /></div>
      </div>
      <p className="small muted">Games go to {GAME_TO}, win by {WIN_BY}.</p>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// The commissioner's result sheet: final score, forfeit, notes and every player's stat line.
export function ResultSheet({ L, g, onClose }) {
  const { toast } = useApp();
  const had = L.stats[g.id] || {};
  const players = useMemo(() => {
    const list = [...rosterOf(L, g.homeId), ...rosterOf(L, g.awayId)];
    for (const pid of Object.keys(had)) if (!list.some((p) => p.id === pid)) list.push(playerById(L, pid) || { id: pid, name: 'Removed player', teamId: null });
    return list;
  }, [L, g, had]);
  const [h, setH] = useState(g.homeScore ?? g.proposedHome ?? '');
  const [a, setA] = useState(g.awayScore ?? g.proposedAway ?? '');
  const [forfeit, setForfeit] = useState(g.status === 'forfeit');
  const [notes, setNotes] = useState(g.notes || '');
  const [track, setTrack] = useState(Object.keys(had).length > 0 || g.status !== 'forfeit');
  const [lines, setLines] = useState(() => Object.fromEntries(players.map((p) => [p.id, { points: 0, assists: 0, errors: 0, fifas: 0, ...(had[p.id] || {}) }])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const setLine = (pid, k, v) => setLines((x) => ({ ...x, [pid]: { ...x[pid], [k]: v } }));
  const sum = (tid) => players.filter((p) => p.teamId === tid).reduce((s, p) => s + (lines[p.id].points || 0), 0);

  async function save() {
    const hs = Number(h), as = Number(a);
    const bad = h === '' || a === '' ? 'Both scores, please.' : forfeit ? (hs === as ? 'A forfeit needs a winner.' : null) : scoreProblem(hs, as);
    if (bad) return setErr(bad);
    setBusy(true);
    try {
      await api(`/api/deltadie/games/${g.id}/result`, {
        method: 'PUT', body: { home_score: hs, away_score: as, forfeit, notes: notes.trim() || null, lines: track ? lines : {} },
      });
      toast(forfeit ? 'Forfeit saved.' : 'Result saved. Standings updated.');
      changed();
      onClose();
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  const forfeitSide = (side) => { setForfeit(true); setTrack(false); setH(side === 'home' ? 0 : 1); setA(side === 'home' ? 1 : 0);
    setNotes(`Forfeit — ${teamName(L, side === 'home' ? g.homeId : g.awayId)} wasn't three deep 10 minutes after start.`); };

  return (
    <Sheet full title={decided(g) ? 'Fix Result' : 'Enter Result'} onClose={onClose} right={busy ? 'Saving' : 'Save'} onRight={save} rightDisabled={busy}>
      <div className="list">
        <div className="row"><TeamDot team={teamById(L, g.homeId)} /><div className="grow">{teamName(L, g.homeId)}</div>
          <input type="number" inputMode="numeric" value={h} onChange={(e) => setH(e.target.value)} placeholder="0" aria-label="Home score" /></div>
        <div className="row"><TeamDot team={teamById(L, g.awayId)} /><div className="grow">{teamName(L, g.awayId)}</div>
          <input type="number" inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} placeholder="0" aria-label="Away score" /></div>
        <div className="row"><div className="grow">Forfeit</div><Toggle label="Forfeit" checked={forfeit} onChange={setForfeit} /></div>
        <div className="row stack"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note (optional)" rows={2} /></div>
      </div>
      {!decided(g) && !forfeit && (
        <div className="btn-row" style={{ marginBottom: 14 }}>
          <button className="btn sm secondary" onClick={() => forfeitSide('home')}>{teamName(L, g.homeId)} forfeits</button>
          <button className="btn sm secondary" onClick={() => forfeitSide('away')}>{teamName(L, g.awayId)} forfeits</button>
        </div>
      )}
      <div className="list"><div className="row"><div className="grow">Stat lines<div className="sub">Points, assists, errors and FIFAs for each player</div></div>
        <Toggle label="Stat lines" checked={track} onChange={setTrack} /></div></div>
      {track && [g.homeId, g.awayId, null].map((tid) => {
        const list = players.filter((p) => (tid ? p.teamId === tid : p.teamId !== g.homeId && p.teamId !== g.awayId));
        if (!list.length) return null;
        return (
          <React.Fragment key={tid || 'others'}>
            <div className="list-title">{tid ? `${teamName(L, tid)} · ${sum(tid)} pts` : 'Others'}</div>
            {list.map((p) => (
              <div key={p.id} className="list">
                <div className="row"><Avatar user={p} size={28} /><div className="grow"><b>{p.name}</b></div></div>
                {STAT_COLS.map((c) => (
                  <div key={c.k} className="row"><div className="grow">{c.full}</div>
                    <Stepper label={c.full} value={lines[p.id][c.k] || 0} onChange={(v) => setLine(p.id, c.k, v)} /></div>
                ))}
              </div>
            ))}
          </React.Fragment>
        );
      })}
      {err && <div className="err">{err}</div>}
      <button className="btn" disabled={busy} onClick={save} style={{ marginTop: 8 }}>{busy ? 'Saving…' : 'Save Result'}</button>
    </Sheet>
  );
}

// The commissioner's add/edit game sheet. `preset` fills a new game (e.g. the next game of a playoff series).
export function GameSheet({ L, game, preset, onClose, onSaved }) {
  const { toast } = useApp();
  const g = game || preset || {};
  const [f, setF] = useState({
    home_id: g.homeId || '', away_id: g.awayId || '', week: g.week ?? (g.isPlayoff ? '' : L.config.currentWeek),
    when: g.proposedTime ? isoToLocal(g.proposedTime) : '', location: g.location ?? (L.config.locations[0] || ''),
    play_by: g.playBy || '', is_playoff: !!g.isPlayoff, round: g.round ?? '', slot: g.slot ?? '', cancelled: g.status === 'cancelled',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  async function save() {
    if (!f.home_id || !f.away_id) return setErr('Pick both teams.');
    if (f.home_id === f.away_id) return setErr('Pick two different teams.');
    if (!f.is_playoff && !f.week) return setErr('Pick the week.');
    setBusy(true);
    const body = {
      home_id: f.home_id, away_id: f.away_id, week: f.week === '' ? null : Number(f.week), proposed_time: f.when ? localToIso(f.when) : null,
      location: f.location || null, play_by: f.play_by || null, is_playoff: f.is_playoff,
      round: f.round === '' ? null : Number(f.round), slot: f.slot === '' ? null : Number(f.slot),
      ...(game ? { status: f.cancelled ? 'cancelled' : game.status === 'cancelled' ? 'assigned' : game.status } : {}),
    };
    try {
      const r = await api(game ? `/api/deltadie/games/${game.id}` : '/api/deltadie/games', { method: game ? 'PUT' : 'POST', body });
      toast(game ? 'Game saved.' : 'Game added. The players were asked if they can make it.');
      changed();
      onSaved ? onSaved(r.id || game.id) : onClose();
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  const teamSelect = (k, label) => (
    <div className="row"><div className="grow">{label}</div>
      <select value={f[k]} onChange={set(k)}><option value="">Pick a team</option>
        {L.teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({rosterOf(L, t.id).length})</option>)}</select></div>
  );
  return (
    <Sheet full title={game ? 'Edit Game' : 'Add Game'} onClose={onClose} right={busy ? 'Saving' : 'Save'} onRight={save} rightDisabled={busy}>
      <div className="list">
        {teamSelect('home_id', 'Home')}
        {teamSelect('away_id', 'Away')}
      </div>
      <div className="list">
        <div className="row"><div className="grow">Playoff game</div><Toggle label="Playoff game" checked={f.is_playoff} onChange={set('is_playoff')} /></div>
        {!f.is_playoff && <div className="row"><div className="grow">Week</div><input type="number" inputMode="numeric" value={f.week} onChange={set('week')} min="1" max="30" /></div>}
        {f.is_playoff && <div className="row"><div className="grow">Round<div className="sub">1 = first round</div></div><input type="number" inputMode="numeric" value={f.round} onChange={set('round')} min="1" max="6" /></div>}
        {f.is_playoff && <div className="row"><div className="grow">Bracket spot<div className="sub">0 = top matchup</div></div><input type="number" inputMode="numeric" value={f.slot} onChange={set('slot')} min="0" max="15" /></div>}
      </div>
      <div className="list">
        <div className="row"><div className="grow">Time</div><input type="datetime-local" value={f.when} onChange={set('when')} /></div>
        <div className="row"><div className="grow">Where</div>
          <input list="dd-locs" value={f.location} onChange={set('location')} placeholder="Chapter house" />
          <datalist id="dd-locs">{L.config.locations.map((l) => <option key={l} value={l} />)}</datalist></div>
        <div className="row"><div className="grow">Play by<div className="sub">Forfeit date if it isn't played</div></div><input type="date" value={f.play_by} onChange={set('play_by')} /></div>
        {game && <div className="row"><div className="grow">Cancelled</div><Toggle label="Cancelled" checked={f.cancelled} onChange={set('cancelled')} /></div>}
      </div>
      <p className="small muted">Changing the teams, or moving the time more than 20 minutes, asks all six players again.</p>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// ---------- a team ----------

export function TeamPage({ L, nav, id, back, onBack }) {
  const [editing, setEditing] = useState(false);
  const t = teamById(L, id);
  if (!t) return <Page title="Team" back={back} onBack={onBack}><div className="empty">This team was deleted.</div></Page>;
  const row = L.standings.find((r) => r.team.id === id);
  const roster = rosterOf(L, id);
  const games = L.games.filter((g) => g.homeId === id || g.awayId === id);
  const upcoming = games.filter((g) => !decided(g) && g.status !== 'cancelled').sort(byTime);
  const played = games.filter(decided).sort(byTimeDesc);
  const mine = L.me && L.me.teamId === id;
  return (
    <Page title={t.name} back={back} onBack={onBack} right={L.commish && <button className="link-btn" onClick={() => setEditing(true)}>Edit</button>}>
      <div className="dd-head">
        <TeamDot team={t} size={56} />
        <div className="grow">
          <h2>{t.name}</h2>
          <div className="small muted">
            {row ? `#${row.overall} · ${row.w}–${row.l} · ${row.diff > 0 ? '+' : ''}${row.diff} diff · Elo ${row.elo}` : 'No games yet'}{t.division ? ` · ${t.division}` : ''}
          </div>
        </div>
      </div>
      {(mine || L.commish) && <div style={{ marginBottom: 16 }}><PhotoButton id={t.id} label="Team Photo" /></div>}
      <div className="list-title">Roster</div>
      <div className="list">
        {roster.length ? roster.map((p) => (
          <button key={p.id} className="row" onClick={() => nav.push({ kind: 'player', id: p.id })}>
            <Avatar user={p} size={32} />
            <div className="grow">{p.name}{t.captainId === p.id && <span className="muted"> · captain</span>}<div className="sub">{plural(playerTotals(L, p.id).points, 'point')}</div></div>
            <Icon name="right" className="chev" />
          </button>
        )) : <div className="empty">No players yet.</div>}
      </div>
      {upcoming.length > 0 && <><div className="list-title">Coming up</div><div className="list">{upcoming.map((g) => <GameRow key={g.id} L={L} g={g} onOpen={(gid) => nav.push({ kind: 'game', id: gid })} />)}</div></>}
      <div className="list-title">Results</div>
      <div className="list">
        {played.length ? played.map((g) => <GameRow key={g.id} L={L} g={g} onOpen={(gid) => nav.push({ kind: 'game', id: gid })} />) : <div className="empty">No results yet.</div>}
      </div>
      {editing && <TeamSheet L={L} team={t} onClose={() => setEditing(false)} />}
    </Page>
  );
}

const COLORS = ['#C9A227', '#B0402B', '#3E7C5A', '#3A6EA5', '#8C5BA8', '#C4703A', '#4F8F8B', '#A8386B', '#6E8C2F', '#B5843A', '#5C6BC0', '#C05050', '#2F8F6B', '#9C6B2F', '#7A5AA8', '#4A7FB5'];

export function TeamSheet({ L, team, onClose }) {
  const { toast } = useApp();
  const [f, setF] = useState({ name: team?.name || '', division: team?.division || '', color: team?.color || COLORS[L.teams.length % COLORS.length], color2: team?.color2 || '', captain_id: team?.captainId || '' });
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    try {
      await api(team ? `/api/deltadie/teams/${team.id}` : '/api/deltadie/teams', { method: team ? 'PUT' : 'POST', body: { ...f, color2: f.color2 || null, captain_id: f.captain_id || null, division: f.division || null } });
      toast(team ? 'Team saved.' : 'Team added.'); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  async function remove() {
    try { await api(`/api/deltadie/teams/${team.id}`, { method: 'DELETE' }); toast('Team deleted.'); changed(); onClose(); } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet title={team ? 'Edit Team' : 'Add Team'} onClose={onClose} right="Save" onRight={save}>
      <div className="list">
        <div className="row title-input"><input value={f.name} onChange={set('name')} placeholder="Team name" /></div>
        {L.config.divisions.length > 0 && (
          <div className="row"><div className="grow">Division</div><select value={f.division} onChange={set('division')}><option value="">None</option>{L.config.divisions.map((d) => <option key={d}>{d}</option>)}</select></div>
        )}
        <div className="row"><div className="grow">Color</div><input type="color" value={f.color} onChange={set('color')} /></div>
        <div className="row"><div className="grow">Second color<div className="sub">Optional</div></div><input type="color" value={f.color2 || '#ffffff'} onChange={set('color2')} /></div>
        {team && (
          <div className="row"><div className="grow">Captain<div className="sub">Can report scores</div></div>
            <select value={f.captain_id} onChange={set('captain_id')}><option value="">None</option>{rosterOf(L, team.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        )}
      </div>
      {err && <div className="err">{err}</div>}
      {team && <button className="btn danger" onClick={() => setAsk(true)}>Delete Team</button>}
      {ask && <ActionSheet title={`Delete ${team.name}? Its players stay on the roster without a team.`} onClose={() => setAsk(false)}
        options={[{ label: 'Delete Team', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

// ---------- a player ----------

export function PlayerPage({ L, nav, id, back, onBack }) {
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const p = playerById(L, id);
  if (!p) return <Page title="Player" back={back} onBack={onBack}><div className="empty">This player was removed.</div></Page>;
  const t = playerTotals(L, id);
  const team = teamById(L, p.teamId);
  const log = L.games.filter((g) => decided(g) && lineOf(L, g.id, id)).sort(byTimeDesc);
  const me = L.me && L.me.id === id;
  async function unlink() {
    try { await api(`/api/deltadie/players/${id}/unlink`, { method: 'POST' }); toast('Unlinked.'); changed(); } catch (e) { toast(e.message, 'error'); }
  }
  return (
    <Page title={p.name} back={back} onBack={onBack} right={L.commish && <button className="link-btn" onClick={() => setEditing(true)}>Edit</button>}>
      <div className="dd-head">
        <Avatar user={p} size={56} />
        <div className="grow">
          <h2>{p.name}</h2>
          <button className="link-btn small" onClick={() => team && nav.push({ kind: 'team', id: team.id })}>{team ? team.name : 'No team'}</button>
          <div className="small muted">{t.wins}–{t.losses} in {plural(t.games, 'game')}{p.active ? '' : ' · inactive'}{p.role === 'admin' ? ' · commissioner' : ''}</div>
        </div>
      </div>
      <div className="dd-figs">
        <div className="card"><div className="dd-fig">{t.points}</div><div className="small muted">points · {t.ppg.toFixed(1)}/game</div></div>
        <div className="card"><div className="dd-fig">{t.assists}</div><div className="small muted">assists · {t.apg.toFixed(1)}/game</div></div>
        <div className="card"><div className="dd-fig">{t.errors}</div><div className="small muted">errors · {t.epg.toFixed(1)}/game</div></div>
        <div className="card"><div className="dd-fig">{t.fifas}</div><div className="small muted">FIFAs kicked</div></div>
      </div>
      {(me || L.commish) && <div className="btn-row" style={{ marginBottom: 16 }}><PhotoButton id={p.id} />{me && <button className="btn sm secondary" onClick={unlink}>Not Me</button>}</div>}
      <div className="list-title">Game log</div>
      <Table head={['Game', 'PTS', 'AST', 'ERR', 'FIFA']} empty="No stat lines yet."
        rows={log.map((g) => {
          const ln = lineOf(L, g.id, id);
          const opp = g.homeId === p.teamId ? g.awayId : g.homeId;
          return (
            <tr key={g.id}>
              <td className="l"><button className="link-btn" onClick={() => nav.push({ kind: 'game', id: g.id })}>{g.isPlayoff ? 'PO' : `W${g.week}`} vs {teamName(L, opp)}</button></td>
              {STAT_COLS.map((c) => <td key={c.k} className={c.k === 'points' ? 'b' : ''}>{ln[c.k] || 0}</td>)}
            </tr>
          );
        })} />
      {editing && <PlayerSheet L={L} player={p} onClose={() => setEditing(false)} />}
    </Page>
  );
}

export function PlayerSheet({ L, player, onClose }) {
  const { toast } = useApp();
  const [f, setF] = useState({ name: player?.name || '', email: player?.email || '', team_id: player?.teamId || '', role: player?.role || 'member', active: player ? player.active : true });
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  async function save() {
    try {
      await api(player ? `/api/deltadie/players/${player.id}` : '/api/deltadie/players', { method: player ? 'PUT' : 'POST', body: { ...f, team_id: f.team_id || null, email: f.email || null } });
      toast(player ? 'Saved.' : `${f.name} added.`); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  async function remove() {
    try { await api(`/api/deltadie/players/${player.id}`, { method: 'DELETE' }); toast('Removed.'); changed(); onClose(); } catch (e) { setErr(e.message); }
  }
  async function unlink() {
    try { await api(`/api/deltadie/players/${player.id}/unlink`, { method: 'POST' }); toast('Unlinked from the account.'); changed(); } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet title={player ? 'Edit Player' : 'Add Player'} onClose={onClose} right="Save" onRight={save}>
      <div className="list">
        <div className="row title-input"><input value={f.name} onChange={set('name')} placeholder="Full name" /></div>
        <div className="row"><div className="grow">Email<div className="sub">Links him when he signs in</div></div><input type="email" value={f.email} onChange={set('email')} placeholder="Optional" /></div>
        <div className="row"><div className="grow">Team</div><select value={f.team_id} onChange={set('team_id')}><option value="">No team</option>{L.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <div className="row"><div className="grow">Commissioner</div><Toggle label="Commissioner" checked={f.role === 'admin'} onChange={(v) => setF((x) => ({ ...x, role: v ? 'admin' : 'member' }))} /></div>
        <div className="row"><div className="grow">Active</div><Toggle label="Active" checked={f.active} onChange={set('active')} /></div>
      </div>
      {player && <p className="small muted">{player.userId ? 'Linked to a main app account.' : 'Not linked to an account yet. He can tap "Which player are you?" in Delta Die.'}</p>}
      {err && <div className="err">{err}</div>}
      {player && player.userId && <button className="btn secondary" onClick={unlink} style={{ marginBottom: 10 }}>Unlink Account</button>}
      {player && <button className="btn danger" onClick={() => setAsk(true)}>Remove From Roster</button>}
      {ask && <ActionSheet title={`Remove ${player.name}? Players with stats or answers on record can only be marked inactive.`} onClose={() => setAsk(false)}
        options={[{ label: 'Remove', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

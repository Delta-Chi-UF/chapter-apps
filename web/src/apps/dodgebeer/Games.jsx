import React, { useEffect, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { cls, haptic } from '../../lib.js';
import { Icon, Screen, Spinner } from '../../ui.jsx';
import { plural, useDodge } from './data.js';
import { GameCard, GamePage, LogGame } from './parts.jsx';

export default function Games({ active }) {
  const { focus, clearFocus } = useApp();
  const { data, error, stats } = useDodge(active);
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(30);
  const [gameId, setGameId] = useState(null);
  const [editing, setEditing] = useState(null); // null | { game } (game null = new)

  // A notification opens one game (?dodgegame=ID); "Log the first game" on Rankings opens the form.
  useEffect(() => {
    if (focus && focus.dodgegame) { setGameId(focus.dodgegame); clearFocus(); }
    else if (focus && focus.dodgelog) { setEditing({ game: null }); clearFocus(); }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const log = () => setEditing({ game: null });
  const right = <><BellButton /><button className="icon-btn" onClick={log} aria-label="Log a game"><Icon name="plus" /></button></>;
  if (!data || !stats) return <Screen title="Games" right={right}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;

  const newest = [...stats.games].reverse();
  const shown = filter === 'mine' ? newest.filter((g) => g.players.some((x) => x.player_id === data.me)) : newest;

  return (
    <>
      <Screen title="Games" right={right}>
        <button className="btn" onClick={log} style={{ marginBottom: 14 }}>Log a Game</button>
        {data.me && (
          <div className="chips" style={{ marginBottom: 12 }}>
            {[['all', 'All games'], ['mine', 'My games']].map(([id, label]) => (
              <button key={id} className={cls('chip', filter === id && 'on')} onClick={() => { haptic(); setFilter(id); }}>{label}</button>
            ))}
          </div>
        )}
        <p className="small muted" style={{ margin: '0 4px 10px' }}>
          {plural(shown.length, 'game')}{filter === 'mine' ? ' you played' : ' played'}. Fixing or deleting a game recalculates everyone's ratings.
        </p>
        {!shown.length ? <div className="empty">{filter === 'mine' ? "You haven't played yet." : 'No games yet. Tap Log a Game after the next one.'}</div>
          : shown.slice(0, limit).map((g) => <GameCard key={g.id} game={g} stats={stats} focusId={data.me} onOpen={() => setGameId(g.id)} />)}
        {shown.length > limit && <button className="btn secondary" onClick={() => setLimit((n) => n + 30)}>Show More</button>}
      </Screen>

      {gameId && <GamePage id={gameId} data={data} stats={stats} back="Games" onClose={() => setGameId(null)} onEdit={(g) => setEditing({ game: g })} />}
      {editing && <LogGame data={data} stats={stats} game={editing.game} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    </>
  );
}

import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { Avatar, Icon, Page, Screen, Segmented, Spinner } from '../../ui.jsx';
import { BOARDS, START, KNOCK_BONUS, KNOCKED_PENALTY, played, ranked, rankOf, tier } from '../../../../shared/dodgebeer.js';
import { boardLabel, changed, pct, plural, streakText, useDodge } from './data.js';
import { GamePage, LogGame, NameSheet, PickPlayer, PlayerPage } from './parts.jsx';

export default function Rankings({ active }) {
  const { go, toast } = useApp();
  const { data, error, stats } = useDodge(active);
  const [board, setBoard] = useState('all');
  const [playerId, setPlayerId] = useState(null);
  const [gameId, setGameId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [roster, setRoster] = useState(false);
  const [claiming, setClaiming] = useState(false);

  if (!data || !stats) {
    return <Screen title="Rankings" right={<BellButton />}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;
  }

  const list = ranked(stats.P, board);
  const all = [...stats.P.values()];
  const top = (f) => all.filter((p) => f(p) > 0).sort((a, b) => f(b) - f(a))[0];
  const hof = [
    ['🎯', 'Sharpshooter', top((p) => p.s.all.knocks), (p) => `${plural(p.s.all.knocks, 'beer')} knocked`],
    ['🍺', 'Iron Liver', top((p) => p.s.all.finished), (p) => `${plural(p.s.all.finished, 'beer')} finished`],
    ['👟', 'Shoey King', top((p) => p.shoeys), (p) => plural(p.shoeys, 'shoey')],
    ['🏃', 'Naked Mile Legend', top((p) => p.miles), (p) => plural(p.miles, 'naked mile')],
  ];

  async function claim(p) {
    setClaiming(false);
    try {
      await api(`/api/dodgebeer/players/${p.id}/claim`, { method: 'POST' });
      toast(`Linked. Welcome, ${p.name.split(' ')[0]}.`);
      changed();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <>
      <Screen title="Rankings" right={<BellButton />}>
        <MeCard data={data} stats={stats} onOpen={() => setPlayerId(data.me)} onClaim={() => setClaiming(true)} />

        <div style={{ marginBottom: 12 }}><Segmented options={BOARDS.map((k) => [k, boardLabel(k)])} value={board} onChange={setBoard} /></div>
        <div className="list">
          {list.length ? list.map((p, i) => (
            <button key={p.id} className={cls('row', p.id === data.me && 'db-mine')} onClick={() => setPlayerId(p.id)}>
              <span className={cls('db-rank', i < 3 && `r${i + 1}`)}>{i + 1}</span>
              <Avatar user={p} size={34} />
              <div className="grow">
                <div className="db-pname">{p.name}</div>
                <div className="sub">{board === 'all' ? `${tier(p).name} · ` : ''}{p.w[board]}-{p.l[board]} · {pct(p.w[board], played(p, board))}</div>
              </div>
              <span className="db-elo-sm">{Math.round(p.r[board])}</span>
            </button>
          )) : (
            <div className="empty">
              No {board === 'all' ? '' : `${board} `}games yet.
              <div><button className="btn sm" style={{ marginTop: 14 }} onClick={() => go('dodge-games', { dodgelog: true })}>Log the First Game</button></div>
            </div>
          )}
        </div>

        <div className="list-title">Hall of Fame</div>
        <div className="db-grid">
          {hof.map(([ico, label, p, val]) => (
            <button key={label} className="card db-hof" disabled={!p} onClick={() => p && setPlayerId(p.id)}>
              <span className="db-hof-ico">{ico}</span>
              <div className="small muted">{label}</div>
              <div className="db-hof-name">{p ? p.name : 'Up for grabs'}</div>
              {p && <div className="small muted">{val(p)}</div>}
            </button>
          ))}
        </div>

        <div className="list">
          <button className="row" onClick={() => setRoster(true)}>
            <Icon name="users" className="ico" />
            <div className="grow">All brothers<div className="sub">{data.players.length} on the roster · shoeys, miles, records</div></div>
            <Icon name="right" className="chev" />
          </button>
        </div>
        <div className="list-foot">
          Elo ratings. Everyone starts at {START}. Beating a higher-rated team earns more, and losing to a lower-rated team costs more
          (a team's rating is its players' average). Finish your beer in a loss and you still go up a little.
          Every beer you knock is +{KNOCK_BONUS} and every time you get knocked is −{KNOCKED_PENALTY} (up to 4 each a game).
        </div>
      </Screen>

      {roster && <RosterPage data={data} stats={stats} onClose={() => setRoster(false)} onOpen={setPlayerId} />}
      {playerId && <PlayerPage id={playerId} data={data} stats={stats} back={roster ? 'Brothers' : 'Rankings'}
        onClose={() => setPlayerId(null)} onOpenGame={setGameId} />}
      {gameId && <GamePage id={gameId} data={data} stats={stats} back="Back" onClose={() => setGameId(null)} onEdit={(g) => setEditing(g)} />}
      {editing && <LogGame data={data} stats={stats} game={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
      {claiming && <PickPlayer data={data} stats={stats} unlinkedOnly title="Find Your Name" onClose={() => setClaiming(false)} onPick={claim} />}
    </>
  );
}

function MeCard({ data, stats, onOpen, onClaim }) {
  const p = data.me && stats.P.get(data.me);
  if (!p) {
    return (
      <div className="card db-me">
        <div className="grow">
          <h3>Which brother are you?</h3>
          <div className="small muted">Link your name so your rank shows here and you hear about your games.</div>
        </div>
        <button className="btn sm" onClick={onClaim}>Find Me</button>
      </div>
    );
  }
  const rank = rankOf(stats.P, p.id);
  const streak = streakText(p);
  return (
    <button className="card db-me" onClick={onOpen}>
      <Avatar user={p} size={48} />
      <div className="grow">
        <div className="small muted">{rank ? `You · #${rank} of ${ranked(stats.P).length}` : 'You · no games yet'}</div>
        <h3>{p.name}</h3>
        <div className="small muted">{tier(p).name} · {p.w.all}-{p.l.all}{streak ? ` · ${streak}` : ''}</div>
      </div>
      <div className="db-me-elo"><div className="db-elo">{Math.round(p.r.all)}</div><div className="small muted">Elo</div></div>
    </button>
  );
}

function RosterPage({ data, stats, onClose, onOpen }) {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const text = q.trim().toLowerCase();
  const list = data.players.filter((p) => p.name.toLowerCase().includes(text));
  return (
    <Page title="Brothers" back="Rankings" onBack={onClose} right={<button className="link-btn" onClick={() => setAdding(true)}>Add</button>}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brothers" autoComplete="off" autoCorrect="off" />
      {!list.length ? <div className="empty">No brother matches “{q.trim()}”.</div> : (
        <div className="list">
          {list.map((p) => {
            const s = stats.P.get(p.id);
            const bits = [tier(s).name, played(s) ? `${Math.round(s.r.all)} · ${s.w.all}-${s.l.all}` : null, s.shoeys ? `👟${s.shoeys}` : null, s.miles ? `🏃${s.miles}` : null];
            return (
              <button key={p.id} className={cls('row', p.id === data.me && 'db-mine')} onClick={() => onOpen(p.id)}>
                <Avatar user={p} size={34} />
                <div className="grow">{p.name}{p.id === data.me ? <span className="muted"> (you)</span> : null}<div className="sub">{bits.filter(Boolean).join(' · ')}</div></div>
                <Icon name="right" className="chev" />
              </button>
            );
          })}
        </div>
      )}
      {adding && <NameSheet title="Add Brother" onClose={() => setAdding(false)}
        onSave={async (name) => { await api('/api/dodgebeer/players', { method: 'POST', body: { name } }); toast(`${name} added`); changed(); setAdding(false); }} />}
    </Page>
  );
}

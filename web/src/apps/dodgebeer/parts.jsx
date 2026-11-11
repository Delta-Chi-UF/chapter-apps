// Pieces both Dodgebeer tabs use: game cards and pages, the brother page, pickers and the log-a-game sheet.
import React, { useMemo, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls, fmtStamp, haptic } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Segmented, Sheet, Toggle } from '../../ui.jsx';
import { MODES, played, rankOf, tier } from '../../../../shared/dodgebeer.js';
import { TEAM, canEditGame, changed, pct, signed, streakText } from './data.js';

// ---------- games ----------

export function GameCard({ game, stats, focusId, onOpen }) {
  const d = stats.deltas.get(game.id);
  const side = (t) => {
    const won = game.winner === t;
    return (
      <div className={cls('db-side', t, won && 'won')}>
        <div className="db-side-head">{TEAM[t]}{won && <span className="db-won">Won</span>}</div>
        {game.players.filter((x) => x.team === t).map((x) => {
          const p = stats.P.get(x.player_id);
          const c = d && d.get(x.player_id);
          return (
            <div key={x.player_id} className="db-who">
              <div className={cls('db-name', x.player_id === focusId && 'me')}>
                {p ? p.name : 'Removed brother'}
                {c != null && <span className={cls('db-delta', c >= 0 ? 'up' : 'down')}>{signed(c)}</span>}
              </div>
              <div className="db-line">{x.knocks} knocked · got knocked {x.knocked}{x.finished ? ' · 🍺 finished' : ''}</div>
            </div>
          );
        })}
      </div>
    );
  };
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className="card db-game" onClick={onOpen}>
      <div className="db-game-head"><span className="db-mode">{game.mode}</span><span className="small muted">{fmtStamp(game.played_at)}</span></div>
      <div className="db-vs">{side('a')}<div className="db-vs-mid">VS</div>{side('b')}</div>
    </Tag>
  );
}

export function GamePage({ id, data, stats, onClose, onEdit, back }) {
  const { me, toast } = useApp();
  const [ask, setAsk] = useState(false);
  const game = data.games.find((g) => g.id === id);
  if (!game) return <Page title="Game" back={back} onBack={onClose}><div className="empty">This game was deleted.</div></Page>;
  const can = canEditGame(me, game);
  async function remove() {
    try {
      await api(`/api/dodgebeer/games/${id}`, { method: 'DELETE' });
      toast('Game deleted. Ratings updated.');
      changed();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  return (
    <Page title="Game" back={back} onBack={onClose} right={can && <button className="link-btn" onClick={() => onEdit(game)}>Edit</button>}>
      <GameCard game={game} stats={stats} focusId={data.me} />
      <p className="small muted" style={{ margin: '4px 4px 18px' }}>
        Logged by {game.created_by_name || 'a brother'} · {fmtStamp(game.played_at)}{game.updated_at ? ' · fixed later' : ''}
      </p>
      {can ? <button className="btn danger" onClick={() => setAsk(true)}>Delete Game</button>
        : <p className="small muted" style={{ margin: '0 4px' }}>Something wrong? The brother who logged it, or A, B or C, can fix it.</p>}
      {ask && <ActionSheet title="Delete this game? Everyone's ratings are recalculated without it." onClose={() => setAsk(false)}
        options={[{ label: 'Delete Game', destructive: true, onClick: remove }]} />}
    </Page>
  );
}

// ---------- a brother ----------

function Sparkline({ values }) {
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${38 - ((v - min) / span) * 36}`).join(' ');
  return (
    <svg className="db-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export function PlayerPage({ id, data, stats, onClose, onOpenGame, back }) {
  const { me, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [ask, setAsk] = useState(null); // 'remove' | 'unlink'
  const p = stats.P.get(id);
  if (!p) return <Page title="Brother" back={back} onBack={onClose}><div className="empty">This brother was removed from the roster.</div></Page>;

  const admin = me.perms.admin;
  const isMe = data.me === id;
  const gp = played(p), s = p.s.all, t = tier(p), rank = rankOf(stats.P, id);
  const games = stats.games.filter((g) => g.players.some((x) => x.player_id === id)).reverse();
  const streak = streakText(p);

  async function call(fn, msg, after) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (msg) toast(msg);
      changed();
      if (after) after();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  const addFeat = (type) => { haptic(); call(() => api('/api/dodgebeer/feats', { method: 'POST', body: { player_id: id, type } }), type === 'shoey' ? 'Shoey logged 👟' : 'Naked mile logged 🏃'); };
  const undoFeat = (type) => {
    const f = data.feats.filter((x) => x.player_id === id && x.type === type && (admin || isMe || x.created_by === me.user.id)).pop();
    if (!f) { toast('You can only take off ones you logged.', 'error'); return; }
    call(() => api(`/api/dodgebeer/feats/${f.id}`, { method: 'DELETE' }), 'Taken off');
  };
  const feat = (type, label, n, ico) => (
    <div className="card db-feat">
      <div className="small muted">{label}</div>
      <div className="db-big">{ico} {n}</div>
      <div className="db-feat-ctl">
        <button className="btn sm secondary" disabled={busy || !n} onClick={() => undoFeat(type)} aria-label={`Take one ${label} off`}>−1</button>
        <button className="btn sm" disabled={busy} onClick={() => addFeat(type)}>+1</button>
      </div>
    </div>
  );
  const tile = (label, val, sub) => (
    <div className="card db-tile"><div className="small muted">{label}</div><div className="db-big">{val}</div>{sub && <div className="small muted">{sub}</div>}</div>
  );

  return (
    <Page title={p.name} back={back} onBack={onClose}>
      <div className="db-phead">
        <Avatar user={p} size={64} />
        <div className="grow">
          <h2>{p.name}</h2>
          <div className="chips">
            <span className={cls('chip db-tier', t.id)}>{t.name}</span>
            <span className="chip">{Math.round(p.r.all)} Elo{rank ? ` · #${rank}` : ''}</span>
            {MODES.filter((m) => played(p, m)).map((m) => <span key={m} className="chip">{m} {Math.round(p.r[m])} · {p.w[m]}-{p.l[m]}</span>)}
          </div>
        </div>
      </div>

      {isMe ? (
        <div className="list"><div className="row"><Icon name="person" className="ico" /><div className="grow">This is you<div className="sub">Games with this name count as yours</div></div>
          <button className="link-btn" onClick={() => setAsk('unlink')}>Not Me</button></div></div>
      ) : !p.user_id && !data.me ? (
        <button className="btn secondary" style={{ marginBottom: 18 }} disabled={busy}
          onClick={() => call(() => api(`/api/dodgebeer/players/${id}/claim`, { method: 'POST' }), `Linked. Welcome, ${p.name.split(' ')[0]}.`)}>This Is Me</button>
      ) : p.user_id && admin ? (
        <div className="list"><div className="row"><Icon name="link" className="ico" /><div className="grow">Linked to a brother's account</div>
          <button className="link-btn" onClick={() => setAsk('unlink')}>Unlink</button></div></div>
      ) : null}

      <div className="db-grid">
        {feat('shoey', 'Shoeys', p.shoeys, '👟')}
        {feat('mile', 'Naked Miles', p.miles, '🏃')}
        {tile('Record', `${p.w.all}-${p.l.all}`, gp ? `${pct(p.w.all, gp)} win rate` : 'No games yet')}
        {tile('Beers Knocked', s.knocks, gp ? `${(s.knocks / gp).toFixed(1)} a game` : null)}
        {tile('Got Knocked', s.knocked, gp ? `${(s.knocked / gp).toFixed(1)} a game` : null)}
        {tile('Beers Finished', `${s.finished}/${gp}`, gp ? `${pct(s.finished, gp)} of games` : null)}
      </div>

      {p.trend.length > 2 && (
        <div className="card db-trend">
          <div className="small muted">Rating over time{streak ? ` · ${streak}` : ''}</div>
          <Sparkline values={p.trend} />
          <div className="small muted db-trend-foot"><span>Low {Math.round(Math.min(...p.trend))}</span><span>High {Math.round(Math.max(...p.trend))}</span></div>
        </div>
      )}

      <div className="list-title">Recent games</div>
      {games.length ? games.slice(0, 15).map((g) => <GameCard key={g.id} game={g} stats={stats} focusId={id} onOpen={() => onOpenGame(g.id)} />)
        : <div className="empty">No games yet.</div>}

      {admin && (
        <>
          <div className="list-title">For A, B and C</div>
          <div className="list">
            <button className="row" onClick={() => setRenaming(true)}><Icon name="edit" className="ico" /><div className="grow">Rename</div></button>
            <button className="row" onClick={() => setAsk('remove')}><Icon name="trash" className="ico" /><div className="grow link-btn danger">Remove from Roster</div></button>
          </div>
        </>
      )}

      {renaming && <NameSheet title="Rename Brother" initial={p.name} onClose={() => setRenaming(false)}
        onSave={async (name) => { await api(`/api/dodgebeer/players/${id}`, { method: 'PUT', body: { name } }); toast('Renamed'); changed(); setRenaming(false); }} />}
      {ask === 'remove' && <ActionSheet title={gp ? `${p.name} has games. Delete those games first.` : `Remove ${p.name} and his shoey and naked-mile counts? You can undo it in Admin › Edit history.`}
        onClose={() => setAsk(null)} options={gp ? [] : [{ label: 'Remove', destructive: true, onClick: () => call(() => api(`/api/dodgebeer/players/${id}`, { method: 'DELETE' }), 'Removed', onClose) }]} />}
      {ask === 'unlink' && <ActionSheet title={isMe ? `Unlink your account from ${p.name}?` : `Unlink ${p.name} from that account?`} onClose={() => setAsk(null)}
        options={[{ label: 'Unlink', destructive: true, onClick: () => call(() => api(`/api/dodgebeer/players/${id}/unlink`, { method: 'POST' }), 'Unlinked') }]} />}
    </Page>
  );
}

// ---------- pickers and forms ----------

export function NameSheet({ title, initial = '', onSave, onClose }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    setBusy(true);
    setErr('');
    try {
      await onSave(v.trim());
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Sheet title={title} onClose={onClose} right={busy ? 'Saving' : 'Save'} onRight={save} rightDisabled={busy || !v.trim()}>
      <div className="list"><label className="row title-input">
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Full name" maxLength={60} autoFocus autoComplete="off" />
      </label></div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// Choose a brother from the roster. Brothers from recent games come first, so a rematch is quick.
export function PickPlayer({ data, stats, taken = new Set(), title = 'Choose Brother', unlinkedOnly, onPick, onClose }) {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const text = q.trim().toLowerCase();
  const pool = data.players.filter((p) => !taken.has(p.id) && (!unlinkedOnly || !p.user_id));
  const recent = useMemo(() => {
    const ids = [];
    for (const g of [...data.games].reverse()) for (const x of g.players) if (!ids.includes(x.player_id)) ids.push(x.player_id);
    return ids.slice(0, 8);
  }, [data]);
  const recentList = text || unlinkedOnly ? [] : recent.map((id) => pool.find((p) => p.id === id)).filter(Boolean);
  const list = pool.filter((p) => p.name.toLowerCase().includes(text));
  const exact = data.players.some((p) => p.name.toLowerCase() === text);

  async function add() {
    setAdding(true);
    try {
      const name = q.trim();
      const r = await api('/api/dodgebeer/players', { method: 'POST', body: { name } });
      toast(`${name} added to the roster`);
      changed();
      onPick({ id: r.id, name });
    } catch (e) {
      toast(e.message, 'error');
      setAdding(false);
    }
  }
  const row = (p) => {
    const s = stats.P.get(p.id);
    return (
      <button key={p.id} className="row" onClick={() => { haptic(); onPick(p); }}>
        <Avatar user={p} size={32} />
        <div className="grow">{p.name}{p.id === data.me ? <span className="muted"> (you)</span> : null}
          {s && played(s) > 0 && <div className="sub">{Math.round(s.r.all)} Elo · {s.w.all}-{s.l.all}</div>}</div>
      </button>
    );
  };
  return (
    <Sheet full title={title} onClose={onClose}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names" autoComplete="off" autoCorrect="off" />
      {recentList.length > 0 && <><div className="list-title">Recent</div><div className="list">{recentList.map(row)}</div><div className="list-title">Everyone</div></>}
      {list.length > 0 && <div className="list">{list.map(row)}</div>}
      {!list.length && <div className="empty">{unlinkedOnly ? 'No unclaimed name matches. Ask A, B or C if your name is taken.' : 'No one by that name.'}</div>}
      {text.length > 1 && !exact && !unlinkedOnly && (
        <div className="list"><button className="row" disabled={adding} onClick={add}><Icon name="plus" className="ico" />
          <div className="grow link-btn">Add “{q.trim()}” to the roster</div></button></div>
      )}
    </Sheet>
  );
}

function Stepper({ value, onChange, label }) {
  const set = (v) => { haptic(); onChange(Math.max(0, Math.min(20, v))); };
  return (
    <div className="db-step">
      <button type="button" onClick={() => set(value - 1)} disabled={!value} aria-label={`${label}: one less`}>−</button>
      <span>{value}</span>
      <button type="button" onClick={() => set(value + 1)} aria-label={`${label}: one more`}>+</button>
    </div>
  );
}

const blankSlot = () => ({ player_id: null, name: '', knocks: 0, knocked: 0, finished: false });

function startForm(data, game) {
  const nameOf = (id) => (data.players.find((p) => p.id === id) || { name: 'Brother' }).name;
  if (game) {
    const slots = { a: [], b: [] };
    for (const x of game.players) slots[x.team].push({ player_id: x.player_id, name: nameOf(x.player_id), knocks: x.knocks, knocked: x.knocked, finished: !!x.finished });
    return { mode: game.mode, winner: game.winner, slots };
  }
  const mine = data.me ? { ...blankSlot(), player_id: data.me, name: nameOf(data.me) } : blankSlot();
  return { mode: '1v1', winner: '', slots: { a: [mine], b: [blankSlot()] } };
}

export function LogGame({ data, stats, game, onClose, onSaved }) {
  const { toast } = useApp();
  const [f, setF] = useState(() => startForm(data, game));
  const [picking, setPicking] = useState(null); // { t, i }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = Number(f.mode[0]);
  const used = new Set([...f.slots.a, ...f.slots.b].map((s) => s.player_id).filter(Boolean));

  const setMode = (mode) => {
    const k = Number(mode[0]);
    const fit = (arr) => Array.from({ length: k }, (_, i) => arr[i] || blankSlot());
    setF((x) => ({ ...x, mode, slots: { a: fit(x.slots.a), b: fit(x.slots.b) } }));
    setErr('');
  };
  const setSlot = (t, i, patch) => setF((x) => ({ ...x, slots: { ...x.slots, [t]: x.slots[t].map((s, j) => (j === i ? { ...s, ...patch } : s)) } }));

  async function save() {
    const all = [...f.slots.a, ...f.slots.b];
    if (all.some((s) => !s.player_id)) return setErr('Pick a brother for every spot.');
    if (!f.winner) return setErr('Pick which team won.');
    setErr('');
    setBusy(true);
    try {
      const players = ['a', 'b'].flatMap((t) => f.slots[t].map((s) => ({ player_id: s.player_id, team: t, knocks: s.knocks, knocked: s.knocked, finished: s.finished })));
      const r = await api(game ? `/api/dodgebeer/games/${game.id}` : '/api/dodgebeer/games', { method: game ? 'PUT' : 'POST', body: { mode: f.mode, winner: f.winner, players } });
      toast(game ? 'Game fixed. Ratings updated.' : 'Game saved. Ratings updated 🍺');
      changed();
      onSaved(r.id);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  const team = (t) => (
    <React.Fragment key={t}>
      <div className={cls('list-title db-team-title', t)}>{TEAM[t]}</div>
      {f.slots[t].map((s, i) => {
        const p = s.player_id && data.players.find((x) => x.id === s.player_id);
        return (
          <div key={i} className={cls('list db-slot', t)}>
            <button className="row" onClick={() => setPicking({ t, i })}>
              {s.player_id ? <Avatar user={p || s} size={32} /> : <span className="db-empty-av"><Icon name="plus" /></span>}
              <div className={cls('grow', !s.player_id && 'link-btn')}>{s.player_id ? s.name : n > 1 ? `Choose brother ${i + 1}` : 'Choose brother'}</div>
              <Icon name="right" className="chev" />
            </button>
            <div className="row"><div className="grow">Beers knocked</div><Stepper label="Beers knocked" value={s.knocks} onChange={(v) => setSlot(t, i, { knocks: v })} /></div>
            <div className="row"><div className="grow">Got knocked</div><Stepper label="Got knocked" value={s.knocked} onChange={(v) => setSlot(t, i, { knocked: v })} /></div>
            <div className="row"><div className="grow">Finished beer</div><Toggle label="Finished beer" checked={s.finished} onChange={(v) => setSlot(t, i, { finished: v })} /></div>
          </div>
        );
      })}
    </React.Fragment>
  );

  return (
    <Sheet full title={game ? 'Fix Game' : 'Log a Game'} onClose={onClose} right={busy ? 'Saving' : 'Save'} onRight={save} rightDisabled={busy}>
      <Segmented options={MODES.map((m) => [m, m])} value={f.mode} onChange={setMode} />
      {team('a')}
      {team('b')}
      <div className="list-title">Who won?</div>
      <div className="db-winners">
        {['a', 'b'].map((t) => (
          <button key={t} type="button" className={cls('db-winbtn', t, f.winner === t && 'on')} onClick={() => { haptic(); setF((x) => ({ ...x, winner: t })); setErr(''); }}>
            {f.winner === t && <Icon name="check" />}{TEAM[t]}
          </button>
        ))}
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn" disabled={busy} onClick={save} style={{ marginTop: 8 }}>{busy ? 'Saving…' : game ? 'Save Changes' : 'Save Game'}</button>
      <p className="small muted center" style={{ marginTop: 12 }}>Brother not on the list? Search his name and tap Add.</p>
      {picking && (
        <PickPlayer data={data} stats={stats} onClose={() => setPicking(null)}
          taken={new Set([...used].filter((id) => id !== f.slots[picking.t][picking.i].player_id))}
          onPick={(p) => { setSlot(picking.t, picking.i, { player_id: p.id, name: p.name }); setPicking(null); setErr(''); }} />
      )}
    </Sheet>
  );
}


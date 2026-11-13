// Delta Die "League" tab: your team, standings, the playoff bracket and player stats, plus History,
// How it runs and (for commissioners) the commissioner's page.
import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, cls } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Screen, Segmented, Sheet, Spinner } from '../../ui.jsx';
import {
  FORFEIT_MIN, GAME_TO, SERIES_BEST_OF, SERIES_NEED, WIN_BY, allPlayerTotals, bracketOpen, bracketRounds, decided, gameTime,
  nextPow2, rosterOf, seasonSnapshot, teamById, teamName,
} from '../../../../shared/deltadie.js';
import { byTime, changed, needsMyAnswer, myGames, pctText, plural, sgn, sosText, useDie, whenText } from './data.js';
import { GameSheet, StackPages, Table, Tag, TeamDot, useStack } from './parts.jsx';
import { CommishPage, RosterAdmin, TeamsAdmin, Everyone } from './Commish.jsx';

export default function League({ active }) {
  const { L, error } = useDie(active);
  const nav = useStack();
  const [view, setView] = useState('standings');
  const [claiming, setClaiming] = useState(false);
  if (!L) return <Screen title="Delta Die" right={<BellButton />}>{error ? <div className="empty">{error.message}</div> : <Spinner />}</Screen>;
  const showBracket = bracketOpen(L);
  const views = [['standings', 'Standings'], ...(showBracket ? [['bracket', 'Bracket']] : []), ['players', 'Players']];
  const v = views.some(([k]) => k === view) ? view : 'standings';
  const open = (kind, id) => nav.push({ kind, id });
  return (
    <>
      <Screen title="Delta Die" right={<BellButton />}>
        <MeCard L={L} open={open} onClaim={() => setClaiming(true)} />
        <div style={{ marginBottom: 12 }}><Segmented options={views} value={v} onChange={setView} /></div>
        {v === 'standings' && <Standings L={L} open={open} />}
        {v === 'bracket' && <Bracket L={L} open={open} />}
        {v === 'players' && <Players L={L} open={open} />}
        <div className="list">
          <button className="row" onClick={() => open('history')}><Icon name="history" className="ico" /><div className="grow">History<div className="sub">Every season and champion</div></div><Icon name="right" className="chev" /></button>
          <button className="row" onClick={() => open('rules')}><Icon name="info" className="ico" /><div className="grow">How it runs</div><Icon name="right" className="chev" /></button>
          {L.commish && <button className="row" onClick={() => open('commish')}><Icon name="shield" className="ico" /><div className="grow">Commissioner<div className="sub">Season, teams, roster, results</div></div><Icon name="right" className="chev" /></button>}
        </div>
        <div className="list-foot">{L.config.seasonName || 'Season'} · week {L.config.currentWeek} of {L.config.weeks}. Games to {GAME_TO}, win by {WIN_BY}, three a side.</div>
      </Screen>
      <StackPages L={L} nav={nav} rootTitle="Delta Die"
        extra={{ history: HistoryPage, season: SeasonPage, rules: RulesPage, commish: CommishPage, teams: TeamsAdmin, roster: RosterAdmin, everyone: Everyone,
          titles: { commish: 'Commish', teams: 'Teams', roster: 'Roster', everyone: 'Availability' } }} />
      {claiming && <ClaimSheet L={L} onClose={() => setClaiming(false)} />}
    </>
  );
}

function MeCard({ L, open, onClaim }) {
  if (!L.me) {
    return (
      <div className="card db-me">
        <div className="grow">
          <h3>Which player are you?</h3>
          <div className="small muted">Link your name to see your team, answer game times and hear about your games.</div>
        </div>
        <button className="btn sm" onClick={onClaim}>Find Me</button>
      </div>
    );
  }
  const team = teamById(L, L.me.teamId);
  const row = team && L.standings.find((r) => r.team.id === team.id);
  const next = myGames(L).filter((g) => !decided(g) && g.status !== 'cancelled').sort(byTime)[0];
  const todo = myGames(L).filter((g) => needsMyAnswer(L, g));
  return (
    <div className="card dd-me">
      <button className="dd-me-top" onClick={() => (team ? open('team', team.id) : open('player', L.me.id))}>
        {team ? <TeamDot team={team} size={44} /> : <Avatar user={L.me} size={44} />}
        <div className="grow">
          <div className="small muted">You · {L.me.name}</div>
          <h3>{team ? team.name : 'No team yet'}</h3>
          {row && <div className="small muted">#{row.overall} · {row.w}–{row.l} · {sgn(row.diff)} diff</div>}
        </div>
        <Icon name="right" className="chev" />
      </button>
      {todo.length > 0 && (
        <button className="dd-me-next attn" onClick={() => open('game', todo[0].id)}>
          <Icon name="clock" size={18} />
          <div className="grow"><b>Can you make it?</b> {teamName(L, todo[0].homeId)} vs {teamName(L, todo[0].awayId)}, {whenText(gameTime(todo[0]))}</div>
          {todo.length > 1 && <Tag kind="wait">{todo.length}</Tag>}
        </button>
      )}
      {!todo.length && next && (
        <button className="dd-me-next" onClick={() => open('game', next.id)}>
          <Icon name="cal" size={18} />
          <div className="grow">Next: vs {teamName(L, next.homeId === L.me.teamId ? next.awayId : next.homeId)}, {whenText(gameTime(next))}</div>
        </button>
      )}
    </div>
  );
}

function ClaimSheet({ L, onClose }) {
  const { toast } = useApp();
  const [q, setQ] = useState('');
  const t = q.trim().toLowerCase();
  const list = L.players.filter((p) => !p.userId && p.name.toLowerCase().includes(t));
  async function pick(p) {
    try {
      await api(`/api/deltadie/players/${p.id}/claim`, { method: 'POST' });
      toast(`Linked. Welcome, ${p.name.split(' ')[0]}.`);
      changed();
      onClose();
    } catch (e) { toast(e.message, 'error'); }
  }
  return (
    <Sheet full title="Find Your Name" onClose={onClose}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names" autoComplete="off" autoCorrect="off" />
      {list.length ? (
        <div className="list">{list.map((p) => (
          <button key={p.id} className="row" onClick={() => pick(p)}>
            <Avatar user={p} size={32} />
            <div className="grow">{p.name}<div className="sub">{teamName(L, p.teamId)}</div></div>
          </button>
        ))}</div>
      ) : <div className="empty">No unclaimed name matches. Ask the commissioner to add you.</div>}
    </Sheet>
  );
}

// ---------- standings ----------

function Standings({ L, open }) {
  const spots = L.config.playoffTeams || 8;
  return (
    <>
      <Table head={['Team', 'W–L', 'Pct', 'Diff', 'PF', 'PA', 'PPG', 'Elo', 'Strk', 'Last 5']}
        rows={L.standings.map((r, i) => (
          <tr key={r.team.id} className={cls(i < spots && 'dd-qual', L.me && L.me.teamId === r.team.id && 'dd-mine')}>
            <td className="l">
              <button className="dd-tcell" onClick={() => open('team', r.team.id)}>
                <span className="dd-rk">{i + 1}</span><TeamDot team={r.team} />
                <span className="dd-tname">{r.team.name}<span className="dd-roster">{rosterOf(L, r.team.id).map((p) => p.name.split(' ')[0]).join(' · ') || 'No roster yet'}</span></span>
              </button>
            </td>
            <td className="b">{r.w}–{r.l}</td>
            <td className="muted">{pctText(r)}</td>
            <td className={r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : 'muted'}>{sgn(r.diff)}</td>
            <td>{r.pf}</td>
            <td>{r.pa}</td>
            <td className="muted">{r.ppg.toFixed(1)}</td>
            <td className="muted">{r.elo}</td>
            <td className={r.streakType === 'W' ? 'pos' : r.streakType === 'L' ? 'neg' : 'muted'}>{r.streak ? `${r.streakType}${r.streak}` : '–'}</td>
            <td><span className="dd-form">{r.form.slice(-5).map((x, k) => <i key={k} className={x === 'W' ? 'w' : 'l'}>{x}</i>)}</span></td>
          </tr>
        ))} />
      <div className="list-foot" style={{ marginTop: 6 }}>Regular season only. Shaded: top {spots}, in playoff position. Ties go to win %, then point differential, then points for.</div>
    </>
  );
}

// ---------- players ----------

const SORTS = [['ppg', 'PPG', (r) => r.ppg], ['points', 'Points', (r) => r.points], ['assists', 'Assists', (r) => r.assists], ['errors', 'Fewest errors', (r) => -r.errors], ['fifas', 'FIFAs', (r) => r.fifas]];

function Players({ L, open }) {
  const [sort, setSort] = useState('ppg');
  const f = SORTS.find((s) => s[0] === sort)[2];
  const rows = allPlayerTotals(L).sort((a, b) => (f(b) - f(a)) || b.points - a.points);
  return (
    <>
      <div className="chips" style={{ marginBottom: 12 }}>
        {SORTS.map(([k, label]) => <button key={k} className={cls('chip', sort === k && 'on')} onClick={() => setSort(k)}>{label}</button>)}
      </div>
      <Table head={['Player', 'G', 'W–L', 'PTS', 'PPG', 'AST', { label: 'ERR', title: 'Bad taps and drops he should have had' }, 'FIFA']} empty="No stat lines entered yet."
        rows={rows.map((r, i) => (
          <tr key={r.p.id} className={cls(L.me && L.me.id === r.p.id && 'dd-mine')}>
            <td className="l"><button className="dd-tcell" onClick={() => open('player', r.p.id)}>
              <span className="dd-rk">{i + 1}</span><span className="dd-tname">{r.p.name}<span className="dd-roster">{teamName(L, r.p.teamId)}</span></span></button></td>
            <td className="muted">{r.games}</td>
            <td className="muted">{r.wins}–{r.losses}</td>
            <td>{r.points}</td>
            <td className="b">{r.ppg.toFixed(1)}</td>
            <td className={r.assists ? 'pos' : 'muted'}>{r.assists}</td>
            <td className={r.errors ? 'neg' : 'muted'}>{r.errors}</td>
            <td className="muted">{r.fifas}</td>
          </tr>
        ))} />
      <div style={{ height: 22 }} />
    </>
  );
}

// ---------- bracket ----------

function Bracket({ L, open }) {
  const { toast } = useApp();
  const [seeding, setSeeding] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [ask, setAsk] = useState(false);
  const { rounds, locked, custom, seeds } = bracketRounds(L);
  async function setLock(lockIt) {
    try {
      await api('/api/deltadie/bracket', { method: 'PUT', body: lockIt ? { locked: true, seeds: seeds.map((s) => s.row.team.id) } : { locked: false } });
      toast(lockIt ? 'Seeds locked.' : 'Back to seeding from the standings.');
      changed();
    } catch (e) { toast(e.message, 'error'); }
  }
  const side = (s, m) => {
    if (!s || !s.row || !s.row.team) return <div className="dd-sd tbd"><span className="dd-seed">–</span><span className="dd-sdn">{m.bye ? 'Bye' : 'TBD'}</span></div>;
    const isA = m.a && m.a.row && m.a.row.team && m.a.row.team.id === s.row.team.id;
    const win = m.win && m.win.row && m.win.row.team.id === s.row.team.id;
    return (
      <button className={cls('dd-sd', win && 'win')} onClick={() => open('team', s.row.team.id)}>
        <span className="dd-seed">{s.seed || ''}</span>
        <TeamDot team={s.row.team} />
        <span className="dd-sdn">{s.row.team.name}</span>
        <span className="dd-sds">{m.games && m.games.some(decided) ? (isA ? m.wa : m.wb) : ''}</span>
      </button>
    );
  };
  const foot = (m) => {
    if (m.bye) return null;
    const ready = m.a && m.b && m.a.row && m.b.row;
    const ida = ready && m.a.row.team.id;
    const next = (m.games || []).length + 1;
    return (
      <>
        {ready && <div className="dd-mf ser">{m.win ? `${m.win.row.team.name} win ${Math.max(m.wa, m.wb)}–${Math.min(m.wa, m.wb)}`
          : (m.wa || m.wb) ? (m.wa === m.wb ? `Series tied ${m.wa}–${m.wb}` : `${(m.wa > m.wb ? m.a : m.b).row.team.name} lead ${Math.max(m.wa, m.wb)}–${Math.min(m.wa, m.wb)}`)
            : `Best of ${SERIES_BEST_OF}`}</div>}
        {(m.games || []).map((g, i) => {
          const sa = g.homeId === ida ? g.homeScore : g.awayScore, sb = g.homeId === ida ? g.awayScore : g.homeScore;
          return <button key={g.id} className="dd-mf" onClick={() => open('game', g.id)}>Game {i + 1} · {decided(g) ? `${sa}–${sb}` : whenText(gameTime(g))} ›</button>;
        })}
        {ready && L.commish && !m.win && !m.pending && next <= SERIES_BEST_OF && (
          <button className="dd-mf add" onClick={() => setSchedule({ homeId: m.a.row.team.id, awayId: m.b.row.team.id, isPlayoff: true, round: m.round, slot: m.slot })}>+ Schedule game {next}</button>
        )}
      </>
    );
  };
  const note = custom ? 'Set by hand. Standings changes don\'t move it.' : locked ? "The commissioner's seeds. Standings changes don't move them."
    : `The top ${seeds.length} by record, drawn so the top seeds meet as late as possible. Re-seeds on every result until it's locked.`;
  return (
    <>
      <p className="small muted" style={{ margin: '0 4px 12px' }}>Every round is best of {SERIES_BEST_OF}: first to {SERIES_NEED} wins moves on. {note}</p>
      {L.commish && (
        <div className="btn-row" style={{ marginBottom: 14 }}>
          <button className="btn sm" onClick={() => setSeeding(true)}>Set Seeds</button>
          {locked ? <button className="btn sm secondary" onClick={() => setAsk(true)}>Back to Standings</button>
            : <button className="btn sm secondary" onClick={() => setLock(true)}>Lock as Projected</button>}
        </div>
      )}
      <div className="dd-brk">
        {rounds.map((rd) => (
          <div key={rd.round} className="dd-brc">
            <div className="dd-brh">{rd.title}</div>
            {rd.matches.map((m) => <div key={m.slot} className="dd-mu">{side(m.a, m)}{side(m.b, m)}{foot(m)}</div>)}
          </div>
        ))}
      </div>
      <div className="list-title">The field</div>
      <Table head={['Seed', 'W–L', { label: 'SOS', title: "Strength of schedule: opponents' win %" }, 'PF', 'PA', 'Diff']} empty="Not enough teams for a bracket yet."
        rows={seeds.filter((s) => s && s.row && s.row.team).map((s) => (
          <tr key={s.row.team.id}>
            <td className="l"><button className="dd-tcell" onClick={() => open('team', s.row.team.id)}><span className="dd-rk">{s.seed}</span><TeamDot team={s.row.team} /><span className="dd-tname">{s.row.team.name}</span></button></td>
            <td>{s.row.w ?? '–'}–{s.row.l ?? '–'}</td>
            <td className="muted">{sosText(s.row.sos)}</td>
            <td className="muted">{s.row.pf ?? '–'}</td>
            <td className="muted">{s.row.pa ?? '–'}</td>
            <td className={s.row.diff > 0 ? 'pos' : s.row.diff < 0 ? 'neg' : 'muted'}>{s.row.diff != null ? sgn(s.row.diff) : '–'}</td>
          </tr>
        ))} />
      <div style={{ height: 22 }} />
      {seeding && <SeedSheet L={L} current={seeds.map((s) => s.row.team.id)} onClose={() => setSeeding(false)} />}
      {schedule && <GameSheet L={L} preset={schedule} onClose={() => setSchedule(null)} />}
      {ask && <ActionSheet title="Unlock the seeds? The bracket goes back to following the standings." onClose={() => setAsk(false)}
        options={[{ label: 'Back to Standings', destructive: true, onClick: () => setLock(false) }]} />}
    </>
  );
}

function SeedSheet({ L, current, onClose }) {
  const { toast } = useApp();
  const [seeds, setSeeds] = useState(current);
  const [err, setErr] = useState('');
  const max = Math.min(16, L.teams.length);
  const rowOf = (id) => L.standings.find((r) => r.team.id === id);
  const setCount = (n) => setSeeds((s) => (n <= s.length ? s.slice(0, n) : [...s, ...L.standings.map((r) => r.team.id).filter((id) => !s.includes(id))].slice(0, n)));
  const pick = (i, id) => setSeeds((s) => {
    const next = [...s];
    const j = next.indexOf(id);
    if (j >= 0) next[j] = next[i]; // picking a seeded team swaps the two
    next[i] = id;
    return next;
  });
  const move = (i, d) => setSeeds((s) => { const n = [...s]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  async function save() {
    if (seeds.some((x) => !x)) return setErr('Every seed needs a team.');
    try {
      await api('/api/deltadie/bracket', { method: 'PUT', body: { locked: true, seeds } });
      toast(`Seeds saved: ${seeds.length} teams.`); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet full title="Set Seeds" onClose={onClose} right="Save" onRight={save}>
      <div className="list">
        <div className="row"><div className="grow">Teams in the playoffs</div>
          <select value={seeds.length} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: Math.max(0, max - 1) }, (_, k) => k + 2).map((k) => (
              <option key={k} value={k}>{k} teams{k === nextPow2(k) ? '' : ` · ${nextPow2(k) - k} bye${nextPow2(k) - k === 1 ? '' : 's'}`}</option>
            ))}
          </select></div>
      </div>
      <div className="list">
        {seeds.map((id, i) => {
          const r = rowOf(id);
          return (
            <div key={i} className="row">
              <span className="dd-rk">{i + 1}</span>
              <div className="grow">
                <select value={id || ''} onChange={(e) => pick(i, e.target.value)} style={{ width: '100%', textAlign: 'left' }}>
                  <option value="">Pick a team</option>
                  {L.standings.map((x) => <option key={x.team.id} value={x.team.id}>{x.team.name} ({x.w}–{x.l})</option>)}
                </select>
                {r && <div className="sub">#{r.overall} in the standings · SOS {sosText(r.sos)}</div>}
              </div>
              <button className="link-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button className="link-btn" disabled={i === seeds.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
            </div>
          );
        })}
      </div>
      <button className="btn secondary" onClick={() => setSeeds(L.standings.slice(0, seeds.length).map((r) => r.team.id))}>Reset to Standings Order</button>
      <p className="small muted">1 plays the last seed and the top seeds only meet late. If the field isn't 4, 8 or 16, the top seeds get byes.</p>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

// ---------- history ----------

function HistoryPage({ L, nav, back, onBack }) {
  const live = seasonSnapshot(L);
  const archivedLive = L.history.some((h) => h.seasonName === live.seasonName);
  const card = (h, id, tag) => (
    <button key={id} className="card dd-hcard" onClick={() => nav.push({ kind: 'season', id })}>
      <div className="dd-hrow"><b>{h.seasonName}</b><Tag kind={tag ? 'wait' : 'ok'}>{tag || 'Archived'}</Tag></div>
      <div className="small" style={{ marginTop: 6 }}>{h.champion ? <>🏆 <b>{h.champion.name}</b>{h.runnerUp && <span className="muted"> over {h.runnerUp}</span>}</> : <span className="muted">No champion yet</span>}</div>
      <div className="small muted">{plural(h.games.length, 'game')} · {h.games.filter((g) => g.playoff).length} playoff</div>
    </button>
  );
  return (
    <Page title="History" back={back} onBack={onBack}>
      {!archivedLive && card(live, 'live', 'In progress')}
      {L.history.map((h) => card(h, h.id))}
      {!L.history.length && <p className="small muted" style={{ margin: '0 4px' }}>Nothing archived yet. When a season ends, the commissioner saves it here and it stays for good.</p>}
    </Page>
  );
}

function SeasonPage({ L, id, back, onBack }) {
  const { toast } = useApp();
  const [ask, setAsk] = useState(false);
  const live = id === 'live';
  const h = live ? seasonSnapshot(L) : L.history.find((x) => x.id === id);
  if (!h) return <Page title="Season" back={back} onBack={onBack}><div className="empty">Season not found.</div></Page>;
  const reg = h.games.filter((g) => !g.playoff), po = h.games.filter((g) => g.playoff);
  async function remove() {
    try { await api(`/api/deltadie/history/${id}`, { method: 'DELETE' }); toast('Removed from history.'); changed(); onBack(); } catch (e) { toast(e.message, 'error'); }
  }
  const games = (list) => (
    <Table head={['Game', 'Score', 'Winner']} empty="No games."
      rows={list.map((g, i) => (
        <tr key={i}><td className="l">{g.home} vs {g.away}<span className="dd-roster">{g.when ? whenText(g.when) : g.week ? `Week ${g.week}` : ''}</span></td>
          <td>{g.homeScore}–{g.awayScore}{g.forfeit ? ' FF' : ''}</td><td className="b">{g.winner}</td></tr>
      ))} />
  );
  return (
    <Page title={h.seasonName} back={back} onBack={onBack}>
      <div className="card dd-champ">
        {h.champion ? (<><div style={{ fontSize: 30 }}>🏆</div><div><div className="small muted">Champion</div><h3>{h.champion.name}</h3>
          {h.champion.roster && h.champion.roster.length > 0 && <div className="small muted">{h.champion.roster.join(' · ')}</div>}
          {h.runnerUp && <div className="small muted">Beat {h.runnerUp} in the final</div>}</div></>)
          : <div><div className="small muted">Champion</div><h3 className="muted">Not crowned yet</h3></div>}
      </div>
      <p className="small muted" style={{ margin: '0 4px 12px' }}>{live ? 'In progress, live.' : `Archived ${whenText(h.archivedAt)}`}</p>
      {h.bracket && h.bracket.length > 0 && (
        <>
          <div className="list-title">Playoff bracket</div>
          <div className="dd-brk">
            {h.bracket.map((rd, r) => (
              <div key={r} className="dd-brc"><div className="dd-brh">{rd.title}</div>
                {rd.matches.map((m, k) => {
                  const sd = (x, w) => (!x ? <div className="dd-sd tbd"><span className="dd-seed">–</span><span className="dd-sdn">{m.bye ? 'Bye' : 'TBD'}</span></div>
                    : <div className={cls('dd-sd', m.winner === x.name && 'win')}><span className="dd-seed">{x.seed || ''}</span><span className="dd-sdn">{x.name}</span><span className="dd-sds">{m.bye ? '' : w}</span></div>);
                  return <div key={k} className="dd-mu">{sd(m.a, m.wa)}{sd(m.b, m.wb)}{(m.games || []).map((g, i) => <div key={i} className="dd-mf ser">Game {i + 1} · {g.a}–{g.b}</div>)}</div>;
                })}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="list-title">Final standings</div>
      <Table head={['Team', 'W–L', 'PF', 'PA', 'Diff', 'Elo']}
        rows={(h.standings || []).map((r, i) => (
          <tr key={i}><td className="l"><span className="dd-rk">{i + 1}</span> <b>{r.team}</b>{r.roster && r.roster.length > 0 && <span className="dd-roster">{r.roster.join(', ')}</span>}</td>
            <td>{r.w}–{r.l}</td><td className="muted">{r.pf}</td><td className="muted">{r.pa}</td><td className={r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : 'muted'}>{sgn(r.diff)}</td><td className="muted">{r.elo}</td></tr>
        ))} />
      {po.length > 0 && <><div className="list-title">Playoff games · {po.length}</div>{games(po)}</>}
      <div className="list-title">Regular season · {plural(reg.length, 'game')}</div>
      {games(reg)}
      {!live && L.commish && <button className="btn danger" style={{ marginTop: 18 }} onClick={() => setAsk(true)}>Delete From History</button>}
      {ask && <ActionSheet title="Delete this season from the history book?" onClose={() => setAsk(false)} options={[{ label: 'Delete', destructive: true, onClick: remove }]} />}
    </Page>
  );
}

function RulesPage({ L, back, onBack }) {
  const items = [
    [`Games to ${GAME_TO}, win by ${WIN_BY}`, 'Three a side.'],
    [`The ${FORFEIT_MIN}-minute rule`, `A team that isn't three deep ${FORFEIT_MIN} minutes after the confirmed start forfeits.`],
    ['Confirming a time', 'All six get a yes or no. Six yeses confirm the game. One no sends it back to the commissioner.'],
    ['Availability', 'Write when you can play each week in Games › Your week. Games get scheduled off what you write, so keep it honest.'],
    ['Playoffs', `Every playoff round is a best-of-${SERIES_BEST_OF} series. First team to ${SERIES_NEED} wins moves on.`],
    ['Ties', 'Win percentage, then point differential, then points for. Real ties are the commissioner\'s call.'],
    ['Stats', 'Points, assists, errors (bad taps and drops he should have had) and FIFAs kicked, counted at the table.'],
  ];
  return (
    <Page title="How It Runs" back={back} onBack={onBack}>
      <div className="list">{items.map(([t, d]) => <div key={t} className="row"><div className="grow"><b>{t}</b><div className="sub" style={{ whiteSpace: 'normal' }}>{d}</div></div></div>)}</div>
      {L.config.commishContacts && <><div className="list-title">Commissioner</div><div className="card small">{L.config.commishContacts}</div></>}
    </Page>
  );
}


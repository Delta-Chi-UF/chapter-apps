// Delta Die commissioner screens: the to-do queue, season settings, teams, roster, everyone's availability
// and saving the season to History. Commissioners are roster players with the commissioner switch on, plus A, B and C.
import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Sheet } from '../../ui.jsx';
import { addDays, todayKey } from '../../../../shared/time.js';
import { approvalState, decided, gameTime, rosterOf, seasonSnapshot, teamName } from '../../../../shared/deltadie.js';
import { changed, noteFor, plural, thisMonday, weekLabel, whenText } from './data.js';
import { GameRow, GameSheet, PlayerSheet, TeamDot, TeamSheet, Tag } from './parts.jsx';
import { NoteSheet } from './Games.jsx';

export function CommishPage({ L, nav, back, onBack }) {
  const { toast } = useApp();
  const [sheet, setSheet] = useState(null);
  const today = todayKey();
  const open = (id) => nav.push({ kind: 'game', id });
  const live = L.games.filter((g) => !decided(g) && g.status !== 'cancelled');
  const proposed = live.filter((g) => g.proposedHome != null);
  const overdue = live.filter((g) => g.playBy && g.playBy < today);
  const waiting = live.filter((g) => gameTime(g) && g.status !== 'scheduled' && approvalState(L, L.approvals, g).pending > 0);
  const noTime = live.filter((g) => !gameTime(g));
  const noTeam = L.players.filter((p) => p.active && !p.teamId);
  const mon = thisMonday();
  const noNote = L.players.filter((p) => p.active && p.teamId && !(noteFor(L, p.id, mon) || {}).body);
  async function archive() {
    try {
      const r = await api('/api/deltadie/history', { method: 'POST' });
      toast(`${L.config.seasonName || 'Season'} saved to History.`); changed(); nav.push({ kind: 'season', id: r.id });
    } catch (e) { toast(e.message, 'error'); }
  }
  const queue = (title, items, render) => items.length > 0 && (
    <><div className="list-title">{title} · {items.length}</div><div className="list">{items.map(render)}</div></>
  );
  const archived = L.history.some((h) => h.seasonName === L.config.seasonName);
  return (
    <Page title="Commissioner" back={back} onBack={onBack}>
      <div className="card small muted">{L.config.seasonName || 'Season'} · week {L.config.currentWeek} of {L.config.weeks} · {plural(L.teams.length, 'team')} · {plural(L.players.filter((p) => p.active).length, 'active player')}</div>
      <div className="list">
        <button className="row" onClick={() => setSheet('season')}><Icon name="settings" className="ico" /><div className="grow">Season settings<div className="sub">Name, weeks, current week, divisions, where you play</div></div><Icon name="right" className="chev" /></button>
        <button className="row" onClick={() => nav.push({ kind: 'teams' })}><Icon name="flag" className="ico" /><div className="grow">Teams</div><span className="val">{L.teams.length}</span><Icon name="right" className="chev" /></button>
        <button className="row" onClick={() => nav.push({ kind: 'roster' })}><Icon name="users" className="ico" /><div className="grow">Roster<div className="sub">Teams, commissioners, account links</div></div><span className="val">{L.players.length}</span><Icon name="right" className="chev" /></button>
        <button className="row" onClick={() => nav.push({ kind: 'everyone' })}><Icon name="clock" className="ico" /><div className="grow">Everyone's availability</div><Icon name="right" className="chev" /></button>
        <button className="row" onClick={() => setSheet('game')}><Icon name="plus" className="ico" /><div className="grow">Add a game</div></button>
        <button className="row" onClick={() => setSheet('archive')}><Icon name="history" className="ico" /><div className="grow">{archived ? 'Update this season in History' : 'Save this season to History'}<div className="sub">A frozen copy of standings, bracket and every game</div></div></button>
      </div>
      {queue('Scores to make official', proposed, (g) => <GameRow key={g.id} L={L} g={g} onOpen={open} />)}
      {queue('Past the play-by date', overdue, (g) => <GameRow key={g.id} L={L} g={g} onOpen={open} />)}
      {queue('Needs a time', noTime, (g) => <GameRow key={g.id} L={L} g={g} onOpen={open} />)}
      {queue('Still collecting yeses', waiting, (g) => {
        const a = approvalState(L, L.approvals, g);
        return (
          <button key={g.id} className="row" onClick={() => open(g.id)}>
            <div className="grow">{teamName(L, g.homeId)} vs {teamName(L, g.awayId)}<div className="sub">{whenText(gameTime(g))}</div></div>
            <Tag kind={a.no ? 'no' : 'wait'}>{a.yes}/{a.total}{a.no ? ` · ${a.no} out` : ''}</Tag>
          </button>
        );
      })}
      {queue('Players with no team', noTeam, (p) => (
        <div key={p.id} className="row"><Avatar user={p} size={28} /><div className="grow">{p.name}</div></div>
      ))}
      {noNote.length > 0 && <div className="list-foot" style={{ marginTop: 0 }}>{plural(noNote.length, "player hasn't", "players haven't")} written this week's availability.</div>}
      {sheet === 'season' && <SeasonSheet L={L} onClose={() => setSheet(null)} />}
      {sheet === 'game' && <GameSheet L={L} onClose={() => setSheet(null)} onSaved={(id) => { setSheet(null); open(id); }} />}
      {sheet === 'archive' && (
        <ActionSheet title={archived ? `${L.config.seasonName} is already in History. Replace it with what's on the board now?`
          : seasonSnapshot(L).champion ? `Save ${L.config.seasonName || 'this season'} to History?` : 'No champion yet. Save to History anyway?'}
          onClose={() => setSheet(null)} options={[{ label: archived ? 'Replace' : 'Save to History', onClick: archive }]} />
      )}
    </Page>
  );
}

function SeasonSheet({ L, onClose }) {
  const { toast } = useApp();
  const c = L.config;
  const [f, setF] = useState({
    season_name: c.seasonName || '', starts_on: c.startsOn || '', weeks: c.weeks, current_week: c.currentWeek, playoff_teams: c.playoffTeams,
    divisions: c.divisions.join(', '), locations: c.locations.join('\n'), commish_contacts: c.commishContacts || '',
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    try {
      await api('/api/deltadie/config', {
        method: 'PUT', body: {
          ...f, starts_on: f.starts_on || null, weeks: Number(f.weeks), current_week: Number(f.current_week), playoff_teams: Number(f.playoff_teams),
          divisions: f.divisions.split(',').map((s) => s.trim()).filter(Boolean), locations: f.locations.split('\n').map((s) => s.trim()).filter(Boolean),
        },
      });
      toast('Season saved.'); changed(); onClose();
    } catch (e) { setErr(e.message); }
  }
  return (
    <Sheet full title="Season" onClose={onClose} right="Save" onRight={save}>
      <div className="list">
        <div className="row title-input"><input value={f.season_name} onChange={set('season_name')} placeholder="Season name" /></div>
        <div className="row"><div className="grow">Starts</div><input type="date" value={f.starts_on} onChange={set('starts_on')} /></div>
        <div className="row"><div className="grow">Regular-season weeks</div><input type="number" inputMode="numeric" value={f.weeks} onChange={set('weeks')} /></div>
        <div className="row"><div className="grow">Current week</div><input type="number" inputMode="numeric" value={f.current_week} onChange={set('current_week')} /></div>
        <div className="row"><div className="grow">Playoff teams<div className="sub">Until the seeds are locked</div></div><input type="number" inputMode="numeric" value={f.playoff_teams} onChange={set('playoff_teams')} /></div>
        <div className="row"><div className="grow">Divisions<div className="sub">Separate with commas</div></div><input value={f.divisions} onChange={set('divisions')} placeholder="North, South" /></div>
      </div>
      <div className="list-title">Where you play (one per line)</div>
      <div className="list"><div className="row stack"><textarea value={f.locations} onChange={set('locations')} rows={3} /></div></div>
      <div className="list-title">Commissioner contacts</div>
      <div className="list"><div className="row stack"><textarea value={f.commish_contacts} onChange={set('commish_contacts')} rows={2} placeholder="Shown on How it runs" /></div></div>
      {err && <div className="err">{err}</div>}
    </Sheet>
  );
}

export function TeamsAdmin({ L, nav, back, onBack }) {
  const [editing, setEditing] = useState(null);
  return (
    <Page title="Teams" back={back} onBack={onBack} right={<button className="link-btn" onClick={() => setEditing({})}>Add</button>}>
      <div className="list">
        {L.teams.map((t) => (
          <button key={t.id} className="row" onClick={() => nav.push({ kind: 'team', id: t.id })}>
            <TeamDot team={t} size={28} />
            <div className="grow">{t.name}<div className="sub">{rosterOf(L, t.id).map((p) => p.name).join(' · ') || 'No roster yet'}</div></div>
            <Icon name="right" className="chev" />
          </button>
        ))}
      </div>
      {editing && <TeamSheet L={L} team={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </Page>
  );
}

export function RosterAdmin({ L, nav, back, onBack }) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const t = q.trim().toLowerCase();
  const list = L.players.filter((p) => p.name.toLowerCase().includes(t) || (p.email || '').includes(t));
  return (
    <Page title="Roster" back={back} onBack={onBack} right={<button className="link-btn" onClick={() => setEditing({})}>Add</button>}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players" autoComplete="off" autoCorrect="off" />
      <div className="list">
        {list.map((p) => (
          <button key={p.id} className="row" onClick={() => setEditing(p)}>
            <Avatar user={p} size={30} />
            <div className="grow">{p.name}{p.role === 'admin' && <span className="muted"> · commish</span>}
              <div className="sub">{teamName(L, p.teamId)}{p.active ? '' : ' · inactive'}{p.userId ? ' · linked' : ' · not linked'}</div></div>
            <Icon name="edit" className="chev" />
          </button>
        ))}
      </div>
      <div className="list-foot">"Linked" means the name is tied to a main app account. Brothers link themselves by email or name, or with "Which player are you?".</div>
      {editing && <PlayerSheet L={L} player={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </Page>
  );
}

export function Everyone({ L, back, onBack }) {
  const [mon, setMon] = useState(thisMonday());
  const [writing, setWriting] = useState(null);
  const players = L.players.filter((p) => p.active);
  const withNote = players.filter((p) => (noteFor(L, p.id, mon) || {}).body);
  return (
    <Page title="Availability" back={back} onBack={onBack}>
      <div className="dd-weeknav">
        <button className="link-btn" onClick={() => setMon(addDays(mon, -7))}>‹</button>
        <b>{weekLabel(mon)}</b>
        <button className="link-btn" onClick={() => setMon(addDays(mon, 7))}>›</button>
      </div>
      <p className="small muted" style={{ margin: '0 4px 10px' }}>{withNote.length} of {players.length} have written this week. Tap anyone to write it for them.</p>
      {L.teams.concat([{ id: null, name: 'No team' }]).map((t) => {
        const list = players.filter((p) => (p.teamId || null) === t.id);
        if (!list.length) return null;
        return (
          <React.Fragment key={t.id || 'none'}>
            <div className="list-title dd-team-head">{t.id && <TeamDot team={t} />}{t.name}</div>
            <div className="list">
              {list.map((p) => {
                const n = noteFor(L, p.id, mon);
                return (
                  <button key={p.id} className="row" onClick={() => setWriting(p)}>
                    <div className="grow">{p.name}
                      <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{n && n.body ? n.body : 'Nothing yet'}{n && n.by_admin ? ' (by commissioner)' : ''}</div></div>
                  </button>
                );
              })}
            </div>
          </React.Fragment>
        );
      })}
      {writing && <NoteSheet L={L} player={writing} monday={mon} onClose={() => setWriting(null)} />}
    </Page>
  );
}

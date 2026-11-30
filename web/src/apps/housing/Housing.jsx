import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import { Screen, Page, Sheet, Row, Avatar, Spinner, useLoad } from '../../ui.jsx';
import { APPOINTED, ONE_ONLY, levelName, levelBlurb } from '../../../../shared/housing.js';

// Housing app main tab: Cleaning. Cleaning assignments are coming next; for now it holds your access,
// the housing team, and (for the H) picking the team.
// What each level can do is checked on the server (worker/apps/housing/housing.js); this only shows it.
export default function Housing({ active }) {
  const { data, error, reload } = useLoad(() => api('/api/housing/team'), [active]);
  const [picking, setPicking] = useState(false);
  return (
    <Screen title="Cleaning" right={<BellButton />}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <>
          <div className="note"><b>Cleaning assignments are coming soon.</b><br />Repairs are open now in the Repairs tab.</div>
          <div className="note"><b>You: {levelName(data.me.level)}</b><br />{levelBlurb(data.me.level)}</div>
          <div className="list-title">Housing team</div>
          <div className="list">
            {data.team.length ? data.team.map((u) => (
              <div key={u.id} className="row">
                <Avatar user={u} size={36} />
                <div className="grow">{u.name}<div className="sub">{levelName(u.level)}</div></div>
              </div>
            )) : <div className="row"><div className="grow sub">No one yet</div></div>}
          </div>
          {data.me.appoint && (
            <div className="list">
              <Row label="Pick the housing team" sub="Internal H, External H and committee" icon="users" chevron onClick={() => setPicking(true)} />
            </div>
          )}
        </>
      )}
      {picking && <Team onBack={() => { setPicking(false); reload(); }} />}
    </Screen>
  );
}

const CHOICES = [['brother', 'Brother (not on the team)'], ...APPOINTED];

function Team({ onBack }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/housing/brothers'), []);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const text = q.trim().toLowerCase();
  const rank = { h: 0, internal_h: 1, external_h: 2, a: 3, committee: 4, brother: 5 };
  const list = (data || [])
    .filter((b) => !text || b.name.toLowerCase().includes(text) || levelName(b.level).toLowerCase().includes(text))
    .sort((a, b) => rank[a.level] - rank[b.level] || a.name.localeCompare(b.name));
  const holder = (role) => (data || []).find((b) => b.level === role && (!edit || b.id !== edit.id));

  const save = () => {
    setSaving(true);
    api('/api/housing/roles', { method: 'PUT', body: { user_id: edit.id, role: edit.level } })
      .then((r) => {
        toast(edit.level === 'brother' ? `${edit.name} is off the housing team`
          : `${edit.name} is now ${levelName(edit.level)}${r.replaced ? ` (replacing ${r.replaced})` : ''}`);
        setEdit(null); reload();
      })
      .catch((e) => toast(e.message, 'error'))
      .finally(() => setSaving(false));
  };

  return (
    <Page title="Housing team" back="Cleaning" onBack={onBack}>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a brother or a role" />
      {!data ? <Spinner /> : (
        <div className="list">
          {list.map((b) => (
            <button key={b.id} className="row" onClick={() => setEdit({ ...b })}>
              <Avatar user={b} size={36} />
              <div className="grow">{b.name}{b.level !== 'brother' && <div className="sub">{levelName(b.level)}</div>}</div>
            </button>
          ))}
        </div>
      )}
      {edit && (
        <Sheet title={edit.name} onClose={() => setEdit(null)} right={edit.position ? undefined : 'Save'} onRight={save} rightDisabled={saving}>
          {edit.position ? (
            <div className="note">{edit.name} is the {levelName(edit.level)}. His housing access comes from that position in Admin, not from here.</div>
          ) : (
            <>
              <div className="list">
                {CHOICES.map(([k, label]) => {
                  const now = ONE_ONLY.includes(k) && holder(k);
                  return (
                    <button key={k} className="row" onClick={() => setEdit({ ...edit, level: k })}>
                      <div className="grow">{label}{now && <div className="sub">Now {now.name}. Picking {edit.name.split(' ')[0]} replaces him.</div>}</div>
                      {edit.level === k && <span className="val">✓</span>}
                    </button>
                  );
                })}
              </div>
              <div className="list-foot">Internal H and External H get full access. There's one of each. The committee can approve, deny and finish repairs.</div>
            </>
          )}
        </Sheet>
      )}
    </Page>
  );
}

import React, { useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, ago } from '../../lib.js';
import { Screen, Page, Sheet, ActionSheet, Avatar, Spinner, useLoad } from '../../ui.jsx';
import { REPAIR_MAX, HISTORY_DAYS, levelName } from '../../../../shared/housing.js';

// Housing app › Repairs. What each person sees comes from the server (worker/apps/housing/repairs.js):
// brothers get the repair list plus their own pending requests; the housing team gets every new request
// with Approve/Deny and a Done button; the H, Internal H and External H also assign and see History.
export default function Repairs({ active }) {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/housing/repairs'), [active]);
  const [sheet, setSheet] = useState(null); // 'new' | {assign: repair} | {confirm: {...}}
  const [history, setHistory] = useState(false);

  const act = (path, method, okMsg, body) =>
    api(path, { method, body }).then(() => { if (okMsg) toast(okMsg); reload(); }).catch((e) => { toast(e.message, 'error'); reload(); });

  const me = data && data.me;
  return (
    <Screen title="Repairs" right={<>
      {me && me.full && <button className="pill-btn" onClick={() => setHistory(true)}>History</button>}
      <BellButton />
    </>}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <>
          <button className="btn" style={{ marginBottom: 18 }} onClick={() => setSheet('new')}>New request</button>

          {data.pending.length > 0 && (
            <>
              <div className="list-title">{me.team ? 'New requests' : 'Waiting for approval'}</div>
              <div className="list">
                {data.pending.map((r) => {
                  const mine = r.created_by === me.id;
                  return (
                    <div key={r.id} className="row stack">
                      <div>{r.body}</div>
                      <div className="sub">{me.team ? `From ${mine ? 'you' : r.created_name} · ` : 'Only you and the housing team see this · '}{ago(r.created_at)}</div>
                      {(me.team || mine) && (
                        <div className="btn-row" style={{ marginTop: 6 }}>
                          {me.team && <button className="btn sm" onClick={() => act(`/api/housing/repairs/${r.id}/approve`, 'POST', 'Added to the repair list')}>Approve</button>}
                          {me.team && <button className="btn sm danger" onClick={() => setSheet({ confirm: { title: 'Deny this request?', label: 'Deny', run: () => act(`/api/housing/repairs/${r.id}/deny`, 'POST', mine ? 'Denied' : `Denied. ${firstOf(r.created_name)} was told to contact you.`) } })}>Deny</button>}
                          {mine && <button className="btn sm secondary" onClick={() => setSheet({ confirm: { title: 'Cancel your request?', label: 'Cancel request', run: () => act(`/api/housing/repairs/${r.id}`, 'DELETE', 'Request cancelled') } })}>Cancel</button>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div className="list-title">To fix</div>
          <div className="list">
            {data.open.length ? data.open.map((r) => (
              <div key={r.id} className="row stack">
                <div>{r.body}</div>
                <div className="sub">{r.assigned_name ? `Assigned to ${r.assigned_to === me.id ? 'you' : r.assigned_name}` : 'Not assigned'} · {ago(r.created_at)}</div>
                {me.team && (
                  <div className="btn-row" style={{ marginTop: 6 }}>
                    {me.full && <button className="btn sm secondary" onClick={() => setSheet({ assign: r })}>Assign</button>}
                    <button className="btn sm" onClick={() => setSheet({ confirm: { title: 'Mark this as done?', label: 'Done', safe: true, run: () => act(`/api/housing/repairs/${r.id}/done`, 'POST', 'Marked as done') } })}>Done</button>
                  </div>
                )}
              </div>
            )) : <div className="row"><div className="grow sub">Nothing to fix right now.</div></div>}
          </div>
        </>
      )}

      {sheet === 'new' && <NewRequest onClose={() => setSheet(null)} onSent={() => { setSheet(null); reload(); }} team={me && me.team} />}
      {sheet && sheet.assign && <Assign repair={sheet.assign} onClose={() => setSheet(null)}
        onPick={(id, name) => { setSheet(null); act(`/api/housing/repairs/${sheet.assign.id}/assign`, 'PUT', id ? `Assigned to ${name}` : 'Unassigned', { user_id: id }); }} />}
      {sheet && sheet.confirm && <ActionSheet title={sheet.confirm.title} onClose={() => setSheet(null)}
        options={[{ label: sheet.confirm.label, destructive: !sheet.confirm.safe, onClick: sheet.confirm.run }]} />}
      {history && <History onBack={() => { setHistory(false); reload(); }} items={data ? data.history : []} act={act} />}
    </Screen>
  );
}

const firstOf = (name) => (name || '').split(' ')[0];

function NewRequest({ onClose, onSent, team }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const send = () => {
    setSaving(true);
    api('/api/housing/repairs', { method: 'POST', body: { body: text } })
      .then(() => { toast(team ? 'Request sent' : 'Request sent. The housing team will review it.'); onSent(); })
      .catch((e) => { toast(e.message, 'error'); setSaving(false); });
  };
  return (
    <Sheet title="New request" onClose={onClose} right="Send" onRight={send} rightDisabled={saving || !text.trim()}>
      <div className="list-title">What broke and where</div>
      <div className="list">
        <div className="row stack">
          <textarea autoFocus value={text} maxLength={REPAIR_MAX} onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Shower in the 2nd floor bathroom won't turn off" />
        </div>
      </div>
      <div className="list-foot">{text.length}/{REPAIR_MAX}</div>
    </Sheet>
  );
}

function Assign({ repair, onClose, onPick }) {
  const { data } = useLoad(() => api('/api/housing/team'), []);
  return (
    <Sheet title="Assign to" onClose={onClose} left="Cancel">
      <div className="note">{repair.body}</div>
      {!data ? <Spinner /> : (
        <div className="list">
          {data.team.map((u) => (
            <button key={u.id} className="row" onClick={() => onPick(u.id, u.name)}>
              <Avatar user={u} size={32} />
              <div className="grow">{u.id === data.me.id ? `${u.name} (you)` : u.name}<div className="sub">{levelName(u.level)}</div></div>
              {repair.assigned_to === u.id && <span className="val">✓</span>}
            </button>
          ))}
          {repair.assigned_to && <button className="row" onClick={() => onPick(null)}><div className="grow">Nobody</div></button>}
        </div>
      )}
    </Sheet>
  );
}

function History({ onBack, items, act }) {
  return (
    <Page title="History" back="Repairs" onBack={onBack}>
      <div className="note">Finished and denied repairs from the last {HISTORY_DAYS} days. Bring one back to put it on the repair list again.</div>
      <div className="list">
        {items.length ? items.map((r) => (
          <div key={r.id} className="row stack">
            <div>{r.body}</div>
            <div className="sub">{r.status === 'done' ? 'Finished' : 'Denied'} by {r.closed_name || 'someone'} · {ago(r.closed_at)} · reported by {r.created_name}</div>
            <div className="btn-row" style={{ marginTop: 6 }}>
              <button className="btn sm secondary" onClick={() => act(`/api/housing/repairs/${r.id}/restore`, 'POST', 'Back on the repair list').then(onBack)}>Bring back</button>
            </div>
          </div>
        )) : <div className="row"><div className="grow sub">Nothing in the last {HISTORY_DAYS} days.</div></div>}
      </div>
    </Page>
  );
}

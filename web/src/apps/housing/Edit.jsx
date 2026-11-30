import React, { useEffect, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api } from '../../lib.js';
import { Page, Sheet, ActionSheet, Row, Spinner, Icon, useLoad } from '../../ui.jsx';
import { canAppoint } from '../../../../shared/housing.js';
import Team from './Team.jsx';

// Cleaning › Edit (H, Internal H, External H). Starts from the last posting's assignments.
// Each pledge class gets rooms from the room list (a room can go to several classes); Post saves it,
// shows it on the Cleaning tab for 24 hours and notifies everyone. Lists adds and removes classes and rooms.
export default function Edit({ onBack }) {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/housing/cleaning/edit'), []);
  const { data: me } = useLoad(() => api('/api/housing/team'), []);
  const [draft, setDraft] = useState(null);       // { classId: [roomId, ...] }
  const [adding, setAdding] = useState(null);     // class being given rooms
  const [page, setPage] = useState(null);         // 'lists' | 'team'
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  // First load: start from the saved assignments. After the lists change: drop anything removed.
  useEffect(() => {
    if (!data) return;
    const rooms = new Set(data.rooms.map((r) => r.id));
    setDraft((d) => {
      const next = {};
      if (!d) {
        for (const c of data.classes) next[c.id] = [];
        for (const a of data.assign) if (next[a.class_id]) next[a.class_id].push(a.room_id);
        const order = new Map(data.rooms.map((r, i) => [r.id, i]));
        for (const id in next) next[id].sort((x, y) => order.get(x) - order.get(y));
      } else {
        for (const c of data.classes) next[c.id] = (d[c.id] || []).filter((id) => rooms.has(id));
      }
      return next;
    });
  }, [data]);

  const roomName = (id) => (data.rooms.find((r) => r.id === id) || {}).name;
  const roomOrder = (id) => data.rooms.findIndex((r) => r.id === id);
  const setRooms = (cid, ids) => setDraft({ ...draft, [cid]: [...new Set(ids)].sort((a, b) => roomOrder(a) - roomOrder(b)) });

  const post = () => {
    setSaving(true);
    api('/api/housing/cleaning', { method: 'PUT', body: { assign: data.classes.map((c) => ({ class_id: c.id, room_ids: draft[c.id] || [] })) } })
      .then(() => { toast('Posted. Everyone was notified.'); onBack(true); })
      .catch((e) => { toast(e.message, 'error'); setSaving(false); reload(); });
  };

  const ready = data && draft;
  return (
    <Page title="Assignments" back="Cleaning" onBack={() => onBack(false)} right={ready && <>
      <button className="pill-btn" onClick={() => setPage('lists')}>Lists</button>
      <button className="pill-btn" style={{ marginLeft: 8 }} disabled={saving || !data.classes.length} onClick={() => setConfirm(true)}>Post</button>
    </>}>
      {error ? <div className="empty">{error.message}</div> : !ready ? <Spinner /> : (
        <>
          {!data.classes.length || !data.rooms.length ? (
            <div className="note">Start with <b>Lists</b> (top right): add your pledge classes and the rooms to clean.</div>
          ) : (
            <div className="note">Give each pledge class its rooms, then tap <b>Post</b>. It shows on the Cleaning tab for 24 hours and everyone gets a notification.</div>
          )}
          {data.classes.map((c) => (
            <React.Fragment key={c.id}>
              <div className="list-title">{c.name}</div>
              <div className="list">
                {(draft[c.id] || []).map((rid) => (
                  <div key={rid} className="row">
                    <div className="grow">{roomName(rid)}</div>
                    <button className="link-btn danger" aria-label={`Remove ${roomName(rid)}`} onClick={() => setRooms(c.id, draft[c.id].filter((x) => x !== rid))}>Remove</button>
                  </div>
                ))}
                {data.rooms.length > 0 && (
                  <button className="row" onClick={() => setAdding(c)}>
                    <Icon name="plus" className="ico" /><div className="grow link-btn">Add room</div>
                  </button>
                )}
              </div>
            </React.Fragment>
          ))}
          {me && canAppoint(me.me.level) && (
            <div className="list" style={{ marginTop: 24 }}>
              <Row label="Housing team" sub="Internal H, External H and committee" icon="users" chevron onClick={() => setPage('team')} />
            </div>
          )}
        </>
      )}

      {adding && (
        <AddRooms cls={adding} rooms={data.rooms} have={draft[adding.id] || []} onClose={() => setAdding(null)}
          onAdd={(ids) => { setRooms(adding.id, [...(draft[adding.id] || []), ...ids]); setAdding(null); }} />
      )}
      {confirm && <ActionSheet title="Post these assignments? Everyone gets a notification." onClose={() => setConfirm(false)}
        options={[{ label: 'Post', onClick: post }]} />}
      {page === 'lists' && <Lists data={data} reload={reload} onBack={() => setPage(null)} />}
      {page === 'team' && <Team back="Assignments" onBack={() => setPage(null)} />}
    </Page>
  );
}

// Pick one or more rooms for a pledge class.
function AddRooms({ cls, rooms, have, onClose, onAdd }) {
  const [picked, setPicked] = useState([]);
  const left = rooms.filter((r) => !have.includes(r.id));
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <Sheet title={`Rooms for ${cls.name}`} onClose={onClose} right="Add" onRight={() => onAdd(picked)} rightDisabled={!picked.length}>
      {left.length ? (
        <div className="list">
          {left.map((r) => (
            <button key={r.id} className="row" onClick={() => toggle(r.id)}>
              <div className="grow">{r.name}</div>
              {picked.includes(r.id) && <span className="val">✓</span>}
            </button>
          ))}
        </div>
      ) : <div className="empty">{cls.name} already has every room.</div>}
    </Sheet>
  );
}

// Add and remove pledge classes and rooms.
function Lists({ data, reload, onBack }) {
  const { toast } = useApp();
  const [remove, setRemove] = useState(null);
  const del = () => api(`/api/housing/${remove.kind}/${remove.id}`, { method: 'DELETE' })
    .then(() => { toast(`${remove.name} removed`); reload(); }).catch((e) => toast(e.message, 'error'));
  return (
    <Page title="Lists" back="Assignments" onBack={onBack}>
      <ListBlock title="Pledge classes" kind="classes" items={data.classes} placeholder="e.g. Alpha Mu" reload={reload} onRemove={setRemove} />
      <ListBlock title="Rooms" kind="rooms" items={data.rooms} placeholder="e.g. Kitchen" reload={reload} onRemove={setRemove} />
      {remove && <ActionSheet title={`Remove ${remove.name}? It comes off the assignments too.`} onClose={() => setRemove(null)}
        options={[{ label: 'Remove', destructive: true, onClick: del }]} />}
    </Page>
  );
}

function ListBlock({ title, kind, items, placeholder, reload, onRemove }) {
  const { toast } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const add = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    api(`/api/housing/${kind}`, { method: 'POST', body: { name } })
      .then(() => { setName(''); reload(); }).catch((err) => toast(err.message, 'error')).finally(() => setBusy(false));
  };
  return (
    <>
      <div className="list-title">{title}</div>
      <div className="list">
        {items.map((x) => (
          <div key={x.id} className="row">
            <div className="grow">{x.name}</div>
            <button className="link-btn danger" onClick={() => onRemove({ kind, id: x.id, name: x.name })}>Remove</button>
          </div>
        ))}
        <form className="row" onSubmit={add}>
          <input style={{ textAlign: 'left', flex: 1 }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />
          <button className="link-btn" type="submit" disabled={busy || !name.trim()}>Add</button>
        </form>
      </div>
    </>
  );
}

import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, catStyle, cls, fmtStamp, ago, loadCommittees, haptic } from '../../lib.js';
import { Icon, Sheet, Page, ActionSheet, Toggle, Segmented, Spinner, Avatar, useLoad } from '../../ui.jsx';
import { UndoSheet } from '../../Admin.jsx';
import { dateKey, timeOf, addDays, fmtDate, fmtTime } from '../../../../shared/time.js';

const lastDay = (ev) => {
  const s = dateKey(ev.start_at);
  const e = dateKey(new Date(Date.parse(ev.end_at) - 1).toISOString());
  return e < s ? s : e;
};

export function whenText(ev) {
  const s = dateKey(ev.start_at);
  if (ev.all_day) {
    const e = lastDay(ev);
    return s === e ? `${fmtDate(s, { long: true, year: true })} · All day` : `${fmtDate(s)} – ${fmtDate(e, { year: true })} · All day`;
  }
  const e = dateKey(ev.end_at);
  if (s === e) return `${fmtDate(s, { long: true, year: true })} · ${fmtTime(ev.start_at)} – ${fmtTime(ev.end_at)}`;
  return `${fmtDate(s)} ${fmtTime(ev.start_at)} – ${fmtDate(e)} ${fmtTime(ev.end_at)}`;
}

const RULES = { weekly: 'weekly', biweekly: 'every other week', monthly: 'monthly' };

export function EventDetail({ id, onClose, onEdit, onChanged }) {
  const { cats, me, toast } = useApp();
  const { data: ev, error } = useLoad(() => api(`/api/events/${id}`), [id]);
  const [action, setAction] = useState(null);
  const [hist, setHist] = useState(false);

  async function del(scope) {
    try {
      await api(`/api/events/${id}?scope=${scope}`, { method: 'DELETE' });
      toast('Event deleted');
      onChanged();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  const askDelete = () => setAction({
    title: ev.series_id ? 'This is a repeating event.' : `Delete "${ev.title}"?`,
    options: ev.series_id
      ? [{ label: 'Delete This Event Only', destructive: true, onClick: () => del('one') }, { label: 'Delete All Future Events', destructive: true, onClick: () => del('future') }]
      : [{ label: 'Delete Event', destructive: true, onClick: () => del('one') }],
  });

  const cat = ev && cats.get(ev.category_id);
  return (
    <Page title="Event" back="Calendar" onBack={onClose} right={ev && ev.can_edit ? <button className="nav-btn" onClick={() => onEdit(ev)}>Edit</button> : null}>
      {error ? <div className="empty">{error.status === 404 ? 'This event no longer exists.' : error.message}</div> : !ev ? <Spinner /> : (
        <>
          <div className="detail-head" style={catStyle(ev.category_id)} data-cat={ev.category_id}>
            <div className="cat"><i />{cat ? cat.name : ''}</div>
            <h2>{ev.title}</h2>
            <div className="muted">{whenText(ev)}</div>
            <div className="tags">
              {ev.is_deadline && <span className="tag"><Icon name="flag" />Deadline</span>}
              {ev.mandatory ? <span className="tag solid">Mandatory{ev.fine_amount ? ` · $${ev.fine_amount} fine` : ''}</span> : <span className="tag">Optional</span>}
              {ev.visibility === 'exec' ? <span className="tag"><Icon name="lock" />Exec only</span>
                : ev.people ? <span className="tag"><Icon name="users" />{ev.people.length} {ev.people.length === 1 ? 'person' : 'people'}</span>
                  : <span className="tag"><Icon name="users" />Everyone</span>}
              {ev.series_id && <span className="tag"><Icon name="repeat" />Repeats {RULES[ev.series_rule]} until {fmtDate(ev.series_until, { dow: false })}</span>}
            </div>
          </div>
          {ev.people_list && (
            <div className="list">
              <div className="row"><Icon name="users" className="ico" /><div className="grow">
                <div className="sub">Only for</div>{ev.people_list.map((u) => u.name).join(', ')}
              </div></div>
            </div>
          )}
          {(ev.location || ev.description) && (
            <div className="list">
              {ev.location && <div className="row"><Icon name="pin" className="ico" /><div className="grow">{ev.location}</div></div>}
              {ev.description && <div className="row"><Icon name="list" className="ico" /><div className="grow desc">{ev.description}</div></div>}
            </div>
          )}
          <div className="list">
            <div className="row"><div className="grow small muted">
              Created by {ev.created_by_name || 'someone'} · {fmtStamp(ev.created_at)}
              {ev.updated_at && ev.updated_at !== ev.created_at && <><br />Last edited by {ev.updated_by_name || 'someone'} · {fmtStamp(ev.updated_at)}</>}
            </div></div>
          </div>
          {(ev.can_edit || me.perms.admin) && (
            <div className="list">
              <button className="row" onClick={() => setHist(true)}><Icon name="history" className="ico" /><div className="grow">Edit history</div><Icon name="right" className="chev" /></button>
              {ev.can_edit && <button className="row" onClick={askDelete}><Icon name="trash" className="ico" style={{ color: '#ff3b30' }} /><div className="grow" style={{ color: '#ff3b30' }}>Delete event</div></button>}
            </div>
          )}
        </>
      )}
      {action && <ActionSheet {...action} onClose={() => setAction(null)} />}
      {hist && <EventHistory id={id} onClose={() => setHist(false)} onChanged={() => { onChanged(); setHist(false); onClose(); }} />}
    </Page>
  );
}

function EventHistory({ id, onClose, onChanged }) {
  const { me } = useApp();
  const { data, error, reload } = useLoad(() => api(`/api/events/${id}/history`), [id]);
  const [undo, setUndo] = useState(null);
  return (
    <Page title="Edit history" back="Event" onBack={onClose}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
        <div className="list hist">
          {data.map((h) => (
            <button key={h.id} className="row" onClick={() => me.perms.admin && h.undoable && setUndo(h.id)} disabled={!me.perms.admin || !h.undoable}>
              <div className="grow">
                <div>{h.summary}</div>
                <div className="sub">{fmtStamp(h.created_at)} · {ago(h.created_at)}</div>
              </div>
              {me.perms.admin && h.undoable ? <Icon name="undo" className="chev" /> : null}
            </button>
          ))}
          {!data.length && <div className="empty">No history yet</div>}
        </div>
      )}
      {undo && <UndoSheet id={undo} onClose={() => setUndo(null)} onDone={() => { setUndo(null); reload(); onChanged(); }} />}
    </Page>
  );
}

function defaultsFor(initial, editable, cats) {
  const ev = initial.event;
  if (ev) {
    return {
      title: ev.title, category_id: ev.category_id, all_day: ev.all_day, is_deadline: ev.is_deadline,
      start_date: dateKey(ev.start_at), start_time: timeOf(ev.start_at),
      end_date: ev.all_day ? lastDay(ev) : dateKey(ev.end_at), end_time: ev.all_day ? '20:00' : timeOf(ev.end_at),
      location: ev.location || '', description: ev.description || '', mandatory: ev.mandatory,
      fine_amount: ev.fine_amount == null ? '' : String(ev.fine_amount), visibility: ev.people ? 'people' : ev.visibility,
      people: ev.people || [], rule: '', until: '',
    };
  }
  const category_id = editable.includes(1) ? 1 : editable[0];
  const start = initial.start_time || '19:00';
  const [h, m] = start.split(':').map(Number);
  return {
    title: initial.title || '', category_id, all_day: false, is_deadline: false,
    start_date: initial.date, start_time: start, end_date: initial.end_date || initial.date,
    end_time: initial.end_time || fromMin(Math.min(h * 60 + m + 60, 23 * 60 + 59)),
    location: '', description: '', mandatory: false, fine_amount: '',
    visibility: (cats.get(category_id) || {}).default_visibility || 'everyone', people: [], rule: '', until: addDays(initial.date, 56),
  };
}

const fromMin = (n) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export function EventForm({ initial, cats, onClose, onSaved }) {
  const { me, toast } = useApp();
  const editable = me.perms.editCats;
  const editing = initial.event;
  const [f, setF] = useState(() => defaultsFor(initial, editable, cats));
  const [visTouched, setVisTouched] = useState(!!editing);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [scopeAsk, setScopeAsk] = useState(false);
  const [picking, setPicking] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  const setStart = (patch) => {
    // Moving the start keeps the event's length.
    const next = { ...f, ...patch };
    if (!f.all_day) {
      const dur = (new Date(`${f.end_date}T${f.end_time}`) - new Date(`${f.start_date}T${f.start_time}`)) / 60000;
      const s = new Date(`${next.start_date}T${next.start_time}`);
      const e = new Date(s.getTime() + Math.max(dur, 15) * 60000);
      next.end_date = `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`;
      next.end_time = fromMin(e.getHours() * 60 + e.getMinutes());
    } else if (next.end_date < next.start_date) next.end_date = next.start_date;
    // "End repeat" starts 8 weeks after the start. It follows the start while untouched,
    // and never stays before it (that made far-off repeating events fail to save).
    if (f.until && (f.until === addDays(f.start_date, 56) || f.until < next.start_date)) next.until = addDays(next.start_date, 56);
    setF(next);
  };

  const pickCat = (id) => set({ category_id: id, ...(visTouched ? {} : { visibility: cats.get(id).default_visibility }) });

  async function save(scope) {
    setErr('');
    if (!f.title.trim()) return setErr('Add a title');
    if (f.visibility === 'people' && !f.people.length) return setErr('Pick who the event is for');
    const allDay = f.all_day || f.is_deadline;
    const body = {
      title: f.title, category_id: f.category_id, all_day: allDay, is_deadline: f.is_deadline,
      location: f.location, description: f.description, mandatory: f.mandatory,
      fine_amount: f.mandatory && f.fine_amount !== '' ? Number(f.fine_amount) : null, visibility: f.visibility,
      ...(f.visibility === 'people' ? { people: f.people } : {}),
      ...(allDay ? { start_date: f.start_date, end_date: f.is_deadline ? f.start_date : f.end_date }
        : { start: `${f.start_date}T${f.start_time}`, end: `${f.end_date}T${f.end_time}` }),
    };
    if (!editing && f.rule) body.repeat = { rule: f.rule, until: f.until };
    if (editing) body.scope = scope || 'one';
    setBusy(true);
    try {
      const ev = await api(editing ? `/api/events/${editing.id}` : '/api/events', { method: editing ? 'PUT' : 'POST', body });
      toast(editing ? 'Saved' : 'Event added');
      onSaved(ev);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const onDone = () => (editing && editing.series_id ? setScopeAsk(true) : save());

  return (
    <Sheet full title={editing ? 'Edit Event' : 'New Event'} onClose={onClose} right={busy ? 'Saving' : editing ? 'Done' : 'Add'} onRight={onDone} rightDisabled={busy || !f.title.trim()}>
      <div className="list">
        <label className="row title-input"><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" maxLength={120} autoFocus={!editing} /></label>
        <label className="row"><Icon name="pin" className="ico" /><input value={f.location} onChange={(e) => set({ location: e.target.value })} placeholder="Location" style={{ textAlign: 'left' }} maxLength={200} /></label>
      </div>

      <div className="list-title">Category</div>
      <div className="cat-picker">
        {editable.map((id) => (
          <button key={id} type="button" className={cls('cat-opt', f.category_id === id && 'on')} style={catStyle(id)} onClick={() => pickCat(id)}>
            <i />{cats.get(id).name}
          </button>
        ))}
      </div>

      <div className="list">
        <div className="row"><div className="grow">Deadline</div><Toggle checked={f.is_deadline} onChange={(v) => set({ is_deadline: v, ...(v ? { all_day: true } : {}) })} label="Deadline" /></div>
        {!f.is_deadline && <div className="row"><div className="grow">All-day</div><Toggle checked={f.all_day} onChange={(v) => set({ all_day: v })} label="All-day" /></div>}
        <div className="row">
          <div className="grow">{f.is_deadline ? 'Due' : 'Starts'}</div>
          <input type="date" value={f.start_date} onChange={(e) => e.target.value && setStart({ start_date: e.target.value })} style={{ flex: 'none' }} />
          {!(f.all_day || f.is_deadline) && <input type="time" step="300" value={f.start_time} onChange={(e) => e.target.value && setStart({ start_time: e.target.value })} style={{ flex: 'none', width: 112 }} />}
        </div>
        {!f.is_deadline && (
          <div className="row">
            <div className="grow">Ends</div>
            <input type="date" value={f.end_date} min={f.start_date} onChange={(e) => e.target.value && set({ end_date: e.target.value })} style={{ flex: 'none' }} />
            {!f.all_day && <input type="time" step="300" value={f.end_time} onChange={(e) => e.target.value && set({ end_time: e.target.value })} style={{ flex: 'none', width: 112 }} />}
          </div>
        )}
        {!editing && (
          <div className="row">
            <div className="grow">Repeat</div>
            <select value={f.rule} onChange={(e) => set({ rule: e.target.value })} style={{ flex: 'none' }}>
              <option value="">Never</option>
              <option value="weekly">Every week</option>
              <option value="biweekly">Every other week</option>
              <option value="monthly">Every month</option>
            </select>
          </div>
        )}
        {!editing && f.rule && (
          <div className="row"><div className="grow">End repeat</div><input type="date" value={f.until} min={f.start_date} onChange={(e) => set({ until: e.target.value })} style={{ flex: 'none' }} /></div>
        )}
        {editing && editing.series_id && <div className="row"><div className="grow small muted">Part of a series repeating {RULES[editing.series_rule]}. You'll choose whether changes apply to this event or all future ones.</div></div>}
      </div>

      <div className="list">
        <div className="row"><div className="grow">Mandatory</div><Toggle checked={f.mandatory} onChange={(v) => set({ mandatory: v })} label="Mandatory" /></div>
        {f.mandatory && (
          <label className="row"><Icon name="money" className="ico" /><div className="grow">Fine if missed</div>
            <span className="muted">$</span><input value={f.fine_amount} onChange={(e) => set({ fine_amount: e.target.value.replace(/\D/g, '').slice(0, 5) })} inputMode="numeric" placeholder="None" style={{ flex: 'none', width: 70 }} />
          </label>
        )}
        <div className="row stack">
          <div>Who can see it</div>
          <Segmented options={[['everyone', 'Everyone'], ['exec', 'Exec only'], ['people', 'Pick people']]} value={f.visibility}
            onChange={(v) => { setVisTouched(true); set({ visibility: v }); if (v === 'people' && !f.people.length) setPicking(true); }} />
        </div>
        {f.visibility === 'people' && (
          <button type="button" className="row" onClick={() => setPicking(true)}>
            <Icon name="users" className="ico" />
            <div className="grow">{f.people.length ? `${f.people.length} ${f.people.length === 1 ? 'person' : 'people'}` : 'Choose people'}
              <div className="sub">Only they and exec will see it</div></div>
            <Icon name="right" className="chev" />
          </button>
        )}
      </div>

      <div className="list">
        <label className="row stack"><textarea value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Notes" maxLength={4000} /></label>
      </div>

      {err && <div className="err">{err}</div>}
      <p className="small muted center">{f.mandatory ? 'Mandatory events show as solid blocks.' : 'Optional events show as a light tint with a colored outline.'}</p>
      {picking && <PeoplePicker value={f.people} onClose={() => setPicking(false)} onDone={(people) => { set({ people }); setPicking(false); }} />}
      {scopeAsk && (
        <ActionSheet title="This is a repeating event." onClose={() => setScopeAsk(false)} options={[
          { label: 'Save for This Event Only', onClick: () => save('one') },
          { label: 'Save for All Future Events', onClick: () => save('future') },
        ]} />
      )}
    </Sheet>
  );
}

// Pick the brothers a people-only event is for: whole committees (from Resources) or single names.
// Picked names stay at the top.
function PeoplePicker({ value, onClose, onDone }) {
  const { me } = useApp();
  const { data: users } = useLoad(() => api('/api/users'), []);
  const { data: committees } = useLoad(() => loadCommittees().catch(() => []), []);
  const [sel, setSel] = useState(() => new Set(value));
  const [q, setQ] = useState('');
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const text = q.trim().toLowerCase();
  const match = (u) => !text || u.name.toLowerCase().includes(text) || u.roles.some((r) => r.toLowerCase().includes(text));
  const all = users || [];
  const picked = all.filter((u) => sel.has(u.id));
  const rest = all.filter((u) => !sel.has(u.id) && match(u));
  const active = new Set(all.map((u) => u.id));
  const comms = (committees || [])
    .map((c) => ({ ...c, ids: c.members.map((m) => m.user_id).filter((id) => active.has(id)), mine: c.members.some((m) => m.user_id === me.user.id) }))
    .filter((c) => c.ids.length && (!text || c.title.toLowerCase().includes(text)))
    .sort((a, b) => b.mine - a.mine);
  const toggleCommittee = (c) => {
    haptic();
    const on = c.ids.every((id) => sel.has(id));
    setSel((s) => { const n = new Set(s); for (const id of c.ids) { if (on) n.delete(id); else n.add(id); } return n; });
  };
  const row = (u) => (
    <label className="row check-row" key={u.id}>
      <Avatar user={u} size={30} />
      <div className="grow">{u.name}{u.roles.length > 0 && <div className="sub">{u.roles.join(', ')}</div>}</div>
      <input type="checkbox" checked={sel.has(u.id)} onChange={() => toggle(u.id)} />
    </label>
  );
  return (
    <Sheet full title="Who It's For" onClose={onClose} right="Done" onRight={() => onDone(all.filter((u) => sel.has(u.id)).map((u) => u.id))} rightDisabled={!sel.size}>
      {!users ? <Spinner /> : (
        <>
          <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names or positions" autoComplete="off" autoCorrect="off" />
          {comms.length > 0 && (
            <>
              <div className="list-title">Committees</div>
              <div className="list">
                {comms.map((c) => (
                  <label className="row check-row" key={`c${c.id}`}>
                    <Icon name="users" className="ico" />
                    <div className="grow">{c.title}{c.mine && <span className="role-badge" style={{ marginLeft: 6 }}>Yours</span>}
                      <div className="sub">{c.ids.length} {c.ids.length === 1 ? 'member' : 'members'}</div></div>
                    <input type="checkbox" checked={c.ids.every((id) => sel.has(id))} onChange={() => toggleCommittee(c)} />
                  </label>
                ))}
              </div>
            </>
          )}
          {picked.length > 0 && <><div className="list-title">Picked ({picked.length})</div><div className="list">{picked.map(row)}</div></>}
          {rest.length > 0 && <><div className="list-title">{text ? 'Matches' : 'Everyone'}</div><div className="list">{rest.map(row)}</div></>}
          {!rest.length && text && !picked.some(match) && <div className="empty">No one matches.</div>}
          <p className="small muted center">Exec can always see every event. Committee members are kept in the Resources app.</p>
        </>
      )}
    </Sheet>
  );
}

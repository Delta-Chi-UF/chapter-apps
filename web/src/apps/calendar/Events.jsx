import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, catStyle, cls, fmtStamp, ago, loadCommittees, haptic } from '../../lib.js';
import { Icon, Sheet, Page, ActionSheet, Toggle, Segmented, Spinner, Avatar, useLoad } from '../../ui.jsx';
import { UndoSheet } from '../../Admin.jsx';
import { dateKey, timeOf, addDays, fmtDate, fmtTime } from '../../../../shared/time.js';
import { Rsvp, Sober, Checklist, Photos, AddToCalendar, mapsUrl, REMINDER_OPTS, isSoberCat } from './Extras.jsx';
import { Attendance } from './Attendance.jsx';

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

export function EventDetail({ id, onClose, onEdit, onDuplicate, onChanged, back = 'Calendar' }) {
  const { cats, me, toast } = useApp();
  const { data: ev, error, reload } = useLoad(() => api(`/api/events/${id}`), [id]);
  const [action, setAction] = useState(null);
  const [hist, setHist] = useState(false);
  const [photos, setPhotos] = useState(false);
  const [addCal, setAddCal] = useState(false);
  const changed = () => { reload(); onChanged(); };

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
    <Page title="Event" back={back} onBack={onClose} right={ev && ev.can_edit ? <button className="nav-btn" onClick={() => onEdit(ev)}>Edit</button> : null}>
      {error ? <div className="empty">{error.status === 404 ? 'This event no longer exists.' : error.message}</div> : !ev ? <Spinner /> : (
        <>
          <div className="detail-head" style={catStyle(ev.category_id)} data-cat={ev.category_id}>
            <button className="photo-count" onClick={() => setPhotos(true)} aria-label={`${ev.photo_count} photos`}><Icon name="camera" />{ev.photo_count || ''}</button>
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
              {ev.sober_me && <span className="tag solid"><Icon name="shield" />Sober monitor</span>}
              {ev.reminder_min && <span className="tag"><Icon name="bell" />{REMINDER_OPTS.find((o) => o[0] === ev.reminder_min)?.[1] || 'Reminder'}</span>}
            </div>
          </div>
          {(ev.checkin || ev.mandatory) && <Attendance ev={ev} />}
          {ev.rsvp && <Rsvp ev={ev} onChanged={changed} />}
          {ev.people_list && (
            <div className="list">
              <div className="row"><Icon name="users" className="ico" /><div className="grow">
                <div className="sub">Only for</div>{ev.people_list.map((u) => u.name).join(', ')}
              </div></div>
            </div>
          )}
          {(ev.location || ev.description) && (
            <div className="list">
              {ev.location && <a className="row" href={mapsUrl(ev.location)} target="_blank" rel="noopener noreferrer"><Icon name="pin" className="ico" /><div className="grow">{ev.location}<div className="sub">Open in Maps</div></div><Icon name="map" className="chev" /></a>}
              {ev.description && <div className="row"><Icon name="list" className="ico" /><div className="grow desc">{ev.description}</div></div>}
            </div>
          )}
          {(ev.sober || ev.can_sober) && (isSoberCat(cat && cat.name) || (ev.sober && ev.sober.length > 0)) && <Sober ev={ev} onChanged={changed} />}
          {ev.checklist && <Checklist ev={ev} onChanged={changed} />}
          <div className="list">
            <button className="row" onClick={() => setAddCal(true)}><Icon name="cal" className="ico" /><div className="grow">Add to my calendar</div></button>
            <button className="row" onClick={() => setPhotos(true)}><Icon name="camera" className="ico" /><div className="grow">Photos</div><span className="muted">{ev.photo_count || ''}</span><Icon name="right" className="chev" /></button>
            {ev.can_edit && onDuplicate && <button className="row" onClick={() => onDuplicate(ev)}><Icon name="plus" className="ico" /><div className="grow">Duplicate</div></button>}
          </div>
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
      {photos && ev && <Photos ev={ev} onClose={() => setPhotos(false)} onChanged={changed} />}
      {addCal && ev && <AddToCalendar ev={ev} onClose={() => setAddCal(false)} />}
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
  const ev = initial.event || initial.duplicate;
  if (ev) {
    return {
      title: ev.title, category_id: ev.category_id, all_day: ev.all_day, is_deadline: ev.is_deadline,
      start_date: dateKey(ev.start_at), start_time: timeOf(ev.start_at),
      end_date: ev.all_day ? lastDay(ev) : dateKey(ev.end_at), end_time: ev.all_day ? '20:00' : timeOf(ev.end_at),
      location: ev.location || '', description: ev.description || '', mandatory: ev.mandatory,
      fine_amount: ev.fine_amount == null ? '' : String(ev.fine_amount), visibility: ev.people ? 'people' : ev.visibility,
      people: ev.people || [], rule: '', until: initial.duplicate ? addDays(dateKey(ev.start_at), 56) : '',
      reminder_min: ev.reminder_min || '', banner: !!ev.banner_at, banner_at: ev.banner_at || '12:00', rsvp: !!ev.rsvp,
      sober_needed: ev.sober_needed == null ? '' : String(ev.sober_needed), type_id: ev.type_id || null, checklist: [], checkin: !!ev.checkin,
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
    reminder_min: '', banner: false, banner_at: '12:00', rsvp: false, sober_needed: '', type_id: null, checklist: [], checkin: false,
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
  const [typeSheet, setTypeSheet] = useState(false);
  const [useMaster, setUseMaster] = useState(false);
  const { data: types, reload: reloadTypes } = useLoad(() => api('/api/event-types').catch(() => []), []);
  const { data: master } = useLoad(() => (editing ? Promise.resolve(null) : api('/api/events/checklist-master').catch(() => null)), []);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const catTypes = (types || []).filter((t) => t.category_id === f.category_id);
  const soberCat = isSoberCat((cats.get(f.category_id) || {}).name);

  // Picking a type fills in the form; everything stays editable.
  const applyType = (t) => {
    if (!t) return set({ type_id: null });
    const x = t.fields;
    const patch = {
      type_id: t.id, title: x.title || f.title, location: x.location || '', description: x.description || '', mandatory: x.mandatory,
      fine_amount: x.fine_amount == null ? '' : String(x.fine_amount), all_day: x.all_day, reminder_min: x.reminder_min || '',
      banner: !!x.banner_at, banner_at: x.banner_at || '12:00', rsvp: x.rsvp, sober_needed: x.sober_needed == null ? '' : String(x.sober_needed),
      checklist: x.checklist || [], checkin: !!x.checkin,
      ...(x.visibility && !visTouched ? { visibility: x.visibility } : {}),
    };
    if (x.start_time && !x.all_day) {
      const s = new Date(`${f.start_date}T${x.start_time}`);
      const e = new Date(s.getTime() + (x.duration_min || 60) * 60000);
      Object.assign(patch, { start_time: x.start_time, end_date: `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`, end_time: fromMin(e.getHours() * 60 + e.getMinutes()) });
    }
    set(patch);
  };
  const typeFields = () => ({
    title: f.title, location: f.location, description: f.description, mandatory: f.mandatory, fine_amount: f.mandatory && f.fine_amount !== '' ? Number(f.fine_amount) : null,
    all_day: f.all_day, start_time: f.all_day ? null : f.start_time,
    duration_min: f.all_day ? null : Math.max(0, Math.round((new Date(`${f.end_date}T${f.end_time}`) - new Date(`${f.start_date}T${f.start_time}`)) / 60000)),
    visibility: f.visibility === 'people' ? null : f.visibility, reminder_min: f.reminder_min || null, banner_at: f.banner ? f.banner_at : null,
    rsvp: f.rsvp, sober_needed: f.sober_needed === '' ? null : Number(f.sober_needed), checklist: f.checklist, checkin: f.checkin,
  });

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
      reminder_min: f.reminder_min || null, banner_at: f.banner ? f.banner_at : null, rsvp: f.rsvp, checkin: f.checkin,
      sober_needed: soberCat && f.sober_needed !== '' ? Number(f.sober_needed) : null, type_id: f.type_id,
      ...(allDay ? { start_date: f.start_date, end_date: f.is_deadline ? f.start_date : f.end_date }
        : { start: `${f.start_date}T${f.start_time}`, end: `${f.end_date}T${f.end_time}` }),
    };
    if (!editing && f.rule) body.repeat = { rule: f.rule, until: f.until };
    if (!editing) body.checklist = [...f.checklist, ...(useMaster && master ? master.items.filter((m) => !f.checklist.some((c) => c.text === m.text)) : [])];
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
    <Sheet full title={editing ? 'Edit Event' : initial.duplicate ? 'Duplicate Event' : 'New Event'} onClose={onClose} right={busy ? 'Saving' : editing ? 'Done' : 'Add'} onRight={onDone} rightDisabled={busy || !f.title.trim()}>
      <div className="list">
        <label className="row title-input"><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" maxLength={120} autoFocus={!editing && !initial.duplicate} /></label>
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
      {(catTypes.length > 0 || !editing) && (
        <div className="list">
          <div className="row">
            <div className="grow">Event type</div>
            <select value={f.type_id || ''} onChange={(e) => applyType(catTypes.find((t) => t.id === Number(e.target.value)))} style={{ flex: 'none', maxWidth: 190 }}>
              <option value="">Custom</option>
              {catTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </div>
      )}

      <div className="list">
        <div className="row"><div className="grow">Deadline</div><Toggle checked={f.is_deadline} onChange={(v) => set({ is_deadline: v, ...(v ? { all_day: true } : {}) })} label="Deadline" /></div>
        {!f.is_deadline && <div className="row"><div className="grow">All-day</div><Toggle checked={f.all_day} onChange={(v) => set({ all_day: v })} label="All-day" /></div>}
        <div className="row">
          <div className="grow">{f.is_deadline ? 'Due' : 'Starts'}</div>
          <input type="date" value={f.start_date} onChange={(e) => e.target.value && setStart({ start_date: e.target.value })} style={{ flex: 'none' }} autoFocus={!!initial.duplicate} />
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
        <div className="row"><Icon name="bell" className="ico" /><div className="grow">Reminder</div>
          <select value={f.reminder_min} onChange={(e) => set({ reminder_min: e.target.value === '' ? '' : Number(e.target.value) })} style={{ flex: 'none' }}>
            {REMINDER_OPTS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="row"><Icon name="flag" className="ico" /><div className="grow">Banner on the day<div className="sub">At the top of the app until it starts</div></div><Toggle checked={f.banner} onChange={(v) => set({ banner: v })} label="Banner on the day" /></div>
        {f.banner && <div className="row"><div className="grow">Banner from</div><input type="time" step="900" value={f.banner_at} onChange={(e) => e.target.value && set({ banner_at: e.target.value })} style={{ flex: 'none', width: 112 }} /></div>}
        <div className="row"><Icon name="check" className="ico" /><div className="grow">Ask "Can you make it?"</div><Toggle checked={f.rsvp} onChange={(v) => set({ rsvp: v })} label="Can you make it" /></div>
        <div className="row"><Icon name="qr" className="ico" /><div className="grow">Check-in<div className="sub">Brothers scan a code at the event</div></div><Toggle checked={f.checkin} onChange={(v) => set({ checkin: v })} label="Check-in" /></div>
        {soberCat && (
          <label className="row"><Icon name="shield" className="ico" /><div className="grow">Sober monitors needed</div>
            <input value={f.sober_needed} onChange={(e) => set({ sober_needed: e.target.value.replace(/\D/g, '').slice(0, 2) })} inputMode="numeric" placeholder="None" style={{ flex: 'none', width: 70 }} />
          </label>
        )}
      </div>
      {(f.reminder_min || f.banner) ? <p className="list-foot">Everyone the event is for gets {f.banner && f.reminder_min ? 'the reminder and a push when the banner starts' : f.banner ? 'a push when the banner starts' : 'the reminder as a push'}.</p> : null}

      {!editing && (
        <div className="list">
          {f.checklist.length > 0 && <div className="row"><Icon name="list" className="ico" /><div className="grow">Checklist from the type<div className="sub">{f.checklist.map((c) => c.text).join(', ')}</div></div><button className="icon-btn" aria-label="Remove" onClick={() => set({ checklist: [] })}><Icon name="x" /></button></div>}
          {master && master.items.length > 0 && <div className="row"><Icon name="list" className="ico" /><div className="grow">Start from the master checklist<div className="sub">{master.items.length} items, due before the event</div></div><Toggle checked={useMaster} onChange={setUseMaster} label="Master checklist" /></div>}
        </div>
      )}

      <div className="list">
        <label className="row stack"><textarea value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Notes" maxLength={4000} /></label>
      </div>

      {err && <div className="err">{err}</div>}
      <div className="list"><button type="button" className="row" onClick={() => setTypeSheet(true)}><div className="grow" style={{ color: 'var(--accent)' }}>Save as an event type</div></button></div>
      <p className="small muted center">{f.mandatory ? 'Mandatory events show as solid blocks.' : 'Optional events show as a light tint with a colored outline.'}</p>
      {typeSheet && <SaveType category={cats.get(f.category_id)} types={catTypes} fields={typeFields()} current={catTypes.find((t) => t.id === f.type_id)}
        onClose={() => setTypeSheet(false)} onSaved={(t) => { setTypeSheet(false); reloadTypes(); if (t) set({ type_id: t.id }); }} />}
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
export function PeoplePicker({ value, onClose, onDone, title = "Who It's For", allowEmpty }) {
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
    <Sheet full title={title} onClose={onClose} right="Done" onRight={() => onDone(all.filter((u) => sel.has(u.id)).map((u) => u.id))} rightDisabled={!allowEmpty && !sel.size}>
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

// Save the form as a type for its category (same name = update it). Category owners, A and B manage types.
function SaveType({ category, types, fields, current, onClose, onSaved }) {
  const { toast } = useApp();
  const [name, setName] = useState(current ? current.name : fields.title || '');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const same = types.find((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase());
  const save = async () => {
    setBusy(true);
    try {
      const body = { category_id: category.id, name: name.trim(), fields };
      const t = await api(same ? `/api/event-types/${same.id}` : '/api/event-types', { method: same ? 'PUT' : 'POST', body });
      toast(same ? 'Type updated' : 'Type saved');
      onSaved(t);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (t) => {
    try { await api(`/api/event-types/${t.id}`, { method: 'DELETE' }); toast('Type deleted'); onSaved(null); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Sheet title="Event Type" onClose={onClose} right={busy ? 'Saving' : same ? 'Update' : 'Save'} onRight={save} rightDisabled={busy || !name.trim()}>
      <div className="list">
        <label className="row"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Type name, e.g. Chapter meeting" maxLength={60} style={{ textAlign: 'left' }} autoFocus /></label>
      </div>
      <p className="list-foot">
        Saves this form (title, time and length, place, mandatory and fine, reminder, banner, Can you make it, sober monitors, checklist) as a {category.name} type.
        {same ? ` It replaces "${same.name}".` : ''}
      </p>
      {types.length > 0 && (
        <>
          <div className="list-title">{category.name} types</div>
          <div className="list">
            {types.map((t) => (
              <div className="row" key={t.id}>
                <button className="grow" style={{ textAlign: 'left' }} onClick={() => setName(t.name)}>{t.name}</button>
                <button className="icon-btn" aria-label={`Delete ${t.name}`} onClick={() => setDel(t)}><Icon name="trash" /></button>
              </div>
            ))}
          </div>
        </>
      )}
      {del && <ActionSheet title={`Delete the type "${del.name}"? Events made from it stay as they are.`} onClose={() => setDel(null)}
        options={[{ label: 'Delete Type', destructive: true, onClick: () => remove(del) }]} />}
    </Sheet>
  );
}

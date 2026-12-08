import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, cls, store, haptic, resizePhoto, fmtStamp } from '../../lib.js';
import { Icon, Sheet, Page, ActionSheet, Spinner, Toggle, useLoad } from '../../ui.jsx';
import { PeoplePicker } from './Events.jsx';
import { dateKey, fmtDate, fmtTime, todayKey } from '../../../../shared/time.js';

// Spring update phase 4: the parts added to an event (Can you make it, sober monitors, Checklist & notes,
// photos, Maps, Add to my calendar) and the event-day banner.

const isApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent);
export const mapsUrl = (q) => (isApple()
  ? `https://maps.apple.com/?q=${encodeURIComponent(q)}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`);

export const REMINDER_OPTS = [['', 'None'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'],
  [180, '3 hours before'], [360, '6 hours before'], [1440, '1 day before'], [2880, '2 days before']];
export const isSoberCat = (name) => /brotherhood|social|recruit|rush/i.test(name || '');

// ---------- Can you make it? ----------

export function Rsvp({ ev, onChanged }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState(false);
  const answer = async (a) => {
    haptic();
    setBusy(true);
    try { await api(`/api/events/${ev.id}/rsvp`, { method: 'POST', body: { answer: a } }); onChanged(); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const s = ev.rsvp_stats;
  return (
    <>
      <div className="list-title">Can you make it?</div>
      <div className="list">
        <div className="row rsvp-row">
          <button className={cls('btn sm', ev.my_rsvp === 'yes' ? '' : 'secondary')} disabled={busy} onClick={() => answer('yes')}>{ev.my_rsvp === 'yes' && <Icon name="check" />}Yes</button>
          <button className={cls('btn sm', ev.my_rsvp === 'no' ? '' : 'secondary')} disabled={busy} onClick={() => answer('no')}>{ev.my_rsvp === 'no' && <Icon name="check" />}No</button>
        </div>
        {s && (
          <button className="row" onClick={() => setWho(true)}>
            <div className="grow">{s.yes.length} yes · {s.no.length} no<div className="sub">{s.waiting.length} haven't answered</div></div>
            <Icon name="right" className="chev" />
          </button>
        )}
      </div>
      {who && s && (
        <Sheet title="Answers" left="Done" onClose={() => setWho(false)}>
          {[['Yes', s.yes], ['No', s.no], ["Haven't answered", s.waiting]].map(([t, names]) => (
            <React.Fragment key={t}>
              <div className="list-title">{t} ({names.length})</div>
              <div className="list"><div className="row"><div className="grow">{names.length ? names.join(', ') : 'No one'}</div></div></div>
            </React.Fragment>
          ))}
        </Sheet>
      )}
    </>
  );
}

// ---------- sober monitors ----------

export function Sober({ ev, onChanged }) {
  const { toast } = useApp();
  const [picking, setPicking] = useState(false);
  const list = ev.sober || [];
  const save = async (ids) => {
    setPicking(false);
    try { await api(`/api/events/${ev.id}/sober`, { method: 'PUT', body: { user_ids: ids } }); toast('Sober monitors saved'); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const need = ev.sober_needed || 0;
  return (
    <>
      <div className="list-title">Sober monitors{need ? ` · ${list.length} of ${need}` : ''}</div>
      <div className="list">
        {ev.sober_me && <div className="row"><Icon name="shield" className="ico" /><div className="grow"><b>You're a sober monitor</b><div className="sub">You'll get a reminder 2 hours before.</div></div></div>}
        <div className="row"><Icon name="users" className="ico" /><div className="grow">{list.length ? list.map((u) => u.name).join(', ') : 'No one yet'}</div></div>
        {ev.can_sober && (
          <button className="row" onClick={() => setPicking(true)}><div className="grow" style={{ color: 'var(--accent)' }}>{list.length ? 'Change sober monitors' : 'Pick sober monitors'}</div></button>
        )}
      </div>
      {picking && <PeoplePicker title="Sober Monitors" allowEmpty value={list.map((u) => u.id)} onClose={() => setPicking(false)} onDone={save} />}
    </>
  );
}

// ---------- Checklist & notes ----------

export function Checklist({ ev, onChanged }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState(ev.notes || '');
  const [master, setMaster] = useState(false);
  const can = ev.can_extras;
  useEffect(() => setNotes(ev.notes || ''), [ev.notes]);
  const call = async (url, method, body, msg) => {
    try { await api(url, { method, body }); if (msg) toast(msg); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await call(`/api/events/${ev.id}/checklist`, 'POST', { text: text.trim(), due_date: due || null });
    setText(''); setDue('');
  };
  const addMaster = async () => {
    try {
      const m = await api('/api/events/checklist-master');
      await call(`/api/events/${ev.id}/checklist`, 'POST', { items: m.items }, 'Master checklist added');
    } catch (e) { toast(e.message, 'error'); }
  };
  const today = todayKey();
  return (
    <>
      <div className="list-title">Checklist &amp; notes <span className="muted">· exec only</span></div>
      <div className="list">
        {ev.checklist.map((c) => (
          <div className="row check-item" key={c.id}>
            <input type="checkbox" checked={c.done} disabled={!can} aria-label={c.text}
              onChange={() => { haptic(); call(`/api/events/${ev.id}/checklist/${c.id}`, 'PUT', { done: !c.done }); }} />
            <div className={cls('grow', c.done && 'done')}>
              {c.text}
              {(c.due_date || c.done) && (
                <div className={cls('sub', !c.done && c.due_date && c.due_date <= today && 'late')}>
                  {c.done ? `Done${c.done_by ? ` by ${c.done_by}` : ''}` : `Due ${fmtDate(c.due_date)}`}
                </div>
              )}
            </div>
            {can && <button className="icon-btn" aria-label="Remove" onClick={() => call(`/api/events/${ev.id}/checklist/${c.id}`, 'DELETE')}><Icon name="x" /></button>}
          </div>
        ))}
        {!ev.checklist.length && <div className="row"><div className="grow muted">No checklist yet</div></div>}
        {can && (
          <form className="row" onSubmit={add}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item" maxLength={140} style={{ textAlign: 'left' }} />
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" style={{ flex: 'none', width: 140 }} />
            <button className="btn sm" disabled={!text.trim()}>Add</button>
          </form>
        )}
        {can && !ev.checklist.length && <button className="row" onClick={addMaster}><div className="grow" style={{ color: 'var(--accent)' }}>Add the master checklist</div></button>}
        <button className="row" onClick={() => setMaster(true)}><div className="grow">Master checklist</div><Icon name="right" className="chev" /></button>
      </div>
      <p className="list-foot">The owner gets a push the morning an item is due.</p>
      <div className="list">
        <label className="row stack">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={can ? 'Notes for exec' : 'No notes'} maxLength={4000} readOnly={!can}
            onBlur={() => can && notes !== (ev.notes || '') && call(`/api/events/${ev.id}/notes`, 'PUT', { notes }, 'Notes saved')} />
        </label>
      </div>
      {master && <MasterChecklist onClose={() => setMaster(false)} />}
    </>
  );
}

// The list big events start from. A, B and F edit it.
export function MasterChecklist({ onClose }) {
  const { toast } = useApp();
  const { data, error } = useLoad(() => api('/api/events/checklist-master'), []);
  const [items, setItems] = useState(null);
  useEffect(() => { if (data) setItems(data.items); }, [data]);
  const set = (i, patch) => setItems((l) => l.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  const save = async () => {
    try {
      await api('/api/events/checklist-master', { method: 'PUT', body: { items: items.filter((i) => i.text.trim()) } });
      toast('Master checklist saved');
      onClose();
    } catch (e) { toast(e.message, 'error'); }
  };
  const can = data && data.can_edit;
  return (
    <Page title="Master checklist" back="Event" onBack={onClose} right={can ? <button className="nav-btn" onClick={save}>Save</button> : null}>
      {error ? <div className="empty">{error.message}</div> : !items ? <Spinner /> : (
        <>
          <div className="list">
            {items.map((i, n) => (
              <div className="row stack" key={n}>
                <input value={i.text} onChange={(e) => set(n, { text: e.target.value })} readOnly={!can} maxLength={140} placeholder="Item" style={{ textAlign: 'left' }} />
                <div className="master-due">
                  <input value={i.days == null ? '' : i.days} readOnly={!can} inputMode="numeric" placeholder="–" aria-label="Days before"
                    onChange={(e) => set(n, { days: e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) })} />
                  <span>{i.business ? 'business days' : 'days'} before</span>
                  {can && <Toggle checked={!!i.business} label="Business days" onChange={(v) => set(n, { business: v })} />}
                  {can && <button className="icon-btn" aria-label="Remove" onClick={() => setItems((l) => l.filter((_, x) => x !== n))}><Icon name="trash" /></button>}
                </div>
              </div>
            ))}
            {can && <button className="row" onClick={() => setItems((l) => [...l, { text: '', days: 7, business: false }])}><div className="grow" style={{ color: 'var(--accent)' }}>Add an item</div></button>}
          </div>
          <p className="list-foot">Owners add this to an event from its Checklist &amp; notes. Business days skip weekends.{can ? '' : ' A, B and F edit it.'}</p>
        </>
      )}
    </Page>
  );
}

// ---------- photos ----------

export function Photos({ ev, onClose, onChanged }) {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api(`/api/events/${ev.id}/photos`), [ev.id]);
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(0);
  const file = useRef();
  const upload = async (files) => {
    const list = [...files].slice(0, 20);
    setBusy(list.length);
    for (const f of list) {
      try {
        const [d, thumb] = await Promise.all([resizePhoto(f, 1600), resizePhoto(f, 360)]);
        await api(`/api/events/${ev.id}/photos`, { method: 'POST', body: { data: d, thumb } });
      } catch (e) { toast(e.message, 'error'); break; }
      setBusy((n) => n - 1);
    }
    setBusy(0);
    reload();
    onChanged();
  };
  const del = async (p) => {
    try { await api(`/api/events/${ev.id}/photos/${p.id}`, { method: 'DELETE' }); setView(null); toast('Photo deleted'); reload(); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title="Photos" back="Event" onBack={onClose}
      right={<button className="nav-btn" onClick={() => file.current.click()} disabled={busy > 0}>{busy ? `Adding ${busy}` : 'Add'}</button>}>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files.length) upload(e.target.files); e.target.value = ''; }} />
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : !data.length ? (
        <div className="empty">No photos yet.<br /><button className="btn sm" style={{ marginTop: 12 }} onClick={() => file.current.click()}>Add photos</button></div>
      ) : (
        <div className="photo-grid">
          {data.map((p) => <button key={p.id} onClick={() => setView(p)}><img src={p.thumb} alt="" /></button>)}
        </div>
      )}
      {view && (
        <Sheet full title={view.by ? `From ${view.by}` : 'Photo'} left="Done" onClose={() => setView(null)}>
          <img className="photo-full" src={view.url} alt="" />
          <p className="small muted center">{fmtStamp(view.created_at)} · Press and hold the photo to save it.</p>
          {view.can_delete && <div className="list"><button className="row" onClick={() => del(view)}><div className="grow" style={{ color: '#ff3b30' }}>Delete photo</div></button></div>}
        </Sheet>
      )}
    </Page>
  );
}

// ---------- Add to my calendar ----------

const gcal = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
export function googleLink(ev) {
  const dates = ev.all_day
    ? `${dateKey(ev.start_at).replace(/-/g, '')}/${dateKey(ev.end_at).replace(/-/g, '')}`
    : `${gcal(ev.start_at)}/${gcal(ev.end_at)}`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates, details: `${location.origin}/calendar?event=${ev.id}`, ...(ev.location ? { location: ev.location } : {}) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function AddToCalendar({ ev, onClose }) {
  const { toast } = useApp();
  const [link, setLink] = useState(null);
  useEffect(() => { api('/api/me/calendar-link').then(setLink).catch((e) => { toast(e.message, 'error'); onClose(); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!link) return null;
  const ics = link.url.replace(/\.ics$/, `/event/${ev.id}`);
  return (
    <ActionSheet title="Add this event to your calendar" onClose={onClose} options={[
      { label: isApple() ? 'iPhone Calendar' : 'Calendar app (.ics)', onClick: () => window.open(ics, '_blank') },
      { label: 'Google Calendar', onClick: () => window.open(googleLink(ev), '_blank', 'noopener') },
    ]} />
  );
}

// ---------- event-day banner ----------

const OFF_KEY = 'dc-banner-off';
// Today's banners that are showing right now (from the banner time until the event starts), minus dismissed ones.
export function useBanners(me) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  const off = store(OFF_KEY) || [];
  const t = Date.now();
  const list = ((me && me.banners) || []).filter((b) => Date.parse(b.from) <= t && t < Date.parse(b.until) && !off.includes(b.id));
  const dismiss = (id) => { store(OFF_KEY, [...off.slice(-40), id]); tick((x) => x + 1); };
  return [list, dismiss];
}

const bannerWhen = (b) => [b.all_day ? 'Today' : `Today ${fmtTime(b.start_at)}`, b.location].filter(Boolean).join(' · ');

export function EventBar({ banner, onOpen, onDismiss }) {
  return (
    <div className="event-bar" role="status">
      <button className="event-bar-main" onClick={() => onOpen(banner.id)}>
        <Icon name="cal" size={22} />
        <span className="alarm-text"><b>{banner.title}</b>{bannerWhen(banner)}</span>
      </button>
      <button className="icon-btn" aria-label="Dismiss" onClick={() => onDismiss(banner.id)}><Icon name="x" size={22} /></button>
    </div>
  );
}

export function BannerCard({ banner, onOpen, onDismiss }) {
  return (
    <div className="hm-banner">
      <button className="grow" onClick={() => onOpen(banner.id)}>
        <div className="hm-banner-title">{banner.title}</div>
        <div>{bannerWhen(banner)}</div>
      </button>
      <button className="icon-btn" aria-label="Dismiss" onClick={() => onDismiss(banner.id)}><Icon name="x" size={22} /></button>
    </div>
  );
}

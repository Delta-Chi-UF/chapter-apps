import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, ago } from '../../lib.js';
import { ActionSheet, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { RxHead } from './parts.jsx';

// Rush outreach (spring update phase 12; worker/apps/rush/outreach.js). Summer and fall: each committee member
// opens to his own list and can look at everyone's. Top admins hand out PNMs from the pool, star, import, and pick the committee.

const LEAD_TONE = { hot: '#fb7185', warm: '#fbbf24', cold: '#60a5fa' };
const CHECKS = [['followed', 'Followed'], ['contacted', 'Contacted'], ['groupme', 'GroupMe']];
const fmtPhone = (p) => (p && p.length === 10 ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : p || '');

export default function Outreach({ active, onPnms }) {
  const { goHome, toast } = useApp();
  const [which, setWhich] = useState('me');
  const { data: d, error, reload } = useLoad(() => api(`/api/rush/outreach?list=${which}`), [which, active]);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(null);
  const [team, setTeam] = useState(false);
  const [importing, setImporting] = useState(false);
  const [picked, setPicked] = useState([]);
  const [giveTo, setGiveTo] = useState('');
  useEffect(() => setPicked([]), [which]);
  const text = q.trim().toLowerCase().replace(/^@/, '');
  const leads = useMemo(() => (d ? d.leads.filter((l) => !text || `${l.name} ${l.instagram || ''} ${l.hometown || ''} ${l.high_school || ''} ${l.phone || ''}`.toLowerCase().includes(text)) : []), [d, text]);

  if (!d) return <div className="rxpage">{error ? <div className="rxempty">{error.message}</div> : <Spinner />}</div>;
  const top = d.me.top;
  const mineList = which === 'me';
  const done = d.leads.filter((l) => l.contacted).length;
  const listName = which === 'me' ? 'Your list' : which === 'all' ? 'Everyone' : which === 'pool' ? 'Pool (not given out)' : `${(d.team.find((t) => String(t.id) === which) || {}).name || 'A brother'}'s list`;

  const toggle = (l, k) => api(`/api/rush/outreach/${l.id}`, { method: 'PUT', body: { [k]: !l[k] } }).then(reload).catch((e) => toast(e.message, 'error'));
  const give = () => api('/api/rush/outreach/assign', { method: 'POST', body: { ids: picked, owner_id: giveTo === 'pool' ? null : Number(giveTo) } })
    .then((r) => { toast(`Moved ${r.moved}`); setPicked([]); reload(); }).catch((e) => toast(e.message, 'error'));
  const canEdit = (l) => top || l.owner_id === d.me.id;

  return (
    <div className="rxpage">
      <RxHead title="Outreach" sub={`${listName} · ${d.leads.length} PNM${d.leads.length === 1 ? '' : 's'} · ${done} contacted`} onBack={goHome}
        right={onPnms && <button type="button" className="rxbtn sm ghost" onClick={onPnms}>PNMs</button>} />

      <div className="ro-lists">
        <button type="button" className={which === 'me' ? 'on' : ''} onClick={() => setWhich('me')}>Mine</button>
        <button type="button" className={which === 'all' ? 'on' : ''} onClick={() => setWhich('all')}>Everyone</button>
        {top && <button type="button" className={which === 'pool' ? 'on' : ''} onClick={() => setWhich('pool')}>Pool {d.pool}</button>}
        {d.team.filter((t) => t.id !== d.me.id).map((t) => (
          <button key={t.id} type="button" className={which === String(t.id) ? 'on' : ''} onClick={() => setWhich(String(t.id))}>{t.name.split(' ')[0]} <span>{t.done}/{t.n}</span></button>
        ))}
      </div>

      <div className="ro-tools">
        <div className="rxsearch grow"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, @instagram, town" /></div>
        <button type="button" className="rxbtn white" onClick={() => setAdding(true)}>+ Add</button>
      </div>
      {top && (
        <div className="ro-tools">
          <button type="button" className="rxbtn sm ghost" onClick={() => setTeam(true)}>Committee</button>
          <button type="button" className="rxbtn sm ghost" onClick={() => setImporting(true)}>Import a list</button>
        </div>
      )}

      {!leads.length && <div className="rxempty">{d.leads.length ? 'Nobody matches.' : mineList ? 'Nobody on your list yet. Tap + Add, or a top admin will give you PNMs.' : 'Nobody here yet.'}</div>}
      <div className="ro-list">
        {leads.map((l) => (
          <div key={l.id} className={`ro-lead${picked.includes(l.id) ? ' picked' : ''}`}>
            {top && which !== 'me' && (
              <input type="checkbox" className="ro-pick" checked={picked.includes(l.id)} aria-label={`Pick ${l.name}`}
                onChange={(e) => setPicked(e.target.checked ? [...picked, l.id] : picked.filter((x) => x !== l.id))} />
            )}
            <button type="button" className="ro-main" onClick={() => setOpen(l)}>
              <div className="ro-name">{l.starred && <span className="ro-star">★</span>}{l.name}
                {l.lead && <span className="rxpill" style={{ '--tone': LEAD_TONE[l.lead] }}>{l.lead.toUpperCase()}</span>}
                {l.pnm_id && <span className="rxpill" style={{ '--tone': '#6ee7b7' }}>SIGNED IN</span>}
              </div>
              <div className="rxsub">{[l.instagram && `@${l.instagram}`, l.hometown, l.high_school].filter(Boolean).join(' · ') || 'No details yet'}</div>
              {!mineList && <div className="rxsub">{l.owner_name ? `${l.owner_name}'s list` : 'Pool'}</div>}
            </button>
            <div className="ro-checks">
              {CHECKS.map(([k, label]) => (
                <button key={k} type="button" className={`ro-check${l[k] ? ' on' : ''}`} disabled={!canEdit(l)} onClick={() => toggle(l, k)}>{l[k] ? '✓ ' : ''}{label}</button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {picked.length > 0 && (
        <div className="ro-give">
          <span>{picked.length} picked</span>
          <select value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
            <option value="">Give to…</option>
            {d.team.filter((t) => t.member).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="pool">Back to the pool</option>
          </select>
          <button type="button" className="rxbtn sm white" disabled={!giveTo} onClick={give}>Move</button>
        </div>
      )}

      {adding && <LeadSheet d={d} which={which} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
      {open && <LeadSheet d={d} lead={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />}
      {team && <TeamSheet onClose={() => { setTeam(false); reload(); }} />}
      {importing && <ImportSheet onClose={() => setImporting(false)} onDone={() => { setImporting(false); setWhich('pool'); reload(); }} />}
    </div>
  );
}

// Add a PNM, or change one. Duplicates show while typing.
function LeadSheet({ d, lead, which, onClose, onSaved }) {
  const { toast } = useApp();
  const top = d.me.top;
  const edit = !!lead;
  const mine = !edit || top || lead.owner_id === d.me.id;
  const [f, setF] = useState(() => ({
    name: lead ? lead.name : '', instagram: lead && lead.instagram ? `@${lead.instagram}` : '', phone: lead ? fmtPhone(lead.phone) : '',
    hometown: lead ? lead.hometown || '' : '', high_school: lead ? lead.high_school || '' : '', comments: lead ? lead.comments || '' : '',
    lead: lead ? lead.lead : '', followed: lead ? lead.followed : false, contacted: lead ? lead.contacted : false, groupme: lead ? lead.groupme : false,
  }));
  const [owner, setOwner] = useState(() => (lead ? (lead.owner_id == null ? 'pool' : String(lead.owner_id)) : which === 'pool' ? 'pool' : ''));
  const [dupes, setDupes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  useEffect(() => {
    const id = setTimeout(() => {
      if (f.name.trim().length < 3 && !f.instagram.trim() && f.phone.replace(/\D/g, '').length < 10) { setDupes([]); return; }
      const qs = new URLSearchParams({ name: f.name, ig: f.instagram, phone: f.phone, except: lead ? lead.id : 0 });
      api(`/api/rush/outreach/check?${qs}`).then((r) => setDupes(r.matches)).catch(() => {});
    }, 300);
    return () => clearTimeout(id);
  }, [f.name, f.instagram, f.phone]); // eslint-disable-line react-hooks/exhaustive-deps
  const hard = dupes.find((m) => m.hard);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f };
      if (edit) {
        if (mine) await api(`/api/rush/outreach/${lead.id}`, { method: 'PUT', body });
        const now = lead.owner_id == null ? 'pool' : String(lead.owner_id);
        if (top && owner && owner !== now) await api('/api/rush/outreach/assign', { method: 'POST', body: { ids: [lead.id], owner_id: owner === 'pool' ? null : Number(owner) } });
      } else {
        if (top && owner) body.owner_id = owner === 'pool' ? null : Number(owner);
        await api('/api/rush/outreach', { method: 'POST', body });
      }
      toast(edit ? 'Saved' : `${f.name.trim()} added`);
      onSaved();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const star = () => api(`/api/rush/outreach/${lead.id}/star`, { method: 'POST', body: { on: !lead.starred } }).then(onSaved).catch((e) => toast(e.message, 'error'));
  const remove = () => api(`/api/rush/outreach/${lead.id}`, { method: 'DELETE' }).then(() => { toast('Removed'); onSaved(); }).catch((e) => toast(e.message, 'error'));
  const field = (k, label, props = {}) => (
    <label className="row stack"><span className="sub">{label}</span><input value={f[k]} onChange={(e) => set({ [k]: e.target.value })} disabled={!mine} {...props} /></label>
  );
  return (
    <Sheet title={edit ? lead.name : 'Add a PNM'} onClose={onClose} right={mine || top ? (busy ? 'Saving…' : 'Save') : null} onRight={save}
      rightDisabled={busy || f.name.trim().length < 2 || (!!hard && !edit)} full>
      {dupes.length > 0 && (
        <div className={`ro-dupe${hard ? ' hard' : ''}`}>
          {dupes.map((m) => <div key={m.id}>{m.hard ? 'Already added: ' : 'Same name: '}<b>{m.name}</b>{m.instagram ? ` (@${m.instagram})` : ''} on {m.owner_name ? `${m.owner_name}'s list` : 'the pool'}</div>)}
        </div>
      )}
      <div className="list">
        {field('name', 'Name', { maxLength: 60, autoCapitalize: 'words' })}
        {field('instagram', 'Instagram', { maxLength: 80, autoCapitalize: 'none', placeholder: '@' })}
        {field('phone', 'Phone', { maxLength: 20, inputMode: 'tel' })}
        {field('hometown', 'Hometown', { maxLength: 80 })}
        {field('high_school', 'High school', { maxLength: 80 })}
      </div>
      <div className="list">
        {CHECKS.map(([k, label]) => (
          <label key={k} className="row check-row"><div className="grow">{label}</div><input type="checkbox" checked={f[k]} disabled={!mine} onChange={(e) => set({ [k]: e.target.checked })} /></label>
        ))}
        <label className="row"><div className="grow">Lead quality</div>
          <select value={f.lead} disabled={!mine} onChange={(e) => set({ lead: e.target.value })}><option value="">Not set</option>{d.leads_options.map((o) => <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}</select>
        </label>
        <label className="row stack"><span className="sub">Comments</span><textarea rows={3} value={f.comments} disabled={!mine} onChange={(e) => set({ comments: e.target.value })} maxLength={1000} /></label>
      </div>
      {top && (
        <div className="list">
          <label className="row"><div className="grow">On whose list</div>
            <select value={owner} onChange={(e) => setOwner(e.target.value)}>
              {!edit && <option value="">Mine</option>}
              {d.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              <option value="pool">The pool</option>
            </select>
          </label>
        </div>
      )}
      {edit && (
        <>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>Added by {lead.added_name || 'someone'} {ago(lead.created_at)}.{lead.pnm_id ? ' He signed in at the house.' : ''}</p>
          {top && <button type="button" className={`rxtoggle${lead.starred ? ' on' : ''}`} style={{ width: '100%', marginBottom: 10 }} onClick={star}>{lead.starred ? '★ Starred' : '☆ Star him'}</button>}
          {(top || (lead.owner_id === d.me.id && lead.added_by === d.me.id)) && <button type="button" className="rxbtn rose" style={{ width: '100%' }} onClick={() => setAsk(true)}>Remove from outreach</button>}
        </>
      )}
      {ask && <ActionSheet title={`Remove ${lead.name} from outreach?`} onClose={() => setAsk(false)} options={[{ label: 'Remove', destructive: true, onClick: remove }]} />}
    </Sheet>
  );
}

function TeamSheet({ onClose }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/rush/outreach/team'), []);
  const [q, setQ] = useState('');
  const flip = (u) => api('/api/rush/outreach/team', { method: 'PUT', body: { user_id: u.id, on: !u.member } }).then(reload).catch((e) => toast(e.message, 'error'));
  const s = q.trim().toLowerCase();
  return (
    <Sheet title="Outreach committee" onClose={onClose} left="Done" full>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>Committee members open Rush to their own outreach list and can see everyone's. They get a notification when added.</p>
      <input className="search" placeholder="Find a brother" value={q} onChange={(e) => setQ(e.target.value)} />
      {!data ? <Spinner /> : (
        <div className="list">
          {data.filter((u) => !s || u.name.toLowerCase().includes(s)).map((u) => (
            <label key={u.id} className="row check-row"><div className="grow">{u.name}<div className="sub">{u.pledge_class || ''}</div></div>
              <input type="checkbox" checked={u.member} onChange={() => flip(u)} /></label>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// Paste a sheet (with a header row) to load a big list into the pool.
const HEAD = { name: /^(full )?name$/, instagram: /insta|^ig$/, phone: /phone|cell|number/, hometown: /home ?town|city/, high_school: /high ?school|^hs$|school/, lead: /lead|quality/, comments: /comment|note/ };
function parseSheet(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { rows: [], cols: [] };
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const split = (l) => (sep === '\t' ? l.split('\t') : l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).slice(0, -1).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
  const head = split(lines[0]).map((h) => h.trim().toLowerCase());
  const cols = head.map((h) => Object.keys(HEAD).find((k) => HEAD[k].test(h)) || null);
  const rows = lines.slice(1).map((l) => {
    const c = split(l), r = {};
    cols.forEach((k, i) => { if (k && c[i] != null && !r[k]) r[k] = c[i].trim(); });
    if (r.lead) r.lead = r.lead.toLowerCase();
    return r;
  }).filter((r) => r.name);
  return { rows, cols: cols.filter(Boolean) };
}

function ImportSheet({ onClose, onDone }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const p = useMemo(() => parseSheet(text), [text]);
  const go = async () => {
    setBusy(true);
    try { const r = await api('/api/rush/outreach/import', { method: 'POST', body: { rows: p.rows } }); setResult(r); toast(`Added ${r.added} to the pool`); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Import a list" onClose={result ? onDone : onClose} left={result ? 'Done' : 'Cancel'} right={result ? null : busy ? 'Adding…' : 'Import'} onRight={go} rightDisabled={busy || !p.rows.length} full>
      {result ? (
        <>
          <p style={{ margin: '0 4px 12px' }}>Added {result.added} PNMs to the pool. {result.skipped.length ? `Skipped ${result.skipped.length}:` : ''}</p>
          {result.skipped.length > 0 && <div className="list">{result.skipped.slice(0, 100).map((s, i) => <div key={i} className="row"><div className="grow small">{s}</div></div>)}</div>}
        </>
      ) : (
        <>
          <p className="muted small" style={{ margin: '0 4px 12px' }}>Copy the rows from the Google Sheet, header row included, and paste them here. Columns it reads: Name, Instagram, Phone, Hometown, High school, Lead quality, Comments. Anyone already on a list is skipped.</p>
          <div className="list"><label className="row stack"><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name\tInstagram\tPhone\tHometown\nJake Smith\t@jsmith\t3525551234\tTampa'} /></label></div>
          {text.trim() && <p className="small" style={{ margin: '0 4px' }}>{p.rows.length} PNMs found · columns: {p.cols.join(', ') || 'none recognized (needs a Name column)'}</p>}
        </>
      )}
    </Sheet>
  );
}

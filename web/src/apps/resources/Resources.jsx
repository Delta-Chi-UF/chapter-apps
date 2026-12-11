import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, ago, cls, haptic } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Screen, Segmented, Sheet, Spinner, Toggle, useLoad } from '../../ui.jsx';
import { buildIndex, search } from './search.js';

const KINDS = [['people', 'People'], ['form', 'Form'], ['info', 'Info']];
const KIND_ICON = { people: 'users', form: 'doc', info: 'info' };
const FILTERS = [['all', 'All'], ['people', 'People'], ['form', 'Forms'], ['info', 'Info']];
const EXAMPLES = ['Reimbursement', 'Who is the treasurer?', 'Miss chapter', 'Bylaws'];

export default function Resources({ active }) {
  const { me, focus, clearFocus } = useApp();
  const admin = me.perms.admin;
  const isExec = me.perms.isExec;
  const { data, error, reload } = useLoad(() => api('/api/resources'), []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(null); // null | { item } | { kind }
  const [missesOpen, setMissesOpen] = useState(false);
  const [membersOf, setMembersOf] = useState(null);
  const [dirOpen, setDirOpen] = useState(false);
  const inputRef = useRef();

  useEffect(() => { if (active) reload(); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focus && focus.resource) { setOpenId(focus.resource); clearFocus(); }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = data || [];
  const index = useMemo(() => buildIndex(items), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const searching = q.trim().length > 0;
  const results = useMemo(() => (searching ? search(index, q) : []), [index, q, searching]);
  const shown = (filter === 'all' ? results : results.filter((r) => r.item.kind === filter));

  // Searches that find nothing are saved (no names) so A, B and C can add the missing words.
  const logged = useRef(new Set());
  useEffect(() => {
    const text = q.trim().toLowerCase();
    if (!data || !items.length || results.length || text.length < 3 || logged.current.has(text)) return undefined;
    const t = setTimeout(() => {
      logged.current.add(text);
      api('/api/resources/miss', { method: 'POST', body: { q: text } }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [q, results.length, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = items.find((i) => i.id === openId);
  const sections = useMemo(() => groupBySection(items.filter((i) => filter === 'all' || i.kind === filter)), [items, filter]);
  const saved = () => { setEditing(null); reload(); };

  return (
    <>
      <Screen title="Resources" right={<>
        <BellButton />
        {admin && <button className="icon-btn" onClick={() => setEditing({ kind: filter === 'all' ? 'form' : filter })} aria-label="Add"><Icon name="plus" /></button>}
      </>}>
        <div className="res-searchbar">
          <div className="res-search">
            <Icon name="search" className="res-search-ico" />
            <input ref={inputRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search forms, people, info"
              enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} aria-label="Search Resources"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            {q && <button className="res-clear" onClick={() => { setQ(''); inputRef.current && inputRef.current.focus(); }} aria-label="Clear search"><Icon name="x" /></button>}
          </div>
          <div className="chips res-filters">
            {FILTERS.map(([id, label]) => (
              <button key={id} className={cls('chip', filter === id && 'on')} onClick={() => { haptic(); setFilter(id); }}>{label}</button>
            ))}
          </div>
        </div>

        {isExec && !searching && (
          <div className="list" style={{ marginTop: 4 }}>
            <button className="row" onClick={() => setDirOpen(true)}>
              <span className="kind-ico people"><Icon name="users" /></span>
              <div className="grow">Member directory<div className="sub">Everyone&apos;s phone numbers · exec only</div></div>
              <Icon name="right" className="chev" />
            </button>
          </div>
        )}

        {error && !data ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : searching ? (
          shown.length ? (
            <>
              <BestMatch item={shown[0].item} onOpen={() => setOpenId(shown[0].item.id)} />
              {shown.length > 1 && <div className="list-title">Other matches</div>}
              {shown.length > 1 && (
                <div className="list">
                  {shown.slice(1).map((r) => <ItemRow key={r.item.id} item={r.item} showSection onOpen={() => setOpenId(r.item.id)} />)}
                </div>
              )}
            </>
          ) : (
            <div className="empty">
              No matches for “{q.trim()}”.
              <div className="small" style={{ marginTop: 8 }}>Try other words, or ask an exec member. A, B and C see searches that find nothing so they can add them.</div>
            </div>
          )
        ) : !items.length ? (
          <div className="empty">
            Nothing here yet.
            {admin && <div className="small" style={{ marginTop: 8 }}>Tap + to add exec positions, committees, forms and chapter info.</div>}
          </div>
        ) : (
          <>
            <div className="chips res-examples">
              <span className="small muted">Try:</span>
              {EXAMPLES.map((x) => <button key={x} className="link-btn small" onClick={() => setQ(x)}>{x}</button>)}
            </div>
            {!sections.length && <div className="empty">Nothing in this group yet.</div>}
            {sections.map(([name, list]) => (
              <React.Fragment key={name}>
                <div className="list-title">{name || 'Other'}</div>
                <div className="list">{list.map((i) => <ItemRow key={i.id} item={i} onOpen={() => setOpenId(i.id)} />)}</div>
              </React.Fragment>
            ))}
          </>
        )}

        {admin && data && (
          <>
            <div className="list-title">For A, B and C</div>
            <div className="list">
              <button className="row" onClick={() => setMissesOpen(true)}>
                <Icon name="search" className="ico" />
                <div className="grow">Searches that found nothing<div className="sub">Add these words to the right entry</div></div>
                <Icon name="right" className="chev" />
              </button>
            </div>
          </>
        )}
      </Screen>

      {openId && (open ? (
        <ItemPage item={open} onClose={() => setOpenId(null)} onEdit={admin ? () => setEditing({ item: open }) : null} onMembers={() => setMembersOf(open)} />
      ) : data && <Page title="Resources" onBack={() => setOpenId(null)}><div className="empty">This entry was removed.</div></Page>)}
      {editing && (
        <ItemForm item={editing.item} kind={editing.kind} seed={editing.seed} sections={sections.map(([s]) => s).filter(Boolean)}
          onClose={() => setEditing(null)}
          onSaved={() => { if (editing.seed) api('/api/resources/misses/clear', { method: 'POST', body: { q: editing.seed } }).catch(() => {}); saved(); }}
          onDeleted={() => { setEditing(null); setOpenId(null); reload(); }} />
      )}
      {dirOpen && <Directory onClose={() => setDirOpen(false)} />}
      {membersOf && <CommitteeMembers item={membersOf} onClose={() => setMembersOf(null)} onSaved={() => { setMembersOf(null); reload(); }} />}
      {missesOpen && <Misses onClose={() => setMissesOpen(false)} onPick={(text) => { setMissesOpen(false); setFilter('all'); setQ(text); }}
        onAnswer={(text) => { setMissesOpen(false); setEditing({ kind: 'info', seed: text }); }} />}
    </>
  );
}

// Sections in the order their first entry appears (entries come sorted by Order, then title).
function groupBySection(items) {
  const m = new Map();
  for (const i of items) {
    if (!m.has(i.section)) m.set(i.section, []);
    m.get(i.section).push(i);
  }
  return [...m.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
}

// Member directory (exec only): every active brother with his phone number, tap to call.
// The server only puts phone numbers in /api/users for exec (directory() in worker/auth.js),
// so a non-exec who reached this would see dashes; the launch row is hidden from them anyway.
function Directory({ onClose }) {
  const { data: users } = useLoad(() => api('/api/users'), []);
  const [q, setQ] = useState('');
  const list = (users || [])
    .filter((u) => u.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Page title="Member directory" back="Resources" onBack={onClose}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>Active brothers. Phone numbers are visible to exec only.</p>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="Search names" autoComplete="off" aria-label="Search names" />
      {!users ? <Spinner /> : !list.length ? <div className="empty">No one found.</div> : (
        <div className="list">
          {list.map((u) => (
            <div key={u.id} className="row">
              <Avatar user={u} size={36} />
              <div className="grow">{u.name}{u.roles.length > 0 && <div className="sub">{u.roles.join(', ')}</div>}</div>
              {u.phone
                ? <a className="val" href={`tel:${u.phone.replace(/[^0-9+]/g, '')}`}>{u.phone}</a>
                : <span className="val muted">—</span>}
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}

function summary(item) {
  if (item.kind === 'people' && item.members.length) {
    const names = item.members.map((m) => m.name);
    return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
  }
  const line = (item.body || '').split('\n').map((l) => l.trim().replace(/^In short:\s*/, ''))
    .find((l) => l && !/^Full text\b/.test(l));
  return line || (item.url ? linkHost(item.url) : '');
}

function linkHost(url) {
  try { const u = new URL(url); return u.protocol.startsWith('http') ? u.hostname.replace(/^www\./, '') : url.replace(/^(mailto|tel):/, ''); } catch { return url; }
}

const openLabel = (item) => (item.kind === 'form' ? 'Open Form' : 'Open Link');

function ItemRow({ item, onOpen, showSection }) {
  const sub = [showSection && item.section, summary(item)].filter(Boolean).join(' · ');
  return (
    <button className="row" onClick={onOpen}>
      <span className={cls('kind-ico', item.kind)}><Icon name={KIND_ICON[item.kind]} /></span>
      <div className="grow">
        <div className="res-title">{item.title}{item.exec_only ? <span className="role-badge res-badge">Exec</span> : null}</div>
        {sub && <div className="sub res-sub">{sub}</div>}
      </div>
      <Icon name="right" className="chev" />
    </button>
  );
}

function BestMatch({ item, onOpen }) {
  return (
    <div className="card res-best">
      <button className="res-best-head" onClick={onOpen}>
        <span className={cls('kind-ico', item.kind)}><Icon name={KIND_ICON[item.kind]} /></span>
        <div className="grow">
          <div className="small muted">Best match{item.section ? ` · ${item.section}` : ''}</div>
          <h3>{item.title}</h3>
        </div>
        <Icon name="right" className="chev" />
      </button>
      {item.kind === 'people' && item.members.length > 0 && (
        <div className="res-people">
          {item.members.slice(0, 6).map((m) => (
            <span key={m.id} className="res-person"><Avatar user={m} size={28} />{m.name}{m.label ? <span className="muted"> · {m.label}</span> : null}</span>
          ))}
        </div>
      )}
      {item.body && <p className="res-best-body">{item.body}</p>}
      {item.url && <a className="btn sm" href={item.url} target="_blank" rel="noopener noreferrer">{openLabel(item)}</a>}
    </div>
  );
}

// Turns web addresses in plain text into tappable links.
function Linked({ text }) {
  const parts = String(text).split(/(https?:\/\/[^\s<>"]+)/g);
  return parts.map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a> : <React.Fragment key={i}>{p}</React.Fragment>));
}

// Details text: each line keeps its indent (4 spaces = one level), and wrapped lines stay lined up under it.
function Body({ text }) {
  return String(text).split('\n').map((line, i) => {
    const depth = Math.floor(line.match(/^ */)[0].length / 4);
    return line.trim()
      ? <div key={i} className="res-line" style={depth ? { paddingLeft: `${depth * 1.2}em` } : undefined}><Linked text={line.trim()} /></div>
      : <div key={i} className="res-gap" />;
  });
}

function ItemPage({ item, onClose, onEdit, onMembers }) {
  return (
    <Page title={KINDS.find(([k]) => k === item.kind)[1]} back="Resources" onBack={onClose}
      right={onEdit && <button className="link-btn" onClick={onEdit}>Edit</button>}>
      <div className="res-head">
        <span className={cls('kind-ico big', item.kind)}><Icon name={KIND_ICON[item.kind]} /></span>
        <div>
          <h2>{item.title}</h2>
          <div className="muted small">{[item.section, item.exec_only ? 'Exec only' : null].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      {item.url && <a className="btn" href={item.url} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 16 }}>{openLabel(item)}</a>}
      {item.members.length > 0 && (
        <div className="list">
          {item.members.map((m) => (
            <div key={m.id} className="row">
              <Avatar user={m} size={36} />
              <div className="grow">{m.name}{m.label && <div className="sub">{m.label}</div>}</div>
            </div>
          ))}
          {item.can_edit_members && <button className="row" onClick={onMembers}><Icon name="users" className="ico" /><div className="grow link-btn">Edit members</div><Icon name="right" className="chev" /></button>}
        </div>
      )}
      {!item.members.length && item.can_edit_members && <div className="list"><button className="row" onClick={onMembers}><Icon name="plus" className="ico" /><div className="grow link-btn">Add members</div></button></div>}
      {item.body && <div className="note desc res-body"><Body text={item.body} /></div>}
      {!item.url && !item.members.length && !item.body && <div className="empty">No details yet.</div>}
    </Page>
  );
}

// ---------- editing (A, B, C) ----------

// seed: a missed search being answered ("Answer it"): it starts the title and the search words.
function ItemForm({ item, kind, seed, sections, onClose, onSaved, onDeleted }) {
  const { toast } = useApp();
  const [f, setF] = useState(() => ({
    kind: item ? item.kind : kind, title: item ? item.title : seed ? seed.charAt(0).toUpperCase() + seed.slice(1) : '', section: item ? item.section : '',
    url: item && item.url ? item.url : '', body: item ? item.body : '', keywords: item ? item.keywords : seed || '',
    exec_only: item ? !!item.exec_only : false, sort_order: item ? String(item.sort_order) : '0',
    members: item ? item.members.map(({ user_id, name, label, photo_url }) => ({ user_id, name, label, photo_url })) : [],
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [picking, setPicking] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setMember = (i, patch) => set({ members: f.members.map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  async function save() {
    setErr('');
    setBusy(true);
    try {
      const body = { ...f, sort_order: Number(f.sort_order) || 0, members: f.kind === 'people' ? f.members : [] };
      await api(item ? `/api/resources/${item.id}` : '/api/resources', { method: item ? 'PUT' : 'POST', body });
      toast(item ? 'Saved' : 'Added');
      onSaved();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    try {
      await api(`/api/resources/${item.id}`, { method: 'DELETE' });
      toast('Deleted. Undo it in Admin › Edit history.');
      onDeleted();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  const titleHint = f.kind === 'people' ? 'Position or committee (e.g. D · Treasurer)' : f.kind === 'form' ? 'Form name (e.g. Reimbursement Form)' : 'Title';
  return (
    <Sheet full title={item ? 'Edit Entry' : 'New Entry'} onClose={onClose} right={busy ? 'Saving' : item ? 'Done' : 'Add'}
      onRight={save} rightDisabled={busy || !f.title.trim()}>
      <Segmented options={KINDS} value={f.kind} onChange={(v) => set({ kind: v })} />
      <div className="list" style={{ marginTop: 14 }}>
        <label className="row title-input"><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={titleHint} maxLength={120} autoFocus={!item} /></label>
        <label className="row"><div className="label">Section</div><input value={f.section} onChange={(e) => set({ section: e.target.value })} placeholder="e.g. Exec Board" maxLength={60} /></label>
      </div>
      {sections.length > 0 && (
        <div className="chips" style={{ margin: '-12px 0 18px' }}>
          {sections.map((s) => <button key={s} type="button" className={cls('chip', f.section === s && 'on')} onClick={() => set({ section: s })}>{s}</button>)}
        </div>
      )}

      {f.kind === 'people' && (
        <>
          <div className="list-title">People</div>
          <div className="list">
            {f.members.map((m, i) => (
              <div key={i} className="row">
                <Avatar user={m} size={32} />
                <div className="grow">
                  <input value={m.name || ''} onChange={(e) => setMember(i, { name: e.target.value })} placeholder={m.user_id ? 'Full name' : 'Name'} maxLength={80} style={{ textAlign: 'left', width: '100%' }} />
                  <input value={m.label || ''} onChange={(e) => setMember(i, { label: e.target.value })} placeholder="Role (optional, e.g. Chair)" maxLength={60}
                    className="res-label-input" />
                </div>
                <button className="icon-btn" type="button" onClick={() => set({ members: f.members.filter((_, j) => j !== i) })} aria-label="Remove"><Icon name="x" /></button>
              </div>
            ))}
            <button type="button" className="row" onClick={() => setPicking(true)}><Icon name="plus" className="ico" /><div className="grow link-btn">Add brothers</div></button>
            {/committee/i.test(f.section) ? null : (
              <button type="button" className="row" onClick={() => set({ members: [...f.members, { user_id: null, name: '', label: '' }] })}>
                <Icon name="plus" className="ico" /><div className="grow link-btn">Add a name (no account)</div>
              </button>
            )}
          </div>
          {/committee/i.test(f.section) && <div className="list-foot">Committee members must be brothers with accounts, so committees work in events, notifications and profiles.</div>}
        </>
      )}

      <div className="list">
        <label className="row"><Icon name="link" className="ico" /><input value={f.url} onChange={(e) => set({ url: e.target.value })} placeholder={f.kind === 'form' ? 'Link to the form' : 'Link (optional)'}
          inputMode="url" autoCapitalize="off" autoCorrect="off" style={{ textAlign: 'left' }} maxLength={1000} /></label>
        <label className="row stack"><textarea value={f.body} onChange={(e) => set({ body: e.target.value })} placeholder="Details: what it's for, when it's due, who to ask" maxLength={10000} /></label>
      </div>

      <div className="list-title">Search words</div>
      <div className="list">
        <label className="row stack"><textarea value={f.keywords} onChange={(e) => set({ keywords: e.target.value })} maxLength={3000}
          placeholder={'Other ways people might ask for this, one per line:\nrefund\npay me back\nI bought something for the chapter'} /></label>
      </div>
      <div className="list-foot">Brothers never see these. The title, section, people and details are searched too.</div>

      <div className="list">
        <div className="row"><div className="grow">Exec only<div className="sub">Hidden from brothers without an exec position</div></div><Toggle checked={f.exec_only} onChange={(v) => set({ exec_only: v })} label="Exec only" /></div>
        <label className="row"><div className="grow">Order<div className="sub">Lower numbers show first</div></div>
          <input type="number" inputMode="numeric" value={f.sort_order} onChange={(e) => set({ sort_order: e.target.value })} style={{ flex: 'none', width: 70 }} /></label>
      </div>
      {err && <div className="err">{err}</div>}
      {item && <button className="btn danger" type="button" onClick={() => setAskDelete(true)}>Delete Entry</button>}
      {askDelete && <ActionSheet title={`Delete "${item.title}"? You can undo it in Admin › Edit history.`} onClose={() => setAskDelete(false)}
        options={[{ label: 'Delete', destructive: true, onClick: remove }]} />}
      {picking && <PickBrothers taken={new Set(f.members.map((m) => m.user_id).filter(Boolean))} onClose={() => setPicking(false)}
        onPick={(users) => { setPicking(false); set({ members: [...f.members, ...users.map((u) => ({ user_id: u.id, name: u.name, label: '', photo_url: u.photo_url }))] }); }} />}
    </Sheet>
  );
}

export function PickBrothers({ taken, onClose, onPick }) {
  const { data: users } = useLoad(() => api('/api/users'), []);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const list = (users || []).filter((u) => !taken.has(u.id) && u.name.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (u) => { haptic(); setPicked((p) => (p.some((x) => x.id === u.id) ? p.filter((x) => x.id !== u.id) : [...p, u])); };
  return (
    <Sheet full title="Add Brothers" onClose={onClose} right={`Add${picked.length ? ` (${picked.length})` : ''}`} rightDisabled={!picked.length} onRight={() => onPick(picked)}>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names" autoComplete="off" />
      {!users ? <Spinner /> : !list.length ? <div className="empty">No one found.</div> : (
        <div className="list">
          {list.map((u) => {
            const on = picked.some((x) => x.id === u.id);
            return (
              <button key={u.id} className="row" onClick={() => toggle(u)}>
                <Avatar user={u} size={32} />
                <div className="grow">{u.name}{u.roles.length > 0 && <div className="sub">{u.roles.join(', ')}</div>}</div>
                <span className={cls('res-check', on && 'on')}>{on && <Icon name="check" />}</span>
              </button>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

function Misses({ onClose, onPick, onAnswer }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/resources/misses'), []);
  const [askClear, setAskClear] = useState(false);
  const clear = async (q) => {
    try {
      await api('/api/resources/misses/clear', { method: 'POST', body: q ? { q } : {} });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <Page title="Missed Searches" back="Resources" onBack={onClose}
      right={data && data.length > 0 && <button className="link-btn" onClick={() => setAskClear(true)}>Clear</button>}>
      <p className="muted small" style={{ margin: '0 4px 14px' }}>
        Brothers searched for these and got no results. <b>Answer it</b> starts a new entry with those words; or tap the words to search and add them to the right entry's Search words. Names aren't saved.
      </p>
      {!data ? <Spinner /> : !data.length ? <div className="empty">Nothing missed. Every search found something.</div> : (
        <div className="list">
          {data.map((m) => (
            <div key={m.q} className="row">
              <button className="grow res-miss" onClick={() => onPick(m.q)}>
                <div>“{m.q}”</div>
                <div className="sub">{m.count} {m.count === 1 ? 'time' : 'times'} · {ago(m.last_at)}</div>
              </button>
              <button className="link-btn res-answer" onClick={() => onAnswer(m.q)}>Answer it</button>
              <button className="icon-btn" onClick={() => clear(m.q)} aria-label="Dismiss"><Icon name="x" /></button>
            </div>
          ))}
        </div>
      )}
      {askClear && <ActionSheet title="Clear every missed search?" onClose={() => setAskClear(false)} options={[{ label: 'Clear All', destructive: true, onClick: () => clear() }]} />}
    </Page>
  );
}

// A committee's members, edited by its chair (or A, B, C): search and tap to add, drag the handle to reorder,
// x to remove. Labels like "Chair" stay as A, B or C set them in the full editor.
function CommitteeMembers({ item, onClose, onSaved }) {
  const { me, toast } = useApp();
  const [list, setList] = useState(() => item.members.filter((m) => m.user_id));
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(null); // { from, over }
  const rows = useRef([]);

  // Drag by the handle: pointer events work for touch and mouse alike.
  const start = (i) => (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); haptic(); setDrag({ from: i, over: i }); };
  const move = (e) => {
    if (!drag) return;
    const y = e.clientY;
    let over = rows.current.findIndex((el) => el && y < el.getBoundingClientRect().bottom);
    if (over < 0) over = list.length - 1;
    if (over !== drag.over) setDrag({ ...drag, over });
  };
  const end = () => {
    if (!drag) return;
    if (drag.over !== drag.from) {
      const next = [...list];
      const [m] = next.splice(drag.from, 1);
      next.splice(drag.over, 0, m);
      setList(next);
      haptic();
    }
    setDrag(null);
  };
  const shown = drag && drag.over !== drag.from
    ? (() => { const n = [...list]; const [m] = n.splice(drag.from, 1); n.splice(drag.over, 0, m); return n; })() : list;

  async function save() {
    setBusy(true);
    try {
      await api(`/api/resources/${item.id}/members`, { method: 'PUT', body: { members: list.map((m) => m.user_id) } });
      toast('Saved');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  }

  return (
    <Sheet full title={item.title} onClose={onClose} right={busy ? 'Saving' : 'Save'} onRight={save} rightDisabled={busy}>
      <div className="list" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {shown.map((m, i) => (
          <div key={m.user_id} ref={(el) => { rows.current[i] = el; }} className={cls('row', drag && shown[drag.over] === m && 'dragging')}>
            <span className="drag-handle" onPointerDown={start(list.indexOf(m))} aria-label="Drag to reorder"><Icon name="list" /></span>
            <Avatar user={m} size={32} />
            <div className="grow">{m.name}{m.label && <div className="sub">{m.label}</div>}</div>
            {(me.perms.admin || m.user_id !== me.user.id) && (
              <button className="icon-btn" onClick={() => setList(list.filter((x) => x.user_id !== m.user_id))} aria-label={`Remove ${m.name}`}><Icon name="x" /></button>
            )}
          </div>
        ))}
        <button className="row" onClick={() => setPicking(true)}><Icon name="plus" className="ico" /><div className="grow link-btn">Add brothers</div></button>
      </div>
      <p className="list-foot">Drag ☰ to change the order. Only brothers with accounts can be on a committee.</p>
      {picking && <PickBrothers taken={new Set(list.map((m) => m.user_id))} onClose={() => setPicking(false)}
        onPick={(users) => { setPicking(false); setList([...list, ...users.map((u) => ({ user_id: u.id, name: u.name, label: '', photo_url: u.photo_url }))]); }} />}
    </Sheet>
  );
}

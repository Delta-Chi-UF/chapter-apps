import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, ago } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Screen, Segmented, Sheet, Spinner, useLoad } from '../../ui.jsx';
import { describe, withBig, withFamily, nextNew, rootOf, treeClasses } from '../../../../shared/tree.js';
import { preview, shownItems, dropNew } from './preview.js';
import TreeCanvas, { lineSize } from './Canvas.jsx';
import { FratTab, FratPage, FamPickSheet, ChooseSheet } from './Frat.jsx';
import './tree.css';

// Family tree app (spring update phase 10, round 2; worker/apps/tree/tree.js).
// Families are drawn from big/little lines. Anyone suggests changes: they sit in his draft, drawn on his own
// tree as a preview (dashed lines, Pending tags), until he taps Send for review and A, B, C or D approve or deny
// them. A, B, C and D tap Save to tree instead and their changes apply at once.
// Tabs: Families (each line) · Frat families (Frat.jsx) · Pledge classes.

const surname = (n) => { const w = (n || '').trim().split(/\s+/); return w.length > 1 ? w[w.length - 1] : w[0]; };
const first = (n) => (n || '').split(' ')[0];

export default function Tree({ active }) {
  const { toast, refreshMe } = useApp();
  const { data: d, error, reload } = useLoad(() => api('/api/tree').then((x) => ({ ...x, classes: treeClasses(x.classes) })), [active]); // classes back to Alpha
  const [items, setItems] = useState([]);
  const [view, setView] = useState('families');
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState(null);   // { type: 'person' | 'pick' | 'edit' | 'line', key, mode, fam }
  const [family, setFamily] = useState(null); // { root, focus }
  const [frat, setFrat] = useState(null);     // frat family id
  const [add, setAdd] = useState(null);       // Add yourself: { step: 'fam' | 'big' | 'littles', fam }
  const [conflict, setConflict] = useState(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  useEffect(() => { if (d) setItems(d.draft); }, [d]);

  const people = useMemo(() => (d ? preview(d.people, items) : []), [d, items]);
  const t = useMemo(() => {
    if (!d) return null;
    const byKey = new Map(people.map((p) => [p.key, p]));
    const kids = new Map();
    for (const p of people) if (p.big) { if (!kids.has(p.big)) kids.set(p.big, []); kids.get(p.big).push(p.key); }
    for (const list of kids.values()) list.sort((a, b) => byKey.get(a).name.localeCompare(byKey.get(b).name));
    const bigs = Object.fromEntries(people.map((p) => [p.key, p.big]));
    const top = (k) => rootOf(bigs, k);
    const famOf = (k) => (byKey.has(k) && (byKey.get(top(k)) || {}).fam) || null;
    const classOrder = [...d.classes].reverse(); // oldest first: one row each on the drawn tree
    const x = { byKey, kids, rootOf: top, famOf, layout: d.layout || {}, classOrder, rank: new Map(classOrder.map((n, i) => [n.toLowerCase(), i])) };
    x.families = people.filter((p) => !p.big && kids.has(p.key)).map((p) => ({ root: p.key, name: surname(p.name), size: lineSize(x, p.key) }))
      .sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
    x.byFam = (id) => people.filter((p) => !p.big && p.fam === id).map((p) => p.key);
    x.members = (id) => people.filter((p) => famOf(p.key) === id).map((p) => p.key);
    return x;
  }, [d, people]);

  // Names for keys, including new typed names in his draft.
  const nameOf = (k) => {
    const p = t && t.byKey.get(k);
    if (p) return p.name;
    const n = items.find((it) => it.op === 'new' && it.ref === k);
    return n ? n.name : '';
  };
  const famName = (id) => ((d && d.families.find((f) => f.id === id)) || {}).name || 'a frat family';
  const n = shownItems(items).length;
  const bar = n > 0 && <DraftBar n={n} review={d && d.can_review} onClick={() => setDraftOpen(true)} />;

  const save = async (next) => {
    const prev = items;
    setItems(next);
    try { const r = await api('/api/tree/draft', { method: 'PUT', body: { items: next } }); setItems(r.items); return true; }
    catch (e) { setItems(prev); toast(e.message, 'error'); return false; }
  };
  const commit = async (next, after) => {
    if (await save(next)) { toast(d.can_review ? 'Added to your changes. Save to tree when ready.' : 'Added to your changes'); if (after) after(); }
  };

  // Puts `who` (and his littles) under `big`, keeping frat families right. `want` = the family he picked
  // (Add yourself); otherwise the family his line had, if he topped one. If the big's line has no family it
  // takes his; if it's in another family, ask: move the whole line, or use the big's family.
  const placeUnder = (who, big, added = [], want = null, after) => {
    let next = withBig([...items, ...added], who, big);
    const p = t.byKey.get(who);
    const F = want || (p && !p.big ? p.fam : null);
    if (big && F) {
      const pv = preview(d.people, next);
      const root = rootOf(Object.fromEntries(pv.map((x) => [x.key, x.big])), big);
      const G = (pv.find((x) => x.key === root) || {}).fam || null;
      if (!G) next = withFamily(next, root, F);
      else if (G !== F) { setConflict({ next, root, F, G, big, after }); return; }
    }
    commit(next, after);
  };

  const refresh = () => { reload(); refreshMe(); };
  const open = (key) => setSheet({ type: 'person', key });
  const toPerson = (key) => () => setSheet({ type: 'person', key });
  const fratFam = frat && d && d.families.find((f) => f.id === frat);

  // Add yourself, step 2: brothers on that family's tree, minus him and his own littles.
  const mineBelow = (k) => { const out = new Set([k]); const go = (x) => (t.kids.get(x) || []).forEach((c) => { out.add(c); go(c); }); go(k); return out; };

  return (
    <Screen title="Family tree" right={<BellButton />}>
      <div className="ft">
        {error ? <div className="empty">{error.message}</div> : !d || !t ? <Spinner /> : (
          <>
            {d.can_review && (
              <div className="list">
                <button className="row" onClick={() => setReviewOpen(true)}>
                  <Icon name="check" /><div className="grow">Changes to review</div>
                  {d.waiting > 0 && <span className="count-pill">{d.waiting}</span>}
                  <Icon name="right" className="chev" />
                </button>
              </div>
            )}
            <input className="search" placeholder="Find a brother" value={q} onChange={(e) => setQ(e.target.value)} />
            {q.trim() ? (
              <Results people={people} q={q} onPick={open} />
            ) : (
              <>
                <Segmented options={[['families', 'Families'], ['frat', 'Frat families'], ['classes', 'Pledge classes']]} value={view} onChange={setView} />
                {view === 'families' ? (
                  <>
                    <div className="list-title">{t.families.length} {t.families.length === 1 ? 'family' : 'families'}</div>
                    <div className="list">
                      {!t.families.length && <div className="row"><div className="grow sub">No big/little lines yet. Tap any brother under Pledge classes and add his big.</div></div>}
                      {t.families.map((f) => (
                        <button key={f.root} className="row" onClick={() => setFamily({ root: f.root, focus: f.root })}>
                          <span className="ft-tree-ic"><Icon name="users" /></span>
                          <div className="grow"><div>The {f.name} family{t.byKey.get(f.root).pending && <span className="ft-tag">Pending</span>}</div>
                            <div className="sub">Starts with {t.byKey.get(f.root).name} · {f.size} brothers{t.byKey.get(f.root).fam ? ` · ${famName(t.byKey.get(f.root).fam)}` : ''}</div></div>
                          <Icon name="right" className="chev" />
                        </button>
                      ))}
                    </div>
                  </>
                ) : view === 'frat' ? (
                  <FratTab d={d} t={t} onOpen={setFrat} onAdd={() => setAdd({ step: 'fam' })} onLine={(root) => setFamily({ root, focus: root })} onChanged={refresh} />
                ) : <Classes d={d} people={people} t={t} onPick={open} />}
              </>
            )}
            {d.mine.length > 0 && <Sent mine={d.mine} onChange={refresh} />}
            <p className="muted small ft-foot">{d.can_review ? 'Your changes go on the tree when you tap Save to tree. Everyone else\'s wait for A, B, C or D.' : 'Anyone can suggest a change. A, B, C or D approve it before it shows on the tree for everyone.'}</p>
            {bar}
          </>
        )}
      </div>

      {family && <FamilyPage root={family.root} focus={family.focus} t={t} me={d.me} bar={bar} famName={famName} onBack={() => setFamily(null)} onPick={open} />}
      {fratFam && <FratPage fam={fratFam} d={d} t={t} bar={bar} onBack={() => setFrat(null)} onPick={open} onChanged={refresh} />}

      {sheet && sheet.type === 'person' && t && (
        <PersonSheet k={sheet.key} d={d} t={t} items={items} nameOf={nameOf} famName={famName} onClose={() => setSheet(null)}
          onOpen={open} onFamily={(k) => { setSheet(null); setFamily({ root: t.rootOf(k), focus: k }); }}
          onPick={(mode) => setSheet({ type: 'pick', key: sheet.key, mode })}
          onLine={() => setSheet({ type: 'line', key: sheet.key })}
          onEdit={() => setSheet({ type: 'edit', key: sheet.key })}
          onNoBig={() => {
            // His line keeps the frat family it was in.
            let next = withBig(items, sheet.key, null);
            const f = t.famOf(sheet.key);
            if (f) next = withFamily(next, sheet.key, f);
            commit(next, () => setSheet(null));
          }}
          onDelete={() => {
            const next = sheet.key.startsWith('n:') ? dropNew(items, sheet.key) : [...items, { op: 'delete', who: sheet.key }];
            commit(next, () => setSheet(null));
          }} />
      )}
      {sheet && sheet.type === 'pick' && (
        <PickSheet k={sheet.key} mode={sheet.mode} d={d} t={t} people={people} items={items} nameOf={nameOf}
          onClose={sheet.mode === 'addbig' ? () => { setSheet(null); setAdd({ step: 'big', fam: sheet.fam }); } : sheet.ret ? () => setSheet(null) : toPerson(sheet.key)}
          onDone={(picked, added) => {
            const more = added ? [added] : [];
            const k = sheet.key;
            const back = sheet.ret ? () => setSheet(null) : toPerson(k);
            if (sheet.mode === 'little') placeUnder(picked, k, more, null, back);
            else if (sheet.mode === 'between') {
              const old = t.byKey.get(k).big;
              commit(withBig(withBig([...items, ...more], k, picked), picked, old), back);
            } else if (sheet.mode === 'addbig') {
              placeUnder(k, picked, more, sheet.fam, () => { setSheet(null); setAdd({ step: 'littles', fam: sheet.fam }); });
            } else placeUnder(k, picked, more, null, back);
          }} />
      )}
      {sheet && sheet.type === 'edit' && (
        <EditSheet p={t.byKey.get(sheet.key)} classes={d.classes} onClose={toPerson(sheet.key)}
          onDone={(name, pc) => {
            const next = sheet.key.startsWith('n:')
              ? items.map((it) => (it.op === 'new' && it.ref === sheet.key ? { ...it, name, pc } : it))
              : [...items.filter((it) => !(it.op === 'edit' && it.who === sheet.key)), { op: 'edit', who: sheet.key, name, pc }];
            commit(next, toPerson(sheet.key));
          }} />
      )}
      {sheet && sheet.type === 'line' && (
        <FamPickSheet title={`${first(nameOf(t.rootOf(sheet.key)))}'s whole line`} families={d.families} current={t.famOf(sheet.key)} none
          onClose={toPerson(sheet.key)}
          onPick={(id) => commit(withFamily(items, t.rootOf(sheet.key), id), toPerson(sheet.key))} />
      )}

      {add && !sheet && !conflict && add.step === 'fam' && (
        <FamPickSheet title="1 of 3 · Your frat family" families={d.families} current={t.famOf(d.me)} onClose={() => setAdd(null)}
          onPick={(id) => setAdd({ step: 'big', fam: id })} />
      )}
      {add && !sheet && !conflict && add.step === 'big' && (
        <ChooseSheet title="2 of 3 · Your big" left="Back" onClose={() => setAdd({ step: 'fam' })}
          hint={`Brothers on the ${famName(add.fam)} tree.`}
          list={(() => { const no = mineBelow(d.me); return t.members(add.fam).filter((k) => !no.has(k)).map((k) => t.byKey.get(k)); })()}
          onPick={(p) => placeUnder(d.me, p.key, [], add.fam, () => setAdd({ step: 'littles', fam: add.fam }))}
          extra={<>
            <button className="row" onClick={() => { setAdd(null); setSheet({ type: 'pick', key: d.me, mode: 'addbig', fam: add.fam }); }}>
              <Icon name="search" /><div className="grow">My big isn't here<div className="sub">Any brother, or type a name</div></div><Icon name="right" className="chev" /></button>
            <button className="row" onClick={() => {
              let next = withFamily(withBig(items, d.me, null), d.me, add.fam);
              commit(next, () => setAdd({ step: 'littles', fam: add.fam }));
            }}><Icon name="star" /><div className="grow">I have no big<div className="sub">Start my line at the top of {famName(add.fam)}</div></div></button>
          </>} />
      )}
      {add && !sheet && !conflict && add.step === 'littles' && (
        <Sheet title="3 of 3 · Your littles" left="Back" onClose={() => setAdd({ step: 'big', fam: add.fam })} right="Done" onRight={() => setAdd(null)}>
          <div className="ft">
            <p className="muted small" style={{ margin: '0 4px 10px' }}>Optional. Your littles (and theirs) come with you.</p>
            <div className="list">
              {(t.kids.get(d.me) || []).map((c) => <PersonRow key={c} p={t.byKey.get(c)} sub={t.byKey.get(c).pc} onClick={() => {}} />)}
              <button className="row" onClick={() => setSheet({ type: 'pick', key: d.me, mode: 'little', ret: true })}><Icon name="plus" /><div className="grow">Add a little</div><Icon name="right" className="chev" /></button>
            </div>
            <button className="btn" onClick={() => { setAdd(null); setDraftOpen(true); }}>{d.can_review ? 'Done, look over and save' : 'Done, look over and send'}</button>
          </div>
        </Sheet>
      )}
      {conflict && (
        <ActionSheet title={`${first(nameOf(conflict.big))}'s line is in ${famName(conflict.G)}, not ${famName(conflict.F)}.`} onClose={() => setConflict(null)}
          options={[
            { label: `Move the whole line to ${famName(conflict.F)}`, onClick: () => { const c = conflict; setConflict(null); commit(withFamily(c.next, c.root, c.F), c.after); } },
            { label: `Use ${famName(conflict.G)}`, onClick: () => { const c = conflict; setConflict(null); commit(c.next, c.after); } },
          ]} />
      )}
      {draftOpen && <DraftPage items={items} nameOf={nameOf} famName={famName} save={save} review={d.can_review} onBack={() => setDraftOpen(false)} onSent={() => { setDraftOpen(false); refresh(); }} />}
      {reviewOpen && <ReviewPage onBack={() => { setReviewOpen(false); refresh(); }} />}
    </Screen>
  );
}

// Stays at the bottom of the Family tree (and a drawn family) while he has a draft.
function DraftBar({ n, review, onClick }) {
  return (
    <button className="ft-bar" onClick={onClick}>
      <span className="ft-bar-n">{n}</span>
      <span className="grow"><b>Your changes ({n})</b><span>{review ? 'Dashed on the tree. Tap to save them.' : 'Only you see these. Tap to send them.'}</span></span>
      <Icon name="right" size={18} className="ft-bar-chev" />
    </button>
  );
}

function PersonRow({ p, sub, onClick }) {
  return (
    <button className="row" onClick={onClick}>
      {p.user_id ? <Avatar user={p} size={34} /> : <span className="ft-typed">{(p.name || '?')[0]}</span>}
      <div className="grow"><div>{p.name}{p.pending && <span className="ft-tag">Pending</span>}</div>{sub && <div className="sub">{sub}</div>}</div>
      <Icon name="right" className="chev" />
    </button>
  );
}

function Results({ people, q, onPick }) {
  const s = q.trim().toLowerCase();
  const hits = people.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 40);
  const byKey = new Map(people.map((p) => [p.key, p]));
  return (
    <div className="list">
      {!hits.length && <div className="row"><div className="grow sub">Nobody by that name. Older brothers can be added as a typed name: open his little and tap Add his big.</div></div>}
      {hits.map((p) => <PersonRow key={p.key} p={p} sub={[p.pc, p.big ? `Big: ${byKey.get(p.big).name}` : 'No big yet'].filter(Boolean).join(' · ')} onClick={() => onPick(p.key)} />)}
    </div>
  );
}

function Classes({ d, people, t, onPick }) {
  const groups = useMemo(() => {
    const m = new Map();
    for (const p of people) {
      if (p.member && p.member !== 'active' && !p.big && !t.kids.has(p.key)) continue; // alumni without lines stay off this list
      const k = p.pc || '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    const order = [...d.classes, ...[...m.keys()].filter((k) => k && !d.classes.includes(k)).sort(), ''];
    return order.filter((k) => m.has(k)).map((k) => ({ name: k || 'No pledge class', people: m.get(k).sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [d, people, t]);
  return groups.map((g) => (
    <React.Fragment key={g.name}>
      <div className="list-title">{g.name}</div>
      <div className="list">
        {g.people.map((p) => <PersonRow key={p.key} p={p} sub={p.big ? `Big: ${t.byKey.get(p.big).name}` : 'No big yet'} onClick={() => onPick(p.key)} />)}
      </div>
    </React.Fragment>
  ));
}

function PersonSheet({ k, d, t, items, nameOf, famName, onClose, onOpen, onFamily, onPick, onLine, onEdit, onNoBig, onDelete }) {
  const p = t.byKey.get(k);
  const [askDelete, setAskDelete] = useState(false);
  if (!p) return null;
  const littles = t.kids.get(k) || [];
  const mine = items.filter((it) => it.who === k || it.big === k);
  const self = k === d.me;
  const his = self ? 'your' : 'his';
  const hasLine = !!p.big || littles.length > 0;
  const fam = t.famOf(k);
  return (
    <Sheet title={p.name} onClose={onClose} left="Done">
      <div className="ft">
        <div className="list">
          <div className="row"><div className="grow">Pledge class</div><span className="val">{p.pc || '—'}</span></div>
          <div className="row"><div className="grow">Frat family</div><span className="val">{fam ? famName(fam) : 'None yet'}</span></div>
          {p.big ? <PersonRow p={t.byKey.get(p.big)} sub="Big" onClick={() => onOpen(p.big)} />
            : <div className="row"><div className="grow">Big</div><span className="val">None yet</span></div>}
          {!p.user_id && <div className="row"><div className="grow sub">{p.draft ? 'Typed name, only in your changes so far' : 'Typed name (not in the app)'}</div></div>}
        </div>
        {littles.length > 0 && (
          <>
            <div className="list-title">Littles</div>
            <div className="list">{littles.map((c) => <PersonRow key={c} p={t.byKey.get(c)} sub={t.byKey.get(c).pc} onClick={() => onOpen(c)} />)}</div>
          </>
        )}
        {hasLine && <button className="btn secondary" onClick={() => onFamily(k)}>See {his} family</button>}
        {mine.length > 0 && (
          <div className="ft-pending">
            <b>In your changes</b>
            {describe(mine, nameOf, undefined, famName).map((l, i) => <div key={i}>{l}</div>)}
          </div>
        )}
        <div className="list-title">{d.can_review ? 'Change' : 'Suggest a change'}</div>
        <div className="list">
          {!p.big && <button className="row" onClick={() => onPick('big')}><Icon name="plus" /><div className="grow">Add {his} big</div><Icon name="right" className="chev" /></button>}
          <button className="row" onClick={() => onPick('little')}><Icon name="plus" /><div className="grow">Add a little</div><Icon name="right" className="chev" /></button>
          {p.big && <button className="row" onClick={() => onPick('between')}><Icon name="users" /><div className="grow">Put someone between {self ? 'you and your' : 'him and his'} big</div><Icon name="right" className="chev" /></button>}
          {p.big && <button className="row" onClick={() => onPick('move')}><Icon name="edit" /><div className="grow">Move {self ? 'you' : 'him'} (and {his} littles) under another big</div><Icon name="right" className="chev" /></button>}
          {p.big && <button className="row" onClick={onNoBig}><Icon name="x" /><div className="grow">{self ? 'You have' : 'He has'} no big</div></button>}
          <button className="row" onClick={onLine}><Icon name="flag" /><div className="grow">{fam ? 'Move this whole line to another frat family' : 'Put this whole line in a frat family'}</div><Icon name="right" className="chev" /></button>
          {!p.user_id && <button className="row" onClick={onEdit}><Icon name="edit" /><div className="grow">Fix the name or pledge class</div><Icon name="right" className="chev" /></button>}
          {!p.user_id && <button className="row danger" onClick={() => setAskDelete(true)}><Icon name="trash" /><div className="grow">{p.draft ? 'Take this name out of my changes' : 'Take this name off the tree'}</div></button>}
        </div>
      </div>
      {askDelete && (p.draft
        ? <ActionSheet title={`Take ${p.name} out of your changes? Lines to him come out too.`} onClose={() => setAskDelete(false)} options={[{ label: 'Take him out', destructive: true, onClick: onDelete }]} />
        : <ActionSheet title={`Take ${p.name} off the tree? His littles will have no big.`} onClose={() => setAskDelete(false)} options={[{ label: 'Add to my changes', destructive: true, onClick: onDelete }]} />)}
    </Sheet>
  );
}

// Pick a brother (or type a new name): his big, a little, someone between him and his big, or a new big.
function PickSheet({ k, mode, d, t, people, items, nameOf, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [pc, setPc] = useState('');
  const ref = useRef();
  useEffect(() => { const id = setTimeout(() => ref.current && ref.current.focus(), 350); return () => clearTimeout(id); }, []);
  const s = q.trim().toLowerCase();
  const pool = people.filter((p) => p.key !== k);
  const hits = s ? pool.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 30) : [];
  const exact = pool.some((p) => p.name.toLowerCase() === s);
  const who = first(nameOf(k));
  const big = t.byKey.get(k) && t.byKey.get(k).big;
  const title = { big: `${who}'s big`, addbig: 'Your big', little: `A little for ${who}`, between: `Between ${who} and ${first(nameOf(big))}`, move: `${who}'s new big` }[mode];
  if (adding) {
    return (
      <Sheet title="Not in the app" onClose={() => setAdding(false)} left="Back" right="Add" rightDisabled={q.trim().length < 2}
        onRight={() => { const r = nextNew(items); onDone(r, { op: 'new', ref: r, name: q.trim(), pc: pc.trim() }); }}>
        <div className="ft">
          <p className="muted small" style={{ margin: '0 4px 12px' }}>For older brothers and alumni who aren't in the app. If he has an account, go back and pick him instead.</p>
          <div className="list">
            <label className="row stack"><span className="sub">Full name</span><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} /></label>
            <label className="row stack"><span className="sub">Pledge class (if you know it)</span>
              <input list="ft-classes" value={pc} onChange={(e) => setPc(e.target.value)} maxLength={40} placeholder="Alpha Mu" />
              <datalist id="ft-classes">{d.classes.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          </div>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={title} onClose={onClose} left="Back" full>
      <div className="ft">
        <input ref={ref} className="search" placeholder="Type a name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="list">
          {!s && <div className="row"><div className="grow sub">Start typing his name.</div></div>}
          {hits.map((p) => (
            <button key={p.key} className="row" onClick={() => onDone(p.key)}>
              {p.user_id ? <Avatar user={p} size={34} /> : <span className="ft-typed">{p.name[0]}</span>}
              <div className="grow"><div>{p.name}</div><div className="sub">{[p.pc, p.draft ? 'in your changes' : !p.user_id ? 'typed name' : ''].filter(Boolean).join(' · ')}</div></div>
            </button>
          ))}
          {s.length >= 2 && !exact && (
            <button className="row" onClick={() => setAdding(true)}><Icon name="plus" /><div className="grow">Add “{q.trim()}”, not in the app</div><Icon name="right" className="chev" /></button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function EditSheet({ p, classes, onClose, onDone }) {
  const [name, setName] = useState(p.name);
  const [pc, setPc] = useState(p.pc || '');
  return (
    <Sheet title="Fix this name" onClose={onClose} left="Back" right="Save" rightDisabled={name.trim().length < 2} onRight={() => onDone(name.trim(), pc.trim())}>
      <div className="ft">
        <div className="list">
          <label className="row stack"><span className="sub">Full name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
          <label className="row stack"><span className="sub">Pledge class</span>
            <input list="ft-classes-e" value={pc} onChange={(e) => setPc(e.target.value)} maxLength={40} />
            <datalist id="ft-classes-e">{classes.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
        </div>
      </div>
    </Sheet>
  );
}

// One line drawn top-down (TreeCanvas).
function FamilyPage({ root, focus, t, me, bar, famName, onBack, onPick }) {
  const roots = useMemo(() => [root], [root]);
  const top = t.byKey.get(root);
  if (!top) return null;
  return (
    <Page title={`The ${surname(top.name)} family`} back="Family tree" onBack={onBack}>
      <div className="ft">
        <p className="muted small" style={{ margin: '0 4px 10px' }}>{lineSize(t, root)} brothers{top.fam ? ` · ${famName(top.fam)}` : ' · not in a frat family'}. Bigs sit above their littles. Tap a name to add his big or littles.</p>
        <TreeCanvas roots={roots} t={t} focus={focus} me={me} onPick={onPick} />
        {bar}
      </div>
    </Page>
  );
}

function DraftPage({ items, nameOf, famName, save, review, onBack, onSent }) {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [askClear, setAskClear] = useState(false);
  // One line per item, except new names that another line already uses.
  const shown = shownItems(items);
  const remove = (i) => {
    const it = items[i];
    let next = items.filter((_, j) => j !== i);
    // Dropping a line also drops a new name only that line used.
    const refs = [it.who, it.big].filter((r) => r && r.startsWith('n:'));
    for (const r of refs) if (!next.some((x) => x.op !== 'new' && (x.who === r || x.big === r))) next = next.filter((x) => !(x.op === 'new' && x.ref === r));
    save(next).then((ok) => ok && !next.length && onBack());
  };
  const send = async () => {
    setBusy(true);
    try {
      if (review) { await api('/api/tree/draft/save', { method: 'POST' }); toast('Saved. The tree is updated.'); }
      else { await api('/api/tree/draft/submit', { method: 'POST', body: { note } }); toast('Sent to A, B, C and D'); }
      onSent();
    }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Page title="Your changes" back="Family tree" onBack={onBack}>
      <div className="ft">
        <p className="muted small" style={{ margin: '0 4px 10px' }}>{review ? 'Only you see these so far (dashed on the tree). Save to tree puts them on for everyone. Undo is in Admin › History.' : 'Only you see these so far (dashed on the tree). Send them and A, B, C or D will approve or deny them. Keep adding as many as you like first.'}</p>
        <div className="list">
          {shown.map(({ it, i }) => (
            <div key={i} className="row">
              <div className="grow">{describe([...items.filter((x) => x.op === 'new'), it], nameOf, undefined, famName).slice(-1)[0]}</div>
              <button className="icon-btn" aria-label="Remove" onClick={() => remove(i)}><Icon name="x" /></button>
            </div>
          ))}
        </div>
        {!review && (
          <div className="list">
            <label className="row stack"><span className="sub">Note for A, B, C and D (optional)</span>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="How you know, like: I'm his little." /></label>
          </div>
        )}
        <button className="btn" onClick={send} disabled={busy || !items.length}>{busy ? (review ? 'Saving…' : 'Sending…') : review ? 'Save to tree' : 'Send for review'}</button>
        <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => setAskClear(true)}>Clear all</button>
      </div>
      {askClear && <ActionSheet title="Clear all your changes?" onClose={() => setAskClear(false)} options={[{ label: 'Clear all', destructive: true, onClick: () => save([]).then((ok) => ok && onBack()) }]} />}
    </Page>
  );
}

const STATUS = { submitted: 'Waiting for review', approved: 'Approved', denied: 'Not approved' };

function Sent({ mine, onChange }) {
  const { toast } = useApp();
  const back = async (c) => {
    try { await api(`/api/tree/changes/${c.id}/back`, { method: 'POST' }); toast('Back in your changes'); onChange(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <div className="list-title">Changes you sent</div>
      <div className="list">
        {mine.map((c) => (
          <div key={c.id} className="row stack">
            <div><span className={`ft-status ${c.status}`}>{c.own_save && c.status === 'approved' ? 'Saved' : STATUS[c.status]}</span> <span className="sub">{ago(c.submitted_at || c.created_at)}</span></div>
            {c.lines.map((l, i) => <div key={i} className="small">{l}</div>)}
            {c.decision_note && <div className="small muted">Reason: {c.decision_note}</div>}
            {c.status === 'submitted' && <button className="link-btn" onClick={() => back(c)}>Take back to change it</button>}
          </div>
        ))}
      </div>
    </>
  );
}

function ReviewPage({ onBack }) {
  const { toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/tree/review'), []);
  const [deny, setDeny] = useState(null);
  const [why, setWhy] = useState('');
  const decide = async (c, approve, note) => {
    try { await api(`/api/tree/changes/${c.id}/decide`, { method: 'POST', body: { approve, note } }); toast(approve ? 'Approved. The tree is updated.' : 'Denied'); setDeny(null); reload(); }
    catch (e) { toast(e.message, 'error'); reload(); }
  };
  return (
    <Page title="Review changes" back="Family tree" onBack={onBack}>
      <div className="ft">
        {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : (
          <>
            {!data.waiting.length && <div className="empty">Nothing waiting.</div>}
            {data.waiting.map((c) => (
              <div key={c.id} className="ft-card">
                <div className="ft-card-head"><b>{c.own ? 'You' : c.user_name}</b><span className="sub">{ago(c.submitted_at)}</span></div>
                {c.note && <div className="ft-note">“{c.note}”</div>}
                <ul>{c.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                {c.own && <div className="sub" style={{ marginBottom: 8 }}>Your own changes. You can approve them yourself.</div>}
                <div className="ft-actions">
                  <button className="btn" onClick={() => decide(c, true)}>Approve</button>
                  <button className="btn secondary" onClick={() => (c.own ? decide(c, false) : (setWhy(''), setDeny(c)))}>{c.own ? 'Drop them' : 'Deny'}</button>
                </div>
              </div>
            ))}
            {data.done.length > 0 && (
              <>
                <div className="list-title">Recently reviewed</div>
                <div className="list">
                  {data.done.map((c) => (
                    <div key={c.id} className="row stack">
                      <div><span className={`ft-status ${c.status}`}>{STATUS[c.status]}</span> <span className="sub">{c.user_name} · by {c.decided_name} · {ago(c.decided_at)}</span></div>
                      {c.lines.map((l, i) => <div key={i} className="small">{l}</div>)}
                    </div>
                  ))}
                </div>
              </>
            )}
            <p className="muted small ft-foot">Approving puts the changes on the tree. Undo is in Admin › History.</p>
          </>
        )}
      </div>
      {deny && (
        <Sheet title="Deny these changes" onClose={() => setDeny(null)} right="Deny" onRight={() => decide(deny, false, why)}>
          <div className="list">
            <label className="row stack"><span className="sub">Why (he sees this; optional)</span>
              <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="Wrong big. Ask your pledge class." /></label>
          </div>
        </Sheet>
      )}
    </Page>
  );
}

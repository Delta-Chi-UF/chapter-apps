import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../App.jsx';
import { api, resizeImage } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Page, Sheet } from '../../ui.jsx';
import TreeCanvas, { lineSize } from './Canvas.jsx';
import FullTree from './Full.jsx';

// Family tree round 2: the Frat families tab (Tau Rho Beta, Bullseye, Target, BDB), each family's page drawn
// over its background, the patriarch and the background. A line is in a frat family through the brother at
// the top of it (t.famOf). Patriarch and background change at once (no review) and land in Edit history.

const COLORS = ['#7a5230', '#a8322d', '#2f5f8f', '#3d6b45', '#5b3f8c', '#b5651d', '#1f6f6f', '#3a3a3a'];

export const famBg = (f) => (f.bg_photo
  ? { backgroundImage: `url(${f.bg_photo})`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundColor: f.bg_color || '#7a5230' }
  : { backgroundColor: f.bg_color || '#7a5230' });

export function FratTab({ d, t, onOpen, onAdd, onLine, onChanged }) {
  const [colors, setColors] = useState(false); // A, B, C, D: pick a family, then its color
  const [bgFam, setBgFam] = useState(null);
  const mine = t.famOf(d.me);
  const myFam = mine && d.families.find((f) => f.id === mine);
  const loose = t.families.filter((f) => !t.byKey.get(f.root).fam);
  return (
    <>
      <button className="btn ft-add" onClick={onAdd}><Icon name="plus" size={20} />Add yourself</button>
      <p className="muted small" style={{ margin: '6px 4px 12px' }}>
        {myFam ? `You're in ${myFam.name}. Add yourself again to change your big or family.` : 'Pick your frat family, then your big. Your littles come along.'}</p>
      <div className="ft-fcards">
        {d.families.map((f) => (
          <button key={f.id} className="ft-fcard" style={famBg(f)} onClick={() => onOpen(f.id)}>
            <span className="ft-fcard-txt">
              <b>{f.name}</b>
              <span>{t.members(f.id).length} brothers{f.patriarch ? ` · Patriarch ${f.patriarch.name}` : ''}</span>
            </span>
          </button>
        ))}
      </div>
      {d.can_review && (
        <button className="btn secondary ft-colors-btn" onClick={() => setColors(true)}>Change family colors</button>
      )}
      <div className="list-title">Not in a frat family ({loose.length})</div>
      <div className="list">
        {!loose.length && <div className="row"><div className="grow sub">Every line is in a frat family.</div></div>}
        {loose.map((f) => (
          <button key={f.root} className="row" onClick={() => onLine(f.root)}>
            <span className="ft-tree-ic"><Icon name="users" /></span>
            <div className="grow"><div>{t.byKey.get(f.root).name}'s line</div><div className="sub">{f.size} brothers · tap someone, then Move this whole line</div></div>
            <Icon name="right" className="chev" />
          </button>
        ))}
      </div>
      {colors && (
        <FamPickSheet title="Change family colors" families={d.families} onClose={() => setColors(false)}
          onPick={(id) => { setColors(false); setBgFam(d.families.find((f) => f.id === id)); }} />
      )}
      {bgFam && <BgSheet fam={bgFam} onClose={() => setBgFam(null)} onDone={() => { setBgFam(null); onChanged(); }} />}
    </>
  );
}

// One frat family: patriarch on top, every line in it drawn over the background.
export function FratPage({ fam, d, t, bar, onBack, onPick, onChanged }) {
  const { me, toast } = useApp();
  const [menu, setMenu] = useState(false);
  const [choose, setChoose] = useState(null);   // 'choose' | 'pass'
  const [confirm, setConfirm] = useState(null); // person
  const [bg, setBg] = useState(false);
  const [full, setFull] = useState(null); // null | 'view' | 'arrange'
  const roots = useMemo(() => t.byFam(fam.id).sort((a, b) => lineSize(t, b) - lineSize(t, a)), [t, fam.id]);
  const n = t.members(fam.id).length;
  const isPat = fam.patriarch && fam.patriarch.id === me.user.id;
  const options = [
    d.can_review && { label: fam.patriarch ? 'Change patriarch' : 'Choose patriarch', onClick: () => setChoose('choose') },
    isPat && { label: 'Pass it down', onClick: () => setChoose('pass') },
    fam.can_edit && { label: 'Change background', onClick: () => setBg(true) },
    d.can_review && roots.length > 0 && { label: 'Arrange the tree', onClick: () => setFull('arrange') },
  ].filter(Boolean);
  const list = choose === 'pass'
    ? t.members(fam.id).filter((k) => t.byKey.get(k).user_id && k !== d.me).map((k) => t.byKey.get(k))
    : [...t.byKey.values()].filter((p) => p.user_id && (!p.member || p.member === 'active'));
  const setPatriarch = async (p) => {
    try {
      await api(`/api/tree/families/${fam.id}/patriarch`, { method: 'PUT', body: { user_id: p.user_id } });
      toast(`${p.name} is the patriarch of ${fam.name}`);
      onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Page title={fam.name} back="Family tree" onBack={onBack}
      right={options.length > 0 && <button className="nav-btn" aria-label="More" onClick={() => setMenu(true)}>···</button>}>
      <div className="ft">
        <div className="ft-frame" style={famBg(fam)}>
          <div className="ft-frame-head">
            {fam.patriarch
              ? <button className="ft-chip big" onClick={() => onPick(fam.patriarch.key)}>Patriarch · <b>{fam.patriarch.name}</b></button>
              : <span className="ft-chip big">No patriarch yet</span>}
            <span className="ft-chip">{n} brothers</span>
            {roots.length > 0 && <button className="ft-chip ft-chip-btn" onClick={() => setFull('view')}>⤢ Full screen</button>}
          </div>
          {roots.length
            ? <TreeCanvas roots={roots} t={t} me={d.me} focus={d.me} onPick={onPick} frat />
            : <div className="ft-chip ft-empty">Nobody is in {fam.name} yet. Tap Add yourself on the Frat families tab.</div>}
        </div>
        <p className="muted small" style={{ margin: '10px 4px' }}>Tap a name to add his big or littles, put someone between, or move a line.</p>
        {bar}
      </div>
      {menu && <ActionSheet title={fam.name} onClose={() => setMenu(false)} options={options} />}
      {choose && (
        <ChooseSheet title={choose === 'pass' ? 'Pass it down to' : 'Patriarch'} list={list} onClose={() => setChoose(null)}
          hint={choose === 'pass' ? `Brothers on the ${fam.name} tree.` : 'Any brother with an account.'}
          onPick={(p) => { setChoose(null); setConfirm(p); }} />
      )}
      {confirm && (
        <ActionSheet title={`Make ${confirm.name} the patriarch of ${fam.name}?${isPat && confirm.user_id !== me.user.id ? " You won't be patriarch anymore." : ''} He gets a notification.`}
          onClose={() => setConfirm(null)} options={[{ label: `Make ${confirm.name.split(' ')[0]} patriarch`, onClick: () => setPatriarch(confirm) }]} />
      )}
      {bg && <BgSheet fam={fam} onClose={() => setBg(false)} onDone={() => { setBg(false); onChanged(); }} />}
      {full && <FullTree fam={fam} roots={roots} t={t} d={d} startArrange={full === 'arrange'} onClose={() => setFull(null)} onSaved={onChanged} />}
    </Page>
  );
}

// Pick one of the four frat families (or none).
export function FamPickSheet({ title, families, current, none, onPick, onClose }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="ft">
        <div className="list">
          {families.map((f) => (
            <button key={f.id} className="row" onClick={() => onPick(f.id)}>
              <span className="ft-swatch" style={famBg(f)} />
              <div className="grow">{f.name}</div>
              {current === f.id ? <Icon name="check" className="chev" /> : <Icon name="right" className="chev" />}
            </button>
          ))}
          {none && <button className="row" onClick={() => onPick(null)}><span className="ft-swatch none" /><div className="grow">No frat family</div></button>}
        </div>
      </div>
    </Sheet>
  );
}

// Search a fixed list of people. `extra` rows (like "My big isn't here") go under the list.
export function ChooseSheet({ title, list, hint, extra, onPick, onClose, left = 'Cancel' }) {
  const [q, setQ] = useState('');
  const ref = useRef();
  useEffect(() => { const id = setTimeout(() => ref.current && list.length > 12 && ref.current.focus(), 350); return () => clearTimeout(id); }, [list.length]);
  const s = q.trim().toLowerCase();
  const hits = list.filter((p) => !s || p.name.toLowerCase().includes(s)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 80);
  return (
    <Sheet title={title} onClose={onClose} left={left} full>
      <div className="ft">
        {hint && <p className="muted small" style={{ margin: '0 4px 10px' }}>{hint}</p>}
        <input ref={ref} className="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="list">
          {!hits.length && <div className="row"><div className="grow sub">{list.length ? 'Nobody by that name here.' : 'Nobody here yet.'}</div></div>}
          {hits.map((p) => (
            <button key={p.key} className="row" onClick={() => onPick(p)}>
              {p.user_id ? <Avatar user={p} size={34} /> : <span className="ft-typed">{p.name[0]}</span>}
              <div className="grow"><div>{p.name}</div>{p.pc && <div className="sub">{p.pc}</div>}</div>
            </button>
          ))}
        </div>
        {extra && <div className="list">{extra}</div>}
      </div>
    </Sheet>
  );
}

// Patriarch, A, B, C or D (A, B, C and D also from Change family colors on the tab): a photo (square, like a profile photo) or a plain color. Applies at once.
export function BgSheet({ fam, onClose, onDone }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(fam.bg_color || '#7a5230'); // any color, from the phone's color picker
  const put = async (body, msg) => {
    setBusy(true);
    try { await api(`/api/tree/families/${fam.id}/background`, { method: 'PUT', body }); toast(msg); onDone(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const pick = (file) => resizeImage(file, 720).then((photo) => put({ photo }, 'Background changed'), () => toast("Couldn't read that photo", 'error'));
  return (
    <Sheet title="Background" onClose={onClose}>
      <div className="ft">
        <div className="ft-frame small" style={custom !== (fam.bg_color || '#7a5230') ? { backgroundColor: custom } : famBg(fam)}><span className="ft-chip big">{fam.name}</span></div>
        <div className="list">
          <label className="row"><Icon name="camera" /><div className="grow">{busy ? 'Saving…' : 'Take or pick a photo'}</div>
            <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => e.target.files[0] && pick(e.target.files[0])} /></label>
        </div>
        <div className="list-title">Or a plain color</div>
        <div className="ft-colors">
          {COLORS.map((c) => (
            <button key={c} className={`ft-color${!fam.bg_photo && fam.bg_color === c ? ' on' : ''}`} style={{ background: c }} aria-label={c}
              disabled={busy} onClick={() => put({ color: c }, 'Background changed')} />
          ))}
        </div>
        <div className="list-title">Or any color</div>
        <div className="list">
          <label className="row ft-any">
            <span className="ft-swatch" style={{ background: custom }} />
            <div className="grow">Pick any color<div className="sub">{custom.toUpperCase()}</div></div>
            <input type="color" value={custom} disabled={busy} onChange={(e) => setCustom(e.target.value)} />
          </label>
        </div>
        <button className="btn" disabled={busy || (!fam.bg_photo && custom === fam.bg_color)} onClick={() => put({ color: custom }, 'Color changed')}>Use this color</button>
        <p className="muted small" style={{ margin: '12px 4px' }}>Everyone sees it right away. Undo is in Admin › History.</p>
      </div>
    </Sheet>
  );
}

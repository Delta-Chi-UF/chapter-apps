import React, { useEffect, useRef, useState } from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api, ago, cls, haptic, resizePhoto } from '../../lib.js';
import { ActionSheet, Avatar, Icon, Screen, Sheet, Spinner, Toggle, useLoad } from '../../ui.jsx';
import { PickBrothers } from '../resources/Resources.jsx';
import { fmtDate, fmtTime, dateKey } from '../../../../shared/time.js';
import './announce.css';

// Announcements: Important (A and B; every post pushes everyone) and Bulletin (positions plus brothers A or B add; no pushes).
// Its own look: a chapter newspaper. Important reads like a front page; the Bulletin is a board of pinned cards.

export function Important({ active }) {
  return <Board board="important" active={active} />;
}

export function Bulletin({ active }) {
  return <Board board="bulletin" active={active} />;
}

const NAMES = { important: 'Important', bulletin: 'Bulletin' };

function Board({ board, active }) {
  const { me, refreshMe, focus, clearFocus, go, toast } = useApp();
  const { data, error, reload } = useLoad(() => api(`/api/posts?board=${board}`), []);
  const [older, setOlder] = useState([]);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [editing, setEditing] = useState(null); // {} = new post, or the post being edited
  const [menu, setMenu] = useState(null);
  const [askDelete, setAskDelete] = useState(null);
  const [postersOpen, setPostersOpen] = useState(false);
  const [flash, setFlash] = useState(null);

  // Opening a board reloads it, then marks it seen once loaded (so "New" still shows this visit; clears the red dot
  // and, for the Bulletin, the reminder timer).
  const markSeen = useRef(false);
  useEffect(() => {
    if (!active) return;
    markSeen.current = true;
    reload();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return;
    setMore(data.more);
    setOlder([]);
    if (markSeen.current && active) {
      markSeen.current = false;
      api('/api/posts/seen', { method: 'POST', body: { board } }).then(refreshMe).catch(() => {});
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Deep link from a push (/?post=ID): Important opens first; if the post isn't there it's on the Bulletin.
  useEffect(() => {
    if (!active || !focus || !focus.post || !data) return;
    const p = [...data.posts, ...older].find((x) => x.id === focus.post);
    if (p) {
      clearFocus();
      setFlash(p.id);
      setTimeout(() => { const el = document.getElementById(`post-${p.id}`); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 250);
    } else if (board === 'important') go('bulletin', focus);
    else { clearFocus(); toast('That post was removed', 'error'); }
  }, [focus, data, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const posts = data ? [...data.posts, ...older] : [];
  const loadMore = async () => {
    const last = posts.filter((p) => !p.pinned).pop();
    if (!last) return;
    setLoadingMore(true);
    try {
      const r = await api(`/api/posts?board=bulletin&before=${encodeURIComponent(last.created_at)}`);
      setOlder((o) => [...o, ...r.posts]);
      setMore(r.more);
    } catch (e) {
      toast(e.message, 'error');
    }
    setLoadingMore(false);
  };
  const act = async (fn, ok) => {
    try { await fn(); if (ok) toast(ok); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const menuOptions = (p) => [
    { label: 'Edit', onClick: () => setEditing(p) },
    ...(p.can_pin ? [{ label: p.pinned ? 'Unpin' : 'Pin to the top', onClick: () => act(() => api(`/api/posts/${p.id}/pin`, { method: 'POST', body: { on: !p.pinned } }), p.pinned ? 'Unpinned' : 'Pinned') }] : []),
    { label: 'Delete', destructive: true, onClick: () => setAskDelete(p) },
  ];

  const canPost = data && data.can_post;
  return (
    <Screen title={NAMES[board]} right={<>
      {canPost && <button className="icon-btn" aria-label="New post" onClick={() => setEditing({})}><Icon name="plus" /></button>}
      <BellButton />
    </>}>
      <div className={cls('ann', `ann-${board}`)}>
        <Masthead board={board} />
        {board === 'bulletin' && data && data.can_manage && (
          <button className="ann-posters" onClick={() => setPostersOpen(true)}><Icon name="users" />Who can post</button>
        )}
        {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : !posts.length ? (
          <div className="ann-empty">
            {board === 'important' ? 'Nothing yet. Posts from A and B show up here, with a notification.' : 'The board is empty.'}
            {canPost && <button className="btn sm" onClick={() => setEditing({})}>Write the first post</button>}
          </div>
        ) : (
          posts.map((p, i) => (
            <Post key={p.id} p={p} i={i} lead={board === 'important' && i === 0} flash={flash === p.id}
              onMenu={() => setMenu(p)} onChanged={reload} />
          ))
        )}
        {board === 'bulletin' && more && (
          <button className="btn secondary ann-more" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>
        )}
        {board === 'bulletin' && data && !canPost && (
          <p className="ann-note">Exec, chairs and directors post here. Want to post? Ask A or B.</p>
        )}
      </div>

      {editing && <PostForm board={board} post={editing.id ? editing : null} me={me} onClose={() => setEditing(null)} onSaved={reload} />}
      {menu && <ActionSheet title={menu.title} onClose={() => setMenu(null)} options={menuOptions(menu)} />}
      {askDelete && (
        <ActionSheet title={`Delete "${askDelete.title}"? A and B can bring it back from Edit history.`} onClose={() => setAskDelete(null)}
          options={[{ label: 'Delete post', destructive: true, onClick: () => act(() => api(`/api/posts/${askDelete.id}`, { method: 'DELETE' }), 'Deleted') }]} />
      )}
      {postersOpen && <Posters onClose={() => setPostersOpen(false)} />}
    </Screen>
  );
}

function Masthead({ board }) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
  return (
    <header className="ann-mast">
      <div className="ann-kick">{board === 'important' ? 'Delta Chi · Florida Chapter' : 'Exec · Chairs · Directors'}</div>
      <div className="ann-date">{board === 'important' ? today : 'Pinned posts stay on top'}</div>
    </header>
  );
}

function shortLink(url) {
  try {
    const u = new URL(url, location.origin);
    return u.origin === location.origin ? 'Open in the app' : u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function Post({ p, i, lead, flash, onMenu, onChanged }) {
  const { toast } = useApp();
  const ack = async () => {
    haptic();
    try { await api(`/api/posts/${p.id}/ack`, { method: 'POST' }); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const answer = async (a) => {
    haptic();
    try { await api(`/api/posts/${p.id}/answer`, { method: 'POST', body: { answer: a } }); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const [who, setWho] = useState(null);
  const showWho = async () => { try { setWho(await api(`/api/posts/${p.id}/waiting`)); } catch (e) { toast(e.message, 'error'); } };
  const internal = p.link && p.link.startsWith('/');
  return (
    <article id={`post-${p.id}`} className={cls('post', lead && 'lead', p.pinned && 'pinned', flash && 'flash')} style={{ '--i': Math.min(i, 8) }}>
      {(p.pinned || p.today_newsletter || !p.seen) && (
        <div className="post-kick">
          {p.pinned && <span><Icon name="tack" />Pinned</span>}
          {p.today_newsletter && <span>Monday newsletter</span>}
          {!p.seen && <span className="post-new">New</span>}
        </div>
      )}
      <h2 className="post-title">{p.title}</h2>
      <div className="post-by">
        {p.author && <Avatar user={p.author} size={22} />}
        <span className="post-who">{p.author ? p.author.name.split(' ')[0] : 'Someone'}{p.author && p.author.role ? ` · ${p.author.role}` : ''} · {ago(p.created_at)}{p.edited_at ? ' · edited' : ''}</span>
        {p.can_edit && <button className="post-more" aria-label="Post options" onClick={onMenu}>•••</button>}
      </div>
      {p.photo_url && <img className="post-photo" src={p.photo_url} alt="" loading="lazy" />}
      {p.body && <div className="post-body">{p.body}</div>}
      {p.link && (
        <a className="post-link" href={p.link} {...(internal ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
          <Icon name="link" />{shortLink(p.link)}
        </a>
      )}
      {p.poll && <PollBlock poll={p.poll} onVoted={onChanged} />}
      {p.rsvp && (
        <div className="post-foot post-rsvp">
          <span>Can you make it?</span>
          <button className={cls('btn sm', p.my_answer !== 'yes' && 'secondary')} onClick={() => answer('yes')}>{p.my_answer === 'yes' && <Icon name="check" />}Yes</button>
          <button className={cls('btn sm', p.my_answer !== 'no' && 'secondary')} onClick={() => answer('no')}>{p.my_answer === 'no' && <Icon name="check" />}No</button>
        </div>
      )}
      {(p.ack || p.stats) && (
        <div className="post-foot">
          {p.ack && (p.my_ack ? <span className="post-acked"><Icon name="check" />Got it</span> : <button className="btn sm" onClick={ack}>Got it</button>)}
          {p.stats && <span className="post-stats">Seen by {p.stats.seen} of {p.stats.total}{p.ack ? ` · ${p.stats.acked} got it` : ''}</span>}
          {p.stats && p.rsvp && <button className="link-btn post-stats" onClick={showWho}>{p.stats.yes} yes · {p.stats.no} no</button>}
        </div>
      )}
      {who && (
        <Sheet title="Can you make it?" left="Done" onClose={() => setWho(null)}>
          {[['Yes', who.yes], ['No', who.no], ["Haven't answered", who.waiting]].map(([t, names]) => (
            <React.Fragment key={t}>
              <div className="list-title">{t} ({names.length})</div>
              <div className="list"><div className="row"><div className="grow">{names.length ? names.join(', ') : 'No one'}</div></div></div>
            </React.Fragment>
          ))}
        </Sheet>
      )}
    </article>
  );
}

function PollBlock({ poll, onVoted }) {
  const { toast } = useApp();
  const [changing, setChanging] = useState(false);
  const [pick, setPick] = useState(poll.my_votes);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPick(poll.my_votes); }, [poll]);
  const voted = poll.my_votes.length > 0;
  const results = !poll.open || (voted && !changing);
  const vote = async (ids) => {
    haptic();
    setBusy(true);
    try {
      await api(`/api/polls/${poll.id}/vote`, { method: 'POST', body: { option_ids: ids } });
      setChanging(false);
      onVoted();
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };
  const tap = (o) => {
    if (results || busy) return;
    if (!poll.multi_select) vote([o.id]);
    else setPick((x) => (x.includes(o.id) ? x.filter((y) => y !== o.id) : [...x, o.id]));
  };
  const most = Math.max(1, ...poll.options.map((o) => o.count));
  return (
    <div className="poll-box">
      <div className="poll-q">{poll.question}</div>
      {poll.multi_select && !results && <div className="poll-hint">Pick any</div>}
      {poll.options.map((o) => {
        const pct = poll.voters ? Math.round((o.count / poll.voters) * 100) : 0;
        const mine = poll.my_votes.includes(o.id);
        return (
          <button key={o.id} className={cls('poll-opt', results && 'shown', mine && 'mine', !results && pick.includes(o.id) && 'picked')} onClick={() => tap(o)} disabled={busy}>
            {results && <span className="poll-bar" style={{ width: `${(o.count / most) * 100}%` }} />}
            <span className="poll-label">{mine && <Icon name="check" />}{o.label}</span>
            {results && <span className="poll-pct">{pct}%</span>}
          </button>
        );
      })}
      {poll.multi_select && !results && <button className="btn sm" disabled={!pick.length || busy} onClick={() => vote(pick)}>Vote</button>}
      <div className="poll-meta">
        {poll.voters} voted{poll.anonymous ? ' · anonymous' : ''}
        {poll.open ? (poll.deadline ? ` · closes ${fmtDate(dateKey(poll.deadline))} ${fmtTime(poll.deadline)}` : '') : ' · closed'}
        {poll.open && voted && !changing && <button className="link-btn" onClick={() => setChanging(true)}>Change vote</button>}
      </div>
    </div>
  );
}

function PostForm({ board, post, me, onClose, onSaved }) {
  const { toast } = useApp();
  const [f, setF] = useState({
    title: post ? post.title : '', body: post ? post.body : '', link: post ? post.link || '' : '',
    ack: post ? post.ack : false, rsvp: post ? post.rsvp : false, newsletter: post ? post.newsletter : false,
  });
  const [photo, setPhoto] = useState(undefined); // undefined = keep, null = remove, string = new
  const [poll, setPoll] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const shownPhoto = photo === undefined ? post && post.photo_url : photo;
  const pickPhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { setPhoto(await resizePhoto(file)); } catch { toast("Couldn't read that photo", 'error'); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const body = { board, title: f.title, body: f.body, link: f.link.trim() || null, ack: f.ack, rsvp: f.rsvp, newsletter: f.newsletter };
      if (photo !== undefined) body.photo = photo;
      if (poll) body.poll = { question: poll.question, options: poll.options.filter((o) => o.trim()), multi_select: poll.multi, anonymous: poll.anon };
      if (post) await api(`/api/posts/${post.id}`, { method: 'PUT', body });
      else await api('/api/posts', { method: 'POST', body });
      toast(post ? 'Saved' : board === 'important' ? 'Posted. Everyone is being notified.' : 'Posted');
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };
  const ready = f.title.trim().length >= 2 && (!poll || (poll.question.trim().length >= 2 && poll.options.filter((o) => o.trim()).length >= 2));
  return (
    <Sheet full title={post ? 'Edit Post' : board === 'important' ? 'Important Post' : 'Bulletin Post'} onClose={onClose}
      right={busy ? 'Saving…' : post ? 'Save' : 'Post'} rightDisabled={!ready || busy} onRight={save}>
      <div className="list" style={{ marginTop: 14 }}>
        <label className="row title-input"><input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Headline" maxLength={120} autoFocus={!post} /></label>
        <label className="row stack"><textarea value={f.body} onChange={(e) => set({ body: e.target.value })} placeholder="What should brothers know?" maxLength={4000} rows={6} /></label>
        <label className="row"><div className="label">Link</div><input value={f.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://… (optional)" inputMode="url" autoCapitalize="off" /></label>
      </div>

      <div className="list">
        {shownPhoto ? (
          <div className="row stack">
            <img className="post-photo" src={shownPhoto} alt="" />
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button className="btn sm secondary" onClick={() => fileRef.current.click()}>Change photo</button>
              <button className="btn sm danger" onClick={() => setPhoto(null)}>Remove</button>
            </div>
          </div>
        ) : (
          <button className="row" onClick={() => fileRef.current.click()}><Icon name="camera" size={22} /><div className="grow">Add a photo</div></button>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
      </div>

      {board === 'important' && (
        <>
          <div className="list">
            <div className="row"><div className="grow">Got it button<div className="sub">Brothers confirm they read it</div></div><Toggle checked={f.ack} label="Got it button" onChange={(v) => set({ ack: v })} /></div>
            <div className="row"><div className="grow">Can you make it?<div className="sub">Yes / No; you see who hasn't answered</div></div><Toggle checked={f.rsvp} label="Can you make it" onChange={(v) => set({ rsvp: v })} /></div>
            <div className="row"><div className="grow">Monday newsletter<div className="sub">Stays on top of Important all day</div></div><Toggle checked={f.newsletter} label="Monday newsletter" onChange={(v) => set({ newsletter: v })} /></div>
          </div>
          {!post && <p className="list-foot">Posting sends a notification to every active brother.</p>}
        </>
      )}

      {!post && (poll ? (
        <>
          <div className="list-title">Poll</div>
          <div className="list">
            <label className="row"><input style={{ textAlign: 'left' }} value={poll.question} onChange={(e) => setPoll({ ...poll, question: e.target.value })} placeholder="Question" maxLength={200} /></label>
            {poll.options.map((o, i) => (
              <div className="row" key={i}>
                <input style={{ textAlign: 'left' }} value={o} placeholder={`Option ${i + 1}`} maxLength={100}
                  onChange={(e) => setPoll({ ...poll, options: poll.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                {poll.options.length > 2 && <button className="icon-btn" aria-label="Remove option" onClick={() => setPoll({ ...poll, options: poll.options.filter((_, j) => j !== i) })}><Icon name="x" size={18} /></button>}
              </div>
            ))}
            {poll.options.length < 20 && <button className="row link-btn" onClick={() => setPoll({ ...poll, options: [...poll.options, ''] })}><Icon name="plus" size={20} />Add option</button>}
            <div className="row"><div className="grow">Pick more than one</div><Toggle checked={poll.multi} label="Pick more than one" onChange={(v) => setPoll({ ...poll, multi: v })} /></div>
            <div className="row"><div className="grow">Anonymous</div><Toggle checked={poll.anon} label="Anonymous" onChange={(v) => setPoll({ ...poll, anon: v })} /></div>
          </div>
          <button className="link-btn danger" style={{ margin: '0 16px 22px' }} onClick={() => setPoll(null)}>Remove poll</button>
        </>
      ) : (
        <div className="list"><button className="row" onClick={() => setPoll({ question: '', options: ['', ''], multi: false, anon: false })}><Icon name="poll" size={22} /><div className="grow">Add a poll</div></button></div>
      ))}
    </Sheet>
  );
}

// A and B: brothers without a position who may post on the Bulletin.
function Posters({ onClose }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api('/api/bulletin/posters'), []);
  const [adding, setAdding] = useState(false);
  const set = async (ids, on) => {
    try {
      for (const id of ids) await api('/api/bulletin/posters', { method: 'PUT', body: { user_id: id, on } });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  return (
    <Sheet title="Who Can Post" left="Done" onClose={onClose}>
      <p className="small muted" style={{ margin: '4px 4px 14px' }}>Anyone holding a position (exec, chairs, directors) can already post. Add other brothers here.</p>
      {!data ? <Spinner /> : (
        <div className="list">
          {!data.length && <div className="row"><div className="grow sub">No one added yet.</div></div>}
          {data.map((u) => (
            <div className="row" key={u.id}>
              <Avatar user={u} size={32} />
              <div className="grow">{u.name}</div>
              <button className="link-btn danger" onClick={() => set([u.id], false)}>Remove</button>
            </div>
          ))}
          <button className="row link-btn" onClick={() => setAdding(true)}><Icon name="plus" size={20} />Add brothers</button>
        </div>
      )}
      {adding && <PickBrothers taken={new Set((data || []).map((u) => u.id))} onClose={() => setAdding(false)}
        onPick={(list) => { setAdding(false); set(list.map((u) => u.id), true); }} />}
    </Sheet>
  );
}

import React, { useLayoutEffect, useRef, useState } from 'react';
import { api, ago } from './lib.js';
import { Icon, Page, Spinner, useLoad } from './ui.jsx';
import { fmtDate, dateKey } from '../../shared/time.js';

// A's dashboard (spring update phase 11; worker/dashboard.js). Top of Admin, A and B only.
// Tiles with the week's numbers; each opens a page with the names behind it.

const money = (c) => `$${Math.round(c / 100).toLocaleString()}`;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const day = (iso) => fmtDate(dateKey(iso), { dow: false });

export default function Dashboard() {
  const { data: d, error } = useLoad(() => api('/api/admin/dashboard'), []);
  const [open, setOpen] = useState(null);
  if (error) return <div className="dash-err small muted">Dashboard: {error.message}</div>;
  if (!d) return <div className="dash-loading"><Spinner /></div>;
  const last = d.attendance[0];
  const openCount = d.open.repairs_pending + d.open.repairs_open + d.open.receipts_pending + d.open.to_pay + d.open.tree;
  const tiles = [
    { id: 'use', label: 'Opened this week', big: `${d.use.week}/${d.use.total}`, sub: `${d.use.today} today · ${d.use.away.length} away 14+ days`, warn: d.use.away.length > 0 },
    { id: 'push', label: 'Notifications on', big: `${d.use.total - d.noPush.length}/${d.use.total}`, sub: d.noPush.length ? `${d.noPush.length} without` : 'Everyone', warn: d.noPush.length > 0 },
    { id: 'reads', label: 'Read rate (30 days)', big: d.reads.rate == null ? '—' : `${d.reads.rate}%`, sub: `${d.reads.list.length} sent by hand` },
    { id: 'money', label: 'Fines owed', big: money(d.money.fines_cents), sub: `${d.money.owing} owe · ${d.money.red.length} in arrears`, warn: d.money.red.length > 0 },
    { id: 'att', label: 'Last mandatory event', big: last ? `${pct(last.present + last.late, last.expected)}%` : '—', sub: last ? `${last.present + last.late}/${last.expected} at ${last.title}` : 'None in 30 days' },
    { id: 'open', label: 'Open requests', big: String(openCount), sub: `${d.open.repairs_pending + d.open.repairs_open} repairs · ${d.open.receipts_pending} receipts` },
  ];
  return (
    <div className="dash">
      <div className="list-title">Dashboard</div>
      <div className="dash-grid">
        {tiles.map((t) => (
          <button key={t.id} className={`dash-tile${t.warn ? ' warn' : ''}`} onClick={() => setOpen(t.id)}>
            <span className="dash-label">{t.label}</span>
            <b>{t.big}</b>
            <span className="dash-sub">{t.sub}</span>
          </button>
        ))}
      </div>
      {d.important.length > 0 && (
        <>
          <div className="list-title">Important posts seen</div>
          <div className="list">
            {d.important.map((p) => (
              <button key={p.id} className="row" onClick={() => setOpen(`post:${p.id}`)}>
                <div className="grow">
                  <div className="dash-ellip">{p.title}</div>
                  <div className="dash-bar"><span style={{ width: `${pct(p.seen, p.total)}%` }} /></div>
                  <div className="sub">{p.seen}/{p.total} seen{p.ack ? ` · ${p.acked} got it` : ''} · {ago(p.created_at)}</div>
                </div>
                <Icon name="right" className="chev" />
              </button>
            ))}
          </div>
        </>
      )}
      {d.budgets.length > 0 && (
        <>
          <div className="list-title">Budgets this semester</div>
          <div className="list">
            {d.budgets.map((b) => (
              <div key={b.id} className="row stack">
                <div className="dash-line"><span>{b.name}</span><span className="sub">{money(b.spent_cents)} of {money(b.allocated_cents)}</span></div>
                <div className={`dash-bar${b.pct > 100 ? ' over' : b.pct >= 85 ? ' near' : ''}`}><span style={{ width: `${Math.min(100, b.pct || 0)}%` }} /></div>
              </div>
            ))}
          </div>
        </>
      )}
      {open && <Detail id={open} d={d} onBack={() => setOpen(null)} />}
    </div>
  );
}

function Names({ title, names, empty }) {
  return (
    <>
      <div className="list-title">{title}</div>
      <div className="list">
        {!names.length && <div className="row"><div className="grow sub">{empty}</div></div>}
        {names.map((n, i) => (typeof n === 'string'
          ? <div key={i} className="row"><div className="grow">{n}</div></div>
          : <div key={i} className="row"><div className="grow">{n.name}</div>{n.right && <span className="val">{n.right}</span>}</div>))}
      </div>
    </>
  );
}

function Detail({ id, d, onBack }) {
  let title = '', body = null;
  if (id === 'use') {
    title = 'App use';
    body = (<>
      <p className="muted small dash-note">{d.use.week} of {d.use.total} active brothers opened the app in the last 7 days, {d.use.today} today.</p>
      <Names title="Not opened in 14 days" empty="Everyone has." names={d.use.away.map((u) => ({ name: u.name, right: u.seen ? ago(u.seen) : 'never' }))} />
    </>);
  } else if (id === 'push') {
    title = 'Notifications';
    body = (<>
      <p className="muted small dash-note">These brothers have no phone set up for notifications, so they miss every push. Ask them to open the app and allow notifications.</p>
      <Names title="No notifications" empty="Everyone has notifications on." names={d.noPush.map((u) => ({ name: u.name, right: u.seen ? `seen ${ago(u.seen)}` : 'never opened' }))} />
    </>);
  } else if (id === 'reads') {
    title = 'Read rates';
    body = (<>
      <p className="muted small dash-note">Notifications sent from Admin › Send notification in the last 30 days. Read = opened in the app's bell.</p>
      <Names title="Sent" empty="None sent by hand in 30 days." names={d.reads.list.map((n) => ({ name: n.title, right: `${pct(n.read, n.sent)}% of ${n.sent}` }))} />
    </>);
  } else if (id === 'money') {
    title = 'Fines and dues';
    body = (<>
      <div className="list">
        <div className="row"><div className="grow">Unpaid fines</div><span className="val">{money(d.money.fines_cents)}</span></div>
        <div className="row"><div className="grow">MyGreek balances</div><span className="val">{money(d.money.balance_cents)}</span></div>
        <div className="row"><div className="grow">Brothers who owe</div><span className="val">{d.money.owing}</span></div>
        <div className="row"><div className="grow">Yellow (owes)</div><span className="val">{d.money.yellow}</span></div>
      </div>
      <div className="list-title">In arrears (red)</div>
      <div className="list">
        {!d.money.red.length && <div className="row"><div className="grow sub">Nobody.</div></div>}
        {d.money.red.map((f) => (
          <div key={f.id} className="row stack"><div><span className="flag-dot red" /> {f.name}</div>{f.why.map((w, i) => <div key={i} className="sub">{w}</div>)}</div>
        ))}
      </div>
      <p className="muted small dash-note">Red = a fine unpaid 30+ days or past due in MyGreek. Details and extensions in Profile › Fines and dues › Manage.</p>
    </>);
  } else if (id === 'att') {
    title = 'Attendance';
    body = (<>
      <p className="muted small dash-note">Mandatory events with check-in in the last 30 days.</p>
      {!d.attendance.length && <div className="empty">None yet.</div>}
      {d.attendance.map((e) => (
        <Names key={e.id} title={`${day(e.start_at)} · ${e.title} · ${e.present} on time, ${e.late} late of ${e.expected}`}
          empty="Everyone expected checked in." names={e.missing} />
      ))}
    </>);
  } else if (id === 'open') {
    title = 'Open requests';
    body = (
      <div className="list">
        <div className="row"><div className="grow">Repairs waiting for approval</div><span className="val">{d.open.repairs_pending}</span></div>
        <div className="row"><div className="grow">Repairs open</div><span className="val">{d.open.repairs_open}</span></div>
        <div className="row"><div className="grow">Receipts waiting for approval</div><span className="val">{d.open.receipts_pending}</span></div>
        <div className="row"><div className="grow">Reimbursements to pay</div><span className="val">{d.open.to_pay}{d.open.to_pay ? ` · ${money(d.open.to_pay_cents)}` : ''}</span></div>
        <div className="row"><div className="grow">Family tree changes to review</div><span className="val">{d.open.tree}</span></div>
      </div>
    );
  } else if (id.startsWith('post:')) {
    const p = d.important.find((x) => `post:${x.id}` === id);
    title = 'Who hasn’t seen it';
    body = (<>
      <p className="dash-note"><b>{p.title}</b><br /><span className="muted small">{p.seen} of {p.total} active brothers opened it{p.ack ? `; ${p.acked} tapped Got it` : ''}.</span></p>
      <Names title="Hasn't seen it" empty="Everyone has seen it." names={p.missing} />
    </>);
  }
  return <Page title={title} back="Admin" onBack={onBack}><div className="dash">{body}</div></Page>;
}

// What the push looks like on an iPhone lock screen, with a warning when iOS will cut it off.
export function PushPreview({ title, body }) {
  const t = useRef(), b = useRef();
  const [cut, setCut] = useState({ title: false, body: false });
  useLayoutEffect(() => {
    setCut({
      title: !!t.current && t.current.scrollWidth > t.current.clientWidth + 1,
      body: !!b.current && b.current.scrollHeight > b.current.clientHeight + 1,
    });
  }, [title, body]);
  return (
    <div className="push-prev">
      <div className="push-prev-label">Preview on a locked iPhone</div>
      <div className="push-card">
        <img src="/icons/icon-192.png" alt="" />
        <div className="push-main">
          <div className="push-top"><b ref={t}>{title || 'Title'}</b><span>now</span></div>
          <div ref={b} className="push-body">{body || 'Message'}</div>
        </div>
      </div>
      {(cut.title || cut.body) && (
        <div className="push-warn">
          {cut.title && 'The title is cut off. Keep it short. '}
          {cut.body && 'The message is cut off after 4 lines on the lock screen; the rest shows when he opens it.'}
        </div>
      )}
    </div>
  );
}

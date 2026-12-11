import React, { useState } from 'react';
import { useApp } from '../../App.jsx';
import { ActionSheet, Icon, Spinner, Toggle } from '../../ui.jsx';
import { api, haptic, isIOS } from '../../lib.js';
import { DkPage, DkHead, DkLabel, DkEmpty, useLive, since } from './look.jsx';

// Rides: people ask on the public form (/ride, RideForm.jsx); brothers take a request and drive.
// Tabs: Requests (who needs a ride, Driving switch) and My Car (rides he has taken). Server: worker/apps/rides/rides.js.

const people = (p) => (p === '1' ? '1 person' : `${p} people`);
const mapsUrl = (q) => (isIOS ? `https://maps.apple.com/?q=${encodeURIComponent(q)}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`);
const first = (n) => (n || '').split(' ')[0];

function Head({ d }) {
  const { toast } = useApp();
  const [menu, setMenu] = useState(false);
  const url = `${location.origin}/ride`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Form link copied'); } catch { toast(url); }
  };
  const share = () => (navigator.share ? navigator.share({ title: 'Delta Chi Ride Request', url }).catch(() => {}) : copy());
  const n = d ? d.waiting.length : 0;
  return (
    <>
      <DkHead title="Rides" sub="Delta Chi · UF" busy={n > 0}
        pill={d ? (n ? `${n} waiting for a ride` : "Everyone's covered") : 'Loading…'}
        right={<button className="dklink" onClick={() => setMenu(true)}><Icon name="link" />Form link</button>} />
      {menu && (
        <ActionSheet title={url} onClose={() => setMenu(false)} options={[
          { label: 'Share the form', onClick: share },
          { label: 'Copy link', onClick: copy },
          { label: 'Open the form', onClick: () => window.open(url, '_blank', 'noopener') },
        ]} />
      )}
    </>
  );
}

// Every action returns the fresh list.
function useAct(set) {
  const { toast, refreshMe } = useApp();
  const [busy, setBusy] = useState(null);
  const act = async (key, path, opts, ok) => {
    setBusy(key);
    try { set(await api(path, { method: 'POST', ...opts })); haptic(); if (ok) toast(ok); refreshMe(); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(null); }
  };
  return [busy, act];
}

function RideCard({ r, children, menu, live }) {
  return (
    <div className={`dkcard${live ? ' live' : ''}`}>
      <div className="dkcard-top">
        <div className="grow">
          <div className="dkname">{r.name}</div>
          <div className="dkmeta">{since(r.created_at)}{r.status === 'driving' && !r.mine && r.driver ? ` · ${first(r.driver)} is driving` : ''}</div>
        </div>
        <span className="dkchip"><Icon name="users" />{people(r.party)}</span>
        {menu && <button className="dkmore" aria-label="More" onClick={menu}>···</button>}
      </div>
      <div className="dkwhere"><Icon name="pin" /><span>{r.pickup}</span></div>
      {children}
    </div>
  );
}

export function RideRequests({ active }) {
  const { me } = useApp();
  const { data: d, error, set } = useLive('/api/rides', active);
  const [busy, act] = useAct(set);
  const [menuFor, setMenuFor] = useState(null);
  const driving = d && d.me.driving;

  return (
    <DkPage>
      <Head d={d} />
      <div className="dkbody">
        {!d && !error && <Spinner />}
        {error && !d && <DkEmpty>{error.message}</DkEmpty>}
        {d && (
          <>
            <div className={`dkdrive${driving ? ' on' : ''}`}>
              <Icon name="car" size={26} />
              <div className="grow">
                <div className="dkname">Driving as {first(me.user.name)}</div>
                <div className="dkmeta">{driving ? `You'll get a push for every request until ${new Date(d.me.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Turn on to get a push for every new request.'}</div>
              </div>
              <Toggle label="Driving tonight" checked={driving} disabled={busy === 'drive'}
                onChange={(on) => act('drive', '/api/rides/driving', { method: 'PUT', body: { on } }, on ? "You're driving. We'll push you new requests." : 'Driving is off')} />
            </div>
            {d.drivers.length > 0 && <p className="dkhint">Driving now: {d.drivers.map((x) => first(x.name)).join(', ')}</p>}

            <DkLabel n={d.waiting.length}>Needs a ride</DkLabel>
            {d.waiting.length === 0 && <DkEmpty>Everyone's covered. Nobody needs a ride right now.</DkEmpty>}
            {d.waiting.map((r) => (
              <RideCard key={r.id} r={r} live menu={() => setMenuFor(r)}>
                <div className="dkbtns">
                  <button className="dkgo" disabled={!!busy} onClick={() => act(`t${r.id}`, `/api/rides/${r.id}/take`, {}, `${r.name} is in your car. Open My Car.`)}>
                    <Icon name="car" />{busy === `t${r.id}` ? 'Taking…' : "I'll get them"}
                  </button>
                </div>
              </RideCard>
            ))}

            {d.driving.length > 0 && (
              <>
                <DkLabel n={d.driving.length}>On the way</DkLabel>
                {d.driving.map((r) => <RideCard key={r.id} r={r} />)}
              </>
            )}
          </>
        )}
      </div>
      {menuFor && (
        <ActionSheet title={`${menuFor.name} at ${menuFor.pickup}`} onClose={() => setMenuFor(null)} options={[
          { label: 'Remove this request', destructive: true, onClick: () => act(`r${menuFor.id}`, `/api/rides/${menuFor.id}/remove`, {}, 'Request removed') },
        ]} />
      )}
    </DkPage>
  );
}

export function MyCar({ active }) {
  const { data: d, error, set } = useLive('/api/rides', active);
  const [busy, act] = useAct(set);
  const [back, setBack] = useState(null);
  const mine = d ? d.driving.filter((r) => r.mine) : [];

  return (
    <DkPage>
      <Head d={d} />
      <div className="dkbody">
        {!d && !error && <Spinner />}
        {error && !d && <DkEmpty>{error.message}</DkEmpty>}
        {d && (
          <>
            <DkLabel n={mine.length}>In my car</DkLabel>
            {mine.length === 0 && <DkEmpty>Your car is empty. Take a ride from Requests.</DkEmpty>}
            {mine.map((r) => (
              <RideCard key={r.id} r={r} live menu={() => setBack(r)}>
                <div className="dkbtns">
                  <a className="dkalt" href={mapsUrl(r.pickup)} target="_blank" rel="noopener noreferrer"><Icon name="map" />Maps</a>
                  {r.phone && <a className="dkalt" href={`tel:${r.phone}`}>Call</a>}
                  {r.phone && <a className="dkalt" href={`sms:${r.phone}`}>Text</a>}
                </div>
                <div className="dkbtns">
                  <button className="dkgo" disabled={!!busy} onClick={() => act(`d${r.id}`, `/api/rides/${r.id}/done`, {}, 'Dropped off. Nice work.')}>
                    <Icon name="check" />{busy === `d${r.id}` ? 'Saving…' : 'Dropped off'}
                  </button>
                </div>
              </RideCard>
            ))}

            {d.done.length > 0 && (
              <>
                <DkLabel n={d.done.length}>Dropped off tonight</DkLabel>
                {d.done.map((r) => (
                  <div key={r.id} className="dkcard">
                    <div className="dkcard-top">
                      <div className="grow"><div className="dkname">{r.name}</div><div className="dkmeta">{r.pickup} · {since(r.done_at)}</div></div>
                      <span className="dkchip"><Icon name="check" />{people(r.party)}</span>
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
      {back && (
        <ActionSheet title={`${back.name} at ${back.pickup}`} onClose={() => setBack(null)} options={[
          { label: "Give it back (I can't make it)", destructive: true, onClick: () => act(`b${back.id}`, `/api/rides/${back.id}/give-back`, {}, 'Back on the Requests list') },
        ]} />
      )}
    </DkPage>
  );
}

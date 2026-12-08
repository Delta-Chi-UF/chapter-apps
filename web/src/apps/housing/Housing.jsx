import React, { useState } from 'react';
import { BellButton } from '../../App.jsx';
import { api, ago, fmtStamp } from '../../lib.js';
import { Screen, Spinner, useLoad } from '../../ui.jsx';
import Edit from './Edit.jsx';
import CleaningDays from './Days.jsx';

// Housing app main tab: Cleaning. Everyone sees the live posting (every pledge class and its rooms)
// for 24 hours after it's posted. The H, Internal H and External H get Edit (worker/apps/housing/cleaning.js).
export default function Housing({ active }) {
  const { data, error, reload } = useLoad(() => api('/api/housing/cleaning'), [active]);
  const [editing, setEditing] = useState(false);
  const p = data && data.posting;
  return (
    <Screen title="Cleaning" right={<>
      {data && data.me.full && <button className="pill-btn" onClick={() => setEditing(true)}>Edit</button>}
      <BellButton />
    </>}>
      <CleaningDays active={active} />
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : !p ? (
        <div className="empty">No room assignments posted right now.</div>
      ) : (
        <>
          <div className="list-title">Room assignments</div>
          <div className="note">Posted by {p.posted_name} {ago(p.posted_at)}. Up until {fmtStamp(p.expires_at)}.</div>
          {p.classes.map((c) => (
            <React.Fragment key={c.name}>
              <div className="list-title">{c.name}</div>
              <div className="list">
                {c.rooms.length ? c.rooms.map((r) => (
                  <div key={r} className="row"><div className="grow">{r}</div></div>
                )) : <div className="row"><div className="grow sub">Nothing this time</div></div>}
              </div>
            </React.Fragment>
          ))}
        </>
      )}
      {editing && <Edit onBack={(posted) => { setEditing(false); if (posted) reload(); }} />}
    </Screen>
  );
}

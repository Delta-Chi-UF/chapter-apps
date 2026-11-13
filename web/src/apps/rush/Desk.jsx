import React, { useEffect, useState } from 'react';
import './desk.css';

// The welcome desk sign-up form a PNM opens from the QR code on his own phone. No login, no credentials.
// Labels only. Everyone fills the whole form every time; the server recognises a returning PNM.

async function shrink(file, edge, quality, maxChars) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
  }
  const scale = Math.min(1, edge / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale); c.height = Math.round(src.height * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  let q = quality, out = c.toDataURL('image/jpeg', q);
  while (out.length > maxChars && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
  return out;
}

const blank = { first_name: '', last_name: '', phone: '', instagram: '', hometown: '', high_school: '', major: '', grad_year: '', other: '' };

export default function Desk() {
  const [years, setYears] = useState(['2031', '2030', '2029']);
  const [f, setF] = useState(blank);
  const [pics, setPics] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    document.title = 'Delta Chi Rush Sign-In';
    fetch('/api/rush/desk').then((r) => r.json()).then((d) => d.grad_years && setYears(d.grad_years)).catch(() => {});
  }, []);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setError('');
    try {
      // He makes both sizes on his own phone, so no brother's phone ever resizes anything.
      setPics({ photo: await shrink(file, 800, 0.72, 880000), thumb: await shrink(file, 240, 0.7, 60000) });
    } catch { setError('That photo did not work. Try taking it again.'); }
  };

  const submit = async (e) => {
    e.preventDefault();
    const grad = f.grad_year === 'other' ? f.other.trim() : f.grad_year;
    const need = [[pics, 'Take a photo'], [f.first_name.trim().length >= 2, 'Enter your first name'], [f.last_name.trim().length >= 2, 'Enter your last name'],
      [f.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length === 10, 'Enter a 10-digit phone number'], [f.hometown.trim(), 'Enter your hometown'],
      [f.major.trim(), 'Enter your major'], [grad, 'Pick your grad year']].find(([ok]) => !ok);
    if (need) { setError(need[1]); return; }
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/rush/signup', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-dc-csrf': '1' },
        body: JSON.stringify({ ...f, grad_year: grad, ...pics }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
      setDone(true);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'No connection. Check your signal and tap Submit again.' : err.message);
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="desk"><div className="desk-card desk-head desk-done">
        <img src={pics.photo} alt="" />
        <h1>{f.first_name.trim()} {f.last_name.trim()}</h1>
        <p>You're in.</p>
      </div></div>
    );
  }

  const text = (key, label, props = {}) => (
    <div className="desk-card">
      <label htmlFor={key}>{label}{props.required !== false && <span className="req"> *</span>}</label>
      <input id={key} value={f[key]} onChange={set(key)} placeholder="Your answer" autoComplete="off" {...props} required={undefined} />
    </div>
  );

  return (
    <form className="desk" onSubmit={submit} noValidate>
      <div className="desk-card desk-head"><h1>Delta Chi Rush</h1><p className="req">* Required</p></div>
      <div className="desk-card">
        <label>Photo<span className="req"> *</span></label>
        {pics && <img className="desk-photo" src={pics.photo} alt="" />}
        <label className="desk-file">{pics ? 'Retake photo' : 'Take a photo'}<input type="file" accept="image/*" capture="user" onChange={pick} hidden /></label>
      </div>
      {text('first_name', 'First name', { autoCapitalize: 'words' })}
      {text('last_name', 'Last name', { autoCapitalize: 'words' })}
      {text('phone', 'Phone number', { type: 'tel', inputMode: 'tel' })}
      {text('instagram', 'Instagram', { required: false, autoCapitalize: 'none', autoCorrect: 'off' })}
      {text('hometown', 'Hometown', { autoCapitalize: 'words' })}
      {text('high_school', 'High school', { required: false, autoCapitalize: 'words' })}
      {text('major', 'Major', { autoCapitalize: 'words' })}
      <div className="desk-card">
        <label>Graduation year<span className="req"> *</span></label>
        {[...years, 'other'].map((y) => (
          <label key={y} className="desk-radio">
            <input type="radio" name="grad" checked={f.grad_year === y} onChange={() => setF({ ...f, grad_year: y })} />
            {y === 'other' ? <>Other:<input value={f.other} onChange={set('other')} onFocus={() => setF({ ...f, grad_year: 'other' })} inputMode="numeric" /></> : y}
          </label>
        ))}
      </div>
      {error && <div className="desk-error">{error}</div>}
      <button className="desk-submit" disabled={busy}>{busy ? 'Sending…' : 'Submit'}</button>
    </form>
  );
}

import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, hapticSwitch, isIOS } from './lib.js';
import './styles.css';
import './native.css';

applyTheme();
// The hidden native switch behind iPhone haptics must be on the page before the first tap.
if (isIOS) hapticSwitch();

// iOS only applies :active styles when a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// The welcome desk sign-up form is public: a PNM opens it from the QR code with no account.
if (location.pathname === '/desk') import('./apps/rush/Desk.jsx').then((m) => createRoot(document.getElementById('root')).render(<m.default />));
// The ride request form is public too: anyone who needs a ride opens /ride.
else if (location.pathname === '/ride') import('./apps/rides/RideForm.jsx').then((m) => createRoot(document.getElementById('root')).render(<m.default />));
else createRoot(document.getElementById('root')).render(<App />);

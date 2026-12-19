// Renders the app icons from SVG. Run: npm run icons
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const out = 'web/public/icons';
mkdirSync(out, { recursive: true });

const art = `
  <rect x="96" y="112" width="320" height="300" rx="44" fill="#fff"/>
  <path d="M96 156a44 44 0 0 1 44-44h232a44 44 0 0 1 44 44v40H96z" fill="#F3D9A4"/>
  <rect x="168" y="80" width="26" height="64" rx="13" fill="#7A0A1C"/>
  <rect x="318" y="80" width="26" height="64" rx="13" fill="#7A0A1C"/>
  <path fill-rule="evenodd" fill="#C8102E" d="M128 378L186 236L244 378Z M156 354L186 282L216 354Z"/>
  <path stroke="#C8102E" stroke-width="28" d="M276 238L382 378M382 238L276 378"/>`;

// Resources tile: a page with a magnifying glass.
const resourcesArt = `
  <rect x="118" y="84" width="236" height="300" rx="34" fill="#fff"/>
  <rect x="158" y="146" width="156" height="22" rx="11" fill="#F3D9A4"/>
  <rect x="158" y="196" width="120" height="22" rx="11" fill="#F3D9A4"/>
  <rect x="158" y="246" width="80" height="22" rx="11" fill="#F3D9A4"/>
  <circle cx="318" cy="314" r="72" fill="#fff" stroke="#7A0A1C" stroke-width="30"/>
  <path stroke="#7A0A1C" stroke-width="34" stroke-linecap="round" d="M370 366L420 416"/>`;

// Dodgebeer tile: a beer mug with a ball flying at it.
const dodgebeerArt = `
  <path d="M352 236h28a46 46 0 0 1 46 46v52a46 46 0 0 1-46 46h-28" fill="none" stroke="#fff" stroke-width="30"/>
  <rect x="150" y="196" width="214" height="232" rx="30" fill="#fff"/>
  <path fill="#F3D9A4" d="M136 214c-10-40 22-74 60-66 14-34 66-44 94-16 34-18 80 6 80 48 14 6 12 34-8 34H156c-12 0-18-0-20 0z"/>
  <rect x="196" y="256" width="24" height="134" rx="12" fill="#F3D9A4"/>
  <rect x="294" y="256" width="24" height="134" rx="12" fill="#F3D9A4"/>
  <circle cx="112" cy="356" r="46" fill="#7A0A1C"/>
  <path stroke="#fff" stroke-width="12" stroke-linecap="round" d="M30 300h34M22 340h28M34 380h24" opacity=".85"/>`;

// Delta Die tile: a tilted die showing five.
const deltadieArt = `
  <g transform="rotate(-12 256 256)">
    <rect x="116" y="116" width="280" height="280" rx="56" fill="#fff"/>
    <circle cx="186" cy="186" r="26" fill="#7A0A1C"/><circle cx="326" cy="186" r="26" fill="#7A0A1C"/>
    <circle cx="256" cy="256" r="26" fill="#C8102E"/>
    <circle cx="186" cy="326" r="26" fill="#7A0A1C"/><circle cx="326" cy="326" r="26" fill="#7A0A1C"/>
  </g>`;

// Hub icon: just the letters. The calendar art lives on as the Calendar app's tile.
const hubArt = `
  <path fill="none" stroke="#fff" stroke-width="44" stroke-linejoin="miter" d="M80 370L162 170L244 370Z"/>
  <path stroke="#fff" stroke-width="46" stroke-linecap="square" d="M306 160L432 356M432 160L306 356"/>`;

// Rush: a PNM with a star.
const rushArt = `<circle cx="256" cy="190" r="70" fill="#fff"/><path d="M126 408a130 130 0 01260 0z" fill="#fff"/><path d="M392 96l14 30 32 4-23 23 6 32-29-16-29 16 6-32-23-23 32-4z" fill="#fff"/>`;
// Housing: a house with a door.
// Pool tile: an 8-ball with a cue.
const poolArt = `<rect x="300" y="60" width="26" height="250" rx="13" fill="#F3D9A4" transform="rotate(40 313 185)"/><circle cx="236" cy="290" r="150" fill="#fff"/><circle cx="236" cy="290" r="70" fill="#7A0A1C"/><circle cx="236" cy="263" r="20" fill="none" stroke="#fff" stroke-width="14"/><circle cx="236" cy="314" r="25" fill="none" stroke="#fff" stroke-width="14"/>`;

const housingArt = `<path d="M256 96L90 236h42v176h248V236h42z" fill="#fff" stroke="#fff" stroke-width="20" stroke-linejoin="round"/><rect x="218" y="300" width="76" height="112" rx="10" fill="#7A0A1C"/><rect x="306" y="120" width="40" height="80" fill="#fff"/><rect x="164" y="264" width="44" height="44" rx="6" fill="#F3D9A4"/><rect x="304" y="264" width="44" height="44" rx="6" fill="#F3D9A4"/>`;
// Announcements tile: a megaphone with sound lines.
const announceArt = `<path d="M118 220h60l150-88v248l-150-88h-60a24 24 0 0 1-24-24v-24a24 24 0 0 1 24-24z" fill="#fff" stroke="#fff" stroke-width="16" stroke-linejoin="round"/><path d="M150 300l24 92h44l-18-92z" fill="#F3D9A4"/><path d="M372 206q34 50 0 100M404 170q62 86 0 172" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/>`;
// Requests tile: a receipt with a check mark.
const requestsArt = `<path d="M150 84h212v344l-35-24-35 24-36-24-35 24-36-24-35 24z" fill="#fff"/><rect x="190" y="140" width="132" height="20" rx="10" fill="#F3D9A4"/><rect x="190" y="186" width="96" height="20" rx="10" fill="#F3D9A4"/><path d="M200 290l40 40 80-86" fill="none" stroke="#7A0A1C" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>`;
// Money tile: a bill with a dollar sign (Dec 2026, split from Requests).
const moneyArt = `<rect x="86" y="150" width="340" height="212" rx="34" fill="#fff"/><circle cx="256" cy="256" r="64" fill="#F3D9A4"/>
  <path d="M256 210v92M282 228h-34a17 17 0 0 0 0 34h16a17 17 0 0 1 0 34h-36" fill="none" stroke="#7A0A1C" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="140" cy="256" r="14" fill="#F3D9A4"/><circle cx="372" cy="256" r="14" fill="#F3D9A4"/>`;
// Concerns tile: a speech bubble with a flag (forms to the G).
const concernsArt = `<path d="M124 112h264a40 40 0 0 1 40 40v168a40 40 0 0 1-40 40H236l-80 64v-64h-32a40 40 0 0 1-40-40V152a40 40 0 0 1 40-40z" fill="#fff"/>
  <path d="M214 322V178M214 180h96l-22 34 22 34h-96" fill="#F3D9A4" stroke="#7A0A1C" stroke-width="22" stroke-linejoin="round" stroke-linecap="round"/>`;
const treeArt = `<path d="M256 150v70M256 220H150v64M256 220h106v64M150 334v40M106 374h88M362 334v40M318 374h88" fill="none" stroke="#F3D9A4" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="120" r="44" fill="#fff"/><circle cx="150" cy="300" r="38" fill="#fff"/><circle cx="362" cy="300" r="38" fill="#fff"/><circle cx="106" cy="400" r="26" fill="#fff"/><circle cx="194" cy="400" r="26" fill="#fff"/><circle cx="318" cy="400" r="26" fill="#fff"/><circle cx="406" cy="400" r="26" fill="#fff"/>`;
// Rides tile: a car seen from the front.
const ridesArt = `<path d="M150 250l34-82a36 36 0 0 1 33-22h78a36 36 0 0 1 33 22l34 82" fill="none" stroke="#fff" stroke-width="30" stroke-linejoin="round"/>
  <rect x="110" y="240" width="292" height="120" rx="36" fill="#fff"/>
  <rect x="138" y="340" width="58" height="74" rx="20" fill="#fff"/><rect x="316" y="340" width="58" height="74" rx="20" fill="#fff"/>
  <circle cx="176" cy="298" r="24" fill="#F3D9A4"/><circle cx="336" cy="298" r="24" fill="#F3D9A4"/>
  <rect x="226" y="286" width="60" height="22" rx="11" fill="#7A0A1C"/>`;
// Late Plate tile: a plate with a fork and knife.
const plateArt = `<circle cx="256" cy="266" r="118" fill="#fff"/><circle cx="256" cy="266" r="72" fill="none" stroke="#F3D9A4" stroke-width="16"/>
  <path d="M92 140v66a22 22 0 0 0 44 0v-66M114 140v250" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"/>
  <path d="M412 390V140c-30 18-42 60-42 112h42" fill="#fff" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>`;
const icon = (scale = 1, inner = hubArt) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D9213F"/><stop offset="1" stop-color="#A50C25"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#g)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${inner}</g></svg>`);

const badge = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <path fill-rule="evenodd" fill="#fff" d="M10 84L30 20L50 84Z M22 74L30 46L38 74Z"/>
  <path stroke="#fff" stroke-width="10" d="M56 22L88 82M88 22L56 82"/></svg>`);

await Promise.all([
  sharp(icon()).resize(512).png().toFile(`${out}/icon-512.png`),
  sharp(icon()).resize(192).png().toFile(`${out}/icon-192.png`),
  sharp(icon()).resize(180).png().toFile(`${out}/apple-touch-icon.png`),
  sharp(icon(0.78)).resize(512).png().toFile(`${out}/icon-maskable-512.png`),
  sharp(badge).resize(96).png().toFile(`${out}/badge-96.png`),
  sharp(icon(1, art)).resize(180).png().toFile(`${out}/app-calendar.png`),
  sharp(icon(1, resourcesArt)).resize(180).png().toFile(`${out}/app-resources.png`),
  sharp(icon(1, dodgebeerArt)).resize(180).png().toFile(`${out}/app-dodgebeer.png`),
  sharp(icon(1, deltadieArt)).resize(180).png().toFile(`${out}/app-deltadie.png`),
  sharp(icon(1, rushArt)).resize(180).png().toFile(`${out}/app-rush.png`),
  sharp(icon(1, housingArt)).resize(180).png().toFile(`${out}/app-housing.png`),
  sharp(icon(1, poolArt)).resize(180).png().toFile(`${out}/app-pool.png`),
  sharp(icon(1, announceArt)).resize(180).png().toFile(`${out}/app-announce.png`),
  sharp(icon(1, requestsArt)).resize(180).png().toFile(`${out}/app-requests.png`),
  sharp(icon(1, moneyArt)).resize(180).png().toFile(`${out}/app-money.png`),
  sharp(icon(1, concernsArt)).resize(180).png().toFile(`${out}/app-concerns.png`),
  sharp(icon(1, treeArt)).resize(180).png().toFile(`${out}/app-tree.png`),
  sharp(icon(1, ridesArt)).resize(180).png().toFile(`${out}/app-rides.png`),
  sharp(icon(1, plateArt)).resize(180).png().toFile(`${out}/app-lateplate.png`),
]);
console.log('Icons written to', out);

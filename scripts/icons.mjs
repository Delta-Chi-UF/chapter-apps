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

// Hub icon: just the letters. The calendar art lives on as the Calendar app's tile.
const hubArt = `
  <path fill="none" stroke="#fff" stroke-width="44" stroke-linejoin="miter" d="M80 370L162 170L244 370Z"/>
  <path stroke="#fff" stroke-width="46" stroke-linecap="square" d="M306 160L432 356M432 160L306 356"/>`;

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
]);
console.log('Icons written to', out);

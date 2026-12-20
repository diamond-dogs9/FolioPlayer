// Themes: Black (the original), White, and up to ten Custom presets made from three colours (ten is the limit).
// The choice lives in localStorage so it is applied before anything is drawn (no flash).
// The pointer is FolioPlayer's own, drawn in the theme's colours.

const KEY = 'folio.theme';
export const MAX_CUSTOM = 10;
export const BASE = {
  black: { ground: '#141415', text: '#E6E6E3', accent: '#A9BDAE' },
  white: { ground: '#F5F4F0', text: '#1B1B1D', accent: '#4C6B55' },
};
const HEX = /^#[0-9a-f]{6}$/i;
const cleanPreset = p => (p && HEX.test(p.ground) && HEX.test(p.text) && HEX.test(p.accent)
  ? { name: String(p.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Custom', ground: p.ground.toLowerCase(), text: p.text.toLowerCase(), accent: p.accent.toLowerCase() }
  : null);

export function loadTheme() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { s = null; }
  const customs = Array.from({ length: MAX_CUSTOM }, (_, i) => cleanPreset(s?.customs?.[i]));
  let mode = ['black', 'white', 'custom'].includes(s?.mode) ? s.mode : 'black';
  let slot = Number.isInteger(s?.slot) && s.slot >= 0 && s.slot < MAX_CUSTOM ? s.slot : 0;
  if (mode === 'custom' && !customs[slot]) mode = 'black';
  return { mode, slot, customs };
}
export const saveTheme = st => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };

// ---------- colour helpers ----------
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
export const isLight = h => lum(h) > 0.4;
// A whole theme from one accent: a deep ground of that colour and a pale text of it
export function fromAccent(accent) {
  return { ground: mix(accent, '#000000', 0.86), text: mix(accent, '#ffffff', 0.9), accent: contrast(accent, mix(accent, '#000000', 0.86)) < 3 ? mix(accent, '#ffffff', 0.35) : accent };
}

export function colorsOf(st) {
  if (st.mode === 'custom' && st.customs[st.slot]) return st.customs[st.slot];
  return BASE[st.mode] || BASE.black;
}

// ---------- the pointer ----------
let cursorUrls = [];
function cursors(c) {
  cursorColors = c;
  if (!dprWatch) watchScale();
  const g = c.ground, t = c.text, a = c.accent;
  const arrow = (fill, extra) => `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26" shape-rendering="geometricPrecision"><path d="M5.5 3.6v15.6c0 .7.8 1 1.3.6l3.5-3.2 2.7 5.6c.2.5.8.7 1.3.5l1.7-.8c.5-.2.7-.8.4-1.3l-2.7-5.5 4.8-.3c.7 0 1-.9.5-1.3L6.8 3c-.5-.5-1.3-.1-1.3.6z" fill="${fill}" stroke="${g}" stroke-width="1.5" stroke-linejoin="round"/>${extra}</svg>`;
  // the arrow carries a small accent dot, the "now playing" mark; over something you can press it gains a ring
  const def = arrow(t, `<circle cx="19.5" cy="20" r="2.4" fill="${a}" stroke="${g}" stroke-width="1.3"/>`);
  const hand = arrow(t, `<circle cx="19.5" cy="20" r="4.6" fill="none" stroke="${g}" stroke-width="3.6"/><circle cx="19.5" cy="20" r="4.6" fill="none" stroke="${a}" stroke-width="1.8"/><circle cx="19.5" cy="20" r="1.6" fill="${a}"/>`);
  const old = cursorUrls;
  cursorUrls = [def, hand].map(svg => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
  const r = document.documentElement.style;
  r.setProperty('--cur', `url("${cursorUrls[0]}") 6 4, default`);
  r.setProperty('--cur-hand', `url("${cursorUrls[1]}") 6 4, pointer`);
  setTimeout(() => old.forEach(u => URL.revokeObjectURL(u)), 1000);
  sharpen(cursorUrls, ++cursorTurn);
}
// A browser draws an SVG pointer once at 1x and then scales it to the screen, so on a scaled display
// (125%, 150%, 200%) the dot and ring came out blocky, most visibly on White. The pointer is also
// drawn here, smoothed, at 1x, 2x and 3x, and the screen picks the size it needs.
let cursorTurn = 0, cursorPngs = [], cursorColors = null;
// Windows scales a pointer image that does not match the screen, and that scaling left blocky edges
// and a faint box. The pointer is also drawn at the screen's exact scale (1.25x, 1.5x, …), so it is
// shown pixel for pixel; it is drawn again when the window moves to a screen with another scale.
const SCALES = () => [...new Set([1, 2, 3, Math.round((devicePixelRatio || 1) * 100) / 100])].sort((a, b) => a - b);
let dprWatch = null;
function watchScale() {
  dprWatch?.removeEventListener('change', onScale);
  dprWatch = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`);
  dprWatch.addEventListener('change', onScale);
}
function onScale() { watchScale(); if (cursorColors) cursors(cursorColors); }
async function sharpen(urls, turn) {
  try {
    const sets = await Promise.all(urls.map(async u => {
      const img = new Image();
      img.src = u;
      await img.decode();
      return Promise.all(SCALES().map(k => new Promise(res => {
        const cv = document.createElement('canvas');
        cv.width = cv.height = Math.round(26 * k);
        const g = cv.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(b => res(b ? URL.createObjectURL(b) : null), 'image/png');
      })));
    }));
    if (turn !== cursorTurn || sets.some(s => s.includes(null))) { sets.flat().forEach(u => u && URL.revokeObjectURL(u)); return; }
    const set = s => `image-set(${SCALES().map((k, i) => `url("${s[i]}") ${k}x`).join(', ')})`;
    const r = document.documentElement.style;
    if (!CSS.supports('cursor', `${set(sets[0])} 6 4, default`)) { sets.flat().forEach(u => URL.revokeObjectURL(u)); return; }
    r.setProperty('--cur', `${set(sets[0])} 6 4, default`);
    r.setProperty('--cur-hand', `${set(sets[1])} 6 4, pointer`);
    const old = cursorPngs;
    cursorPngs = sets.flat();
    setTimeout(() => old.forEach(u => URL.revokeObjectURL(u)), 1000);
  } catch { /* the SVG pointer stays */ }
}

// ---------- applying ----------
export function applyTheme(st) {
  const root = document.documentElement;
  const c = colorsOf(st);
  root.dataset.theme = st.mode;
  const custom = st.mode === 'custom';
  for (const [k, v] of [['--ground', c.ground], ['--text', c.text], ['--sage', c.accent]]) custom ? root.style.setProperty(k, v) : root.style.removeProperty(k);
  if (custom) {
    root.style.setProperty('--on-accent', contrast(c.accent, '#141415') >= contrast(c.accent, '#ffffff') ? '#141415' : '#ffffff');
    root.style.colorScheme = isLight(c.ground) ? 'light' : 'dark';
  } else { root.style.removeProperty('--on-accent'); root.style.removeProperty('color-scheme'); }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.ground);
  if (!COARSE) cursors(c);   // the drawn cursors only matter where there is a mouse
  window.dispatchEvent(new CustomEvent('folio-theme', { detail: c }));
}

// Every theme sweeps in on a diagonal from the top-left corner, the new colours over the old.
// The animations are cancelled when the change is done: left in place (fill: forwards) they stayed
// on the page and froze the next change, so light, dark, light again showed no movement at all.
let running = null;
// touch screens, where there is no pointer to draw and where the cheapest theme change is the right one
const COARSE = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
export function switchTheme(st, from, during) {
  saveTheme(st);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduce) { applyTheme(st); during?.(); return Promise.resolve(); }
  running?.skipTransition();       // a second change while one is moving: finish the first at once
  const root = document.documentElement;
  const vt = document.startViewTransition(() => { applyTheme(st); during?.(); });
  running = vt;
  let anim = null;
  vt.ready.then(() => {
    // fill: forwards holds the last frame until the transition ends; without it the old page showed for a frame.
    // Phones and touch screens cross-fade instead (opacity runs on the compositor; the diagonal clip was
    // redrawn by the page on every frame, which is what made some theme changes stutter there).
    anim = COARSE
      ? root.animate({ opacity: [0, 1] }, { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards', pseudoElement: '::view-transition-new(root)' })
      : root.animate({ clipPath: ['polygon(0 0, 0 0, 0 0)', 'polygon(0 0, 220% 0, 0 220%)'] },
        { duration: 640, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => {});
  return vt.finished.catch(() => {}).finally(() => { anim?.cancel(); if (running === vt) running = null; });
}

// The website (the download page in a browser tab) always wears the default Black: the theme belongs to the
// app, and the app and the site share this browser's storage. The app is the Android app, an installed
// window, or Firefox's or the local preview's app mode; app.js puts the saved theme on when the app starts.
const DISPLAY = ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen'];
const inApp = () => {
  try {
    return !!window.Capacitor?.isNativePlatform?.() || DISPLAY.some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true
      || localStorage.getItem('folio.ffapp') === '1' || localStorage.getItem('folio.preview') === '1';
  } catch { return true; }
};
export const SITE_THEME = { mode: 'black', slot: 0, customs: [] };
export let onSite = !inApp();

// Apply at once, when this module loads, before the first frame
applyTheme(onSite ? SITE_THEME : loadTheme());
export function appTheme() { if (onSite) { onSite = false; applyTheme(loadTheme()); } }

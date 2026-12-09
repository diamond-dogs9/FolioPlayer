// Themes: Black (the original), White, and up to three Custom presets made from three colours.
// The choice lives in localStorage so it is applied before anything is drawn (no flash).
// The pointer is FolioPlayer's own, drawn in the theme's colours.

const KEY = 'folio.theme';
export const MAX_CUSTOM = 3;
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
  const g = c.ground, t = c.text, a = c.accent;
  const arrow = (fill, extra) => `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><path d="M5.5 3.6v15.6c0 .7.8 1 1.3.6l3.5-3.2 2.7 5.6c.2.5.8.7 1.3.5l1.7-.8c.5-.2.7-.8.4-1.3l-2.7-5.5 4.8-.3c.7 0 1-.9.5-1.3L6.8 3c-.5-.5-1.3-.1-1.3.6z" fill="${fill}" stroke="${g}" stroke-width="1.5" stroke-linejoin="round"/>${extra}</svg>`;
  // the arrow carries a small accent dot, the "now playing" mark; over something you can press it gains a ring
  const def = arrow(t, `<circle cx="19.5" cy="20" r="2.4" fill="${a}" stroke="${g}" stroke-width="1.3"/>`);
  const hand = arrow(t, `<circle cx="19.5" cy="20" r="4.6" fill="none" stroke="${g}" stroke-width="3.6"/><circle cx="19.5" cy="20" r="4.6" fill="none" stroke="${a}" stroke-width="1.8"/><circle cx="19.5" cy="20" r="1.6" fill="${a}"/>`);
  cursorUrls.forEach(u => URL.revokeObjectURL(u));
  cursorUrls = [def, hand].map(svg => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
  const r = document.documentElement.style;
  r.setProperty('--cur', `url("${cursorUrls[0]}") 6 4, default`);
  r.setProperty('--cur-hand', `url("${cursorUrls[1]}") 6 4, pointer`);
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
  cursors(c);
  window.dispatchEvent(new CustomEvent('folio-theme', { detail: c }));
}

// Each target has its own entrance. White grows out of the point you pressed like light coming on;
// Black closes in on that point like a light going out; a Custom preset sweeps in from the corner.
export function switchTheme(st, from, during) {
  saveTheme(st);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduce) { applyTheme(st); during?.(); return Promise.resolve(); }
  const root = document.documentElement;
  const x = from?.x ?? innerWidth / 2, y = from?.y ?? innerHeight / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const kind = st.mode === 'white' ? 'light' : st.mode === 'black' ? 'dark' : 'sweep';
  root.classList.add('vt-' + kind);
  const vt = document.startViewTransition(() => { applyTheme(st); during?.(); });
  vt.ready.then(() => {
    const ease = 'cubic-bezier(.22, 1, .36, 1)';
    // fill: forwards keeps the last frame until the transition ends; without it the old page showed again for a frame
    const opt = (duration, easing, which) => ({ duration, easing, fill: 'forwards', pseudoElement: `::view-transition-${which}(root)` });
    if (kind === 'light') root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, opt(560, ease, 'new'));
    else if (kind === 'dark') root.animate({ clipPath: [`circle(${R}px at ${x}px ${y}px)`, `circle(0px at ${x}px ${y}px)`] }, opt(520, 'cubic-bezier(.55, 0, .45, 1)', 'old'));
    else root.animate({ clipPath: ['polygon(0 0, 0 0, 0 0)', 'polygon(0 0, 220% 0, 0 220%)'] }, opt(600, ease, 'new'));
  }).catch(() => {});
  return vt.finished.finally(() => root.classList.remove('vt-' + kind));
}

// Apply at once, when this module loads, before the first frame
applyTheme(loadTheme());

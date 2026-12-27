import { loadTheme, switchTheme, applyTheme, appTheme, onSite, SITE_THEME, colorsOf, contrast, fromAccent, MAX_CUSTOM, BASE } from './theme.js'; // first: the theme is set before anything is drawn
import { db } from './FolioEngine/db.js';
import { lib, forgetCover, loadCached, setRoot, scanRoot, addFiles, coverUrl, permission, stats, supportsFolders, folderMode, sessionRoot, rebuild, search, searchAll, setSearchRomanizer, saveTagEdit, resetTagEdit, forgetBefore, byName, EDITABLE, splitArtists } from './FolioEngine/library.js';
import { artistInfo, cachedArtist, setArtistPhoto, findRecordings, releaseCover } from './FolioEngine/online.js';
import { tokenize, wordTimes, wordState } from './FolioEngine/karaoke.js';
import * as listens from './FolioEngine/history.js';
import { TARGETS, supported, base, quickSource, sourceOf, pairState, songState, prepareSong, translate, download as downloadPair } from './FolioEngine/translate.js';
import { closeSong, reopen, refreshInfo, dropFromQueue, upNextIndex, player, play, toggle, next, prev, seek, playAlbum, playQueue, restore, setFades, setOption, addToQueue, playNext, removeAt, moveItem, jumpTo, clearUpNext, setShuffle, setRepeat } from './FolioEngine/player.js';
import { parseLyrics, isAudio } from './FolioEngine/meta.js';
import { sfx, setSoundsEnabled, setTouchFeedback } from './sounds.js';
import { icon } from './icons.js';
import { loudness, cachedLoudness, shape } from './FolioEngine/peaks.js';
import { lyricLang, romanize, romanizeText, loadTokenizer, dictionaryCached, dictionaryLoaded, LANGS, PACKS, langLabel, packOnDevice, downloadPack, removePack, openPinyinIfPresent, NeedsPack } from './FolioEngine/romaji.js';
import * as files from './FolioEngine/files.js';
import { dropLyrics, undoDrop, hiddenList, unhide, allSaved, dropByKey } from './FolioEngine/lyrics.js';
import { resolveLyrics, saveLyrics, removeLyrics, findOnline, getExact, preview, savedCount, exportLyrics, importLyrics, getOffset, setOffset } from './FolioEngine/lyrics.js';
import { LIMITS, PlaylistError, playlists, createPlaylist, renamePlaylist, addToPlaylist, removeFromPlaylist, movePlaylistItem, deletePlaylist, setPlaylistImage, clearPlaylistImage, playlistImageUrl, playlistImageNow } from './FolioEngine/playlists.js';
import { audio, ensure as ensureAudio, BANDS, BAND_LABELS, MAX_DB, PRESETS, GROUPS, setEq, usePreset, setBand, savePreset, deletePreset, presetName, setMode, setPeqBand, addPeqBand, removePeqBand, importEq, exportEq, curveNow, FREQS, PEQ_MAX, PEQ_TYPES, hasGain, setConcert, exportState, importState, VENUES, rates, eqNow } from './FolioEngine/audio.js';
import { NATIVE, setGround, touchFeedback, appInfo, watchPhoneMusic, phoneMusicSignature, nativeRoot, musicAccess, excludedFolders, setExcluded, phoneFolders, phoneFolderTree, refreshPhoneFolders } from './FolioEngineM/music.js';
import { installTranslator } from './FolioEngineM/translate.js';
import { meter, measure, results as frameResults, line as frameLine, report as frameReport } from './FolioEngineM/frames.js';
installTranslator();   // Android: the phone's translator, before anything asks whether there is one

// ---------- motion: two named curves, no plugins ----------
const gsap = window.gsap;
gsap.registerEase('cozy', gsap.parseEase('power3.out'));     // long, unhurried settle
gsap.registerEase('drift', gsap.parseEase('power2.out'));    // things leaving go at once, then settle
// Start a motion once the page has drawn what it just built (two frames later). On Android the
// WebView drops frames while its page is busy, so building first and moving after keeps the motion
// itself clean; the wait is about 15-35 ms.
// Is a big motion running (Now Playing, ImConcert, a sheet or a panel)? Work that can wait (pictures,
// the clock, the progress) waits for it: on Android every change to the page during a motion costs frames.
let glides = 0;
const moving = () => { try { return glides > 0 || !!scene.tw; } catch { return glides > 0; } };   // (scene is declared further down)
const whenStill = fn => { const go = () => (moving() ? setTimeout(go, 60) : fn()); go(); };
const afterPaint = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
// the same curves for the browser's own animations (Web Animations), which run on the compositor
const CSS_EASE = { cozy: 'cubic-bezier(.215, .61, .355, 1)', drift: 'cubic-bezier(.25, .46, .45, .94)', 'power2.inOut': 'cubic-bezier(.455, .03, .515, .955)', 'power2.in': 'cubic-bezier(.55, .085, .68, .53)' };
gsap.defaults({ ease: 'cozy', duration: 0.8 });
gsap.config({ nullTargetWarn: false, force3D: false });
// force3D off: GSAP's default moves an element on its own GPU layer during a tween and drops the layer
// at the end, which re-draws the text and snaps it to whole pixels: the "settling" nudge and the slight
// change of brightness in the last frame. Painted in place, the last frame is the frame that stays.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const applyMotion = () => gsap.globalTimeline.timeScale(reduceMotion.matches ? 40 : 1);
applyMotion();
reduceMotion.addEventListener?.('change', applyMotion);

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const layer = $('#layer');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = n => String(n).padStart(2, '0');
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`; };
const mins = s => Math.max(1, Math.round((s || 0) / 60));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const khz = sr => { const k = sr / 1000; return Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, ''); };
const res = x => (x.bitDepth && x.sampleRate ? `${x.bitDepth}/${khz(x.sampleRate)}` : x.sampleRate ? `${khz(x.sampleRate)} kHz` : '');
const hiRes = x => (x.bitDepth || 0) > 16 || (x.sampleRate || 0) > 48000;
const size = b => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB');
const DISPLAY_MODES = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];
const isStandalone = () => DISPLAY_MODES.some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;

// Interface size: one zoom for the whole UI, so every proportion scales together
const UI_SIZES = { small: 0.9, medium: 1, large: 1.12 };
const uiSize = () => (UI_SIZES[localStorage.getItem('folio.size')] ? localStorage.getItem('folio.size') : 'medium');
// The whole stylesheet is in rem, so the root font size scales every size while the layout still fits the screen
// Very wide windows (2560 px across and the like) grow a little too, so the page does not turn into small
// islands in a sea of empty space; up to 1920 px nothing changes
const wideScale = () => (matchMedia('(pointer: fine)').matches ? Math.min(1.2, Math.max(1, innerWidth / 2133)) : 1);
addEventListener('folio-frames', () => { const row = document.querySelector('.fmeter'); if (row) row.outerHTML = frameMeterRow(); });
function applyUiSize(key = uiSize()) { const f = UI_SIZES[key] * wideScale(); document.documentElement.style.fontSize = Math.abs(f - 1) < 0.001 ? '' : `${(16 * f).toFixed(2)}px`; }
applyUiSize();
{ let t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { const before = document.documentElement.style.fontSize; applyUiSize(); if (document.documentElement.style.fontSize !== before) dispatchEvent(new Event('resize')); }, 150); }); }

const settings = { sounds: true, fades: true, gapless: true, replaygain: true, drop: true, dedupe: true, autoLyrics: false, termsAccepted: false,
  artistInfo: true, translate: false, latin: true, translateTo: (navigator.language || '').toLowerCase().startsWith('id') ? 'id' : 'en', immersive: false, imLyrics: false,
  audio: null, concertLast: 'hall', haptics: true, awake: false, navBar: null, duration: 'wave' };
// Android: every interface sound can also be felt; a press is a light tap, a hold a firmer one
const FEEL = { tap: 'tap', nav: 'tap', skip: 'tap', open: 'tap', close: 'tap', soft: 'tap', toggle: 'confirm', play: 'confirm', done: 'confirm', chime: 'confirm', error: 'reject' };
const feel = kind => { if (NATIVE && settings.haptics !== false) touchFeedback(kind); };
setTouchFeedback(name => { if (FEEL[name]) feel(FEEL[name]); });
// a long press shows a menu: it is felt as a hold
let pressedLong = 0;
// phones: a hairline under the page title once the page has scrolled under it
document.addEventListener('scroll', e => { const m = e.target; if (m?.classList?.contains('main')) m.classList.toggle('scrolled', m.scrollTop > 4); }, true);
document.addEventListener('contextmenu', () => { pressedLong = performance.now(); }, true);
const isMobile = matchMedia('(max-width: 760px)');

// Touch screens: a tap leaves the browser's :hover on whatever was touched until the next tap somewhere
// else, so a button that had just been turned off still looked lit. Where there is no real pointer, the
// :hover rules are taken out of the style sheets once; everything else in those rules stays.
function dropTouchHover() {
  if (!matchMedia('(hover: none)').matches) return;
  const split = sel => { const out = []; let depth = 0, cur = ''; for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()).filter(Boolean); };
  const walk = list => {
    for (let i = list.cssRules.length - 1; i >= 0; i--) {
      const r = list.cssRules[i];
      if (r.cssRules && !(r instanceof CSSStyleRule)) { walk(r); continue; }
      if (!(r instanceof CSSStyleRule) || !r.selectorText.includes(':hover')) continue;
      const keep = split(r.selectorText).filter(x => !x.includes(':hover'));
      if (keep.length) r.selectorText = keep.join(', '); else list.deleteRule(i);
    }
  };
  for (const sheet of document.styleSheets) { try { walk(sheet); } catch { /* another origin's sheet */ } }
}
dropTouchHover();
const saveSettings = () => db.set('kv', 'settings', { ...settings });

// Preview the installed app in a normal tab: open with ?app (and ?web to go back)
const qs = new URLSearchParams(location.search);
// Android app (Capacitor): the web files ship inside the APK, so it always counts as installed
// Android plays through the phone's own player for now: the equaliser and ImConcert are computer-only
document.documentElement.classList.toggle('native', NATIVE);
const LOCAL = !NATIVE && ['localhost', '127.0.0.1'].includes(location.hostname);
if (!LOCAL) localStorage.removeItem('folio.preview');
else if (qs.has('app')) localStorage.setItem('folio.preview', '1');
else if (qs.has('web')) localStorage.removeItem('folio.preview');
// The player exists only in the installed app. A browser tab always shows the install page.
// Phones use the Android app. A phone browser, or a phone PWA installed before the app existed, gets the download page.
const PHONE = navigator.userAgentData?.mobile ?? /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
// The Android download always points at the newest build: every deploy, and every published APK,
// writes its tag into /js/android.json. Until it is read, the button opens the Releases list.
const RELEASES_URL = 'https://github.com/diamond-dogs9/FolioPlayer/releases';
const ANDROID_TAG_RE = /^v\d+\.\d+\.\d+(-nightly\.\d{1,2}|-\d{1,2})?$/;
async function newestAndroid() {
  try {
    const r = await fetch('/js/android.json', { cache: 'no-store' });
    const { tag } = r.ok ? await r.json() : {};
    return ANDROID_TAG_RE.test(tag || '') ? tag : '';
  } catch { return ''; }
}
// "v3.0.0 on GitHub"; an older test build (a nightly) still says so
const androidLabel = tag => {
  const m = tag.match(/^v(\d+\.\d+\.\d+)(?:-nightly\.(\d+))?/);
  return m ? `v${m[1]}${m[2] ? ` nightly ${m[2]}` : ''} on GitHub` : 'Download from GitHub';
};
// Firefox has no install event and its web apps do not report a display mode, so there the player runs in
// the tab (or a Firefox web app window) once you choose to open it
const FIREFOX = /firefox\//i.test(navigator.userAgent);
const installed = () => NATIVE || (isStandalone() && !PHONE) || (FIREFOX && !PHONE && localStorage.getItem('folio.ffapp') === '1') || (LOCAL && localStorage.getItem('folio.preview') === '1');

// ---------- versions ----------
const RELEASES = self.FOLIO_RELEASES || [];
const ANDROID_KNOWN = self.FOLIO_ANDROID_KNOWN || [];
const VERSION = self.FOLIO_VERSION || '1.0.0';
const ANDROID_NOTES = self.FOLIO_ANDROID_NOTES || [];
// An APK's version name ("2.2.7-nightly.8") as the versionCode the release workflow gives it
const apkCode = name => {
  const m = String(name || '').match(/^v?(\d+)\.(\d+)\.(\d+)(?:-(\d{1,2})|-nightly\.(\d{1,2}))?$/);
  if (!m) return 0;
  const base = (+m[1] * 10000 + +m[2] * 100 + +m[3]) * 100;
  return m[5] ? base - 60 + +m[5] : base + (+m[4] || 1);
};
const apkLabel = name => String(name).replace(/-nightly\.(\d+)$/, ' nightly $1');
// The phone notes in the shape the What's new list shows
const phoneRelease = n => ({ version: apkLabel(n.build), date: n.date, tag: 'Android', new: n.new, fixed: n.fixed });
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const releaseHTML = r => `<div class="rel"><div class="rv"><span class="mo">v${esc(r.version)}</span><span>${day(r.date)}</span>${r.tag ? `<span class="rtag">${esc(r.tag)}</span>` : ''}</div><div class="rl">
  ${r.note ? `<p class="rnote">${esc(r.note)}</p>` : ''}
  ${r.new?.length ? `<div class="rk">New</div><ul>${r.new.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  ${r.fixed?.length ? `<div class="rk">Fixed</div><ul>${r.fixed.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
</div></div>`;

// The eras: Windows was the stable version and Android a beta until 3.0.0; from 3.0.0 both are stable
const era = (platform, version) => (parseInt(version, 10) >= 3 ? 'Both stable' : platform === 'android' ? 'Mobile beta' : 'Stable desktop');
// What's new on the download page: per platform, the latest version open and the earlier ones folded away
function updatesHTML() {
  const plat = (name, platform, list) => {
    if (!list.length) return '';
    const tagged = list.map(r => ({ ...r, tag: era(platform, r.version) }));
    const [latest, ...older] = tagged;
    return `<div class="plat"><div class="plh"><span class="pln">${name}</span><span class="rtag on">${esc(latest.tag)}</span></div>
      <details class="rgroup" open><summary>Latest version <span class="mo">v${esc(latest.version)}</span></summary>${releaseHTML(latest)}</details>
      ${older.length ? `<details class="rgroup"><summary>Previous versions <span class="rcount">${older.length}</span></summary>${older.map(releaseHTML).join('')}</details>` : ''}</div>`;
  };
  const win = plat('Windows', 'windows', RELEASES), droid = plat('Android', 'android', ANDROID_NOTES.map(phoneRelease));
  return PHONE ? droid + win : win + droid;   // a phone visitor sees Android first, as with the download buttons
}

// ---------- no selecting, no context menu, no long-press actions (text fields excepted) ----------
const editable = t => t?.closest?.('input, textarea');
document.addEventListener('contextmenu', e => {
  e.preventDefault(); // no browser menu anywhere, search field included
  const ta = e.target?.closest?.('textarea');
  if (ta) pasteInto(ta);
});
// A right click in the lyrics box pastes what was copied, where the caret is (Ctrl+Z still undoes it)
async function pasteInto(ta) {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { toast('Allow FolioPlayer to read the clipboard, or press Ctrl+V'); return; }
  if (!text) { toast('Nothing copied yet'); return; }
  ta.focus();
  if (!document.execCommand('insertText', false, text)) ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  sfx('tap');
}
document.addEventListener('selectstart', e => { if (!editable(e.target)) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (!e.target.closest?.('.qh')) e.preventDefault(); });

// ---------- gestures ----------
const SHEET_HOLD = 260;   // how long a finger rests before a hold takes over from a tap or a scroll
// Taps right after a swipe. The browser drops the click of a tap that lands within about a third of a second
// of a swipe (it takes the touch for "stop the fling"), so buttons seemed dead for a moment after any swipe.
// A short, still press on a button that gets no click is clicked here instead; a click that turns up late
// after that is ignored, so nothing runs twice. Holds and drags are never taps.
{
  const PRESSABLE = 'button, a[href], [role="button"], [data-s], [data-c], [data-p], [data-nav], [data-navmore]';
  let down = null;
  // touch events, not pointer events: the browser can swallow the whole pointer sequence of such a tap
  addEventListener('touchstart', e => {
    const t = e.touches.length === 1 ? e.touches[0] : null;
    down = t ? { el: e.target.closest?.(PRESSABLE), x: t.clientX, y: t.clientY, t: performance.now() } : null;
  }, { capture: true, passive: true });
  addEventListener('touchend', e => {
    const d = down; down = null;
    const t = e.changedTouches[0];
    if (!d?.el || !t || performance.now() - d.t >= SHEET_HOLD || Math.hypot(t.clientX - d.x, t.clientY - d.y) > 12) return;
    const hit = document.elementFromPoint(t.clientX, t.clientY)?.closest(PRESSABLE);
    if (hit !== d.el || d.el.disabled) return;
    let got = false;
    const saw = () => { got = true; };
    addEventListener('click', saw, { capture: true, once: true });
    setTimeout(() => {
      removeEventListener('click', saw, true);
      if (got || !d.el.isConnected) return;
      d.el._tappedAt = performance.now();
      d.el.click();
    }, 140);
  }, { capture: true, passive: true });
  addEventListener('click', e => {
    const b = e.target.closest?.(PRESSABLE);
    if (e.isTrusted && b?._tappedAt && performance.now() - b._tappedAt < 700) { b._tappedAt = 0; e.stopPropagation(); e.preventDefault(); }
  }, true);
}

// One small helper: locks to the first axis the finger moves along, then reports moves and the release.
function drag(el, { filter, onStart, onMove, onEnd, slop = 8 }) {
  let st = null;
  el.addEventListener('pointerdown', e => {
    if (e.button > 0 || (filter && !filter(e))) return;
    st = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, axis: null, target: e.target };
  });
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.axis) {
      if (Math.hypot(dx, dy) < (typeof slop === 'function' ? slop(st.target) : slop)) return;
      st.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (onStart?.(st.axis, st.target) === false) { st = null; return; }
      el.setPointerCapture(e.pointerId);
    }
    onMove?.(dx, dy, st.axis);
  });
  const end = e => {
    if (!st || e.pointerId !== st.id) return;
    const s0 = st; st = null;
    if (!s0.axis) return;
    const dt = Math.max(0.016, (performance.now() - s0.t) / 1000);
    const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
    el.dataset.dragged = Date.now();
    onEnd?.(dx, dy, s0.axis, dx / dt, dy / dt, s0.target);
  };
  el.addEventListener('pointerup', end);
  // the browser took the gesture over (a scroll): settle back without acting
  el.addEventListener('pointercancel', e => { if (st?.axis && e.pointerId === st.id) { st = null; onEnd?.(0, 0, 'cancel', 0, 0); } else st = null; });
  // a drag that ends on a button is not a tap; only that one click is swallowed, and the next touch clears it
  // (a time window here also ate real taps made right after a swipe)
  el.addEventListener('pointerdown', () => { el.dataset.dragged = 0; }, true);
  el.addEventListener('click', e => { if (Date.now() - (+el.dataset.dragged || 0) < 350) { el.dataset.dragged = 0; e.stopPropagation(); e.preventDefault(); } }, true);
}

// Panels become bottom sheets on phones (Up next, Song info, the EQ…). To close one, hold a finger on it
// for a quarter of a second, then pull it down; the handle at the top drags at once. A plain swipe always
// scrolls the list, so reading through Up next never closes it by accident.
function sheetDrag(el) {
  const p = $('.panel', el);
  let st = null;
  const take = () => { st.on = true; st.held = true; feel('long'); };
  // heard on the whole sheet, the panel and the empty space around it alike
  el.addEventListener('touchstart', e => {
    clearTimeout(st?.timer);
    el.dataset.dragged = 0;
    if (!isMobile.matches || e.touches.length > 1 || e.target.closest('input, textarea, select, .qh, .eqcurve, .eqgraph, [data-noswipe]')) { st = null; return; }
    const t = e.touches[0], inPanel = p.contains(e.target), grab = inPanel && t.clientY - p.getBoundingClientRect().top < 28;
    st = { x: t.clientX, y: t.clientY, grab, on: false, held: false, last: t.clientY, lt: performance.now(), v: 0 };
    if (!grab) st.timer = setTimeout(() => { if (st && !st.on) take(); }, SHEET_HOLD);
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!st) return;
    const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (!st.on) {
      if (Math.hypot(dx, dy) <= 8) { if (st.grab) e.preventDefault(); return; }
      clearTimeout(st.timer);
      if (!st.grab || dy < 0 || Math.abs(dx) > Math.abs(dy)) { st = null; return; }   // moved before the hold: a scroll
      st.on = true;
    }
    if (p._glide) glideStop(p);
    e.preventDefault();
    const now = performance.now();
    st.v = (t.clientY - st.last) / Math.max(1, now - st.lt) * 1000; st.last = t.clientY; st.lt = now;
    gsap.set(p, { y: Math.max(0, dy) });
  }, { passive: false });
  const end = () => {
    if (!st) return;
    clearTimeout(st.timer);
    const s0 = st; st = null;
    if (!s0.on) return;
    if (s0.held) el.dataset.dragged = Date.now();   // the lift after a hold is not a tap on a song, or beside the panel
    const dy = s0.last - s0.y;
    if (dy > 110 || s0.v > 700) requestClose();
    else gsap.to(p, { y: 0, duration: 0.45, ease: 'cozy' });
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  el.addEventListener('click', e => { if (Date.now() - (+el.dataset.dragged || 0) < 350) { el.dataset.dragged = 0; e.stopPropagation(); e.preventDefault(); } }, true);
}

// ---------- covers ----------
// The current theme's colours, for the few things script colours (the sung lyric line)
let tc = colorsOf(onSite ? SITE_THEME : loadTheme());
let groundTimer = 0;
if (NATIVE) setTimeout(() => setGround(tc.ground), 3000);   // also for a theme chosen before this build
window.addEventListener('folio-theme', e => {
  tc = e.detail;
  if (NATIVE) { clearTimeout(groundTimer); groundTimer = setTimeout(() => setGround(tc.ground), 400); }
  resetLyricViews(); paint();
});

// Artwork already seen once is drawn at once, with no fade: a cover that is rebuilt never blinks.
const artReady = new Set();
function cover(album, n) {
  if (!album) return `<div class="cover"><div class="ring"></div></div>`;
  const url = lib.coverUrls.get(album.key);
  const img = url && artReady.has(url) ? `<img src="${esc(url)}" alt="" class="ready now">` : '';
  return `<div class="cover" data-key="${esc(album.key)}"${img ? ' data-h="1"' : ''} style="background:${album.tone}"><div class="ring"></div><div class="s no">${pad2(n ?? album.index)}</div>${img}</div>`;
}

// Only fetch artwork that is about to be seen.
const coverObserver = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    coverObserver.unobserve(e.target);
    loadCover(e.target);
  }
}, { rootMargin: '300px' });

const coverRetried = new Set();
function loadCover(el) {
  if (moving()) { whenStill(() => el.isConnected && loadCover(el)); return; }
  coverUrl(el.dataset.key).then(url => {
    if (!url || !el.isConnected) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => { artReady.add(url); requestAnimationFrame(() => img.classList.add('ready')); };
    // a saved picture that will not show is replaced once, from the album's songs
    img.onerror = () => {
      img.remove();
      const key = el.dataset.key;
      if (coverRetried.has(key)) return;
      coverRetried.add(key);
      forgetCover(key).then(() => { if (el.isConnected) loadCover(el); });
    };
    img.src = url;
    el.appendChild(img);
  });
}

function hydrateCovers(root = document) {
  for (const el of $$('.cover[data-key]:not([data-h])', root)) {
    el.dataset.h = '1';
    coverObserver.observe(el);
  }
}

// ---------- toast ----------
// One note at a time. An answer to something just pressed (Repeat, Shuffle, "ImConcert on"…) takes the place of
// whatever is showing at once, in the same box, so the note always says what is true now. News from the
// background ({ wait: true }: a language downloading, say) waits for a free moment instead, and when a
// press cuts it short before it could be read, it comes back afterwards.
let toastNow = null, toastTimer = 0, toastCount = 0;
const toastQueue = [];
function toast(msg, action, fn, { wait = false } = {}) {
  const note = { msg, action, fn, wait };
  const cur = toastNow;
  if (wait && cur) {
    const need = cur.at + (cur.wait ? cur.life / 2 : cur.life) - performance.now();
    if (need > 0 || toastQueue.length) { toastQueue.push(note); if (cur.wait) { clearTimeout(toastTimer); toastTimer = setTimeout(nextToast, Math.max(0, need)); } return; }
  }
  if (cur?.wait && !wait && performance.now() - cur.at < Math.min(2500, cur.life / 2)) toastQueue.unshift({ msg: cur.msg, action: cur.action, fn: cur.fn, wait: true });
  showToast(note);
}
function nextToast() { const n = toastQueue.shift(); if (n) showToast(n); else hideToast(); }
function hideToast() {
  const el = toastNow?.el;
  toastNow = null;
  clearTimeout(toastTimer);
  if (el) gsap.to(el, { autoAlpha: 0, y: 8, duration: 0.3, ease: 'drift', overwrite: true, onComplete: () => el.remove() });
}
function showToast(n) {
  toastCount++;
  clearTimeout(toastTimer);
  const old = toastNow?.el.isConnected ? toastNow.el : null;
  const el = old || document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(n.msg)}</span>${n.action ? `<button>${esc(n.action)}</button>` : ''}`;
  if (n.action) el.querySelector('button').onclick = () => { sfx('tap'); hideToast(); n.fn?.(); };
  if (old) gsap.set(el, { autoAlpha: 1, y: 0, overwrite: true });           // already there: only the words change, at once
  else { document.body.appendChild(el); gsap.fromTo(el, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.22, ease: 'power2.out' }); }
  // long notes stay longer, so they can be read to the end; a word or two after a press goes sooner
  const life = Math.max(n.action ? 6000 : n.wait ? 3800 : 2000, Math.min(11000, n.msg.length * 60));
  toastNow = { ...n, el, life, at: performance.now() };
  toastTimer = setTimeout(nextToast, toastQueue.length ? life / 2 : life);
}

// ---------- what's new ----------
function showWhatsNew(list, title) {
  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `<div class="panel" role="dialog" aria-label="What's new">
    <div class="eyebrow">WHAT'S NEW</div>
    <h2 class="s">${esc(title)}</h2>
    <div class="rels">${list.map(releaseHTML).join('')}</div>
    <button class="btn" data-ok>Got it</button>
  </div>`;
  layer.appendChild(el);
  sfx('done');
  const close = () => gsap.to(el, { autoAlpha: 0, duration: 0.4, ease: 'drift', onComplete: () => el.remove() });
  pushLayer(close);
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-ok]')) { sfx('tap'); requestClose(); } });
  gsap.timeline()
    .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 })
    .from($('.panel', el), { y: 18, scale: 0.98, duration: 0.9 }, 0)
    .from($$('.panel > *', el), { autoAlpha: 0, y: 10, stagger: 0.06, duration: 0.8 }, 0.15);
}

// ---------- layers ----------
// Each open layer (Now Playing, Lyrics, a panel) adds one history entry, so the phone's Back
// button and Esc close the top layer instead of moving between menus.
const layers = [];
function pushLayer(close) {
  layers.push(close);
  history.pushState({ folioLayer: layers.length }, '');
}
function requestClose(n = 1) {
  n = Math.min(n, layers.length);
  if (n) history.go(-n);
}
// Android's Back (button or gesture): a screen that opened on its own (End of album, after the last song)
// has a history entry made without a tap, and the WebView's own Back skips such entries. So Back is
// handled here: it closes the top layer, else steps back a page, else sends the app to the background.
if (NATIVE) {
  const appPlugin = window.Capacitor?.Plugins?.App;
  appPlugin?.addListener?.('backButton', ({ canGoBack }) => {
    if (menuEl) { closeMenu(); return; }
    if (layers.length) { requestClose(); return; }
    if (canGoBack) history.back();
    else appPlugin.minimizeApp?.();
  });
}
window.addEventListener('popstate', e => {
  const depth = e.state?.folioLayer || 0;
  while (layers.length > depth) layers.pop()();
});

// =====================================================================
// Landing: shown in a normal browser tab. The app itself runs installed.
// =====================================================================
let deferredInstall = null;
let appStarted = false;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
window.addEventListener('appinstalled', () => { deferredInstall = null; markInstalled(); });

// Knowing the app is installed: the install event, the installed window itself (shared storage),
// or the browser's own record of related apps.
const knownInstalled = () => localStorage.getItem('folio.installed') === '1';
function markInstalled() {
  localStorage.setItem('folio.installed', '1');
  setNote('FolioPlayer is installed. Open it from your home screen or app list.');
}
DISPLAY_MODES.forEach(m => matchMedia(`(display-mode: ${m})`).addEventListener?.('change', e => { if (e.matches && installed()) enterFromLanding(); }));

async function enterFromLanding() {
  if (appStarted) return;
  const L = $('.landing');
  if (L) await gsap.to(L, { autoAlpha: 0, y: -10, duration: 0.5, ease: 'drift' });
  startApp();
}

const setNote = t => { const n = $('.landing .note'); if (n) { n.textContent = t; gsap.fromTo(n, { autoAlpha: 0, y: 4 }, { autoAlpha: 1, y: 0, duration: 0.6 }); } };

// Android: a newer APK is out. The site keeps the newest build's tag and version code at
// /js/android.json; the app asks once a day and says so once per new build, with a link to GitHub.
async function checkAndroidUpdate() {
  if (!NATIVE || settings.updateCheck === false) return;
  const last = +localStorage.getItem('folio.updCheckAt') || 0;
  if (Date.now() - last < 20 * 3600 * 1000) return;
  localStorage.setItem('folio.updCheckAt', String(Date.now()));
  const me = await appInfo();
  if (!me.code) return; // a development build
  let latest;
  try {
    const r = await fetch('https://folioplayer.web.app/js/android.json', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    latest = r.ok ? await r.json() : null;
  } catch { return; }
  const tag = latest?.tag, code = +latest?.code;
  if (!ANDROID_TAG_RE.test(tag || '') || !(code > me.code) || localStorage.getItem('folio.updSeen') === tag) return;
  localStorage.setItem('folio.updSeen', tag);
  const label = androidLabel(tag).replace(/ on GitHub$/, '');
  panel(`
    <div class="eyebrow">Update</div>
    <h2 class="s">FolioPlayer ${esc(label)} is out</h2>
    <p class="rnote">You have ${esc(me.name)}. The new APK installs over this one and keeps your library, lyrics and settings.</p>
    <div class="placts"><a class="btn" href="${RELEASES_URL}/tag/${esc(tag)}" target="_blank" rel="noopener noreferrer" data-close>Get it on GitHub</a><button class="btn ghost" data-close>Later</button></div>`, 'beta');
}

// Android: the version stays the same from nightly to nightly, so the phone keeps the APK's own build and
// shows the phone notes newer than the build you had, once, after a new APK is installed
async function phoneWhatsNew() {
  const me = await appInfo();
  if (!me.code) return;
  const seen = +localStorage.getItem('folio.seenApk') || 0;
  localStorage.setItem('folio.seenApk', String(me.code));
  if (!seen || me.code <= seen) return;
  const list = ANDROID_NOTES.filter(n => { const c = apkCode(n.build); return c > seen && c <= me.code; });
  if (list.length) setTimeout(() => showWhatsNew(list.map(phoneRelease), `Updated to ${apkLabel(me.name)}`), 1200);
}

// Where FolioPlayer runs, said plainly. Shown on the download page and in Settings › About.
const BROWSERS = [
  ['Microsoft Edge', 'Recommended. Everything works: installs as an app, keeps your folder, sees new songs on its own, translates lyrics (Edge 148 or newer).'],
  ['Google Chrome', 'Everything works, the same as Edge. Lyric translation needs Chrome 138 or newer.'],
  ['Firefox', 'Works, with limits. Firefox does not let websites keep a folder, so you choose your music folder each time you open FolioPlayer, and new songs show up when you choose it again. Lyric translation is not available. On Windows you can still give it its own window with Firefox’s “Add to taskbar” button in the address bar.'],
];
const browsersHTML = () => `<div class="browsers"><p><b>Browsers</b></p>${BROWSERS.map(([n, d]) => `<p><b>${n}:</b> ${d}</p>`).join('')}<p>Safari is not supported. Other browsers built on Chrome (Brave, Opera, Vivaldi) will probably work but are not tested.</p></div>`;

let landingClean = null; // the landing's address cleaner; removed once the app takes over the same page
function renderLanding() {
  // The web only offers the download: any other address or hash lands here, cleaned up
  const clean = () => { if (location.pathname !== '/' || location.search || location.hash) history.replaceState(null, '', '/'); };
  clean();
  landingClean = clean;
  window.addEventListener('hashchange', clean);
  const win = `<button class="get" data-act="install">${icon.desktop(22)}<span class="gt"><span class="gn">${FIREFOX ? 'Open in Firefox' : 'Windows'}</span><span class="gs">${FIREFOX ? 'Runs here, with a few limits' : 'Install from Edge or Chrome'}</span></span></button>`;
  const droid = `<a class="get" data-act="android" href="${RELEASES_URL}" target="_blank" rel="noopener noreferrer">${icon.phone(22)}<span class="gt"><span class="gn">Android</span><span class="gs">Download from GitHub</span></span></a>`;
  newestAndroid().then(tag => {
    if (!tag) return;
    for (const a of document.querySelectorAll('a[data-act="android"]')) {
      a.href = `${RELEASES_URL}/tag/${tag}`;
      const gs = a.querySelector('.gs');
      if (gs) gs.textContent = androidLabel(tag);
    }
  });
  app.innerHTML = `
  <div class="landing">
    <header><div class="s brand">FolioPlayer</div></header>
    <div class="hero">
      <div class="hero-text">
        <h1 class="s">Your FLAC library, in one quiet place.</h1>
        <p class="lede">A calm music player for the music you already have. No accounts, no streaming, just your files.</p>
        <div class="gets">${PHONE ? droid + win : win + droid}</div>
        <p class="beta"><b>Both stable.</b> From v${esc(VERSION)}, Windows and Android are stable versions of the same player, with the same equaliser and ImConcert.</p>
        <div class="actions">
          <button class="btn ghost" data-act="how">How it works</button>
          <button class="btn ghost" data-act="terms">Terms of Service</button>
        </div>
        <div class="note"></div>
        ${RELEASES.length ? `<button class="textlink ver" data-act="updates"><span class="mo">v${esc(VERSION)}</span> · What's new</button>` : ''}
      </div>
      <div class="steps">
        <div class="step"><span>01</span>Get FolioPlayer for Windows or Android</div>
        <div class="step"><span>02</span>Choose your music folder, or let it find the music on your phone</div>
        <div class="step"><span>03</span>Press play</div>
      </div>
    </div>
    ${RELEASES.length ? `<section class="updates"><div class="eyebrow">What's new</div><div class="plats">${updatesHTML()}</div></section>` : ''}
    <footer>
      ${browsersHTML()}
      <p><b>Android:</b> an app you install from GitHub. iPhone is not supported yet.</p>
      <p><b>Non-commercial.</b> FolioPlayer is a personal project, free, with no ads or tracking, and it will not become a paid product unless something outside our control changes.</p>
      <p>Your files never leave your device. There is no web version: download it to use it.</p>
    </footer>
  </div>`;
  const L = $('.landing');
  gsap.timeline()
    .from($('header', L), { autoAlpha: 0, y: -8, duration: 0.9 })
    .from($('h1', L), { autoAlpha: 0, y: 28, duration: 1.3 }, 0.1)
    .from($('.lede', L), { autoAlpha: 0, y: 16, duration: 1.1 }, 0.3)
    .from($$('.get, .actions .btn, .ver', L), { autoAlpha: 0, y: 12, stagger: 0.08, duration: 1 }, 0.42)
    .from($$('.step', L), { autoAlpha: 0, x: 16, stagger: 0.12, duration: 1.1 }, 0.5)
    .from($('footer', L), { autoAlpha: 0, duration: 1.2 }, 0.7);

  L.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    sfx('tap');
    if (b.dataset.act === 'android') {
      if (IOS) { e.preventDefault(); setNote('The Android app does not run on iPhone or iPad.'); }
      return;
    }
    if (b.dataset.act === 'install') {
      if (PHONE) {
        setNote(IOS ? 'Windows only. iPhone is not supported yet.' : 'This is the Windows version. On this phone, use the Android download.');
      } else if (deferredInstall) {
        deferredInstall.prompt();
        const { outcome } = await deferredInstall.userChoice;
        deferredInstall = null;
        setNote(outcome === 'accepted' ? 'Installing. FolioPlayer opens in its own window.' : '');
      } else if (FIREFOX) {
        localStorage.setItem('folio.ffapp', '1');
        enterFromLanding();
      } else if (knownInstalled()) {
        setNote('FolioPlayer is already installed on this computer. Open it from the Start menu or the desktop.');
      } else if (/chrome|edg/i.test(navigator.userAgent)) {
        setNote('Use the install icon at the right of the address bar, or the browser menu → Install FolioPlayer. Already installed? Open it from the Start menu.');
      } else {
        setNote('This browser cannot run FolioPlayer. Open folioplayer.web.app in Edge, Chrome or Firefox.');
      }
    } else if (b.dataset.act === 'how') {
      const steps = $$('.step', L);
      steps[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      gsap.timeline()
        .to(steps, { x: 10, color: tc.accent, stagger: 0.22, duration: 0.7 })
        .to(steps, { x: 0, color: tc.text, stagger: 0.22, duration: 1.2, clearProps: 'color' }, 0.9);
    } else if (b.dataset.act === 'terms') {
      openTerms();
    } else if (b.dataset.act === 'updates') {
      $('.updates', L).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  if (PHONE && isStandalone()) setNote('Folio on phones is now an Android app. Remove this shortcut and use the Android download.');
  else if (knownInstalled()) markInstalled();
  if (!PHONE) navigator.getInstalledRelatedApps?.().then(apps => { if (apps.length) markInstalled(); }).catch(() => {});
}

// =====================================================================
// Terms of Service (full-screen layer)
// =====================================================================
// Written as ordinary terms, in plain sentences. Last changed with v3.1.0.
const TERMS_UPDATED = '27 December 2026';
const TERMS = [
  ['Why this exists', 'FolioPlayer started because I did not like how Windows Media Player looks on Windows 10 and 11. My music deserved a calmer place than that, so I made one. It is a personal project: free, with no ads, no accounts and no tracking, and it is not a company or a product for sale. It will stay that way unless something outside my control forces a change, and if that ever happens you will hear it here first.'],
  ['How it was made', 'To be honest about it: FolioPlayer is vibe coded. An AI, Claude, wrote nearly all of the code. I decided what it should do, how it should look and feel, and what to leave out, and I tried every version before it went out. So the taste and the decisions are a person’s, and most of the typing was done by a machine. If something behaves oddly, that is part of the story, and reports are welcome.'],
  ['Your music and your data', 'Your files never leave your device. FolioPlayer has no server to send them to. Your library, playlists and listening history are kept on this device, and you can clear them in Settings at any time. The only things that go over the internet are the ones you can see happening: a song’s title, artist and length when lyrics or tags are looked up, and an artist’s name when their page fetches a photo and introduction.'],
  ['When your files change', 'FolioPlayer changes a music file only when you ask it to: when you save tags or lyrics, remove lyrics, or delete a song. Your browser or your phone asks for your permission first. Only the tags are written; the sound itself is copied as it is and never re-encoded. Deleting a song deletes its file for good. Keep a backup of music you care about. That is good advice for any software, including this one.'],
  ['No promises', 'FolioPlayer is offered as it is, with no warranty of any kind. It works well on the computers I tested it on, and yours may surprise us both. Things can break, features can change, and an update can arrive without much warning. Use it because you enjoy it, not because you depend on it.'],
  ['Browsers', 'It runs best in Microsoft Edge and Google Chrome, and it also runs in Firefox with a few limits, listed on the download page and in Settings. Other browsers are on their own.'],
  ['Changes to these terms', 'These terms may change as FolioPlayer does. When they do, the date below changes too, and they will stay this short and this plain.'],
];

function openTerms() {
  const el = document.createElement('div');
  el.className = 'stage';
  el.style.zIndex = 55;
  el.innerHTML = `
    <div class="terms">
      <div class="s brand">FolioPlayer</div>
      <h1 class="s">Terms of Service</h1>
      <div class="tos">
        ${TERMS.map(([h, p], i) => `<section class="item"><h2 class="h">${i + 1}. ${esc(h)}</h2><p>${esc(p)}</p></section>`).join('')}
        <p class="updated">Last updated ${TERMS_UPDATED}</p>
      </div>
      <div class="actions">
        <button class="btn" data-t="ok">I understand</button>
        <button class="btn ghost" data-t="back">Back</button>
      </div>
    </div>`;
  layer.appendChild(el);
  sfx('open');
  gsap.timeline()
    .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 })
    .from($('h1', el), { y: 20, autoAlpha: 0, duration: 1 }, 0.1)
    .from($$('.item', el), { y: 14, autoAlpha: 0, stagger: 0.05, duration: 0.9 }, 0.2)
    .from($$('.actions .btn', el), { y: 10, autoAlpha: 0, stagger: 0.08, duration: 0.8 }, 0.45);
  const close = () => {
    sfx('close');
    gsap.to(el, { autoAlpha: 0, y: 10, duration: 0.45, ease: 'drift', onComplete: () => el.remove() });
  };
  pushLayer(close);
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'ok') { settings.termsAccepted = true; saveSettings(); }
    requestClose();
  });
}

// =====================================================================
// Onboarding: one question
// =====================================================================
function renderOnboard() {
  app.innerHTML = `
  <div class="center onboard">
    <div class="s brand">FolioPlayer</div>
    <h1 class="s">Where is your music?</h1>
    <p class="sub">One choice. You can change it later.</p>
    <button class="btn" data-act="pick">${NATIVE ? 'Find music on this phone' : supportsFolders ? 'Choose music folder' : 'Choose files'}</button>
    <p class="hint">${NATIVE ? 'Folio reads the music already on your phone. Nothing is uploaded.' : folderMode === 'session' ? 'Firefox asks for the folder each time you open FolioPlayer. Nothing is uploaded.' : 'Other ways to add music live in Settings.'}</p>
    <div class="scan" hidden><div class="bar"><i></i></div><div class="scan-label num">Looking for music</div></div>
  </div>`;
  const root = $('.onboard');
  gsap.timeline()
    .from($('.brand', root), { autoAlpha: 0, y: 10, duration: 1 })
    .from($('h1', root), { autoAlpha: 0, y: 24, duration: 1.3 }, 0.12)
    .from([$('.sub', root), $('.btn', root), $('.hint', root)], { autoAlpha: 0, y: 12, stagger: 0.1, duration: 1 }, 0.3);

  $('[data-act="pick"]', root).onclick = async () => {
    sfx('tap');
    if (!supportsFolders) { pickFiles(true); return; }
    const handle = await chooseFolder();
    if (!handle) return;
    if (NATIVE && await folderSetup(root)) return;   // the scan starts from the folder setup
    await linkFolder(handle, root);
  };
}

// Android, first run: before anything is read, choose which folders hold music (voice notes, WhatsApp
// audio, ringtones and recordings can be left out from the start). Everything is included unless left out.
async function folderSetup(root) {
  const tree = await refreshPhoneFolders().catch(() => null);
  if (!tree || !tree.kids.size) return false;
  const tops = [...tree.kids.values()];
  if (tops.length === 1) openFolders.add(tops[0].path);   // one folder on top (usually Music or the phone's storage): show what is inside
  const box = root;
  await gsap.to(box.children, { autoAlpha: 0, y: -10, stagger: 0.03, duration: 0.4, ease: 'drift' });
  box.classList.add('fsetup');
  const draw = () => `
    <div class="s brand">FolioPlayer</div>
    <h1 class="s">Which folders hold your music?</h1>
    <p class="sub">${plural(tree.n, 'song')} found. Leave out what is not music, like voice notes or downloads. Leaving a folder out leaves out everything inside it. You can change this later in Settings.</p>
    <button class="btn" data-setupgo>Continue</button>
    <div class="flist" data-flist>${folderRows()}</div>`;
  box.innerHTML = draw();
  gsap.from(box.children, { autoAlpha: 0, y: 12, stagger: 0.05, duration: 0.7 });
  return await new Promise(res => {
    box.onclick = async e => {
      const t = e.target;
      const fo = t.closest('[data-fopen]');
      if (fo) { sfx('tap'); const p = fo.dataset.fopen; openFolders.has(p) ? openFolders.delete(p) : openFolders.add(p); $('[data-flist]', box).innerHTML = folderRows(); return; }
      const exb = t.closest('[data-exclude]');
      if (exb) {
        sfx('toggle');
        const path = exb.dataset.exclude, ex = excludedFolders(), off = ex.includes(path);
        setExcluded(off ? ex.filter(p => p !== path) : [...ex, path]);
        $('[data-flist]', box).innerHTML = folderRows();
        return;
      }
      if (t.closest('[data-setupgo]')) {
        box.onclick = null;
        sfx('tap');
        await linkFolder(nativeRoot(), box);
        res(true);
      }
    };
  });
}

// Folder on desktop; on Android, the music MediaStore knows about (asks for permission once)
async function chooseFolder() {
  if (NATIVE) {
    const state = await musicAccess(true).catch(() => 'denied');
    if (state === 'granted') return nativeRoot();
    toast('Folio needs permission to read your music. You can allow it in Android Settings → Apps → Folio.');
    return null;
  }
  if (folderMode === 'session') return pickSessionFolder();
  try { return await window.showDirectoryPicker({ id: 'music', mode: 'read', startIn: 'music' }); } catch { return null; }
}
// Firefox: the browser's own folder picker hands over the files once; they are read like a linked folder
function pickSessionFolder() {
  return new Promise(res => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: true });
    input.onchange = () => res(input.files.length ? sessionRoot([...input.files]) : null);
    input.addEventListener('cancel', () => res(null));
    input.click();
  });
}
// Firefox, a new session: the songs are known, the folder has to be chosen again before they play
async function chooseAgain() {
  sfx('tap');
  const handle = await chooseFolder();
  if (!handle) return;
  if (handle.name !== lib.rootName) toast(`That is ${handle.name}, not ${lib.rootName}. Folio switched to it.`);
  await setRoot(handle);
  folderState = 'granted';
  renderMeta();
  backgroundScan();
}

// The player opens straight away; the library fills in while the scan runs.
async function linkFolder(handle, root) {
  await setRoot(handle);
  await gsap.to(root.children, { autoAlpha: 0, y: -10, stagger: 0.04, duration: 0.5, ease: 'drift' });
  location.hash = '#/library';
  folderState = 'scanning';
  renderShell();
  backgroundScan(true);
}

// =====================================================================
// App shell
// =====================================================================
const NAV = [['home', 'Home'], ['library', 'Library'], ['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artists'], ['folders', 'Folders']];
const VIEWS = ['home', 'library', 'playlists', 'albums', 'artists', 'folders', 'settings', 'album', 'artist', 'yourself'];
const NAV_OF = { album: 'albums', artist: 'artists', yourself: 'home' }; // a page of its own keeps its section lit in the sidebar
const hashParts = () => location.hash.replace(/^#\/?/, '').split('/');
const route = () => { const v = hashParts()[0]; return VIEWS.includes(v) ? v : 'home'; };
const routeId = () => { try { return decodeURIComponent(hashParts()[1] || ''); } catch { return ''; } };

const idleNow = () => `${cover(null)}<div class="txt"><div class="t">Nothing playing</div><div class="a">Pick a song</div></div>`;
let shellReady = false;
function renderShell() {
  shellReady = true;
  app.innerHTML = `
  <div class="shell">
    <div class="body">
      <aside class="sidebar">
        <div class="s brand">FolioPlayer</div>
        <label class="search">${icon.search()}<input type="search" placeholder="Search" aria-label="Search songs, albums, artists and folders" autocomplete="off" spellcheck="false"><kbd class="mo">/</kbd></label>
        <nav class="nav"><div class="pill"></div>${NAV.map(([k, l]) => `<button class="n" data-nav="${k}"><span class="ni">${icon[k]()}</span><span class="nl">${l}</span></button>`).join('')}<button class="n nmore" data-navmore aria-label="More sections" aria-haspopup="menu"><span class="ni">${icon.more()}</span><span class="nl">More</span></button></nav>
        <div class="side-foot">
          <div class="meta"></div>
          <button class="ib gear" data-nav="settings" aria-label="Settings" title="Settings">${icon.settings()}</button>
        </div>
      </aside>
      <main class="main"></main>
    </div>
    <footer class="dock idle">
      <button class="now" aria-label="Open now playing">${idleNow()}</button>
      <div class="ctrls">
        ${modeHTML('p', 'shuffle')}
        <button class="ib" data-p="prev" aria-label="Previous">${icon.prev()}</button>
        ${ppHTML('data-p="toggle"', 52)}
        <button class="ib" data-p="next" aria-label="Next">${icon.next()}</button>
        ${modeHTML('p', 'repeat')}
      </div>
      <div class="time num"><span class="cur">0:00</span><div class="seek"><div class="bar"><i></i></div><div class="knob"></div></div><span class="dur">0:00</span></div>
      <span class="tag fmt num" hidden></span>
      <button class="ib lyr" data-p="queue" aria-label="Up next" title="Up next">${icon.queue()}</button>
      <button class="ib lyr" data-p="lyrics" aria-label="Lyrics" title="Lyrics (L)">${icon.lyrics()}</button>
      <div class="mprog"><i></i></div>
    </footer>
    <div class="scanbar" hidden role="status"><span class="sl num">Reading your library</span><span class="pct num"></span></div>
  </div>`;
  const shell = $('.shell');
  $('.sidebar', shell).addEventListener('click', e => {
    const b = e.target.closest('[data-nav]');
    if (b) { if (menuEl?.dataset.from === 'navmore') closeMenu(); sfx('nav'); location.hash = '#/' + b.dataset.nav; }
    const more = e.target.closest('[data-navmore]');
    if (more) { sfx('tap'); openNavMore(more); }
    if (e.target.closest('[data-reconnect]')) reconnect();
  });
  bindSearch($('.search input', shell));
  applyNavBar();
  bindDock();
  renderMeta();
  updateDock(true);
  showView(route(), true);
  gsap.timeline()
    .from($$('.sidebar .brand, .sidebar .search', shell), { autoAlpha: 0, y: -6, stagger: 0.06, duration: 0.9 })
    .from($$('.sidebar .n', shell), { autoAlpha: 0, x: -10, stagger: 0.06, duration: 0.9 }, 0.1)
    .from($('.side-foot', shell), { autoAlpha: 0, duration: 1 }, 0.4)
    .from($('.dock', shell), { autoAlpha: 0, y: 24, duration: 1.1 }, 0.2);
}

window.addEventListener('hashchange', () => { if (shellReady) showView(route()); });

let folderState = 'none'; // none | granted | prompt | scanning
function renderMeta() {
  const el = $('.sidebar .meta');
  if (!el) return;
  const s = stats();
  let status = 'No folder linked';
  if (folderState === 'scanning') status = 'Checking for new music';
  else if (folderState === 'granted') status = 'Folder linked';
  else if (folderState === 'prompt') status = '<button data-reconnect>Reconnect folder</button>';
  else if (folderState === 'session') status = `<button data-reconnect>Choose ${esc(lib.rootName)} again</button>`;
  el.innerHTML = `<span class="num">${s.tracks} tracks · ${size(s.size)}</span><br>${status}`;
}

async function reconnect() {
  if (lib.needsFolder) return chooseAgain();
  if (!lib.root) return;
  sfx('tap');
  if ((await permission(lib.root, true)) === 'granted') { folderState = 'granted'; renderMeta(); backgroundScan(); }
}

let scanning = false;
let lastRefresh = 0;
// New songs in the folder. Edge and Chrome tell Folio when the folder changes (FileSystemObserver); it also
// looks again when you come back to the window. Refresh in Settings does it now. Firefox cannot look into a
// folder again, so there the folder is chosen again.
let lastScanAt = 0, observer = null, observeTimer = 0, observedRoot = null;
async function refreshFolder(manual = false) {
  if (folderMode === 'session') { if (manual) chooseAgain(); return; }
  if (!lib.root || scanning || folderState !== 'granted') { if (manual && scanning) toast('Already looking for new music'); return; }
  const before = new Set(lib.songs.map(t => t.id));
  lastScanAt = Date.now();
  await backgroundScan(false, !manual);
  const added = lib.songs.filter(t => !before.has(t.id)).length;
  if (added) { sfx('done'); toast(`${plural(added, 'new song')} in ${lib.rootName}`, null, null, { wait: true }); }
  else if (manual) toast(`${lib.rootName} is up to date`);
}
// Android: MediaStore says when music is added or removed, and coming back to Folio checks a small
// fingerprint of the phone's music; a scan runs only when something changed, and reads only the new files
let phoneWatched = false, phoneSig = '';
async function phoneChanged() {
  if (!NATIVE || !lib.root || scanning) return;
  const sig = await phoneMusicSignature();
  if (sig && sig === phoneSig) return;
  phoneSig = sig;
  refreshFolder(false);
}
if (NATIVE) document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastScanAt > 5000) phoneChanged(); });
function watchFolder() {
  if (NATIVE) {
    observedRoot = lib.root;
    if (!phoneWatched && lib.root) { phoneWatched = true; watchPhoneMusic(() => phoneChanged()); phoneMusicSignature().then(s => { phoneSig = s; }); }
    return;
  }
  observer?.disconnect?.(); observer = null; observedRoot = lib.root;
  if (!lib.root || folderMode !== 'handle' || !('FileSystemObserver' in self)) return;
  try {
    observer = new self.FileSystemObserver(() => { clearTimeout(observeTimer); observeTimer = setTimeout(() => refreshFolder(false), 4000); });
    observer.observe(lib.root, { recursive: true }).catch(() => { observer = null; });
  } catch { observer = null; }
}
addEventListener('focus', () => { if (Date.now() - lastScanAt > 60000) refreshFolder(false); });

let scanAgain = null;   // a scan asked for while one runs (a folder left out or put back): it runs right after
async function backgroundScan(first = false, quiet = false) {
  if (!lib.root) return;
  if (scanning) { return new Promise(res => { scanAgain = scanAgain || []; scanAgain.push(res); }); }
  scanning = true;
  folderState = 'scanning';
  renderMeta();
  const bar = $('.scanbar');
  const show = on => { if (!bar) return; document.documentElement.classList.toggle('scanning', on); if (on && bar.hidden) { bar.hidden = false; gsap.fromTo(bar, { autoAlpha: 0, y: -8 }, { autoAlpha: 1, y: 0, duration: 0.6 }); } else if (!on && !bar.hidden) gsap.to(bar, { autoAlpha: 0, y: -8, duration: 0.5, onComplete: () => { bar.hidden = true; } }); };
  try {
    await scanRoot(p => {
      if (!bar) return;
      if (p.phase === 'finding' && (first || (!quiet && p.done > 25))) { show(true); $('.sl', bar).textContent = p.done ? `Finding music · ${p.done}` : 'Finding music'; $('.pct', bar).textContent = ''; }
      if (p.phase === 'reading' || p.phase === 'batch') {
        if (first || (!quiet && p.total > 25)) show(true);
        $('.sl', bar).textContent = `Reading your library · ${p.done} of ${p.total}`;
        $('.pct', bar).textContent = p.total ? `${Math.floor((p.done / p.total) * 100)}%` : '';
      }
      if (p.phase === 'batch' && Date.now() - lastRefresh > 1500) { lastRefresh = Date.now(); refreshView(); }
      if (p.phase === 'done' && p.changed) refreshView();
    });
  } catch (err) { console.warn(err); }
  scanning = false;
  lastScanAt = Date.now();
  if (scanAgain) {
    // something changed while that scan ran (it read the folders before the change): read them again now
    const waiting = scanAgain; scanAgain = null;
    show(false);
    await backgroundScan(false, true);
    waiting.forEach(r => r());
    return;
  }
  folderState = 'granted';
  if (observedRoot !== lib.root) watchFolder();
  show(false);
  renderMeta();
  refreshView();
  if (first) {
    if (lib.songs.length) { sfx('done'); toast(`${plural(lib.songs.length, 'song')} ready${lib.hidden ? ` · ${plural(lib.hidden, 'duplicate')} hidden` : ''}`); }
    else toast(`No music found in ${lib.rootName}. Choose another folder in Settings.`);
  }
}

function movePill(key, instant) {
  const nav = $('.nav');
  if (!nav) return;
  if (isMobile.matches) { $$('.n', nav).forEach(n => n.classList.toggle('on', n.dataset.nav === key || (n.hasAttribute('data-navmore') && !navShown().includes(key) && NAV.some(([k]) => k === key)))); $('.gear')?.classList.toggle('on', key === 'settings'); return; }
  const pill = $('.pill', nav);
  const btn = $$('.n', nav).find(n => n.dataset.nav === key);
  $$('.n', nav).forEach(n => n.classList.toggle('on', n === btn));
  $('.gear')?.classList.toggle('on', key === 'settings');
  if (!btn) { gsap.to(pill, { autoAlpha: 0, duration: 0.3 }); return; }
  const row = getComputedStyle(nav).flexDirection === 'row';
  const vars = row
    ? { x: btn.offsetLeft, y: 0, width: btn.offsetWidth, height: btn.offsetHeight, autoAlpha: 1 }
    : { y: btn.offsetTop, x: 0, width: nav.clientWidth, height: btn.offsetHeight, autoAlpha: 1 };
  if (instant) gsap.set(pill, vars);
  else gsap.to(pill, { ...vars, duration: 0.75, overwrite: true });
}

// The bar at the bottom (phones, and narrow windows): the sections you pick, the rest under More
const navShown = () => { const v = Array.isArray(settings.navBar) ? NAV.map(([k]) => k).filter(k => settings.navBar.includes(k)) : []; return v.length ? v : NAV.map(([k]) => k); };
function applyNavBar() {
  const nav = $('.nav');
  if (!nav) return;
  const shown = navShown(), more = shown.length < NAV.length;
  $$('.n[data-nav]', nav).forEach(n => n.classList.toggle('inmore', !shown.includes(n.dataset.nav)));
  $('[data-navmore]', nav).classList.toggle('need', more);
  nav.style.setProperty('--ncols', shown.length + (more ? 1 : 0));
  movePill(route(), true);
}
// More opens and closes its menu, every press, however quick. A tap elsewhere leaves it open; picking a
// section, another section in the bar, or Back closes it.
function openNavMore(btn) {
  if (menuEl?.dataset.from === 'navmore') { closeMenu(); return; }
  const shown = navShown();
  const r = btn.getBoundingClientRect();
  openMenu(r.left + r.width / 2, r.top, NAV.filter(([k]) => !shown.includes(k)).map(([k, l]) => ({ label: l, icon: icon[k](16), run: () => { sfx('nav'); location.hash = '#/' + k; } })), null, { sticky: true });
  if (menuEl) { menuEl.dataset.from = 'navmore'; btn.classList.add('open'); }
}
addEventListener('hashchange', () => { if (menuEl?.dataset.from === 'navmore') closeMenu(); });
function navBarRow() {
  const shown = navShown();
  return `<div class="set navset"><div class="grow"><div class="t">Menu bar</div><div class="m">Pick the sections in the bar at the bottom. The rest go under More</div>
    <div class="chips" role="group" aria-label="Sections in the menu bar">${NAV.map(([k, l]) => `<button class="chip${shown.includes(k) ? ' on' : ''}" data-navbar="${k}" aria-pressed="${shown.includes(k)}">${icon[k](16)}${l}</button>`).join('')}</div></div></div>`;
}

let viewToken = 0;
let viewId = ''; // the item a view shows (a playlist), read from the address when the view was asked for
let viewRoute = 'home'; // the view on screen, so a quiet refresh redraws that one even if the address moved
async function showView(r, first = false) {
  const token = ++viewToken;
  const id = routeId();
  const main = $('.main');
  if (!main) return;
  movePill(NAV_OF[r] || r, first);
  const old = main.firstElementChild;
  if (old && !first) {
    await gsap.to(old, { autoAlpha: 0, y: -8, duration: 0.3, ease: 'drift', overwrite: true });
    if (token !== viewToken) return;
  }
  viewId = id;
  viewRoute = r;
  mountView(main, r);
  main.scrollTop = 0;
  if (pendingGroup != null) requestAnimationFrame(focusPendingGroup);
  if (pendingFolder != null && r === 'folders') requestAnimationFrame(focusPendingFolder);
  const v = main.firstElementChild;
  gsap.timeline()
    .from($('.title', v), { autoAlpha: 0, y: 14, duration: 0.9 })
    .from($$('[data-in]', v).slice(0, 24), { autoAlpha: 0, y: 16, stagger: 0.035, duration: 0.95 }, 0.08);
}

function mountView(main, r) {
  lists = [];
  main.classList.remove('measured');
  main.innerHTML = `<div class="view">${renderView(r)}</div>`;
  if (r === 'playlists' && viewId) bindPlaylistMoves($('.songs', main));
  if (r === 'artist' && viewId) fillArtist(viewId);
  if (r === 'yourself') fillYourself();
  if (r === 'home') fillYouTeaser();
  hydrateCovers(main);
  updateTrackHighlights();
  if (r === 'settings') refreshEngineRows();
}

// ---------- Folio Engine in Settings ----------
async function refreshEngineRows() {
  const f = $('[data-filing]');
  if (f) {
    const n = (await files.waiting()).length;
    f.hidden = !n;
    $('[data-filingcount]', f).textContent = `${plural(n, 'song')} with tags or lyrics that only FolioPlayer knows. ${NATIVE ? 'Android asks you once for all of them' : 'Your browser asks before it lets FolioPlayer change files'}`;
    const tc = $('[data-tagcount]'); if (tc) tc.textContent = tagCount();
  }
  const c = $('[data-savedcount]');
  if (c) { const n = await savedCount(); c.textContent = n ? `${plural(n, 'song')} saved on this device` : 'None yet. Find lyrics saves them here'; }
  const h = $('[data-hiddencount]');
  if (h) { const n = (await hiddenList()).length; h.textContent = n ? `${plural(n, 'song')} without lyrics, by your choice` : 'None. Remove lyrics from a song in Lyrics'; }
  const p = $('[data-playcount]');
  if (p) { const n = await listens.playCount(); p.textContent = n ? `${plural(n, 'listen')} counted for Yourself` : 'Nothing counted yet'; }
}
function pickOne(accept) {
  return new Promise(r => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.onchange = () => r(input.files[0] || null);
    input.click();
  });
}

function refreshView() {
  // quiet refresh after a scan: no exit animation, keep the scroll
  const main = $('.main');
  if (!main) return;
  renderMeta();
  const top = main.scrollTop;
  mountView(main, viewRoute);
  main.scrollTop = top;
}

// ---------- views ----------
// Every list view is made of groups of songs; a click plays straight away.
let lists = []; // group index -> { ids, context }

function renderView(r) {
  switch (r) {
    case 'library': return viewLibrary();
    case 'albums': return viewAlbums();
    case 'artists': return viewArtists();
    case 'folders': return viewFolders();
    case 'playlists': return viewId ? viewPlaylist(viewId) : viewPlaylists();
    case 'settings': return viewSettings(viewId);
    case 'album': return viewAlbum(viewId);
    case 'artist': return viewArtist(viewId);
    case 'yourself': return viewYourself();
    default: return viewHome();
  }
}

function emptyLibrary() {
  if (folderState === 'scanning') return `<p class="empty" data-in>Reading your library. Songs appear here as they are found.</p>`;
  return `<p class="empty" data-in>Your library is empty. Link a folder or add files in <a href="#/settings">Settings</a>.</p>`;
}

// Page title; on phones it also carries the settings button and, in Library, a search field
// phones: every page header carries Search and Settings, so search is one tap away wherever you are
const head = (title, search = false) => `<div class="vhead"><h1 class="s title">${title}</h1><span class="vbtns"><button class="ib mgear" data-msearch aria-label="Search">${icon.search()}</button><button class="ib mgear" data-gear aria-label="Settings">${icon.settings()}</button></span></div>${search ? `<button class="msearch" data-msearch>${icon.search(18)}Search songs</button>` : ''}`;

function addList(tracks, context) {
  lists.push({ ids: tracks.map(t => t.id), context });
  return lists.length - 1;
}

function rowHTML(t, g, i, { no, sub = '', album = '', plIndex = -1 } = {}) {
  const grip = plIndex >= 0 ? `<button class="ib grip" data-plgrip="${plIndex}" aria-label="Move ${esc(t.title)}. Drag, or use the up and down arrow keys" title="Drag to move">${icon.grip()}</button>` : '';
  return `<div class="trkw" data-in>${grip}<button class="trk" data-g="${g}" data-i="${i}" data-id="${esc(t.id)}">
    <span class="no mo">${pad2(no ?? i + 1)}</span>
    <span class="tt"><span>${esc(t.title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
    ${album ? `<span class="al">${esc(album)}</span>` : ''}
    <span class="q"><span class="tag num${hiRes(t) ? ' hi' : ''}">${esc(res(t) || t.format || '–')}</span></span>
    <span class="d num">${t.duration ? fmt(t.duration) : '–'}</span>
  </button><button class="ib qadd" data-pladd="${esc(t.id)}" aria-label="Add ${esc(t.title)} to a playlist" title="Add to playlist">${icon.pladd()}</button><button class="ib qadd" data-qadd="${esc(t.id)}" aria-label="Add ${esc(t.title)} to Up next" title="Add to Up next">${icon.qadd()}</button>${plIndex >= 0 ? `<button class="ib qadd" data-plrm="${plIndex}" aria-label="Remove ${esc(t.title)} from this playlist" title="Remove from playlist">${icon.x()}</button>` : ''}</div>`;
}

function groupHTML(g, head, rows, key = '') {
  return `<section class="group"${key ? ` data-gkey="${esc(key)}"` : ''}>
    <div class="gh" data-in>${head}<button class="ib gadd" data-pladdgroup="${g}" aria-label="Add all to a playlist" title="Add all to a playlist">${icon.pladd()}</button><button class="ib gplay" data-playgroup="${g}" aria-label="Play all">${icon.play(18)}</button></div>
    ${rows}
  </section>`;
}

function viewHome() {
  const started = Object.entries(player.progress)
    .map(([key, p]) => ({ a: lib.albumMap.get(key), p }))
    .filter(x => x.a)
    .sort((x, y) => y.p.at - x.p.at)
    .slice(0, 6);
  if (!started.length) {
    const recent = lib.albums.slice().sort((x, y) => (y.addedAt || 0) - (x.addedAt || 0)).slice(0, 10);
    return `${head('Pick up where you left off')}
      ${recent.length ? `<p class="empty" data-in style="margin-bottom:28px">Nothing started yet. Albums you leave halfway will wait here.</p>
      <div class="grid">${recent.map(a => `<button class="card" data-in data-startalbum="${esc(a.key)}">${cover(a)}<div class="t">${esc(a.title)}</div><div class="m num">${esc(a.artist)}${res(a) ? ' · ' + res(a) : ''}</div></button>`).join('')}</div>${youTeaser()}` : emptyLibrary()}`;
  }
  return `${head('Pick up where you left off')}
    <div class="resume">${started.map(({ a, p }) => {
      const before = a.tracks.slice(0, p.i).reduce((s, t) => s + (t.duration || 0), 0) + (p.pos || 0);
      const pct = a.duration ? Math.min(1, before / a.duration) : 0;
      return `<button class="card" data-in data-resume="${esc(a.key)}">
        ${cover(a)}
        <div class="t">${esc(a.title)}</div>
        <div class="bar"><i style="transform:scaleX(${pct.toFixed(3)})"></i></div>
        <div class="m num">Track ${p.i + 1} of ${a.tracks.length} · ${mins(a.duration - before)} min left</div>
      </button>`;
    }).join('')}</div>
    <div class="section-note" data-in>Started, not finished · ${plural(started.length, 'album')}</div>${youTeaser()}`;
}

// ---------- Yourself: your listening, counted by Folio Engine on this device ----------
const hm = ms => { const m = Math.round(ms / 60000); return ms > 0 && m < 1 ? 'under 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const PERIODS = [['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time']];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
let youPeriod = 'week';
const youTeaser = () => `<a class="youcard" data-in href="#/yourself" data-youteaser><div class="grow"><div class="eyebrow">Yourself</div><div class="yt" data-yt><span class="skel" style="width:12rem"></span></div><div class="m" data-ym>Your listening, counted on this device</div></div><span class="go">Open${icon.left(16)}</span></a>`;
async function fillYouTeaser() {
  const el = $('[data-youteaser]');
  if (!el) return;
  const s = listens.stats(await listens.allPlays(), 'week');
  if (!el.isConnected) return;
  $('[data-yt]', el).textContent = s.ms ? `${hm(s.ms)} this week` : 'Nothing counted yet this week';
  $('[data-ym]', el).textContent = s.topArtists[0] ? `Most played: ${s.topArtists[0].name} · ${plural(s.plays, 'play')} in all` : 'Play anything and Yourself starts counting';
}
function viewYourself() {
  return `${head('Yourself')}
    <div class="youbar" data-in><div class="seg" role="group" aria-label="Period">${PERIODS.map(([k, l]) => `<button class="${youPeriod === k ? 'on' : ''}" data-yp="${k}" aria-pressed="${youPeriod === k}" aria-label="${l}"><span class="full">${l}</span><span class="short">${l.replace(/^This /, '').replace(/^./, c => c.toUpperCase())}</span></button>`).join('')}</div><span class="m" data-since></span></div>
    <div class="you" data-you><div class="skel-lines"><span class="skel"></span><span class="skel"></span><span class="skel" style="width:60%"></span></div></div>`;
}
const pctChange = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
function barsHTML(vals, labels, cls, short = labels) {
  const max = Math.max(...vals, 1), top = vals.indexOf(Math.max(...vals));
  return `<div class="ybars ${cls}">${vals.map((v, i) => `<div class="yb${i === top && v ? ' top' : ''}" title="${esc(labels[i])}: ${hm(v)}"><i style="transform:scaleY(${(v / max).toFixed(3)})"></i><span>${esc(short[i])}</span></div>`).join('')}</div>`;
}
function rankHTML(items, row) {
  if (!items.length) return '<p class="m">Nothing yet</p>';
  const max = items[0].ms || 1;
  return `<ol class="yrank">${items.map((x, i) => `<li>${row(x)}<span class="ybar"><i style="transform:scaleX(${(x.ms / max).toFixed(3)})"></i></span><span class="m num">${hm(x.ms)} · ${plural(x.plays, 'play')}</span></li>`).join('')}</ol>`;
}
async function fillYourself() {
  const box = $('[data-you]');
  if (!box) return;
  const all = await listens.allPlays();
  const s = listens.stats(all, youPeriod);
  if (!box.isConnected) return;
  const since = $('[data-since]');
  if (since) since.textContent = s.since ? `Counting since ${new Date(s.since).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} · only on this device` : 'Counting starts with the next song you play · only on this device';
  if (!s.sessions) {
    box.innerHTML = `<p class="empty" data-in>${all.length ? `Nothing played ${PERIODS.find(p => p[0] === youPeriod)[1].toLowerCase()} yet.` : 'Play some music and Yourself fills in: time listened, top songs, artists and albums, when you listen, and more.'}</p>`;
    return;
  }
  const ch = s.prevMs != null ? pctChange(s.ms, s.prevMs) : null;
  const prevName = { week: 'last week', month: 'last month', year: 'last year' }[youPeriod];
  const busyH = s.clock.indexOf(Math.max(...s.clock));
  const hourLbl = h => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
  const albumCard = a => { const al = lib.albumMap.get(a.albumKey); return `<a class="card" href="${al ? albumHref(al) : '#/albums'}">${cover(al)}<div class="t">${esc(a.album || 'Unknown album')}</div><div class="m num">${esc(a.artist || '')} · ${hm(a.ms)}</div></a>`; };
  box.innerHTML = `
    <section class="yhero" data-in>
      <div class="ybig num">${hm(s.ms)}</div>
      <div class="m">listened${ch != null && prevName ? ` · ${ch >= 0 ? '+' : ''}${ch}% vs ${prevName} (${hm(s.prevMs)})` : ''}</div>
      <div class="yline num">${plural(s.plays, 'play')} · ${plural(s.songs, 'song')} · ${plural(s.artists, 'artist')} · ${plural(s.activeDays, 'day')} with music</div>
    </section>
    <div class="ystats" data-in>
      <div class="ys"><div class="m">Day streak</div><div class="v num">${s.streak}</div><div class="m">${s.bestStreak > s.streak ? `longest here ${s.bestStreak}` : 'days in a row'}</div></div>
      <div class="ys"><div class="m">Busiest day</div><div class="v num">${s.busiestDay ? new Date(s.busiestDay[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '–'}</div><div class="m">${s.busiestDay ? hm(s.busiestDay[1]) : ''}</div></div>
      <div class="ys"><div class="m">New to you</div><div class="v num">${s.newArtists}</div><div class="m">${s.newArtists === 1 ? 'artist' : 'artists'} · ${plural(s.newSongs, 'new song')}</div></div>
      <div class="ys"><div class="m">Lossless</div><div class="v num">${Math.round(s.lossless * 100)}%</div><div class="m">of the time · ${Math.round(s.hires * 100)}% hi-res</div></div>
    </div>
    <section class="ysec" data-in><h2 class="sh2">Top songs</h2>${rankHTML(s.topSongs, x => `<span class="tt"><span>${esc(x.title)}</span><small>${esc(x.artist)}</small></span>`)}</section>
    <section class="ysec" data-in><h2 class="sh2">Top artists</h2>${rankHTML(s.topArtists, x => `<a class="tt" href="${artistHref(x.name)}"><span>${esc(x.name)}</span></a>`)}</section>
    <section class="ysec" data-in><h2 class="sh2">Top albums</h2><div class="grid ygrid">${s.topAlbums.map(albumCard).join('')}</div></section>
    <section class="ysec" data-in><h2 class="sh2">When you listen</h2><p class="m">Most around ${hourLbl(busyH)}, and most on ${WEEKDAYS[s.week.indexOf(Math.max(...s.week))]}s</p>
      ${barsHTML(s.clock, s.clock.map((_, h) => hourLbl(h)), 'clock')}
      ${barsHTML(s.week, WEEKDAYS, 'week', WEEKDAYS.map(d => d.slice(0, 3)))}</section>
    ${s.decades.length ? `<section class="ysec" data-in><h2 class="sh2">By decade</h2>${rankHTML(s.decades.map(([d, ms]) => ({ d, ms, plays: s.sessions && 0 })).sort((a, b) => b.ms - a.ms), x => `<span class="tt"><span>${x.d}s</span></span>`).replace(/ · 0 plays/g, '')}</section>` : ''}
    ${s.first ? `<p class="section-note" data-in>${PERIODS.find(p => p[0] === youPeriod)[1]} began with ${esc(s.first.title)} by ${esc(s.first.artist)}</p>` : ''}`;
  hydrateCovers(box);
  gsap.from($$('[data-in]', box), { autoAlpha: 0, y: 12, stagger: 0.04, duration: 0.8 });
}

function viewLibrary() {
  if (!lib.songs.length) return `${head('Library')}${emptyLibrary()}`;
  const g = addList(lib.songs, null);
  return `${head('Library', true)}
    <div class="list-head"><span>${plural(lib.songs.length, 'song')}</span><button class="btn ghost sm" data-playgroup="${g}">${icon.play(16)}Play all</button></div>
    <div class="songs">${lib.songs.map((t, i) => rowHTML(t, g, i, { sub: t.artist, album: t.album })).join('')}</div>`;
}

function viewAlbums() {
  if (!lib.albums.length) return `${head('Albums')}${emptyLibrary()}`;
  const albums = lib.albums.slice().sort((x, y) => byName(x.title, y.title) || byName(x.artist, y.artist));
  return `${head('Albums')}${albums.map(a => {
    const g = addList(a.tracks, { type: 'album', key: a.key });
    const head = `${cover(a)}<div class="gt"><div class="s t">${esc(a.title)}</div><div class="m num">${esc(a.artist)}${a.year ? ' · ' + esc(a.year) : ''} · ${plural(a.tracks.length, 'track')} · ${mins(a.duration)} min${res(a) ? ' · ' + res(a) : ''}</div></div>`;
    return groupHTML(g, head, a.tracks.map((t, i) => rowHTML(t, g, i, { no: t.track || i + 1, sub: t.artist !== a.artist ? t.artist : '' })).join(''), a.key);
  }).join('')}`;
}

function viewArtists() {
  if (!lib.artists.length) return `${head('Artists')}${emptyLibrary()}`;
  return `${head('Artists')}${lib.artists.map(ar => {
    const tracks = ar.tracks;
    const g = addList(tracks, ar.albums.length === 1 && ar.albums[0].tracks.length === tracks.length ? { type: 'album', key: ar.albums[0].key } : null);
    const head = `${cover(ar.albums[0])}<div class="gt"><div class="s t">${esc(ar.name)}</div><div class="m num">${plural(ar.albums.length, 'album')} · ${plural(tracks.length, 'track')}</div></div>`;
    return groupHTML(g, head, tracks.map((t, i) => rowHTML(t, g, i, { sub: t.album })).join(''), ar.name);
  }).join('')}`;
}

function viewFolders() {
  if (!lib.folders.length) return `${head('Folders')}${emptyLibrary()}`;
  return `${head('Folders')}${lib.folders.map(f => {
    const g = addList(f.tracks, null);
    const head = `<div class="gt"><div class="s t">${esc(f.name)}</div><div class="m num">${f.parent ? esc(f.parent) + ' · ' : ''}${plural(f.tracks.length, 'track')}</div></div>`;
    return groupHTML(g, head, f.tracks.map((t, i) => rowHTML(t, g, i, { sub: t.artist })).join(''), 'folder:' + f.dir);
  }).join('')}`;
}

// ---------- playlists ----------
// Kept by Folio Engine on this device. The list is held here too, so views draw without waiting.
let pls = [];
async function syncPlaylists() {
  pls = await playlists();
  await Promise.all(pls.map(p => playlistImageUrl(p).catch(() => '')));
}
const plTracks = p => p.ids.map((id, i) => ({ t: lib.tracks.get(id), i })).filter(x => x.t);
const plMeta = p => { const ts = plTracks(p); const d = ts.reduce((n, x) => n + (x.t.duration || 0), 0); return `${plural(ts.length, 'song')}${d ? ` · ${mins(d)} min` : ''}`; };

// A playlist's picture: the one chosen for it, otherwise up to four of its album covers
function plCover(p) {
  const url = playlistImageNow(p);
  if (url) return `<div class="cover plc"><img src="${esc(url)}" alt="" class="ready now"></div>`;
  const albums = [...new Set(plTracks(p).map(x => x.t.albumKey))].map(k => lib.albumMap.get(k)).filter(Boolean);
  if (albums.length >= 4) return `<div class="cover plc mosaic">${albums.slice(0, 4).map(a => cover(a)).join('')}</div>`;
  if (albums.length) return cover(albums[0]);
  return `<div class="cover plc empty"><span>${icon.playlists(28)}</span></div>`;
}

function viewPlaylists() {
  const full = pls.length >= LIMITS.playlists;
  return `${head('Playlists')}
    <div class="grid">
      <button class="card plnew" data-in data-plnew ${full ? 'disabled' : ''}><div class="cover plc add"><span>${icon.plus(28)}</span></div><div class="t">New playlist</div><div class="m">${full ? `Up to ${LIMITS.playlists} playlists` : 'Name it, give it a picture'}</div></button>
      ${pls.map(p => `<button class="card" data-in data-plopen="${esc(p.id)}">${plCover(p)}<div class="t">${esc(p.name)}</div><div class="m num">${plMeta(p)}</div></button>`).join('')}
    </div>
    ${pls.length ? '' : `<p class="empty" data-in style="margin-top:2rem">No playlists yet. Make one here, or use ${icon.pladd(16)} on any song to start one.</p>`}`;
}

function viewPlaylist(id) {
  const p = pls.find(x => x.id === id);
  if (!p) return `${head('Playlists')}<p class="empty" data-in>This playlist is not on this device any more. <a href="#/playlists">See all playlists</a>.</p>`;
  const items = plTracks(p);
  const g = addList(items.map(x => x.t), { type: 'playlist', id: p.id });
  return `<div class="plhead" data-in>
      <button class="plart" data-pledit="${esc(p.id)}" aria-label="Edit playlist">${plCover(p)}</button>
      <div class="plinfo">
        <button class="textlink" data-plback>${icon.left(14)}Playlists</button>
        <h1 class="s title">${esc(p.name)}</h1>
        <div class="m num">${plMeta(p)}${items.length < p.ids.length ? ` · ${plural(p.ids.length - items.length, 'song')} not in the library now` : ''}</div>
        <div class="placts">
          <button class="btn sm" data-playgroup="${g}" ${items.length ? '' : 'disabled'}>${icon.play(16)}Play</button>
          <button class="btn ghost sm" data-pledit="${esc(p.id)}">${icon.edit(16)}Edit</button>
        </div>
      </div>
    </div>
    ${items.length ? `<div class="songs">${items.map((x, n) => rowHTML(x.t, g, n, { sub: x.t.artist, album: x.t.album, plIndex: x.i })).join('')}</div>`
    : `<p class="empty" data-in>Empty for now. Add songs with ${icon.pladd(16)} next to any song, or on an album.</p>`}`;
}

// Reorder a playlist: drag a row by its handle, or focus the handle and use the arrow keys
function bindPlaylistMoves(list) {
  if (!list) return;
  const commit = async (from, to) => {
    if (from === to) { refreshView(); return; }
    await movePlaylistItem(viewId, from, to);
    await syncPlaylists();
    sfx('soft');
    refreshView();
  };
  list.addEventListener('keydown', e => {
    const g = e.target.closest('[data-plgrip]');
    if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const rows = $$('.trkw', list), at = rows.indexOf(g.closest('.trkw'));
    const to = rows[at + (e.key === 'ArrowUp' ? -1 : 1)];
    if (!to) return;
    const dest = +$('[data-plgrip]', to).dataset.plgrip;
    commit(+g.dataset.plgrip, dest).then(() => $(`[data-plgrip="${dest}"]`)?.focus());
  });
  list.addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-plgrip]');
    if (!g || e.button !== 0) return;
    e.preventDefault();
    const rows = $$('.trkw', list), row = g.closest('.trkw'), from = rows.indexOf(row);
    const tops = rows.map(r => r.offsetTop), h = row.offsetHeight;
    const y0 = e.clientY;
    let to = from;
    row.classList.add('lift');
    g.setPointerCapture(e.pointerId);
    const move = ev => {
      const dy = Math.max(tops[0] - tops[from], Math.min(tops[rows.length - 1] - tops[from], ev.clientY - y0));
      gsap.set(row, { y: dy });
      const n = Math.max(0, Math.min(rows.length - 1, Math.round((tops[from] + dy - tops[0]) / h)));
      if (n === to) return;
      to = n;
      rows.forEach((r, i) => { if (r !== row) gsap.to(r, { y: i > from && i <= to ? -h : i < from && i >= to ? h : 0, duration: 0.25, ease: 'power2.out', overwrite: true }); });
    };
    const up = () => {
      g.removeEventListener('pointermove', move);
      g.removeEventListener('pointerup', up);
      g.removeEventListener('pointercancel', up);
      const dest = to === from ? null : +$('[data-plgrip]', rows[to]).dataset.plgrip;
      gsap.to(row, { y: tops[to] - tops[from], duration: 0.2, ease: 'power2.out', onComplete: () => commit(+g.dataset.plgrip, dest ?? +g.dataset.plgrip) });
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up);
    g.addEventListener('pointercancel', up);
  });
}

// Pick a playlist for one or more songs; a new one can be made right here
function openPlaylistPicker(ids, { name = '', coverKey = '' } = {}) {
  if (!ids?.length) return;
  const one = ids.length === 1 ? lib.tracks.get(ids[0]) : null;
  const { el, close } = panel(`
    <div class="eyebrow">${one ? esc(one.title) : name ? `${esc(name)} · ${plural(ids.length, 'song')}` : plural(ids.length, 'song')}</div>
    <h2 class="s">Add to playlist</h2>
    <form class="plform" data-plmake>
      <input name="n" maxlength="${LIMITS.name}" value="${esc(name)}" placeholder="New playlist name" aria-label="New playlist name" autocomplete="off" spellcheck="false">
      <button class="btn sm" ${pls.length >= LIMITS.playlists ? 'disabled' : ''}>${coverKey ? 'Make playlist' : 'Make it'}</button>
    </form>
    ${coverKey ? '<div class="plnote">A new playlist made from the album takes its name and its cover. Both can be changed later.</div>' : ''}
    <div class="plpick">${pls.map(p => `<button class="plrow" data-plto="${esc(p.id)}">${plCover(p)}<span class="tt"><span>${esc(p.name)}</span><small class="num">${plMeta(p)}</small></span>${ids.every(x => p.ids.includes(x)) ? `<span class="have">${icon.check()}Added</span>` : ''}</button>`).join('')}</div>
    <div class="foot"><button class="textlink" data-close>Close</button></div>`, 'plpanel');
  hydrateCovers(el);
  const into = async id => {
    const r = await addToPlaylist(id, ids);
    await syncPlaylists();
    const p = pls.find(x => x.id === id);
    sfx(r.added ? 'done' : 'soft');
    toast(r.added ? `Added to ${p.name}${r.full ? `. It is full at ${LIMITS.songs.toLocaleString()} songs` : ''}` : r.full ? `${p.name} is full at ${LIMITS.songs.toLocaleString()} songs` : `Already in ${p.name}`,
      'Open', () => { location.hash = '#/playlists/' + encodeURIComponent(id); });
    close();
    if (viewRoute === 'playlists') refreshView();
  };
  $('[data-plmake]', el).addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const p = await createPlaylist(e.target.n.value);
      if (coverKey) {
        const blob = await db.get('covers', coverKey).catch(() => null);
        if (blob instanceof Blob) await setPlaylistImage(p.id, new File([blob], 'cover', { type: /^image\//.test(blob.type) ? blob.type : 'image/jpeg' })).catch(() => {});
      }
      await into(p.id);
    }
    catch (err) { toast(err instanceof PlaylistError ? err.message : 'That playlist could not be made.'); }
  });
  el.addEventListener('click', e => { const b = e.target.closest('[data-plto]'); if (b) into(b.dataset.plto); });
  if (!pls.length) setTimeout(() => $('input', el)?.focus(), 250);
}

// Closing a panel steps back in history; a new address is set only once that step has happened
function closeThenGo(close, hash) {
  addEventListener('popstate', () => setTimeout(() => { location.hash = hash; }), { once: true });
  close();
}

// Make or edit a playlist: name and picture, and deleting it
function openPlaylistEdit(p) {
  const making = !p;
  let picked = null, dropImage = false;
  const { el, close } = panel(`
    <div class="eyebrow">${making ? 'New playlist' : 'Playlist'}</div>
    <h2 class="s">${making ? 'Make a playlist' : 'Edit playlist'}</h2>
    <div class="pledit">
      <button class="plpic" data-plpic aria-label="Choose a picture">${p ? plCover(p) : `<div class="cover plc empty"><span>${icon.image(28)}</span></div>`}</button>
      <div class="plfields">
        <label class="lbl" for="pl-name">Name</label>
        <input id="pl-name" class="field" maxlength="${LIMITS.name}" value="${p ? esc(p.name) : ''}" placeholder="Playlist ${pls.length + 1}" autocomplete="off" spellcheck="false">
        <div class="plpicacts"><button class="textlink" data-plpic>${icon.image(14)}Choose picture</button>${p?.image ? '<button class="textlink" data-plnopic>Remove picture</button>' : ''}</div>
        <div class="m">JPEG, PNG, WebP, GIF or AVIF, up to 15 MB. It is cropped square and kept only on this device.</div>
      </div>
    </div>
    <div class="foot">${making ? '' : '<button class="textlink danger" data-pldel>Delete playlist</button>'}<span class="sp"></span><button class="textlink" data-close>Cancel</button><button class="btn sm" data-plsave>${making ? 'Make playlist' : 'Save'}</button></div>`, 'plpanel');
  hydrateCovers(el);
  const name = $('#pl-name', el);
  const showPic = url => { $('.plpic', el).innerHTML = `<div class="cover plc"><img src="${esc(url)}" alt="" class="ready now"></div>`; };
  const save = async () => {
    try {
      const target = making ? await createPlaylist(name.value) : p;
      if (!making && name.value.trim()) await renamePlaylist(p.id, name.value);
      if (picked) await setPlaylistImage(target.id, picked);
      else if (dropImage) await clearPlaylistImage(target.id);
      await syncPlaylists();
      sfx('done');
      if (making) closeThenGo(close, '#/playlists/' + encodeURIComponent(target.id));
      else { close(); if (viewRoute === 'playlists') refreshView(); }
    } catch (err) { sfx('error'); toast(err instanceof PlaylistError ? err.message : 'That could not be saved.'); }
  };
  name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-plsave]')) return save();
    if (e.target.closest('[data-plpic]')) {
      const f = await pickOne('image/jpeg,image/png,image/webp,image/gif,image/avif');
      if (!f) return;
      if (f.size > LIMITS.imageBytes) { toast('That picture is larger than 15 MB.'); return; }
      picked = f; dropImage = false;
      const url = URL.createObjectURL(f);
      showPic(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      sfx('tap');
      return;
    }
    if (e.target.closest('[data-plnopic]')) { picked = null; dropImage = true; $('.plpic', el).innerHTML = `<div class="cover plc empty"><span>${icon.image(28)}</span></div>`; sfx('tap'); return; }
    const del = e.target.closest('[data-pldel]');
    if (del) {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = `Delete "${p.name}"? Tap again`; sfx('tap'); return; }
      await deletePlaylist(p.id);
      await syncPlaylists();
      sfx('done');
      toast(`Deleted ${p.name}`);
      closeThenGo(close, '#/playlists');
    }
  });
  setTimeout(() => name.focus(), 250);
}

// ---------- album and artist pages ----------
const albumHref = a => '#/album/' + encodeURIComponent(a.key);
const artistHref = name => '#/artist/' + encodeURIComponent(name);
const artistOf = name => lib.artists.find(ar => ar.name === name) || lib.artists.find(ar => fold(ar.name) === fold(name))
  || (splitArtists(name).length > 1 ? artistOf(splitArtists(name)[0]) : null);
// Each artist of a song as its own link ("MAN WITH A MISSION", "milet"), not one name
const artistBtns = name => { const n = splitArtists(name); return (n.length ? n : [name]).map(x => `<button class="lnk" data-goartist="${esc(x)}">${esc(x)}</button>`).join(', '); };
const artistLinksA = name => { const n = splitArtists(name); return (n.length ? n : [name]).map(x => `<a class="hby" href="${artistHref(x)}">${esc(x)}</a>`).join('<span class="hbysep">, </span>'); };
const fold = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const shuffled = ids => { const a = ids.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const albumCard = a => `<a class="card" data-in href="${albumHref(a)}">${cover(a)}<div class="t">${esc(a.title)}</div><div class="m num">${a.year ? esc(a.year) + ' · ' : ''}${plural(a.tracks.length, 'track')}</div></a>`;

function viewAlbum(key) {
  const a = lib.albumMap.get(key);
  if (!a) return `${head('Albums')}<p class="empty" data-in>This album is not in your library now. <a href="#/albums">See all albums</a>.</p>`;
  const g = addList(a.tracks, { type: 'album', key: a.key });
  const by = artistOf(a.artist);
  const more = by ? by.albums.filter(x => x.key !== a.key) : [];
  const fmts = [...new Set(a.tracks.map(t => t.format).filter(Boolean))].join(', ');
  return `<div class="hero" data-in>
      <div class="hart">${cover(a)}</div>
      <div class="hinfo">
        <a class="textlink back" href="#/albums">${icon.left(14)}Albums</a>
        <h1 class="s title">${esc(a.title)}</h1>
        <div class="hbys">${a.artist === 'Various artists' ? `<a class="hby" href="${artistHref(a.artist)}">${esc(a.artist)}</a>` : artistLinksA(a.artist)}</div>
        <div class="m num">${a.year ? esc(a.year) + ' · ' : ''}${plural(a.tracks.length, 'track')} · ${mins(a.duration)} min${res(a) ? ' · ' + res(a) : fmts ? ' · ' + esc(fmts) : ''}</div>
        <div class="placts">
          <button class="btn sm" data-playgroup="${g}">${icon.play(16)}Play</button>
          <button class="btn ghost sm" data-shufflegroup="${g}">${icon.shuffle(16)}Shuffle</button>
          <button class="btn ghost sm" data-pladdgroup="${g}">${icon.pladd(16)}Add to playlist</button>
          <button class="btn ghost sm" data-edittags="album">${icon.edit(16)}Edit tags</button>
        </div>
      </div>
    </div>
    <div class="songs">${a.tracks.map((t, i) => rowHTML(t, g, i, { no: t.track || i + 1, sub: t.artist !== a.artist ? t.artist : '' })).join('')}</div>
    ${more.length ? `<h2 class="sh2" data-in>More by ${esc(a.artist)}</h2><div class="grid">${more.map(albumCard).join('')}</div>` : ''}`;
}

// The artist's photo: one chosen by you, else Wikipedia's, else their album covers
const artistPhotoUrls = new Map();
function artistPhotoHTML(ar, info) {
  const blob = info?.ownPhoto || info?.photo;
  if (blob instanceof Blob) {
    let u = artistPhotoUrls.get(ar.name);
    if (!u || u.blob !== blob) { if (u) URL.revokeObjectURL(u.url); u = { blob, url: URL.createObjectURL(blob) }; artistPhotoUrls.set(ar.name, u); }
    return `<div class="cover plc"><img src="${esc(u.url)}" alt="" class="ready now"></div>`;
  }
  if (info?.photoUrl) return `<div class="cover plc"><img src="${esc(info.photoUrl)}" alt="" class="ready now" referrerpolicy="no-referrer" data-aimg></div>`;
  return ar.albums.length >= 4 ? `<div class="cover plc mosaic">${ar.albums.slice(0, 4).map(a => cover(a)).join('')}</div>` : cover(ar.albums[0]);
}
function viewArtist(name) {
  const ar = artistOf(name);
  if (!ar) return `${head('Artists')}<p class="empty" data-in>This artist is not in your library now. <a href="#/artists">See all artists</a>.</p>`;
  const tracks = ar.tracks;
  const g = addList(tracks, ar.albums.length === 1 && ar.albums[0].tracks.length === tracks.length ? { type: 'album', key: ar.albums[0].key } : null);
  const dur = tracks.reduce((n, t) => n + (t.duration || 0), 0);
  const looking = settings.artistInfo && navigator.onLine;
  return `<div class="hero artist" data-in>
      <div class="hart" data-aphoto>${artistPhotoHTML(ar, null)}</div>
      <div class="hinfo">
        <a class="textlink back" href="#/artists">${icon.left(14)}Artists</a>
        <h1 class="s title">${esc(ar.name)}</h1>
        <div class="adesc" data-adesc>${looking ? '<span class="skel" style="width:16rem"></span>' : ''}</div>
        <div class="m num">${plural(ar.albums.length, 'album')} · ${plural(tracks.length, 'song')} · ${mins(dur)} min in your library</div>
        <div class="placts">
          <button class="btn sm" data-playgroup="${g}">${icon.play(16)}Play</button>
          <button class="btn ghost sm" data-shufflegroup="${g}">${icon.shuffle(16)}Shuffle</button>
          <button class="btn ghost sm" data-aphotoset>${icon.image(16)}Photo</button>
        </div>
      </div>
    </div>
    <section class="about" data-about>${looking ? `<div class="skel-lines" aria-label="Looking up ${esc(ar.name)}"><span class="skel"></span><span class="skel"></span><span class="skel" style="width:62%"></span></div>` : settings.artistInfo ? '' : `<p class="m">Artist info is off. Turn it on in <a href="#/settings">Settings</a>.</p>`}</section>
    <h2 class="sh2" data-in>Albums</h2>
    <div class="grid">${ar.albums.map(albumCard).join('')}</div>
    <h2 class="sh2" data-in>Songs</h2>
    <div class="songs">${tracks.map((t, i) => rowHTML(t, g, i, { sub: t.album })).join('')}</div>`;
}
// Fill the artist page once Folio Engine has looked them up (from its own store first, then online)
async function fillArtist(name) {
  const ar = artistOf(name);
  if (!ar) return;
  const show = info => {
    if (viewRoute !== 'artist' || viewId !== name) return;
    const photo = $('[data-aphoto]'), desc = $('[data-adesc]'), about = $('[data-about]');
    if (!photo || !desc || !about) return;
    const swap = (el, html) => gsap.to(el, { autoAlpha: 0, duration: 0.2, ease: 'drift', onComplete: () => { el.innerHTML = html; hydrateCovers(el); gsap.to(el, { autoAlpha: 1, duration: 0.5, ease: 'power2.out' }); } });
    if (info?.ownPhoto || info?.photo) swap(photo, artistPhotoHTML(ar, info));
    else if (info?.photoUrl) {
      // shown only once it has really arrived; offline the album covers simply stay
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => { if (photo.isConnected && viewRoute === 'artist' && viewId === name) swap(photo, artistPhotoHTML(ar, info)); };
      img.src = info.photoUrl;
    }
    swap(desc, info?.found && info.description ? `<span>${esc(info.description[0].toUpperCase() + info.description.slice(1))}</span>` : '');
    if (info?.found) {
      const paras = info.extract.split(/\n+/).slice(0, 2).map(p => `<p>${esc(p)}</p>`).join('');
      swap(about, `<div class="atext">${paras}</div><div class="credit"><a href="${esc(info.url)}" target="_blank" rel="noopener noreferrer">${esc(info.credit || 'From Wikipedia, CC BY-SA')} ↗</a></div>`);
    } else gsap.to(about, { autoAlpha: 0, height: 0, marginBottom: 0, duration: 0.4, ease: 'drift', onComplete: () => { about.innerHTML = ''; about.style.display = 'none'; } });
  };
  const cached = await cachedArtist(name).catch(() => null);
  if (cached?.ownPhoto || cached?.photo || cached?.photoUrl) show(cached);
  if (!settings.artistInfo) { if (cached) show(cached); return; }
  // placeholders are not people: nothing to look up
  if (/^(unknown artist|various artists)$/i.test(name)) { show(null); return; }
  try { const info = await artistInfo(name, { albums: ar.albums.map(a => a.title) }); if (info?.at !== cached?.at || !cached) show(info); } catch { if (!cached) show(null); }
}

// Folders on the phone as an expandable tree. Leaving a folder out leaves out everything inside it.
const openFolders = new Set();
function folderRows() {
  const tree = phoneFolderTree();
  if (!tree.kids.size) {
    refreshPhoneFolders().then(() => { const fl = $('[data-flist]'); if (fl && phoneFolders().length) fl.innerHTML = folderRows(); }).catch(() => {});
    return '<div class="m">Reading folders…</div>';
  }
  const ex = excludedFolders();
  const rows = [];
  const walk = (node, depth, parentOff) => {
    const kids = [...node.kids.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const f of kids) {
      const self = ex.includes(f.path);
      const off = parentOff || self;
      const open = openFolders.has(f.path);
      rows.push(`<div class="frow${off ? ' off' : ''}" style="--depth:${depth}">
        ${f.kids.size ? `<button class="ib fx${open ? ' on' : ''}" data-fopen="${esc(f.path)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} folders in ${esc(f.name)}">${icon.down(16)}</button>` : '<span class="fx"></span>'}
        <span class="fp">${esc(f.name)}</span><span class="fn num">${plural(f.n, 'song')}</span>
        ${parentOff ? '<span class="fstate">With its folder</span>' : `<button class="btn ghost sm" data-exclude="${esc(f.path)}" aria-pressed="${self}">${self ? 'Left out' : 'Included'}</button>`}
      </div>`);
      if (open) walk(f, depth + 1, off);
    }
  };
  walk(tree, 0, false);
  return rows.join('');
}

// Settings: one card per subject. Language opens a page of its own.
const sgroup = (title, rows, note = '') => `<section class="sgroup" data-in><h2 class="sh">${title}</h2>${note ? `<p class="snote">${note}</p>` : ''}<div class="sbody">${rows}</div></section>`;
// Settings › Other › Storage (Android): what FolioPlayer keeps on the phone, folder by folder
let storageInfo = null;
const mb = b => `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
const storageName = p => {
  const known = [[/^cache\/WebView/i, 'WebView cache'], [/IndexedDB/i, 'Library data (covers, lyrics, levels)'], [/mlkit|translate/i, 'Translation languages'],
    [/^cache\//, 'Cache'], [/^app_webview\//, 'WebView data'], [/^code_cache/, 'Code cache'], [/^files\//, 'Files'], [/^no_backup\//, 'Kept, not backed up']];
  const k = known.find(([re]) => re.test(p));
  return k ? `${k[1]} · ${p.replace(/\/$/, '')}` : p.replace(/\/$/, '');
};
const storageRow = () => `<div class="set fstore"><div class="grow"><div class="t">Storage</div><div class="m">${storageInfo ? `${mb(storageInfo.total)} in FolioPlayer's own folder, ${mb(storageInfo.cache)} of it cache. Your music is not counted: it stays where it is` : "What FolioPlayer keeps on this phone, folder by folder. Your music is not counted"}</div>
  ${storageInfo ? `<div class="fmlist mo">${storageInfo.folders.slice(0, 14).map(f => `<div>${esc(mb(f.bytes))} · ${esc(storageName(f.path))}</div>`).join('')}</div>
  <div class="fmbtns"><button class="btn ghost sm" data-st="copy">Copy</button></div>` : ''}</div><button class="btn ghost sm" data-st="check">${storageInfo ? 'Check again' : 'Check'}</button></div>`;
// Settings › Other › Frame meter: for testing how smooth the motions are on this phone
const frameMeterRow = () => `<div class="set fmeter"><div class="grow"><div class="t">Frame meter</div><div class="m">Measures every opening and closing of Now Playing, ImConcert, Lyrics, Up next and Info, as the screen shows it. For testing; it stays off when FolioPlayer restarts</div>
  ${meter.on ? `<div class="fmlist mo">${frameResults.length ? frameResults.slice(0, 12).map(r => `<div>${esc(frameLine(r))}</div>`).join('') : '<div>Open and close things, then come back here</div>'}</div>
  <div class="fmbtns"><button class="btn ghost sm" data-fm="copy"${frameResults.length ? '' : ' disabled'}>Copy</button><button class="textlink" data-fm="clear">Clear</button></div>` : ''}</div>${`<button class="btn ghost sm" data-fm="toggle">${meter.on ? 'On' : 'Off'}</button>`}</div>`;
const toggleBtn = (k, on) => `<button class="btn ghost sm" data-toggle="${k}">${on ? 'On' : 'Off'}</button>`;

function viewSettings(sub) {
  if (sub === 'language') return viewLanguage();
  const rootCount = lib.songs.filter(t => t.src === 'root').length;
  const folderLine = lib.root
    ? (folderState === 'prompt' ? `${esc(lib.rootName)} · needs permission` : `${esc(lib.rootName)} · ${plural(rootCount, 'track')}`)
    : 'Not linked';
  const dupLine = settings.dedupe
    ? (lib.hidden ? `${lib.hidden} ${lib.hidden === 1 ? 'copy' : 'copies'} hidden, the best version stays` : 'No duplicates found')
    : 'Every file is shown, copies included';
  const langCount = Object.values(LANGS).flatMap(l => l.name.split(', ')).length; // Hindi, Marathi, Nepali share one entry
  const waiting = PACKS.filter(p => !p.auto && !packState[p.id]).map(p => p.title);
  const folderBtns = NATIVE
    ? `<button class="btn ghost sm" data-set="folder">${lib.root ? 'Scan again' : 'Find music'}</button>`
    : lib.needsFolder || (folderMode === 'session' && lib.root)
      ? `<button class="btn ${lib.needsFolder ? '' : 'ghost '}sm" data-set="again">${icon.refresh(16)}Choose again</button>`
      : lib.root ? `<button class="btn ghost sm" data-set="refresh">${icon.refresh(16)}Refresh</button><button class="btn ghost sm" data-set="folder">Change</button>` : `<button class="btn ghost sm" data-set="folder">Choose folder</button>`;
  const folderNote = lib.needsFolder ? `${esc(lib.rootName)} · Firefox needs it chosen again to play`
    : lib.root ? `${esc(lib.rootName)} · ${plural(rootCount, 'track')}${folderMode === 'handle' ? ' · new songs show up on their own' : folderMode === 'session' ? ' · choose it again to see new songs, or pick another folder' : ''}` : 'No folder yet';
  return `${head('Settings')}
  <div class="settings">
    ${sgroup('Music', `
      <div class="set"><div class="grow"><div class="t">${NATIVE ? 'Phone music' : 'Music folder'}</div><div class="m" data-foldernote>${folderState === 'prompt' ? `${esc(lib.rootName)} · needs permission` : folderNote}</div></div>${folderBtns}</div>
      ${NATIVE && lib.root ? `<div class="set folders"><div class="grow"><div class="t">Folders on this phone</div><div class="m">Leave out voice notes, downloads and the like</div><div class="flist" data-flist>${folderRows()}</div></div></div>` : ''}
      <div class="set"><div class="grow"><div class="t">Add songs from elsewhere</div><div class="m">Choose files, or drop files${folderMode === 'native' ? '' : ' and folders'} on the window</div></div>${toggleBtn('drop', settings.drop)}<button class="btn ghost sm" data-set="files">Choose files</button></div>
      <div class="set"><div class="grow"><div class="t">Hide duplicates</div><div class="m dup">${dupLine}</div></div>${toggleBtn('dedupe', settings.dedupe)}</div>`)}
    ${sgroup('Playback', `
      <div class="set"><div class="grow"><div class="t">Volume levelling</div><div class="m">Songs play at a similar loudness</div></div>${toggleBtn('replaygain', settings.replaygain)}</div>
      <div class="set"><div class="grow"><div class="t">Gapless</div><div class="m">No silence between songs</div></div>${toggleBtn('gapless', settings.gapless)}</div>
      <div class="set"><div class="grow"><div class="t">Gentle fades</div><div class="m">Music eases in and out on play and pause</div></div>${toggleBtn('fades', settings.fades)}</div>`)}
    ${sgroup('Lyrics', `
      <div class="set"><div class="grow"><div class="t">Find lyrics automatically</div><div class="m">Songs without lyrics are looked up when you open Lyrics</div></div>${toggleBtn('autoLyrics', settings.autoLyrics)}</div>
      <div class="set"><div class="grow"><div class="t">Translate</div><div class="m">${supported() ? 'Lyrics in English or Indonesian, and other scripts in Latin letters, made on this device. In Lyrics, press Translate to start and hold it to turn it off' : FIREFOX ? 'Firefox has no translator, so Translate shows other scripts in Latin letters only. Use Edge or Chrome for translation' : 'Translation needs Edge 148 or Chrome 138 or newer. Latin letters work everywhere'}</div></div>${toggleBtn('translate', settings.translate)}</div>
      <a class="set link" href="#/settings/language"><div class="grow"><div class="t">Dictionaries</div><div class="m">${langCount} languages · ${waiting.length ? `${waiting.join(', ')} not downloaded` : 'all on this device'}</div></div><span class="go">Manage${icon.left(16)}</span></a>`,
      'Lyrics you save go into the song’s own file, and lyrics come from there first, then from a .lrc file beside it, then from the internet when allowed.')}
    ${sgroup('Theme', `
      ${themeRow()}
      <div class="set"><div class="grow"><div class="t">Size</div><div class="m">Text and controls scale together</div></div>
        <div class="seg" role="group" aria-label="Interface size">${Object.keys(UI_SIZES).map(k => `<button class="${uiSize() === k ? 'on' : ''}" data-size="${k}" aria-pressed="${uiSize() === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div></div>
      ${NATIVE ? `<div class="set"><div class="grow"><div class="t">Duration</div><div class="m">How the length of a song is drawn in Now Playing and Lyrics</div></div>
        <div class="seg" role="group" aria-label="Duration">${[['wave', 'Waveform'], ['bar', 'Normal']].map(([k, l]) => `<button class="${settings.duration === k ? 'on' : ''}" data-dur="${k}" aria-pressed="${settings.duration === k}">${l}</button>`).join('')}</div></div>` : ''}`)}
    ${sgroup('Other', `
      ${NATIVE ? `<div class="set"><div class="grow"><div class="t">Vibration</div><div class="m">A light tap when you press, a firmer one when you hold</div></div>${toggleBtn('haptics', settings.haptics !== false)}</div>` : ''}
      ${navBarRow()}
      <div class="set"><div class="grow"><div class="t">Interface sounds</div><div class="m">Soft taps and chimes</div></div>${toggleBtn('sounds', settings.sounds)}</div>
      ${NATIVE ? frameMeterRow() + storageRow() : ''}`,
      `${NATIVE ? 'Vibration, ' : ''}the menu bar at the bottom${NATIVE ? '' : ' of small windows'}, and interface sounds`)}
    ${sgroup('Folio Engine', engineModules(), 'Everything here stays on this device. Your music files change only when you save tags or lyrics, or delete a song.')}
    ${sgroup('About', `
      <div class="set"><div class="grow"><div class="t">Version ${esc(VERSION)}</div><div class="m">${NATIVE ? 'New versions come as an APK on GitHub' : 'Updates arrive on their own'} · <span class="mo">${esc(String(self.FOLIO_BUILD || 'dev'))}</span></div></div><button class="btn ghost sm" data-set="whatsnew">What's new</button></div>
      <div class="set"><div class="grow"><div class="t">Browsers</div><div class="m">${FIREFOX ? 'You are on Firefox: a few things work differently' : 'Edge, Chrome and Firefox, and what each can do'}</div></div><button class="btn ghost sm" data-set="browsers">See</button></div>
      <div class="set"><div class="grow"><div class="t">Terms of Service</div><div class="m">Short, and honest</div></div><button class="btn ghost sm" data-set="terms">Read</button></div>`)}
  </div>`;
}

// ---------- themes in Settings ----------
const swatch = c => `<span class="sw" style="background:${c.ground}"><i style="background:${c.text}"></i><b style="background:${c.accent}"></b></span>`;
function themeRow() {
  const st = loadTheme();
  const have = st.customs.map((c, i) => c && { c, i }).filter(Boolean);
  const card = (mode, label, c) => `<button class="tcard${st.mode === mode ? ' on' : ''}" data-tpick="${mode}" aria-pressed="${st.mode === mode}">${swatch(c)}<span>${label}</span></button>`;
  const customC = have.length ? (st.customs[st.slot] || have[0].c) : { ground: '#2B2433', text: '#EFE9F4', accent: '#D7A6E3' };
  return `<div class="set theme"><div class="grow"><div class="t">Theme</div><div class="m">White, Black, or your own colours. Up to ${MAX_CUSTOM} custom presets</div>
    <div class="tcards">${card('white', 'White', BASE.white)}${card('black', 'Black', BASE.black)}${card('custom', have.length ? 'Custom' : 'Custom…', customC)}</div>
    ${st.mode === 'custom' || have.length ? `<div class="presets">${st.customs.map((c, i) => c
      ? `<span class="preset${st.mode === 'custom' && st.slot === i ? ' on' : ''}"><button class="pick" data-tslot="${i}" aria-pressed="${st.mode === 'custom' && st.slot === i}">${swatch(c)}<span>${esc(c.name)}</span></button><button class="ib" data-tedit="${i}" aria-label="Edit ${esc(c.name)}" title="Edit">${icon.edit(16)}</button></span>`
      : '').join('')}${have.length < MAX_CUSTOM ? `<button class="preset new" data-tedit="new">${icon.plus(16)}New preset</button>` : ''}</div>` : ''}
  </div></div>`;
}
// After a theme change only the Theme row of Settings changes (the colours themselves are CSS variables);
// rebuilding the whole page inside the change made it heavy
function paintThemeRow() {
  const row = viewRoute === 'settings' && $('.set.theme');
  if (row) row.outerHTML = themeRow();
}
const pointOf = e => (e?.clientX || e?.clientY ? { x: e.clientX, y: e.clientY } : null);
function pickTheme(mode, slot, e) {
  const st = loadTheme();
  if (mode === 'custom' && slot == null) {
    const first = st.customs.findIndex(Boolean);
    if (first < 0) { openThemeEditor(null); return; }
    slot = st.customs[st.slot] ? st.slot : first;
  }
  if (st.mode === mode && (mode !== 'custom' || st.slot === slot)) return;
  sfx('toggle');
  switchTheme({ ...st, mode, slot: slot ?? st.slot }, pointOf(e), paintThemeRow);
}
// Edit or make a custom preset: three colours, previewed live on the whole app while the panel is open
function openThemeEditor(slot) {
  const saved = loadTheme();
  const i = slot == null ? saved.customs.findIndex(c => !c) : slot;
  if (i < 0) { toast(`You can keep up to ${MAX_CUSTOM} custom presets.`); return; }
  const start = saved.customs[i] || { name: `Custom ${i + 1}`, ...fromAccent('#D7A6E3') };
  let cur = { ...start }, kept = false;
  const field = (k, label) => `<label class="cfield"><span class="lbl">${label}</span><span class="cpick"><input type="color" data-c="${k}" value="${cur[k]}" aria-label="${label}"><input class="field mo" data-hex="${k}" value="${cur[k]}" maxlength="7" spellcheck="false" aria-label="${label} as a hex code"></span></label>`;
  const { el, close } = panel(`
    <div class="eyebrow">Theme · custom preset ${i + 1} of ${MAX_CUSTOM}</div>
    <h2 class="s">${saved.customs[i] ? 'Edit preset' : 'New preset'}</h2>
    <label class="lbl" for="th-name">Name</label>
    <input id="th-name" class="field" maxlength="24" value="${esc(cur.name)}" spellcheck="false" autocomplete="off">
    <div class="cfields">${field('ground', 'Background')}${field('text', 'Text')}${field('accent', 'Accent')}</div>
    <div class="cnote" data-cnote></div>
    <div class="plpicacts"><button class="textlink" data-fromaccent>Build the whole theme from the accent</button></div>
    <div class="foot">${saved.customs[i] ? '<button class="textlink danger" data-tdel>Delete preset</button>' : ''}<span class="sp"></span><button class="textlink" data-close>Cancel</button><button class="btn sm" data-tsave>Save and use</button></div>`, 'plpanel themeed');
  const preview = () => {
    for (const k of ['ground', 'text', 'accent']) { $(`[data-c="${k}"]`, el).value = cur[k]; const hx = $(`[data-hex="${k}"]`, el); if (document.activeElement !== hx) hx.value = cur[k]; }
    const tg = contrast(cur.text, cur.ground), ag = contrast(cur.accent, cur.ground);
    $('[data-cnote]', el).innerHTML = `Text on background ${tg.toFixed(1)} : 1${tg < 4.5 ? ' · <b>hard to read, aim for 4.5 or more</b>' : ''} · accent ${ag.toFixed(1)} : 1${ag < 3 ? ' · <b>the accent may not stand out</b>' : ''}`;
    const st = loadTheme(); st.customs = st.customs.slice(); st.customs[i] = { ...cur, name: cur.name || `Custom ${i + 1}` };
    applyTheme({ ...st, mode: 'custom', slot: i });
  };
  el.addEventListener('input', e => {
    const c = e.target.closest('[data-c]'), h = e.target.closest('[data-hex]');
    if (c) cur[c.dataset.c] = c.value.toLowerCase();
    if (h) { let v = h.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (/^#[0-9a-f]{6}$/i.test(v)) cur[h.dataset.hex] = v.toLowerCase(); else return; }
    if (e.target.id === 'th-name') { cur.name = e.target.value; return; }
    preview();
  });
  el.addEventListener('click', e => {
    if (e.target.closest('[data-fromaccent]')) { cur = { ...cur, ...fromAccent(cur.accent) }; sfx('tap'); preview(); return; }
    if (e.target.closest('[data-tsave]')) {
      const st = loadTheme(); st.customs = st.customs.slice();
      st.customs[i] = { ...cur, name: (cur.name || '').trim().slice(0, 24) || `Custom ${i + 1}` };
      kept = true; sfx('done');
      switchTheme({ ...st, mode: 'custom', slot: i }, null, paintThemeRow);
      close();
      return;
    }
    const del = e.target.closest('[data-tdel]');
    if (del) {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Delete it? Tap again'; sfx('tap'); return; }
      const st = loadTheme(); st.customs = st.customs.slice(); st.customs[i] = null;
      const next = st.mode === 'custom' && st.slot === i ? { ...st, mode: 'black' } : st;
      kept = true; sfx('done');
      switchTheme(next, null, paintThemeRow);
      close();
    }
  });
  // closing without saving puts the saved theme back
  const restore = () => { if (!kept) applyTheme(loadTheme()); };
  addEventListener('popstate', restore, { once: true });
  preview();
}

// Settings › Language: what comes with the app sits at the top, already downloaded; the rest can be fetched
let packState = { ja: false, zh: false };
async function refreshPacks() {
  packState = { ja: await packOnDevice('ja').catch(() => false) || dictionaryLoaded(), zh: await packOnDevice('zh').catch(() => false) };
  return packState;
}
const packRow = p => {
  let act;
  if (p.auto) {
    const missing = p.id === 'ja' && !packState.ja;
    act = missing ? `<button class="btn ghost sm" data-pack="${p.id}">Download now</button>`
      : `<button class="btn ghost sm done" disabled aria-disabled="true">${icon.check()}Downloaded</button>`;
  } else act = packState[p.id] ? `<span class="have">${icon.check()}Downloaded</span><button class="btn ghost sm" data-unpack="${p.id}">Remove</button>` : `<button class="btn sm" data-pack="${p.id}">Download</button>`;
  return `<div class="set"><div class="grow"><div class="t">${esc(p.title)}<span class="size mo">${esc(p.size)}</span></div><div class="m">${esc(p.detail)}</div></div>${act}</div>`;
};
function viewLanguage() {
  const auto = PACKS.filter(p => p.auto), extra = PACKS.filter(p => !p.auto);
  if (supported()) { setTimeout(fillTrRows, 60); setTimeout(fillTrRows, 700); }
  const pair = (s, t) => `<div class="set" data-trrow="${s}>${t}"><div class="grow"><div class="t">${TARGETS[s]} to ${TARGETS[t]}</div><div class="m">Translation model, downloaded once by the browser and kept there</div></div><span class="trst m">Checking…</span></div>`;
  return `<div class="subhead" data-in><a class="textlink" href="#/settings">${icon.left(14)}Settings</a></div>${head('Dictionaries')}
  <div class="settings" data-packs>
    ${sgroup('Latin letters', auto.map(packRow).join(''), 'These come with the app and need nothing from you.')}
    ${sgroup('Latin letters · on request', extra.map(packRow).join(''), 'Downloaded once, then kept on this device and used offline.')}
    ${sgroup('Translate', supported() ? pair('id', 'en') + pair('en', 'id')
      : `<div class="set"><div class="grow"><div class="t">Not in this browser</div><div class="m">${FIREFOX ? 'Firefox has no translator. Use Edge or Chrome for translation' : 'Translation needs Edge 148 or Chrome 138 or newer'}</div></div></div>`,
      'Other languages download the first time you translate a song in them. The browser keeps the models; you can remove them in its settings.')}
  </div>`;
}
// the translation rows ask the browser, after the page is drawn
async function fillTrRows() {
  for (const row of $$('[data-trrow]')) {
    const [s, t] = row.dataset.trrow.split('>');
    const st = await pairState(s, t);
    const cell = $('.trst', row);
    if (!cell) continue;
    cell.outerHTML = st === 'ready' ? `<span class="have trst">${icon.check()}Downloaded</span>`
      : st === 'download' ? `<button class="btn sm trst" data-trdl="${s}>${t}">Download</button>`
      : `<span class="trst m">Not in this browser</span>`;
  }
}
function getPair(b) {
  const [s, t] = b.dataset.trdl.split('>');
  b.disabled = true;
  b.textContent = 'Starting…';
  downloadPair(s, t, loaded => { b.textContent = `${Math.round(loaded * 100)}%`; })
    .then(() => { sfx('done'); toast(`${TARGETS[s]} to ${TARGETS[t]} is ready. It works offline now.`); fillTrRows(); })
    .catch(() => { b.disabled = false; b.textContent = 'Download'; toast('The browser did not download it. Try again in a moment.'); });
}
async function getPack(id) {
  const p = PACKS.find(x => x.id === id);
  if (!navigator.onLine) { toast(`Downloading the ${p.title} dictionary needs the internet.`); return false; }
  toast(`Downloading the ${p.title} dictionary…`);
  try {
    await downloadPack(id);
    if (id === 'ja' || id === 'zh') setSearchRomanizer(romanizeText);
    await refreshPacks();
    sfx('done');
    toast(`${p.title} dictionary ready. It works offline now.`);
    if (viewRoute === 'settings') refreshView();
    return true;
  } catch { sfx('error'); toast(`The ${p.title} dictionary could not be downloaded. Try again in a moment.`); return false; }
}

// ---------- main area interactions ----------
function playFromList(g, i) {
  const l = lists[g];
  if (!l) return;
  if (l.context?.type === 'album') { const a = lib.albumMap.get(l.context.key); if (a) return playAlbum(a, i); }
  return playQueue(l.ids, i, l.context);
}

// The playing song in the bar at the bottom: right-click its picture, title or artist to go to its album or artist
document.addEventListener('contextmenu', e => {
  if (!e.target.closest('.dock .now')) return;
  const t = player.current();
  if (!t) return;
  const a = lib.albumMap.get(t.albumKey);
  openMenu(e.clientX, e.clientY, [
    ...(a ? [{ label: 'Go to album', icon: icon.albums(16), run: () => stage ? leaveStageTo('#/album/' + encodeURIComponent(a.key)) : goToGroup('albums', a.key, t.id) }] : []),
    ...goArtistItems(t, a),
    '-',
    { label: 'Add to playlist…', icon: icon.pladd(16), run: () => openPlaylistPicker([t.id]) },
    { label: 'Edit tags…', icon: icon.edit(16), run: () => openTagEditor([t.id]) },
    { label: 'Song info', icon: icon.info(16), run: () => openInfo(t) },
    '-',
    { label: 'Close song', icon: icon.x(16), run: closePlaying },
  ]);
});

document.addEventListener('contextmenu', e => {
  const row = e.target.closest('.main .trk[data-id]');
  if (!row) return;
  const t = lib.tracks.get(row.dataset.id);
  if (t) openItemMenu({ kind: 'song', t }, e.clientX, e.clientY);
});

document.addEventListener('click', async e => {
  if (!e.target.closest('.main')) return;
  const t = e.target;
  if (t.closest('[data-gear]')) { sfx('nav'); location.hash = '#/settings'; return; }
  if (t.closest('[data-msearch]')) { sfx('tap'); openSearchSheet(); return; }
  const qa = t.closest('[data-qadd]');
  if (qa) {
    const id = qa.dataset.qadd;
    const wasEmpty = !player.current();
    addToQueue(id);
    sfx('toggle');
    gsap.fromTo(qa, { scale: 0.85 }, { scale: 1, duration: 0.5 });
    if (!wasEmpty) toast('Added to Up next', 'Play next', () => { const i = player.queue.lastIndexOf(id); if (i > player.index + 1) moveItem(i, player.index + 1); });
    return;
  }
  const pa = t.closest('[data-pladd]');
  if (pa) { sfx('tap'); openPlaylistPicker([pa.dataset.pladd]); return; }
  const pag = t.closest('[data-pladdgroup]');
  if (pag) {
    const l = lists[+pag.dataset.pladdgroup];
    if (!l) return;
    const a = l.context?.type === 'album' ? lib.albumMap.get(l.context.key) : null;
    sfx('tap');
    openPlaylistPicker(l.ids, a ? { name: a.title, coverKey: a.key } : {});
    return;
  }
  const prm = t.closest('[data-plrm]');
  if (prm) {
    const id = viewId, i = +prm.dataset.plrm;
    const row = prm.closest('.trkw');
    sfx('soft');
    await gsap.to(row, { autoAlpha: 0, x: 12, duration: 0.3, ease: 'drift' });
    await removeFromPlaylist(id, i);
    await syncPlaylists();
    refreshView();
    return;
  }
  if (t.closest('[data-plnew]')) { sfx('tap'); openPlaylistEdit(null); return; }
  const po = t.closest('[data-plopen]');
  if (po) { sfx('nav'); location.hash = '#/playlists/' + encodeURIComponent(po.dataset.plopen); return; }
  if (t.closest('[data-plback]')) { sfx('nav'); location.hash = '#/playlists'; return; }
  const pe = t.closest('[data-pledit]');
  if (pe) { sfx('tap'); openPlaylistEdit(pls.find(p => p.id === pe.dataset.pledit) || null); return; }
  const row = t.closest('.trk[data-g]');
  if (row) {
    if (player.current()?.id === row.dataset.id) { sfx(player.playing() ? 'pause' : 'play'); toggle(); }
    else { sfx('play'); playFromList(+row.dataset.g, +row.dataset.i); }
    return;
  }
  const pg = t.closest('[data-playgroup]');
  if (pg) { sfx('play'); press(pg); playFromList(+pg.dataset.playgroup, 0); return; }
  const rs = t.closest('[data-resume]');
  if (rs) {
    const a = lib.albumMap.get(rs.dataset.resume);
    const p = player.progress[a?.key];
    if (a) { sfx('play'); playAlbum(a, p?.i || 0, p?.pos || 0); }
    return;
  }
  const sa = t.closest('[data-startalbum]');
  if (sa) { const a = lib.albumMap.get(sa.dataset.startalbum); if (a) { sfx('play'); playAlbum(a, 0); } return; }
  const du = t.closest('[data-dur]');
  if (du) {
    sfx('toggle');
    settings.duration = du.dataset.dur;
    saveSettings();
    $$('[data-dur]').forEach(b => { b.classList.toggle('on', b === du); b.setAttribute('aria-pressed', String(b === du)); });
    return;
  }
  const sz = t.closest('[data-size]');
  if (sz) {
    sfx('toggle');
    localStorage.setItem('folio.size', sz.dataset.size);
    applyUiSize(sz.dataset.size);
    $$('[data-size]').forEach(b => { b.classList.toggle('on', b === sz); b.setAttribute('aria-pressed', b === sz); });
    window.dispatchEvent(new Event('resize')); // waveforms, pill and lyrics re-measure
    return;
  }
  const fo = t.closest('[data-fopen]');
  if (fo) {
    sfx('tap');
    const p = fo.dataset.fopen;
    openFolders.has(p) ? openFolders.delete(p) : openFolders.add(p);
    const fl = $('[data-flist]'); if (fl) fl.innerHTML = folderRows();
    return;
  }
  const exb = t.closest('[data-exclude]');
  if (exb) {
    sfx('toggle');
    const path = exb.dataset.exclude;
    const ex = excludedFolders();
    const off = ex.includes(path);
    setExcluded(off ? ex.filter(p => p !== path) : [...ex, path]);
    const fl = $('[data-flist]'); if (fl) fl.innerHTML = folderRows();
    toast(off ? `Including ${path || 'phone storage'} again` : `Leaving out ${path || 'phone storage'}`);
    folderState = 'scanning';
    await backgroundScan();
    folderState = 'granted';
    refreshView();
    return;
  }
  const stb = t.closest('[data-st]');
  if (stb) {
    if (stb.dataset.st === 'check') {
      stb.disabled = true; stb.textContent = 'Checking…';
      (window.Capacitor?.Plugins?.FolioStorage?.usage?.() || Promise.reject()).then(u => { storageInfo = u; }, () => toast('Could not read the storage'))
        .finally(() => { const row = $('.fstore'); if (row) row.outerHTML = storageRow(); });
    } else if (storageInfo) {
      const model = (navigator.userAgent.match(/Android [\d.]+; ([^;)]+)/) || [])[1] || 'Android';
      const text = [`FolioPlayer ${VERSION} (${self.FOLIO_BUILD || 'dev'}) · ${model} · storage ${mb(storageInfo.total)}, cache ${mb(storageInfo.cache)}`, ...storageInfo.folders.map(f => `${mb(f.bytes)}  ${f.path}`)].join('\n');
      navigator.clipboard.writeText(text).then(() => toast('Copied. Paste it in a message'), () => toast('Could not copy'));
    }
    return;
  }
  const fm = t.closest('[data-fm]');
  if (fm) {
    const a = fm.dataset.fm;
    if (a === 'toggle') { meter.on = !meter.on; sfx('toggle'); if (meter.on) toast('Frame meter is on. Open and close things, then come back here'); }
    if (a === 'clear') { frameResults.length = 0; sfx('tap'); }
    if (a === 'copy') {
      const model = (navigator.userAgent.match(/Android [\d.]+; ([^;)]+)/) || [])[1] || 'Android';
      const text = frameReport(`FolioPlayer ${VERSION} (${self.FOLIO_BUILD || 'dev'}) · ${model} · ${navigator.deviceMemory || '?'} GB${document.documentElement.classList.contains('lite') ? ' · light mode' : ''}`);
      navigator.clipboard.writeText(text).then(() => toast('Copied. Paste it in a message'), () => toast('Could not copy'));
      return;
    }
    const row = $('.fmeter'); if (row) row.outerHTML = frameMeterRow();
    return;
  }
  const tg = t.closest('[data-toggle]');
  if (tg) {
    const k = tg.dataset.toggle;
    settings[k] = !settings[k];
    if (k === 'sounds') setSoundsEnabled(settings.sounds);
    if (k === 'fades') setFades(settings.fades);
    if (k === 'replaygain' || k === 'gapless') setOption(k, settings[k]);
    if (k === 'dedupe') { lib.dedupe = settings.dedupe; rebuild(); renderMeta(); }
    if (k === 'autoLyrics') { saveSettings(); refreshView(); sfx('toggle'); return; }
    if (k === 'artistInfo') { saveSettings(); refreshView(); sfx('toggle'); return; }
    if (k === 'translate') { if (settings.translate) startTranslate(true); else { settings.translate = true; stopTranslate(true); } }
    saveSettings();
    sfx('toggle');
    gsap.timeline()
      .to(tg, { autoAlpha: 0, y: -4, duration: 0.18, ease: 'drift' })
      .add(() => { if (k === 'dedupe') refreshView(); else tg.textContent = settings[k] ? 'On' : 'Off'; })
      .fromTo(tg, { autoAlpha: 0, y: 4 }, { autoAlpha: 1, y: 0, duration: 0.45 });
    return;
  }
  const nb = t.closest('[data-navbar]');
  if (nb) {
    const k = nb.dataset.navbar, cur = navShown();
    const next = cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k];
    if (!next.length) { toast('Keep at least one section in the bar'); return; }
    settings.navBar = next.length === NAV.length ? null : next;
    saveSettings();
    sfx('toggle');
    nb.classList.toggle('on', next.includes(k));
    nb.setAttribute('aria-pressed', String(next.includes(k)));
    applyNavBar();
    return;
  }
  const sg = t.closest('[data-shufflegroup]');
  if (sg) { const l = lists[+sg.dataset.shufflegroup]; if (l) { press(sg); sfx('play'); playQueue(shuffled(l.ids), 0, l.context); } return; }
  if (t.closest('[data-aphotoset]')) { openArtistPhoto(viewId); return; }
  const et = t.closest('[data-edittags]');
  if (et && viewRoute === 'album') { const a = lib.albumMap.get(viewId); if (a) openTagEditor(a.tracks.map(x => x.id)); return; }
  const wa = t.closest('[data-writeall]');
  if (wa) { sfx('tap'); writeWaiting(wa); return; }
  const eng = t.closest('[data-eng]');
  if (eng) { sfx('tap'); openEngineList(eng.dataset.eng); return; }
  const em = t.closest('[data-emodt]');
  if (em) { toggleModule(em); return; }
  const ao = t.closest('[data-aud]');
  if (ao) {
    const k = ao.dataset.aud;
    if (k === 'eq') { sfx('tap'); openEq(); }
    if (k === 'eqtoggle') { sfx('toggle'); setEq(!audio.state.eqOn); }
    if (k === 'concert') { sfx('open'); openConcert(); }
    if (k === 'concertoff') { sfx('toggle'); setConcert(null); }
    return;
  }
  const yp = t.closest('[data-yp]');
  if (yp) { youPeriod = yp.dataset.yp; sfx('toggle'); $$('[data-yp]').forEach(b => { b.classList.toggle('on', b === yp); b.setAttribute('aria-pressed', String(b === yp)); }); fillYourself(); return; }
  const tp = t.closest('[data-tpick]');
  if (tp) { pickTheme(tp.dataset.tpick, null, e); return; }
  const ts = t.closest('[data-tslot]');
  if (ts) { pickTheme('custom', +ts.dataset.tslot, e); return; }
  const te = t.closest('[data-tedit]');
  if (te) { sfx('tap'); openThemeEditor(te.dataset.tedit === 'new' ? null : +te.dataset.tedit); return; }
  const tdl = t.closest('[data-trdl]');
  if (tdl) { getPair(tdl); return; }
  const pk = t.closest('[data-pack]');
  if (pk) { pk.disabled = true; pk.textContent = 'Downloading…'; sfx('tap'); if (!(await getPack(pk.dataset.pack))) refreshView(); return; }
  const upk = t.closest('[data-unpack]');
  if (upk) {
    const p = PACKS.find(x => x.id === upk.dataset.unpack);
    await removePack(p.id); await refreshPacks(); romanCache.clear(); setSearchRomanizer(romanizeText);
    sfx('soft'); toast(`Removed the ${p.title} dictionary. Download it again here any time.`); refreshView();
    return;
  }
  const st = t.closest('[data-set]');
  if (st) {
    sfx('tap');
    if (st.dataset.set === 'terms') openTerms();
    if (st.dataset.set === 'refresh') { refreshFolder(true); return; }
    if (st.dataset.set === 'again') { chooseAgain(); return; }
    if (st.dataset.set === 'browsers') { panel(`<div class="eyebrow">About</div><h2 class="s">Where FolioPlayer runs</h2>${browsersHTML()}<div class="foot"><span class="sp"></span><button class="btn sm" data-close>Got it</button></div>`, 'plpanel'); return; }
    if (st.dataset.set === 'export') { const n = await exportLyrics(); toast(n ? `Exported ${plural(n, 'song')}` : 'No saved lyrics yet'); }
    if (st.dataset.set === 'import') {
      const f = await pickOne('.json,application/json');
      if (f) { try { const n = await importLyrics(f); toast(`Imported lyrics for ${plural(n, 'song')}`); refreshEngineRows(); } catch { toast('That file is not a Folio lyrics export.'); } }
    }
    if (st.dataset.set === 'whatsnew') {
      if (NATIVE && ANDROID_NOTES.length) appInfo().then(me => showWhatsNew(ANDROID_NOTES.slice(0, 3).map(phoneRelease), me.name ? `FolioPlayer ${apkLabel(me.name)}` : 'What changed on phones'));
      else showWhatsNew(RELEASES.slice(0, 1), `FolioPlayer v${VERSION}`);
    }
    if (st.dataset.set === 'files') pickFiles();
    if (st.dataset.set === 'folder') {
      const handle = await chooseFolder();
      if (!handle) return;
      await setRoot(handle);
      folderState = 'granted';
      toast(`Reading ${handle.name}`);
      await backgroundScan();
      refreshView();
      sfx('done');
      toast(`${lib.songs.length} tracks ready`);
    }
  }
});

async function pickFiles(fromOnboard = false) {
  let items = [];
  if ('showOpenFilePicker' in window) {
    try {
      items = await window.showOpenFilePicker({
        id: 'music-files', multiple: true, startIn: 'music',
        types: [{ description: 'Audio', accept: { 'audio/*': ['.flac', '.mp3', '.m4a', '.ogg', '.opus', '.wav'] } }],
      });
    } catch { return; }
  } else {
    items = await new Promise(r => {
      const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'audio/*,.flac' });
      input.onchange = () => r([...input.files]);
      input.click();
    });
  }
  await addAndAnnounce(items);
  if (fromOnboard && lib.songs.length) { location.hash = '#/library'; renderShell(); }
}

async function addAndAnnounce(items) {
  if (!items.length) return;
  const before = new Set(lib.songs.map(t => t.id));
  const hiddenBefore = lib.hidden;
  await addFiles(items);
  const added = lib.songs.filter(t => !before.has(t.id)).map(t => t.id);
  if (shellReady) refreshView();
  const dup = lib.hidden - hiddenBefore;
  if (!added.length) { toast(dup ? 'Already in your library. Nothing was doubled.' : 'Those files are not audio.'); return; }
  sfx('done');
  toast(`Added ${plural(added.length, 'song')}${dup > 0 ? `, ${dup} already here` : ''}`, 'Play', () => playQueue(added, 0));
}

// =====================================================================
// Search: type, then the chosen song plays
// =====================================================================
let srEl = null, srItems = [], srActive = 0;

// Search on the desktop: artists, albums and songs in one list. The highlight follows the pointer
// (and the arrow keys); a left click opens or plays with a visible press; a right click opens the menu.
function bindSearch(input) {
  let pill = null;
  const close = () => {
    if (!srEl) return;
    const el = srEl;
    srEl = null; pill = null;
    gsap.to(el, { autoAlpha: 0, y: -4, duration: 0.25, ease: 'drift', onComplete: () => el.remove() });
  };
  const done = () => { input.value = ''; input.blur(); close(); };
  const choose = (it, row) => {
    if (!it) return;
    if (row) gsap.fromTo(row, { scale: 0.97 }, { scale: 1, duration: 0.4, ease: 'cozy', transformOrigin: '50% 50%', clearProps: 'transform' });
    if (pill) gsap.fromTo(pill, { backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'var(--panel-hi)', duration: 0.5 });
    if (it.kind === 'song') { sfx('play'); playTrack(it.t); }
    else if (it.kind === 'folder') { sfx('nav'); goToFolder(it.f.dir); }
    else { sfx('nav'); goToGroup(it.kind === 'album' ? 'albums' : 'artists', it.kind === 'album' ? it.a.key : it.a.name); }
    setTimeout(done, 160); // long enough to see the press
  };
  // the highlight is one surface that glides to the active row
  const mark = (instant = false) => {
    const rows = $$('.sr-row', srEl);
    rows.forEach((b, i) => b.classList.toggle('on', i === srActive));
    const r = rows[srActive];
    if (!pill || !r) return;
    const vars = { y: r.offsetTop, height: r.offsetHeight, autoAlpha: 1 };
    instant ? gsap.set(pill, vars) : gsap.to(pill, { ...vars, duration: 0.28, ease: 'power3.out', overwrite: true });
  };
  const draw = () => {
    const q = input.value;
    if (!q.trim()) { close(); return; }
    const res = searchAll(q);
    srItems = [
      ...res.artists.map(a => ({ kind: 'artist', a })),
      ...res.albums.map(a => ({ kind: 'album', a })),
      ...res.folders.map(f => ({ kind: 'folder', f })),
      ...res.songs.map(t => ({ kind: 'song', t })),
    ];
    srActive = 0;
    if (!srEl) {
      srEl = document.createElement('div');
      srEl.className = 'sr';
      srEl.setAttribute('role', 'listbox');
      // keep the focus in the field; only the main button chooses
      srEl.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (e.button !== 0) return;
        const b = e.target.closest('[data-sr]');
        if (b) choose(srItems[+b.dataset.sr], b);
      });
      srEl.addEventListener('pointermove', e => {
        const b = e.target.closest('[data-sr]');
        if (b && +b.dataset.sr !== srActive) { srActive = +b.dataset.sr; mark(); }
      });
      srEl.addEventListener('contextmenu', e => {
        e.preventDefault();
        const b = e.target.closest('[data-sr]');
        if (!b) return;
        srActive = +b.dataset.sr; mark();
        openItemMenu(srItems[srActive], e.clientX, e.clientY, done);
      });
      document.body.appendChild(srEl);
      gsap.fromTo(srEl, { autoAlpha: 0, y: -6 }, { autoAlpha: 1, y: 0, duration: 0.45 });
    }
    const r = input.closest('.search').getBoundingClientRect();
    srEl.style.left = r.left + 'px';
    srEl.style.top = r.bottom + 8 + 'px';
    let last = '';
    srEl.innerHTML = `<div class="sr-pill"></div>` + (srItems.length ? srItems.map((it, i) => {
      const headRow = it.kind !== last ? `<div class="sr-h">${{ artist: 'Artists', album: 'Albums', folder: 'Folders', song: 'Songs' }[it.kind]}</div>` : '';
      last = it.kind;
      if (it.kind === 'artist') {
        const n = it.a.albums.reduce((x, al) => x + al.tracks.length, 0);
        return `${headRow}<button class="sr-row" data-sr="${i}" role="option">${cover(it.a.albums[0])}<span class="tt"><span>${esc(it.a.name)}</span><small>Artist · ${plural(it.a.albums.length, 'album')} · ${plural(n, 'song')}</small></span></button>`;
      }
      if (it.kind === 'folder') return `${headRow}<button class="sr-row" data-sr="${i}" role="option"><span class="cover srf">${icon.folders(20)}</span><span class="tt"><span>${esc(it.f.name)}</span><small>Folder${it.f.parent ? ' · ' + esc(it.f.parent) : ''} · ${plural(it.f.tracks.length, 'song')}</small></span></button>`;
      if (it.kind === 'album') return `${headRow}<button class="sr-row" data-sr="${i}" role="option">${cover(it.a)}<span class="tt"><span>${esc(it.a.title)}</span><small>Album · ${esc(it.a.artist)}${it.a.year ? ' · ' + esc(it.a.year) : ''}</small></span></button>`;
      return `${headRow}<button class="sr-row" data-sr="${i}" role="option">${cover(lib.albumMap.get(it.t.albumKey))}<span class="tt"><span>${esc(it.t.title)}</span><small>${esc(it.t.artist)} · ${esc(it.t.album)}</small></span><span class="d num">${fmt(it.t.duration)}</span></button>`;
    }).join('') : `<div class="sr-empty">Nothing matches. Try a song, an artist, an album or a folder</div>`);
    hydrateCovers(srEl);
    pill = $('.sr-pill', srEl);
    mark(true);
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', () => { if (input.value.trim()) draw(); });
  input.addEventListener('blur', () => setTimeout(() => { if (!menuEl) close(); }, 120));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && srItems.length) { srActive = (srActive + 1) % srItems.length; mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && srItems.length) { srActive = (srActive - 1 + srItems.length) % srItems.length; mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { const row = $$('.sr-row', srEl || document.createElement('div'))[srActive]; choose(srItems[srActive], row); e.preventDefault(); }
    else if (e.key === 'ContextMenu' && srItems[srActive]) { const row = $$('.sr-row', srEl)[srActive]?.getBoundingClientRect(); if (row) openItemMenu(srItems[srActive], row.left + 24, row.bottom, done); e.preventDefault(); }
    else if (e.key === 'Escape') { done(); }
  });
}

// ---------- the right-click menu ----------
let menuEl = null;
function closeMenu() {
  if (!menuEl) return;
  const el = menuEl;
  menuEl = null;
  if (el.dataset.from === 'navmore') $('[data-navmore]')?.classList.remove('open');
  gsap.to(el, { autoAlpha: 0, scale: 0.97, duration: 0.15, ease: 'drift', onComplete: () => el.remove() });
}
// The button pressed last: a second press on the button that opened a menu closes that menu, as More does
let pressedBtn = null, pressedEl = null;
addEventListener('pointerdown', e => { pressedBtn = e.target.closest?.('button, [role="button"]') || null; pressedEl = e.target.closest?.('.sr-row, .trk, .card, .row, button, [role="button"], [data-sr], [data-mf]') || null; }, true);
// the safe edges of the screen (status bar, gesture bar), measured once from the CSS that knows them
let safeProbe = null;
const safeEdges = () => {
  if (!safeProbe) { safeProbe = document.createElement('div'); safeProbe.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;height:var(--st);border-bottom:solid 0 transparent;padding-bottom:var(--sb)'; document.body.appendChild(safeProbe); }
  const cs = getComputedStyle(safeProbe);
  return { top: parseFloat(cs.height) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
};
function openMenu(x, y, items, after, { sticky = false } = {}) {
  const held = performance.now() - pressedLong < 400;   // opened by a long press: a menu for that row, not a button's
  const from = held ? null : pressedBtn;
  if (menuEl && from && menuEl._from === from) { closeMenu(); return; }
  if (held) feel('long');
  closeMenu();
  const el = document.createElement('div');
  el.className = 'cmenu';
  el.setAttribute('role', 'menu');
  el.innerHTML = items.map((it, i) => it === '-' ? '<div class="cm-sep" role="separator"></div>'
    : `<button class="cm-row${it.danger ? ' danger' : ''}" role="menuitem" data-cm="${i}">${it.icon || '<span class="cm-i"></span>'}<span>${esc(it.label)}</span></button>`).join('');
  document.body.appendChild(el);
  // Where it goes: next to what was pressed (below it, else above it), never over the status bar, the
  // gesture bar or a search box at the top, and placed again if the screen changes size (the keyboard
  // closing after a hold in search used to leave it pinned to the top of the screen)
  const anchor = held || isMobile.matches ? pressedEl : null;
  const place = () => {
    const edge = safeEdges(), H = window.visualViewport?.height || innerHeight;
    const head = $('.msheet .mtop');
    const topMin = Math.max(edge.top + 8, head ? head.getBoundingClientRect().bottom + 8 : 0);
    const botMax = H - edge.bottom - 8;
    el.style.maxHeight = Math.max(160, botMax - topMin) + 'px';
    el.style.overflowY = 'auto';
    const w = el.offsetWidth, h = el.offsetHeight;
    let top;
    const r = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
    if (r && r.bottom > topMin && r.top < botMax) {
      top = r.bottom + 4 + h <= botMax ? r.bottom + 4 : r.top - 4 - h >= topMin ? r.top - 4 - h : y - h / 2;
    } else top = y + h > botMax ? y - h : y;
    el.style.top = Math.round(Math.min(Math.max(top, topMin), botMax - h)) + 'px';
    el.style.left = Math.round(Math.min(Math.max(8, x), innerWidth - w - 8)) + 'px';
  };
  place();
  const replace = () => { if (menuEl === el) place(); else window.visualViewport?.removeEventListener('resize', replace); };
  window.visualViewport?.addEventListener('resize', replace);
  menuEl = el;
  el._from = from;
  gsap.fromTo(el, { autoAlpha: 0, scale: 0.97, transformOrigin: '0 0' }, { autoAlpha: 1, scale: 1, duration: 0.2, ease: 'power2.out' });
  el.addEventListener('pointerdown', e => e.preventDefault());
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-cm]');
    if (!b) return;
    const it = items[+b.dataset.cm];
    gsap.fromTo(b, { backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'transparent', duration: 0.3 });
    setTimeout(() => { closeMenu(); after?.(); it.run(); }, 110);
  });
  const rows = $$('.cm-row', el);
  let at = -1;
  el.addEventListener('pointermove', e => { const b = e.target.closest('.cm-row'); if (b) { at = rows.indexOf(b); b.focus({ preventScroll: true }); } });
  const key = e => {
    if (!menuEl) { removeEventListener('keydown', key, true); return; }
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); at = (at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; rows[at].focus(); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); e.stopPropagation(); rows[at].click(); }
  };
  addEventListener('keydown', key, true);
  if (!sticky) setTimeout(() => {
    // this listener belongs to this menu only: once the menu is gone (a choice, Back, another menu) it leaves,
    // instead of closing whatever menu opens next (it closed More's menu just as More was pressed again)
    const mine = el;
    const away = e => {
      if (menuEl !== mine) { removeEventListener('pointerdown', away, true); removeEventListener('wheel', away, true); return; }
      if (mine._from?.contains(e.target)) return;   // its own button: the press that follows closes the menu
      if (!menuEl.contains(e.target)) { closeMenu(); removeEventListener('pointerdown', away, true); removeEventListener('wheel', away, true); }
    };
    addEventListener('pointerdown', away, true);
    addEventListener('wheel', away, true);
  });
  sfx('tap');
}
const playNextAll = ids => { for (let i = ids.length - 1; i >= 0; i--) playNext(ids[i]); };
function queueToast(n, next) {
  if (!player.current()) return;
  toast(next ? `${plural(n, 'song')} will play next` : `Added ${plural(n, 'song')} to Up next`);
}
// What a song, an album or an artist offers
function openItemMenu(it, x, y, after, { leaving = false } = {}) {
  const items = [];
  // from a sheet (search on phones): "Go to …" closes the sheet first, then goes
  const go = run => (leaving ? () => { requestClose(); setTimeout(run, 380); } : run);
  if (it.kind === 'folder') {
    const ids = it.f.tracks.map(t => t.id);
    items.push({ label: 'Play folder', icon: icon.play(16), run: () => { sfx('play'); playQueue(ids, 0); } });
    items.push({ label: 'Add to Up next', icon: icon.qadd(16), run: () => { ids.forEach(addToQueue); sfx('toggle'); queueToast(ids.length); } });
    items.push({ label: 'Add to playlist…', icon: icon.pladd(16), run: () => openPlaylistPicker(ids) });
    items.push('-');
    items.push({ label: 'Go to folder', icon: icon.folders(16), run: go(() => goToFolder(it.f.dir)) });
    openMenu(x, y, items, after);
    return;
  }
  if (it.kind === 'song') {
    const t = it.t, a = lib.albumMap.get(t.albumKey);
    items.push({ label: 'Play', icon: icon.play(16), run: () => { sfx('play'); playTrack(t); } });
    items.push({ label: 'Play next', icon: icon.queue(16), run: () => { if (!player.current()) { playTrack(t); return; } playNext(t.id); sfx('toggle'); queueToast(1, true); } });
    items.push({ label: 'Add to Up next', icon: icon.qadd(16), run: () => { addToQueue(t.id); sfx('toggle'); queueToast(1); } });
    items.push({ label: 'Add to playlist…', icon: icon.pladd(16), run: () => openPlaylistPicker([t.id]) });
    items.push('-');
    if (a) items.push({ label: 'Go to album', icon: icon.albums(16), run: go(() => goToGroup('albums', a.key, t.id)) });
    // one entry for each artist of the song
    const names = splitArtists(t.artist), list = (names.length ? names : [a?.artist || t.artist]).slice(0, 4);
    for (const n of list) items.push({ label: list.length > 1 ? `Go to ${n}` : 'Go to artist', icon: icon.artists(16), run: go(() => goToGroup('artists', artistOf(n)?.name || n, t.id)) });
    items.push({ label: 'Edit tags…', icon: icon.edit(16), run: () => openTagEditor([t.id]) });
    items.push({ label: 'Song info', icon: icon.info(16), run: () => openInfo(t) });
    if (!files.cannot(t) || files.cannot(t) === 'format') { items.push('-'); items.push({ label: 'Delete song…', icon: icon.trash(16), danger: true, run: () => askDelete(t, leaving) }); }
  } else {
    const isAlbum = it.kind === 'album';
    const tracks = isAlbum ? it.a.tracks : it.a.tracks || it.a.albums.flatMap(al => al.tracks);
    const ids = tracks.map(t => t.id);
    items.push({ label: isAlbum ? 'Play album' : 'Play artist', icon: icon.play(16), run: () => { sfx('play'); isAlbum ? playAlbum(it.a, 0) : playQueue(ids, 0); } });
    items.push({ label: 'Play next', icon: icon.queue(16), run: () => { if (!player.current()) { playQueue(ids, 0); return; } playNextAll(ids); sfx('toggle'); queueToast(ids.length, true); } });
    items.push({ label: 'Add to Up next', icon: icon.qadd(16), run: () => { ids.forEach(addToQueue); sfx('toggle'); queueToast(ids.length); } });
    items.push({ label: isAlbum ? 'Add album to playlist…' : 'Add to playlist…', icon: icon.pladd(16), run: () => openPlaylistPicker(ids, isAlbum ? { name: it.a.title, coverKey: it.a.key } : {}) });
    items.push('-');
    items.push({ label: isAlbum ? 'Go to album' : 'Go to artist', icon: icon[isAlbum ? 'albums' : 'artists'](16), run: () => goToGroup(isAlbum ? 'albums' : 'artists', isAlbum ? it.a.key : it.a.name) });
  }
  openMenu(x, y, items, after);
}

// Delete a song: its file, for good. Not the song in the bar; that one is changed or closed first.
function askDelete(t, leaving = false) {
  if (player.current()?.id === t.id) {
    toast(isMobile.matches ? 'This song is playing. Change the song, or swipe the bar down to close it, then delete it' : 'This song is playing. Change the song, or close it (right-click the bar), then delete it');
    return;
  }
  const copies = (lib.copies.get(t.id) || []).length;
  const { el, close } = panel(`<div class="eyebrow">Delete song</div><h2 class="s">${esc(t.title)}</h2>
    <p class="m">${esc(t.artist)} · ${esc(t.album)}</p>
    <p class="m delpath mo">${esc((t.path || [t.name]).join('/'))}</p>
    <p class="m">The file is deleted from this ${NATIVE ? 'phone' : 'computer'} for good${NATIVE ? '' : ' and does not go to the Recycle Bin'}. This cannot be undone.${copies ? ` You have ${copies === 1 ? 'one more copy' : `${copies} more copies`} of this song, which ${copies === 1 ? 'stays' : 'stay'}.` : ''}</p>
    <div class="foot"><span class="sp"></span><button class="textlink" data-close>Cancel</button><button class="btn sm danger" data-del>Delete</button></div>`, 'plpanel');
  $('[data-del]', el).onclick = async e => {
    const b = e.currentTarget;
    b.disabled = true;
    let r;
    try { r = await files.deleteSong(t); } catch (err) { console.warn('[delete]', err); r = 'failed'; }
    if (r === 'cancelled') { b.disabled = false; return; }
    if (r === 'done') {
      dropFromQueue(t.id);
      sfx('done');
      if (leaving) requestClose(2); else close();
      refreshView(); renderMeta();
      toast(`Deleted ${t.title}`);
      return;
    }
    close();
    sfx('error');
    toast(r === 'playing' ? 'The player is about to play this song. Try again after the next song' : r === 'access' ? 'FolioPlayer cannot delete this file from here' : 'The file could not be deleted');
  };
}

// Open an album's or an artist's page, and point out one song on it when one is given
let pendingGroup = null;
// from search: Folders opens at the folder, which is brought into view and lit for a moment
let pendingFolder = null;
function goToFolder(dir) {
  pendingFolder = dir;
  if (viewRoute === 'folders') focusPendingFolder(); else location.hash = '#/folders';
}
function focusPendingFolder() {
  if (pendingFolder == null) return;
  const dir = pendingFolder;
  pendingFolder = null;
  const main = $('.main');
  main.classList.add('measured');            // every group laid out for real, so the jump lands exactly
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const g = $$('.group', main).find(x => x.dataset.gkey === 'folder:' + dir);
    if (!g) return;
    const mr = main.getBoundingClientRect(), gr = g.getBoundingClientRect();
    main.scrollTo({ top: Math.max(0, main.scrollTop + (gr.top - mr.top) - 16), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const gh = $('.gh', g);
    if (gh) gsap.fromTo(gh, { backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'rgba(0,0,0,0)', duration: 1.8, delay: 0.45, ease: 'power2.out', clearProps: 'backgroundColor' });
  }));
}
function goToGroup(view, key, songId = null) {
  const kind = view === 'albums' ? 'album' : 'artist';
  pendingGroup = { songId };
  if (viewRoute === kind && viewId === key) { focusPendingGroup(); return; }
  location.hash = (kind === 'album' ? '#/album/' : '#/artist/') + encodeURIComponent(key);
}
function focusPendingGroup() {
  if (!pendingGroup) return;
  const { songId } = pendingGroup;
  pendingGroup = null;
  if (!songId) return;
  const main = $('.main');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const row = $$('.songs .trk', main).find(r => r.dataset.id === songId);
    if (!row) return;
    const mr = main.getBoundingClientRect(), tr = row.getBoundingClientRect();
    main.scrollTo({ top: Math.max(0, main.scrollTop + (tr.top - mr.top) - (main.clientHeight - tr.height) / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    gsap.fromTo(row, { backgroundColor: 'var(--accent-soft)' }, { backgroundColor: 'rgba(0,0,0,0)', duration: 1.8, delay: 0.45, ease: 'power2.out', clearProps: 'backgroundColor' });
  }));
}
// From Now Playing to a page: the stage (and anything open over it) closes first
function leaveStageTo(hash) {
  if (!layers.length) { location.hash = hash; return; }
  addEventListener('popstate', () => setTimeout(() => { location.hash = hash; }), { once: true });
  requestClose(layers.length);
}

// =====================================================================
// Dock (footer player)
// =====================================================================
// Play and pause sit in one button; CSS swaps them by state, so they can never overlap.
function ppHTML(attr, sizePx) {
  const i = sizePx > 64 ? 28 : 24;
  // size comes from the stylesheet (in rem), so it scales with the interface and never jumps
  return `<button class="ib pp" ${attr} aria-label="Play"><span class="i-play">${icon.play(i)}</span><span class="i-pause">${icon.pause(i)}</span></button>`;
}

function syncPP() {
  const playing = player.playing();
  for (const b of $$('.pp')) {
    if (b.classList.contains('is-playing') === playing && b._pp === playing) continue;   // called on every report from the player: no change, no work
    b._pp = playing;
    b.classList.toggle('is-playing', playing);
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
}

function bindDock() {
  const dock = $('.dock');
  dock.addEventListener('click', e => {
    const b = e.target.closest('[data-p]');
    if (b) {
      const a = b.dataset.p;
      if (a === 'toggle') { sfx(player.playing() ? 'pause' : 'play'); press(b); toggle(); }
      if (a === 'next') { sfx('skip'); next(); }
      if (a === 'prev') { sfx('skip'); prev(); }
      if (a === 'shuffle' || a === 'repeat') toggleMode(a);
      if (a === 'lyrics') openStage('lyrics');
      if (a === 'queue') openQueue();
      return;
    }
    if (e.target.closest('.now') && player.current()) { if (audio.state.concert) openConcert(); else openStage('now'); }
  });
  bindSeek($('.dock .seek'));
  // Phones: pull the mini player up and Now Playing comes out from under the finger. The bar follows the
  // finger and fades; a little way up it is gone and Now Playing appears where the finger is, its lower
  // edge fading into the page, and rises with it. Let go past a third of the screen, or flick, and it
  // settles full screen. Let go before it appears, or while pulling back down, and the bar comes back.
  // Pull it down instead and the song is closed: the bar sinks with the finger and the music stops.
  let down = false;
  drag($('.dock .now'), {
    filter: () => isMobile.matches && !!player.current() && !stage && !concertUI,
    onStart: axis => { down = false; return axis === 'y'; },
    onMove: (dx, dy) => {
      if (!scene.el && (dy > 0 || down)) { down = dy > 0; if (scene.p) sceneAt(null, 0); gsap.set(dock, { y: Math.max(0, dy) * 0.8, autoAlpha: 1 - Math.min(0.75, Math.max(0, dy) / 90) }); if (down) return; }
      pullStage(Math.max(0, -dy));
    },
    onEnd: (dx, dy, axis, vx, vy) => {
      if (down) {
        down = false;
        if (axis !== 'cancel' && (dy > 36 || vy > 500)) { closePlaying(); return; }
        gsap.to(dock, { y: 0, autoAlpha: 1, duration: 0.35, ease: 'cozy' });
        return;
      }
      pullEnd(Math.max(0, -dy), vy, axis === 'cancel');
    },
  });
}
// Close the song: the bar goes, the music stops, the queue is empty. Undo brings all of it back.
async function closePlaying() {
  const dock = $('.dock');
  if (!player.current()) return;
  sfx('close');
  if (isMobile.matches) await gsap.to(dock, { y: (dock.offsetHeight || 64) + 24, autoAlpha: 0, duration: 0.24, ease: 'drift', overwrite: true });
  const was = await closeSong();
  gsap.set(dock, { clearProps: 'transform,opacity,visibility' });
  if (was) toast('Song closed', 'Undo', () => reopen(was));
}

// one press animation, scaled from the centre, and the button's own transform is cleared after
function press(el) {
  // eases in, then settles back: it never jumps to the pressed size in one frame
  gsap.killTweensOf(el);
  gsap.timeline({ onComplete: () => gsap.set(el, { clearProps: 'transform' }) })
    .to(el, { scale: 0.94, duration: 0.09, ease: 'power2.out', transformOrigin: '50% 50%' })
    .to(el, { scale: 1, duration: 0.5, ease: 'cozy' });
}

let scrubTo = null;
function bindSeek(el) {
  quietSideButtons(el);
  let dragging = false;
  const at = e => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  el.addEventListener('pointerdown', e => {
    // only the main button (left click, a finger, a pen tip) seeks; right, middle and side buttons do nothing
    if (!player.current() || e.button !== 0 || !e.isPrimary) return;
    dragging = e.pointerId;
    el.classList.add('drag');
    el.setPointerCapture(e.pointerId);
    scrubTo = at(e);
    kick();
  });
  el.addEventListener('pointermove', e => { if (dragging === e.pointerId) scrubTo = at(e); });
  el.addEventListener('pointerup', e => {
    if (dragging !== e.pointerId) return;
    dragging = false;
    el.classList.remove('drag');
    seek(at(e) * player.duration());
    scrubTo = null;
    sfx('soft');
    kick();
  });
  el.addEventListener('pointercancel', () => { dragging = false; scrubTo = null; el.classList.remove('drag'); });
}

let lastTrackId = null;
async function updateDock(first = false) {
  const dock = $('.dock');
  if (!dock) return;
  syncPP();
  const t = player.current();
  dock.classList.toggle('idle', !t);
  document.documentElement.classList.toggle('noplay', !t);
  if (!t) {
    // closed: nothing of the last song stays behind on computers, where the bar itself remains
    if (lastTrackId) { lastTrackId = null; $('.now', dock).innerHTML = idleNow(); $('.fmt', dock).hidden = true; $('.dur', dock).textContent = $('.cur', dock).textContent = '0:00'; setBar($('.seek .bar i', dock), $('.seek .knob', dock), 0); }
    return;
  }
  if (t.id === lastTrackId) return;
  lastTrackId = t.id;
  const a = lib.albumMap.get(t.albumKey);
  const now = $('.now', dock);
  const txt = $('.txt', now);
  const fmtTag = $('.fmt', dock);
  const swap = () => {
    $('.cover', now).outerHTML = cover(a, a?.index);
    txt.innerHTML = `<div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist)}</div>`;
    fmtTag.hidden = false;
    paintFmt(t);
    fillConcertBar();
    $('.dur', dock).textContent = fmt(t.duration);
    const c = $('.cover', now);
    if (c.dataset.key) loadCover(c);
  };
  if (first) { swap(); kick(); return; }
  // the last song fades out and the new one fades in; skipping quickly, only the newest one is filled in
  await gsap.to([txt, $('.cover', now)], { autoAlpha: 0, duration: 0.16, ease: 'power2.out', overwrite: true });
  if (lastTrackId !== t.id) return;
  swap();
  gsap.fromTo([txt, $('.cover', now)], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.32, ease: 'power2.out', overwrite: true });
  kick();
}

function updateTrackHighlights() {
  const id = player.current()?.id;
  for (const el of $$('.trk.on')) if (el.dataset.id !== id) el.classList.remove('on');
  if (id) for (const el of $$(`.trk[data-id="${CSS.escape(id)}"]`)) el.classList.add('on');
}

// ---------- frame loop: runs only while music plays or the user scrubs ----------
let lastSec = -1, looping = false;
// The page is painted only when something on it is due to change: the next lyric line, the next
// second on a clock, the next half pixel of a progress bar or the next waveform bar. Between those
// moments the browser has no frame to make, so the music, the lyrics' own CSS motion and everything
// else run undisturbed. Scrubbing and ImLyrics (whose words move continuously) paint every frame.
let tickTimer = 0;
function kick() { clearTimeout(tickTimer); if (!looping) { looping = true; requestAnimationFrame(frame); } }
function frame() {
  looping = false;
  paint();
  if (!(player.playing() || scrubTo != null)) return;
  if (scrubTo != null || (settings.imLyrics && lyricsShown() && lyr.lyrics?.synced)) { looping = true; requestAnimationFrame(frame); return; }
  tickTimer = setTimeout(kick, nextChangeIn());
}
function nextChangeIn() {
  const t = player.time(), d = player.duration() || 1;
  let next = 1 - (t % 1);                                        // the clocks
  const bars = [];
  // widths come from the cache setBar keeps, so working out the next moment never makes the page lay itself out
  if (concertUI) bars.push(widthOf($('.cbar .seek .bar', concertUI.el)));
  else if (!stage) bars.push(widthOf(dockEl('fill', '.dock .seek .bar i')?.parentElement), innerWidth);
  for (const w of bars) if (w) next = Math.min(next, d / (w * 2));
  if (stage && !concertUI) { const n = $('.wave', stage.el)?.children.length; if (n) next = Math.min(next, d / n); const b = $('.sbar .bar', stage.el); if (b && widthOf(b)) next = Math.min(next, d / (widthOf(b) * 2)); }
  if (lyricsShown() && lyr.lyrics?.synced) {
    const lines = lyr.lyrics.lines, at = t - (lyr.offset || 0);
    const i = lyricIndex(lines, at);
    const nt = lines[i + 1]?.t;
    if (nt != null) next = Math.min(next, Math.max(0, nt - 0.15 - at));
  }
  return Math.max(16, Math.min(250, next * 1000 + 4));
}
const dockEls = {};
const dockEl = (k, sel) => (dockEls[k]?.isConnected ? dockEls[k] : (dockEls[k] = $(sel)));
let barW = new WeakMap();
addEventListener('resize', () => { barW = new WeakMap(); });
const widthOf = el => { let w = barW.get(el); if (w == null) { w = el?.clientWidth || 0; if (w) barW.set(el, w); } return w; };
function setBar(fill, knob, p) {
  if (fill) {
    const w = widthOf(fill.parentElement);
    const q = w ? Math.round(p * w * 2) / (w * 2) : p;
    if (fill._p !== q) { fill._p = q; fill.style.transform = `scaleX(${q})`; }
  }
  if (knob) {
    const x = Math.round(p * widthOf(knob.parentElement) * 2) / 2;
    if (knob._x !== x) { knob._x = x; knob.style.transform = `translateX(${x}px)`; }
  }
}
function paint() {
  const t = player.current();
  if (!t) return;
  if (moving() && scrubTo == null) { setTimeout(kick, 80); return; }   // the clock and bars catch up when the motion ends
  const d = player.duration() || 1;
  const time = scrubTo != null ? scrubTo * d : player.time();
  const p = Math.min(1, time / d);
  // the bars move only when they cross half a pixel, so most frames change nothing and nothing is redrawn;
  // the dock is not touched while Now Playing or ImConcert covers it
  if (!stage && !concertUI) {
    setBar(dockEl('fill', '.dock .seek .bar i'), dockEl('knob', '.dock .seek .knob'), p);
    setBar(dockEl('mp', '.dock .mprog i'), null, p);
  }
  if (concertUI) setBar($('.cbar .seek .bar i', concertUI.el), $('.cbar .seek .knob', concertUI.el), p);
  const sec = Math.floor(time);
  if (sec !== lastSec) {
    lastSec = sec;
    const cur = $('.dock .cur');
    if (cur) cur.textContent = fmt(time);
    if (concertUI) { const cc = $('.cbar .cur', concertUI.el); if (cc) cc.textContent = fmt(time); }
    $$('.stage .clock').forEach(c => { c.textContent = `${fmt(time)} / ${fmt(d)}`; });
    $$('.stage .tcur').forEach(c => { c.textContent = fmt(time); });
  }
  if (stage) {
    if (!concertUI) { $$('.wave', stage.el).forEach(w => paintWave(w, p)); $$('.sbar', stage.el).forEach(b => setBar($('.bar i', b), $('.knob', b), p)); }
  }
  if (lyricsShown()) { paintLyrics(time); if (settings.imLyrics) paintWords(time - (lyr.offset || 0)); }
}

// =====================================================================
// Flights: a stand-in copy carries an element to where it is going.
// It follows the destination every frame, so it lands exactly on it and hands over in the
// same frame: no jump when the animation ends, no blink between the old and the new element.
// =====================================================================
const flights = new Set();
const landFlights = () => { for (const f of [...flights]) f.kill(); }; // a cut-short flight shows the real element at once
function flight(fromEl, toEl, { duration = 0.9, ease = 'cozy' } = {}) {
  if (!fromEl?.isConnected || !toEl?.isConnected || fromEl === toEl) return null;
  const a = fromEl.getBoundingClientRect(), b0 = toEl.getBoundingClientRect();
  if (!a.width || !b0.width) return null;
  // The stand-in is laid out once at the destination size and only scaled and moved (no layout per frame),
  // so its picture is sharp where it lands and the motion stays on the compositor.
  const ghost = fromEl.cloneNode(true);
  for (const x of [ghost, ...ghost.querySelectorAll('[data-s],[data-p],[id]')]) { x.removeAttribute('data-s'); x.removeAttribute('data-p'); x.removeAttribute('id'); }
  for (const img of ghost.querySelectorAll('img')) img.classList.add('ready', 'now');
  ghost.classList.add('flier');
  ghost.setAttribute('aria-hidden', 'true');
  const W = b0.width, H = b0.height;
  const rA = parseFloat(getComputedStyle(fromEl).borderTopLeftRadius) || 0;
  const rB = parseFloat(getComputedStyle(toEl).borderTopLeftRadius) || 0;
  ghost.style.width = `${W}px`;
  ghost.style.height = `${H}px`;
  // the picture is placed on whole device pixels, as the browser places the real one, so the hand-over
  // shows the same pixels and not a re-sampled copy a fraction of a pixel off
  const dpr = devicePixelRatio || 1, px = v => Math.round(v * dpr) / dpr;
  const put = (x, y, w, h, r) => {
    const sx = w / W, sy = h / H;
    ghost.style.transform = `translate(${px(x)}px,${px(y)}px) scale(${sx},${sy})`;
    ghost.style.borderRadius = `${r / sx}px / ${r / sy}px`;
  };
  put(a.left, a.top, a.width, a.height, rA);
  document.body.appendChild(ghost);
  fromEl.style.visibility = 'hidden';
  toEl.style.visibility = 'hidden';
  const p = { t: 0 };
  let landed = false;
  const reveal = () => {
    if (landed) return;
    landed = true;
    toEl.style.visibility = '';
    fromEl.style.visibility = '';
    ghost.remove();
  };
  // hand over only once the real picture is decoded, so there is never a blank frame at the end
  const handOver = () => {
    flights.delete(tw);
    const imgs = [...toEl.querySelectorAll('img')];
    if (!imgs.length) return reveal();
    Promise.race([Promise.all(imgs.map(i => (i.complete && i.naturalWidth ? i.decode() : new Promise(r => { i.onload = r; i.onerror = r; })).catch(() => {}))), new Promise(r => setTimeout(r, 350))])
      .then(() => requestAnimationFrame(reveal));
  };
  // The destination is read again every fourth frame and on the last ones, not on every frame: each read
  // makes the browser finish the page's layout at once, which on a phone cost a frame now and then.
  let b = b0, n = 0;
  const tw = gsap.to(p, {
    t: 1, duration, ease,
    onUpdate() {
      const t = p.t;
      if (++n % 4 === 0 || t > 0.92) b = toEl.getBoundingClientRect();
      put(a.left + (b.left - a.left) * t, a.top + (b.top - a.top) * t, a.width + (b.width - a.width) * t, a.height + (b.height - a.height) * t, rA + (rB - rA) * t);
    },
    onComplete: handOver, onInterrupt: () => { flights.delete(tw); reveal(); },
  });
  flights.add(tw);
  return tw;
}

// =====================================================================
// Stage: Now Playing and Lyrics
// =====================================================================
let stage = null; // { el, mode, track, lyrics, lyricIdx }

// Each song gets its own calm, curvy silhouette, fixed for that song.
const PEAKS = 160;
function songShape(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  let x = (h >>> 0) || 1;
  const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1000) / 1000; };
  return Array.from({ length: PEAKS }, (_, i) => {
    const swell = 0.55 + 0.45 * Math.sin((i / PEAKS) * Math.PI);
    return Math.max(0.12, Math.min(1, (0.25 + rnd() * 0.75) * swell));
  });
}

async function fillWave(w, t, grow = true) {
  w.dataset.track = t.id;
  const draw = (peaks, anim) => {
    const count = Math.max(24, Math.floor(w.clientWidth / 8));
    const h = w.clientHeight || 80;
    let html = '';
    for (let i = 0; i < count; i++) html += `<i style="height:${Math.max(4, Math.round(peaks[Math.floor((i / count) * peaks.length)] * h))}px${anim ? `;--i:${i}` : ''}"></i>`;
    // the bars grow in by CSS (transform and opacity), which the browser runs off the main thread;
    // a script tween per bar re-styled every bar on every frame while the page was also moving
    w.classList.remove('grow');
    w.innerHTML = html;
    w.dataset.p = '-1';
    const grow = () => { w.classList.remove('wait'); w.classList.add('grow'); setTimeout(() => w.classList.remove('grow'), 1100 + count * 8 + 100); };
    // Phones: while Now Playing is still coming up, the bars wait and grow once it has landed. Each
    // growing bar is a moving layer of its own; dozens of them starting while the whole page moved
    // made the phone stall for a few frames in the middle of the motion
    if (anim && isMobile.matches && scene.tw) { w.classList.add('wait'); const later = () => { if (!w.isConnected) return; if (scene.tw) setTimeout(later, 40); else grow(); }; later(); }
    else if (anim) grow();
    paintWave(w, player.time() / (player.duration() || 1));
  };
  const cached = await cachedLoudness(t);
  if (w.dataset.track !== t.id) return;
  if (cached) { draw(shape(cached), grow); return; }
  // read the song first; until then a quiet line, so the shape appears once and stays
  w.innerHTML = '';
  const rms = await loudness(t);
  if (!w.isConnected || w.dataset.track !== t.id) return;
  draw(rms ? shape(rms) : songShape(t.id), true);
}

function paintWave(w, p) {
  const bars = w.children;
  if (!bars.length) return;
  const n = Math.round(p * bars.length);
  if (n === +w.dataset.p) return;
  const prev = Math.max(0, +w.dataset.p);
  w.dataset.p = n;
  // only touch the bars that changed
  const [a, b] = n > prev ? [prev, n] : [n, bars.length];
  for (let i = a; i < b; i++) bars[i].classList.toggle('p', i < n);
}

// The side buttons of a mouse (back, forward) do nothing over the waveform and the seek bar: the browser
// would otherwise go back a page and close Now Playing from under the pointer.
function quietSideButtons(el) {
  for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick']) el.addEventListener(t, e => { if (e.button === 3 || e.button === 4) { e.preventDefault(); e.stopPropagation(); } });
}
function bindWave(w) {
  quietSideButtons(w);
  w.addEventListener('pointerdown', e => {
    // only the main button (left click, a finger, a pen tip) seeks; right, middle and side buttons do nothing
    if (e.button !== 0 || !e.isPrimary || !player.current()) return;
    // a normal slider: slide to the moment you want and let go, the song starts there. With a mouse, resting
    // on a moment also jumps there before letting go; a finger only jumps when it lifts.
    let dwell = 0, jumped = -1;
    const touch = e.pointerType !== 'mouse';
    // A finger first shows where it is going: a quick sideways drag seeks, a tap jumps to that spot. Anything
    // else (up, down, or a finger that rests) is for the page and leaves the song alone.
    if (touch && isMobile.matches) {
      // a finger that rests first is a hold (it swipes to Up next or closes), never a seek
      const x0 = e.clientX, y0 = e.clientY, t0 = performance.now(), held = () => performance.now() - t0 >= SHEET_HOLD;
      const wait = ev => {
        if (ev.pointerId !== e.pointerId) return;
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (Math.hypot(dx, dy) < 8) return;
        stop();
        if (!held() && Math.abs(dx) > Math.abs(dy)) begin(ev);
      };
      const tap = ev => { if (ev.pointerId !== e.pointerId) return; stop(); if (!held() && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) { begin(ev); up(ev); } };
      // the lift is heard on the window: a hold hands the finger to the page, and the lift lands there
      const stop = () => { w.removeEventListener('pointermove', wait); removeEventListener('pointerup', tap, true); removeEventListener('pointercancel', stop, true); };
      w.addEventListener('pointermove', wait);
      addEventListener('pointerup', tap, true);
      addEventListener('pointercancel', stop, true);
    }
    const rest = () => { clearTimeout(dwell); if (touch) return; dwell = setTimeout(() => { if (scrubTo == null || Math.abs(scrubTo - jumped) < 0.002) return; jumped = scrubTo; seek(scrubTo * player.duration()); sfx('soft'); }, 380); };
    const move = ev => { if (ev.pointerId !== e.pointerId) return; const r = w.getBoundingClientRect(); scrubTo = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); if (ev !== e) rest(); };
    function begin(ev) {
      move(ev);
      kick();
      try { w.setPointerCapture(e.pointerId); } catch {}
      w.addEventListener('pointermove', move);
      w.addEventListener('pointerup', up);
      w.addEventListener('pointercancel', cancel);
    }
    const done = ev => { clearTimeout(dwell); w.removeEventListener('pointermove', move); w.removeEventListener('pointerup', up); w.removeEventListener('pointercancel', cancel); };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      move(ev);
      clearTimeout(dwell);
      if (Math.abs(scrubTo - jumped) >= 0.002) { seek(scrubTo * player.duration()); sfx('soft'); }
      scrubTo = null;
      kick();
      done();
    };
    const cancel = ev => { if (ev.pointerId !== e.pointerId) return; scrubTo = null; kick(); done(); };   // nothing moves if the press is taken away
    if (!(touch && isMobile.matches)) begin(e);
  });
  w.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { seek(player.time() + 5); e.preventDefault(); e.stopPropagation(); kick(); }
    if (e.key === 'ArrowLeft') { seek(player.time() - 5); e.preventDefault(); e.stopPropagation(); kick(); }
  });
}

// Phones can show a plain bar in place of the waveform (Settings › Theme › Duration)
const plainBar = () => NATIVE && settings.duration === 'bar';
const waveHTML = () => (plainBar() ? '<div class="seek sbar" role="slider" aria-label="Seek" tabindex="0"><div class="bar"><i></i></div><div class="knob"></div></div>' : `<div class="wave" role="slider" aria-label="Seek" tabindex="0"></div>`);
const wireSeek = (root, t, grow) => {
  $$('.wave', root).forEach(w => { bindWave(w); fillWave(w, t, grow); });
  $$('.sbar', root).forEach(bindSeek);
};
const ctrlsHTML = (s, modes = false) => `${modes ? modeHTML('s', 'shuffle') : ''}<button class="ib" data-s="prev" aria-label="Previous">${icon.prev()}</button>${ppHTML('data-s="toggle"', s)}<button class="ib" data-s="next" aria-label="Next">${icon.next()}</button>${modes ? modeHTML('s', 'repeat') : ''}`;

// ---------- shuffle and repeat ----------
const REPEAT_LABEL = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat this song' };
function modeHTML(attr, kind) {
  if (kind === 'shuffle') return `<button class="ib mode${player.shuffle ? ' on' : ''}" data-${attr}="shuffle" aria-pressed="${player.shuffle}" aria-label="Shuffle" title="Shuffle">${icon.shuffle()}</button>`;
  const r = player.repeat;
  return `<button class="ib mode${r !== 'off' ? ' on' : ''}" data-${attr}="repeat" aria-pressed="${r !== 'off'}" aria-label="${REPEAT_LABEL[r]}" title="${REPEAT_LABEL[r]}">${r === 'one' ? icon.repeat1() : icon.repeat()}</button>`;
}
function paintModes() {
  for (const b of $$('[data-p="shuffle"], [data-s="shuffle"], [data-c="shuffle"]')) { b.classList.toggle('on', player.shuffle); b.setAttribute('aria-pressed', player.shuffle); }
  const r = player.repeat;
  for (const b of $$('[data-p="repeat"], [data-s="repeat"], [data-c="repeat"]')) {
    b.classList.toggle('on', r !== 'off');
    b.setAttribute('aria-pressed', r !== 'off');
    b.setAttribute('aria-label', REPEAT_LABEL[r]);
    b.title = REPEAT_LABEL[r];
    b.innerHTML = r === 'one' ? icon.repeat1() : icon.repeat();
  }
}
function toggleMode(kind) {
  sfx('toggle');
  if (kind === 'shuffle') { setShuffle(!player.shuffle); toast(player.shuffle ? 'Shuffle on' : 'Shuffle off'); }
  else { const r = { off: 'all', all: 'one', one: 'off' }[player.repeat]; setRepeat(r); toast(REPEAT_LABEL[r]); }
  paintModes();
}
player.addEventListener('modes', paintModes);

function npHTML(t, a) {
  const tags = [t.format];
  if (t.bitDepth) tags.push(`${t.bitDepth}-bit`);
  return `<div class="np">
    <div class="art">${cover(a)}</div>
    <div class="info">
      <div class="eyebrow">Now playing</div>
      <h1 class="s">${esc(t.title)}</h1>
      <div class="sub">${artistBtns(t.artist)} · <button class="lnk" data-goalbum="${esc(t.albumKey)}">${esc(t.album)}</button></div>
      <div class="tags">${tags.map(x => `<span class="tag">${esc(x)}</span>`).join('')}${t.sampleRate ? `<span class="tag on num">${khz(t.sampleRate)} kHz</span>` : ''}</div>
      ${waveHTML()}
      <div class="np-times mo"><span class="tcur">0:00</span><span>${fmt(t.duration)}</span></div>
      <div class="ctrls">${ctrlsHTML(72, true)}<span class="clock num"></span></div>
      <div class="np-actions"><button class="ib" data-s="mode">${icon.lyrics()}Lyrics</button><button class="ib" data-s="info">${icon.info()}Info</button><button class="ib" data-s="queue">${icon.queue()}Up next</button></div>
    </div>
  </div>`;
}

// the lyric lines themselves, the same in Now Playing and in ImConcert
function lyricsBody(ly, where) {
  const rm = settings.translate && settings.latin !== false && ly ? romanCache.get(ly.lines.map(l => l.text).join('\n')) : null;
  const tr = settings.translate && ly && effTarget() ? trCache.get(trKey()) : null;
  const words = settings.imLyrics && ly?.synced ? imTimes() : null;
  const oText = (l, i) => words?.[i] ? words[i].map((w, j) => `<span class="wd" data-w="${j}">${esc(w.text)}</span>${esc(w.tail)}`).join('') : esc(l.text);
  // Latin letters only where they differ from the line (an English line in a Japanese song needs none)
  const same = (a, b) => String(a).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === String(b).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const line = (l, i) => `<span class="o">${oText(l, i)}</span>${rm?.[i] && !same(rm[i], l.text) ? `<span class="rm">${esc(rm[i])}</span>` : ''}${tr?.[i] && tr[i] !== l.text ? `<span class="tl">${esc(tr[i])}</span>` : ''}`;
  const find = where === 'stage' ? `<button class="btn ghost sm" data-s="find">${icon.search()}Find lyrics</button>` : '';
  if (!ly && lyr.lsrc?.hidden) return `<div class="none"><h2 class="s">Lyrics removed</h2><p>Folio Engine will not look for them again on its own. Find lyrics brings them back.</p>${find}</div>`;
  if (!ly) return where === 'stage'
    ? `<div class="none"><h2 class="s">There's no lyrics, I know you recognized the lyric :)</h2><p>Lyrics are read from the file's metadata. This one has none.</p>${find}</div>`
    : `<div class="none"><h2 class="s">No lyrics for this song</h2><p>Find lyrics in Now Playing, then they show here too.</p></div>`;
  if (!ly.synced) return `<div class="free">${ly.lines.map((l, i) => `<div class="s ln">${line(l, i)}</div>`).join('')}</div>`;
  // On desktops each line also carries a soft copy of itself; the depth of field fades between the two
  // (opacity runs on the compositor), where animating the blur itself was redrawn by the page every frame.
  // the soft copy is built from exactly the same pieces as the sharp line (ImLyrics words included), so both
  // break onto the same lines; built from plain text it wrapped differently and the two showed as a double image
  // (its words are "wdb": the same boxes, left alone by ImLyrics, which moves only the sharp words)
  const soft = (l, i) => SOFT_LYRICS ? `<span class="bl" aria-hidden="true">${line(l, i).replace(/class="wd" data-w="\d+"/g, 'class="wdb"')}</span>` : '';
  return `<div class="lvwrap"><div class="viewport"><div class="list">${ly.lines.map((l, i) => `<div class="s ln" data-i="${i}">${SOFT_LYRICS ? `<span class="sh">${line(l, i)}</span>` : line(l, i)}${soft(l, i)}</div>`).join('')}</div></div>
    <button class="lback" data-lback hidden><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>Back to the song</button></div>`;
}

function lyricsCol(t, ly) {
  const off = lyr.offset || 0;
  const timing = ly?.synced ? `<span class="loff"><button class="ib" data-off="-0.5" aria-label="Lyrics earlier">−0.5</button><span class="mo" data-offv>${offLabel(off)}</span><button class="ib" data-off="0.5" aria-label="Lyrics later">+0.5</button></span>` : '';
  const src = ly && lyr.lsrc ? `<div class="lsrc"><span class="lsrc-t"><span>${esc(sourceText(lyr.lsrc))}</span></span>${timing}</div>` : '';
  const a = lib.albumMap.get(t.albumKey);
  return `<div class="lhead">${cover(a)}<div><div class="t">${esc(t.title)}</div><div class="m">${artistBtns(t.artist)} · <button class="lnk" data-goalbum="${esc(t.albumKey)}">${esc(t.album)}</button></div></div></div><div class="eyebrow">Lyrics · ${esc(t.title)} · ${artistBtns(t.artist)}</div>${lyricsBody(ly, 'stage')}${src}`;
}

const offLabel = v => (v ? `Timing ${v > 0 ? '+' : ''}${v.toFixed(1)} s` : 'Timing 0.0 s');

const sourceText = r => {
  if (!r?.source) return '';
  if (r.source === 'saved') return `Saved by you · ${r.synced ? 'synced' : 'plain'} · ${r.from === 'lrclib' ? 'from LRCLIB' : r.from === 'paste' ? 'pasted' : 'from a .lrc file'}`;
  return r.source === 'lrc' ? `From the .lrc file next to the song · ${r.synced ? 'synced' : 'plain'}` : `From the file's tags · ${r.synced ? 'synced' : 'plain'}`;
};

// Folio Engine decides which lyrics to show; the stage asks again after a save
async function refreshLyrics(autoFind = true) {
  const t = player.current();
  if (!t || (!stage && !concertUI)) return;
  lyrFor(t);
  const r = await resolveLyrics(t);
  if (lyr.track?.id !== t.id) return;
  if (!r.lyrics && !r.hidden && autoFind && settings.autoLyrics && navigator.onLine) {
    const hit = await getExact(t);
    if (hit) { await saveLyrics(t, hit.raw, 'lrclib', hit.id); return refreshLyrics(false); }
  }
  lyr.lyrics = r.lyrics;
  lyr.lsrc = r;
  lyr.offset = await getOffset(t);
  lyr.lang = r.lyrics ? lyricLang(r.lyrics.lines.map(l => l.text).join('\n')) : null;
  lyr.src = null; lyr.srcAsked = false; lyr.flipped = false; lyr.tr = { status: 'idle' };
  lyricButtons();
  if (lyricsShown()) { redrawLyrics(); if (settings.translate) { ensureRoman(); runTranslation(false); } }
}

function lyricsHTML(t, a, ly) {
  return `<div class="lyrics">
      <div class="art">${cover(a)}</div>
      <div class="col">${lyricsCol(t, ly)}</div>
    </div>
    <div class="lyrics-foot">${ctrlsHTML(64, true)}${waveHTML()}<span class="clock num"></span></div>`;
}

// Phones: Now Playing always fits the screen without scrolling. The picture takes whatever height the
// title, tags, waveform and buttons leave, at any text size and title length, and is never cut by the top bar.
const npFit = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) fitNowPlaying(e.target.closest('.np')); }) : null;
function fitNowPlaying(np) {
  if (!np) return;
  if (!isMobile.matches) { np.style.removeProperty('--art'); return; }
  const info = np.querySelector('.info'), art = np.querySelector('.art');
  if (!info || !art) return;
  fitTitle(np.querySelector('h1'));
  const cs = getComputedStyle(np);
  const h = np.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - info.offsetHeight;
  const w = np.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const size = Math.floor(Math.max(0, Math.min(w, h - 8)));
  np.style.setProperty('--art', `${size}px`);
  art.hidden = size < 72; // too little room: no picture rather than a crumb of one
}
// The title always takes the room of two lines at its normal size: a long title gets smaller type instead of
// more lines, so the picture, the waveform and the buttons below never move between songs
function fitTitle(h1) {
  if (!h1) return;
  h1.style.fontSize = '';
  h1.classList.remove('squeezed');
  if (!isMobile.matches) { h1.style.height = ''; return; }
  const base = parseFloat(getComputedStyle(h1).fontSize);
  const box = Math.ceil(base * 1.15 * 2);
  h1.style.height = `${box}px`;
  // measured as a plain block: the bottom-aligned box hides text that runs over its top
  h1.style.display = 'block';
  let size = base;
  while (h1.scrollHeight > box + 1 && size > base * 0.62) { size -= 1; h1.style.fontSize = `${size}px`; }
  const over = h1.scrollHeight > box + 1;
  h1.style.display = '';
  if (over) h1.classList.add('squeezed'); // still too long at the smallest size: two lines and an ellipsis
}
function watchNowPlaying(root) {
  for (const np of root.matches?.('.np') ? [root] : root.querySelectorAll?.('.np') || []) {
    if (np._fit) continue;
    np._fit = true;
    npFit?.observe(np); npFit?.observe(np.querySelector('.info'));
    fitNowPlaying(np);
  }
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) watchNowPlaying(n); }).observe(document.body, { childList: true, subtree: true });
isMobile.addEventListener('change', () => $$('.np').forEach(fitNowPlaying));

function stageInner(mode) {
  const t = stage.track;
  const a = lib.albumMap.get(t.albumKey);
  return mode === 'lyrics' ? lyricsHTML(t, a, lyr.lyrics) : npHTML(t, a);
}

const artSel = mode => (mode === 'lyrics' ? '.lyrics .art .cover' : '.np .art .cover');

function openStage(mode = 'now', { pull = false } = {}) {
  const t = player.current();
  if (!t) return;
  if (stage) { if (stage.mode !== mode) toggleLyrics(); return; }
  const el = document.createElement('div');
  el.className = 'stage';
  el.innerHTML = `<div class="top">
      <button class="ib" data-s="close" aria-label="Close">${icon.down()}<span class="lbl">Close</span></button>
      <span class="mid">Now playing</span>
      <div class="right">
        <button class="ib" data-s="pladd" aria-label="Add to playlist">${icon.pladd()}<span class="lbl">Add to playlist</span></button>
        <button class="ib" data-s="tags" aria-label="Tag editor">${icon.edit()}<span class="lbl">Tag editor</span></button>
        <button class="ib" data-s="find" aria-label="Lyric editor">${icon.lyred()}<span class="lbl">Lyric editor</span></button>
        <button class="ib" data-s="queue" aria-label="Up next">${icon.queue()}<span class="lbl">Up next</span></button>
        <button class="ib" data-s="info" aria-label="Song info">${icon.info()}<span class="lbl">Info</span></button>
        <button class="ib" data-s="eq" aria-label="Equaliser">${icon.eq()}<span class="lbl">EQ</span></button>
        <button class="ib" data-s="concert" aria-label="ImConcert" aria-pressed="false">${icon.concert()}<span class="lbl">ImConcert</span></button>
        <button class="ib" data-s="immersive" aria-label="Immersive" aria-pressed="false">${icon.immersive()}<span class="lbl">Immersive</span></button>
        ${trHTML('s')}
        <span class="modewrap">
          <button class="ib${mode === 'lyrics' ? ' on' : ''}" data-s="mode" aria-label="Lyrics">${icon.lyrics()}<span class="lbl">Lyrics</span></button>
        </span>
        <button class="ib" data-s="more" aria-label="More">${icon.more()}<span class="lbl">More</span></button>
        ${hangHTML('s')}
      </div>
    </div><div class="content"></div>`;
  layer.appendChild(el);
  el.classList.toggle('is-lyrics', mode === 'lyrics');
  stage = { el, mode, track: t };
  lyrFor(t);
  stageGestures(el);
  sheetHold(el);
  lyricScrolling(el);
  holdToStop(el);
  setImmersive(settings.immersive, true);
  paintAudioButtons();
  const pane = document.createElement('div');
  pane.className = 'pane';
  pane.innerHTML = stageInner(mode);
  $('.content', el).appendChild(pane);
  stage.pane = pane;
  wireStage();
  pushLayer(closeStage);
  if (mode === 'lyrics') pushLayer(() => switchStage('now'));
  refreshLyrics();
  // Phones: Now Playing rises out of the bar (sceneOpen); a pull moves it with the finger from here on
  if (isMobile.matches) { sceneOpen(el, pull); return; }
  sfx('open');

  // the stage fades in as one piece; the artwork grows out of the dock on top of it
  landFlights();
  stage.intro = gsap.timeline()
    .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, ease: 'power2.out' });
  // Phones: the bar and the page rise as two pieces (a tween per element read and re-styled a dozen
  // elements every frame and cost frames while the artwork flew). Computers keep the cascade.
  if (isMobile.matches) stage.intro.fromTo([$('.top', el), pane], { y: 14 }, { y: 0, duration: 0.7, stagger: 0.06, ease: 'cozy', clearProps: 'transform' }, 0.05);
  else stage.intro.from($$('.info > *, .col, .lyrics-foot > *, .top > *', el), { autoAlpha: 0, y: 14, stagger: 0.04, duration: 0.9 }, 0.12);
  flight($('.dock .now .cover'), $(artSel(mode), pane), { duration: 1 });
}

// ---------- phones: the bar and a full page (Now Playing, ImConcert) move as one scene ----------
// p runs from 0 (the bar in place) to 1 (the page full screen). The bar rises and fades and the tab
// bar sinks and fades over the first part, so both are gone before the page is fully there; the page
// comes up from the bar with its lower edge fading into the screen. A finger sets p directly (pulling
// the bar up, pulling the page down); a tap, Back or Close play the same path with a tween, so every
// way in and out looks the same. Only transforms and opacity change.
const BAR_GONE = 0.22, PAGE_SHOW = 0.1, PAGE_FADE = 0.3;   // shares of the screen height
const scene = { el: null, p: 0, tw: null, span: 0, tabsH: 0 };
function sceneMeasure() {
  const tabs = $('.sidebar'), dock = $('.dock');
  scene.tabsH = tabs?.offsetHeight || 64;
  scene.span = Math.max(240, innerHeight - scene.tabsH - (dock?.offsetHeight || 64) - 8);   // where the bar's top sits at rest
}
function sceneFade(el) {
  let f = el.querySelector(':scope > .pullfade');
  if (!f) { f = document.createElement('div'); f.className = 'pullfade'; el.appendChild(f); }
  return f;
}
// where each piece is at p: the bar, the tab bar, the page and its fading lower edge.
// The page itself is opaque for almost all of the way (only its first few pixels fade in): a whole page
// at part opacity must be drawn off screen and blended on every frame, which was the cost that made
// Now Playing less smooth than Lyrics. The fading lower edge carries the soft look instead.
const PAGE_IN = 0.06;   // share of the screen over which the page goes from faint to solid
function sceneVals(p) {
  const H = innerHeight, d = p * scene.span, k = Math.min(1, d / (H * BAR_GONE));
  const show = H * PAGE_SHOW, q = Math.max(0, (d - show) / Math.max(1, scene.span - show));
  const y = scene.span - d;
  return {
    dock: [-Math.min(d, H * BAR_GONE), 1 - k],
    tabs: [k * scene.tabsH, 1 - k],
    page: [y, d < show ? 0 : Math.min(1, 0.3 + 0.7 * (d - show) / (H * PAGE_IN))],
    fade: [H - y - H * PAGE_FADE, 1 - q],
  };
}
// the values of p where some piece starts or stops changing: between them every piece moves in a
// straight line, so a handful of keyframes describe the path exactly
function sceneBreaks() {
  const H = innerHeight, s = scene.span || 1, show = H * PAGE_SHOW;
  return [H * BAR_GONE / s, show / s, (show + H * PAGE_IN) / s].filter(x => x > 0 && x < 1);
}
const sceneEls = el => ({ dock: $('.dock'), tabs: $('.sidebar'), page: el, fade: el && sceneFade(el) });
function sceneAt(el, p) {
  scene.p = p = Math.max(0, Math.min(1, p));
  const v = sceneVals(p), e = sceneEls(el);
  for (const k of ['dock', 'tabs', 'page', 'fade']) if (e[k]) gsap.set(e[k], { y: v[k][0], autoAlpha: v[k][1] });
}
// A tap, Back or Close play the path on the compositor (Web Animations), the way the Lyrics sheet moves:
// one easing curve for the whole motion, run by the browser at the screen's own rate, and keyframes
// only where a piece changes direction, so the speed changes smoothly with no steps.
const SCENE_CURVE = { open: [CSS_EASE.cozy, gsap.parseEase('cozy')], close: [CSS_EASE['power2.inOut'], gsap.parseEase('power2.inOut')] };
function sceneTo(el, to, done, quick) {
  scene.tw?.kill();
  const from = scene.p, far = Math.abs(to - from);
  const dur = (to ? 0.5 : 0.45) * Math.max(0.45, far) * (quick ? 0.7 : 1);
  const [cssEase, ease] = to ? SCENE_CURVE.open : SCENE_CURVE.close;
  measure(`${el && el === concertUI?.el ? 'ImConcert' : el ? 'Now Playing' : 'Bar'} ${to > from ? 'open' : 'close'}`, dur * 1000);
  const at = t => from + (to - from) * ease(Math.max(0, Math.min(1, t)));
  const e = sceneEls(el);
  if (!Element.prototype.animate || from === to) {
    const o = { t: 0 };
    scene.tw = gsap.to(o, { t: 1, duration: dur, ease: 'none', onUpdate: () => sceneAt(el, at(o.t)), onComplete: () => { scene.tw = null; done?.(); } });
    return;
  }
  // keyframes sit at the break points, placed along the eased progress (offset 0..1 from 'from' to 'to')
  const ps = [from, ...sceneBreaks().filter(b => (b - from) * (to - from) > 0 && (to - b) * (to - from) > 0), to].sort((a, b) => (a - b) * Math.sign(to - from));
  const frames = { dock: [], tabs: [], page: [], fade: [] };
  for (const pp of ps) {
    const v = sceneVals(pp), offset = (pp - from) / (to - from);
    for (const k in frames) frames[k].push({ offset, transform: `translate(0px, ${v[k][0].toFixed(2)}px)`, opacity: v[k][1] });
  }
  // the page shows at PAGE_SHOW from nothing to 0.3: a step, written as two frames at the same place
  const sv = scene.span ? innerHeight * PAGE_SHOW / scene.span : -1;
  const si = ps.indexOf(sv);
  if (si > 0) {
    const f = frames.page[si];
    const before = { ...f, opacity: to > from ? 0 : f.opacity }, after = { ...f, opacity: to > from ? f.opacity : 0 };
    frames.page.splice(si, 1, before, after);
  }
  const anims = [];
  for (const k in frames) {
    const n = e[k];
    if (!n) continue;
    gsap.set(n, { clearProps: 'transform', visibility: 'inherit', opacity: frames[k][0].opacity });
    anims.push(n.animate(frames[k], { duration: dur * 1000, easing: cssEase, fill: 'forwards' }));
  }
  const t0 = performance.now();
  let over = false;
  const finish = p => { over = true; for (const a of anims) a.cancel(); sceneAt(el, p); };
  scene.tw = { kill: () => { if (over) return; const t = anims[0]?.currentTime; finish(at((t ?? performance.now() - t0) / (dur * 1000))); scene.tw = null; } };
  const tw = scene.tw;
  (anims[0]?.finished || Promise.resolve()).then(() => {
    if (over || scene.tw !== tw) return;
    finish(to);
    scene.tw = null;
    done?.();
  }, () => {});
}
// open and still: the page keeps no transform, the bar waits hidden, the tab bar sits under the page
function sceneSettled(el) {
  gsap.set(el, { clearProps: 'transform' });
  el.querySelector(':scope > .pullfade')?.remove();
  gsap.set('.dock', { autoAlpha: 0, y: 0 });
  gsap.set('.sidebar', { clearProps: 'transform,opacity,visibility' });
}
function sceneRest() {
  scene.tw?.kill(); scene.tw = null;
  scene.el = null; scene.p = 0;
  gsap.set('.dock', { autoAlpha: 1, y: 0 });
  gsap.set('.sidebar', { clearProps: 'transform,opacity,visibility' });
}
function sceneOpen(el, pull) {
  sceneMeasure();
  scene.el = el;
  if (scene.tw) scene.tw.kill();
  sceneAt(el, scene.p);
  if (pull) { el.dataset.pulling = '1'; return; }
  sfx('open');
  afterPaint(() => { if (scene.el === el && el.isConnected && !el.dataset.pulling && scene.p < 1 && !scene.tw) sceneTo(el, 1, () => sceneSettled(el)); });
}
// closing: the page sinks and fades from wherever it is, then the bar comes down into place
function sceneClose(el, quiet) {
  el.style.pointerEvents = 'none';
  if (!quiet && !el.dataset.quiet) sfx('close');
  if (scene.el !== el) { sceneMeasure(); scene.el = el; scene.p = 1; }
  sceneTo(el, 0, () => { el.remove(); if (scene.el === el) sceneRest(); });
}
// the page followed a finger and was let go
function sceneLet(el, open) {
  if (open) { delete el.dataset.pulling; sfx('open'); sceneTo(el, 1, () => sceneSettled(el), true); }
  else { el.dataset.quiet = '1'; requestClose(); }
}

// ---------- pulling the bar up (phones) ----------
let pullTrail = [];   // the last moments of the pull, to tell whether the finger is going back down
const pullTarget = () => (audio.state.concert ? concertUI?.el : stage?.el);
function pullStage(d) {
  const now = performance.now();
  pullTrail.push([now, d]);
  while (pullTrail.length > 2 && now - pullTrail[0][0] > 120) pullTrail.shift();
  if (!scene.el && !scene.span) sceneMeasure();
  let el = pullTarget();
  if (!el && d >= innerHeight * PAGE_SHOW) {
    if (audio.state.concert) openConcert({ pull: true }); else openStage('now', { pull: true });
    el = pullTarget();
  }
  if (el && !el.dataset.pulling) return;      // opened some other way meanwhile
  sceneAt(el || null, d / scene.span);
}
function pullEnd(d, vy, cancelled) {
  // Once the page has come out, letting go opens it, unless the finger was moving back down
  const back = pullTrail.length > 1 && pullTrail[0][1] - d > 24;
  pullTrail = [];
  const el = pullTarget();
  if (el?.dataset.pulling) { sceneLet(el, !cancelled && !back); return; }
  if (el) return;
  if (!cancelled && (d > 40 || vy < -600)) { if (audio.state.concert) openConcert(); else openStage('now'); }   // a short flick
  else sceneTo(null, 0, () => { scene.span = 0; sceneRest(); });
}

// "Go to artist", once for each artist of the song (the first few)
function goArtistItems(t, a) {
  const names = splitArtists(t.artist);
  const list = (names.length ? names : [a?.artist || t.artist]).slice(0, 4);
  return list.map(n => ({ label: list.length > 1 ? `Go to ${n}` : 'Go to artist', icon: icon.artists(16), run: () => stage ? leaveStageTo(artistHref(n)) : goToGroup('artists', artistOf(n)?.name || n, t.id) }));
}
// On phones and narrow windows the top bar keeps EQ, ImConcert and Translate; the rest is one tap away here
function stageMore(b) {
  const r = b.getBoundingClientRect(), go = k => () => $(`[data-s="${k}"]`, stage?.el)?.click();
  const imm = stage.el.classList.contains('immersive');
  sfx('tap');
  const t = player.current(), a = t && lib.albumMap.get(t.albumKey);
  openMenu(r.right - 220, r.bottom + 6, [
    ...(a ? [{ label: 'Go to album', icon: icon.albums(16), run: () => leaveStageTo(albumHref(a)) }] : []),
    ...(t ? goArtistItems(t, a) : []),
    ...(t ? ['-'] : []),
    { label: 'Add to playlist', icon: icon.pladd(16), run: go('pladd') },
    { label: 'Tag editor', icon: icon.edit(16), run: go('tags') },
    { label: 'Lyric editor', icon: icon.lyred(16), run: go('find') },
    { label: 'Up next', icon: icon.queue(16), run: go('queue') },
    { label: 'Song info', icon: icon.info(16), run: go('info') },
    { label: imm ? 'Exit immersive' : 'Immersive', icon: icon.immersive(16), run: go('immersive') },
    { label: settings.awake ? 'Always awake · on' : 'Always awake', icon: icon.immersive(16), run: () => { settings.awake = !settings.awake; saveSettings(); sfx('toggle'); keepAwake(); toast(settings.awake ? 'The screen stays on while Folio is open' : 'The screen turns off as usual'); } },
  ]);
}

// Always awake: the screen stays on while Folio is open (Android: the window flag; computers: a screen wake lock)
let wakeLock = null;
async function keepAwake() {
  const on = !!settings.awake && !document.hidden;
  if (NATIVE) { window.Capacitor?.Plugins?.FolioEngineM?.keepAwake?.({ on: !!settings.awake }).catch(() => {}); return; }
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (settings.awake) keepAwake(); });

function wireStage(grow = true) {
  const el = stage.el;
  el.onclick = e => {
    const b = e.target.closest('[data-s]');
    if (b) {
      const a = b.dataset.s;
      if (a === 'close') requestClose();
      if (a === 'mode') toggleLyrics();
      if (a === 'queue') openQueue();
      if (lyricAction(a)) return;
      if (a === 'im') toggleIm();
      if (a === 'droplyr') removeSongLyrics();
      if (a === 'tags') openTagEditor([stage.track.id]);
      if (a === 'immersive') { sfx('toggle'); setImmersive(!stage.el.classList.contains('immersive')); }
      if (a === 'info') openInfo(stage.track);
      if (a === 'more') { stageMore(b); return; }
      if (a === 'eq') { sfx('tap'); openEq(); }
      if (a === 'concert') { sfx('open'); openConcert(); }
      if (a === 'pladd') { sfx('tap'); openPlaylistPicker([stage.track.id]); }
      if (a === 'find') openFind(stage.track);
      if (a === 'toggle') { sfx(player.playing() ? 'pause' : 'play'); press(b); toggle(); }
      if (a === 'next') { sfx('skip'); next(); }
      if (a === 'prev') { sfx('skip'); prev(); }
      if (a === 'shuffle' || a === 'repeat') toggleMode(a);
      return;
    }
    const ga = e.target.closest('[data-goartist]'), gl = e.target.closest('[data-goalbum]');
    if (ga || gl) { sfx('nav'); leaveStageTo(ga ? '#/artist/' + encodeURIComponent(ga.dataset.goartist) : '#/album/' + encodeURIComponent(gl.dataset.goalbum)); return; }
    const off = e.target.closest('[data-off]');
    if (off) {
      const t = stage.track;
      setOffset(t, (lyr.offset || 0) + parseFloat(off.dataset.off)).then(v => {
        if (stage?.track.id !== t.id) return;
        lyr.offset = v;
        const lbl = $('[data-offv]', stage.pane);
        if (lbl) lbl.textContent = offLabel(v);
        resetLyricViews(false);
        paint();
      });
      sfx('soft');
      return;
    }
    lyricClick(e);
  };
  wireSeek(stage.pane, stage.track, grow);
  hydrateCovers(stage.pane);
  syncPP();
  lastSec = -1;
  paint();
  lyricButtons();
  if (settings.translate) ensureRoman();
}

// ---------- romaji ----------
const romanCache = new Map(); // lyrics text -> romanised lines
let romanLoading = false;

// the lyrics of the song playing, shared by Lyrics in Now Playing and by ImConcert
const lyr = { track: null, lyrics: null, lsrc: null, offset: 0, lang: null, src: null, srcAsked: false, flipped: false, tr: { status: 'idle' }, imFor: null, im: null };
// what the file's own tags hold, shown at once while Folio Engine decides which lyrics to use
function lyrFor(t) {
  if (lyr.track?.id === t.id) return;
  Object.assign(lyr, { track: t, lyrics: parseLyrics(t.lyrics), lsrc: null, offset: 0, src: null, srcAsked: false, flipped: false, tr: { status: 'idle' } });
  lyr.lang = lyr.lyrics ? lyricLang(lyr.lyrics.lines.map(l => l.text).join('\n')) : null;
}
const romanKey = () => lyr.lyrics ? lyr.lyrics.lines.map(l => l.text).join('\n') : '';

async function ensureRoman() {
  if (!settings.translate || settings.latin === false || !lyr.lang || !lyr.lyrics || !lyricsShown() || romanCache.has(romanKey())) return;
  const t = lyr.track;
  romanLoading = true;
  lyricButtons();
  const key = romanKey();
  const kanji = lyr.lang === 'ja' && /[\u4e00-\u9fff]/.test(key) && !dictionaryLoaded();
  const slow = kanji && setTimeout(() => toast('Opening the Japanese dictionary. Only slow the first time.'), 600);
  try {
    romanCache.set(key, await romanize(lyr.lyrics.lines.map(l => l.text), lyr.lang));
    if (kanji) setSearchRomanizer(romanizeText);
  } catch (err) {
    if (err instanceof NeedsPack) toast(`Pinyin needs the Chinese dictionary (${PACKS.find(p => p.id === err.pack).size}).`, 'Download', () => getPack(err.pack).then(ok => ok && ensureRoman()));
    else toast('The Japanese dictionary could not be opened.');
  }
  clearTimeout(slow);
  romanLoading = false;
  lyricButtons();
  if (lyr.track?.id === t.id) redrawLyrics();
}

// Lyrics changed in place (Latin letters or a translation arrived, the language was recognised):
// only what changed is rewritten, each line keeps its place, look and motion, and the window glides
// to the sung line if the lines grew. Fading the whole column out and in looked like a short reload.
function updateLyricsInPlace(col) {
  const tmp = document.createElement('div');
  tmp.innerHTML = lyricsCol(stage.track, lyr.lyrics);
  const oldList = $('.viewport .list', col), newList = $('.viewport .list', tmp);
  if (!oldList || !newList || oldList.children.length !== newList.children.length || tmp.children.length !== col.children.length) return false;
  [...tmp.children].forEach((n, i) => {
    const o = col.children[i];
    if (o.classList.contains('lvwrap') || o.outerHTML === n.outerHTML) return;
    o.replaceWith(n);
    hydrateCovers(n);
  });
  let grew = false;
  for (let i = 0; i < oldList.children.length; i++) {
    const o = oldList.children[i], n = newList.children[i];
    if (o.innerHTML === n.innerHTML) continue;
    const h = o.offsetHeight;
    // the sharp copy and the soft copy keep the opacity the line had
    const op = [...o.children].map(c => c.style.opacity);
    o.innerHTML = n.innerHTML;
    [...o.children].forEach((c, k) => { c.style.transition = 'none'; if (op[k] != null) c.style.opacity = op[k]; });
    o._fit = false; o._vis = false; o.classList.remove('vis');
    if (o.offsetHeight !== h) grew = true;
  }
  const vp = $('.viewport', col), v = vp && lv(vp);
  if (v) {
    oldList._soft = undefined;
    v.va = v.vb = undefined;
    if (grew) v.idx = -2;      // glides to the sung line at its new place
    softWindow(vp, v.y);
  }
  paintLyrics(player.time());
  return true;
}
function redrawLyrics() {
  let col = stage?.mode === 'lyrics' && $('.lyrics .col', stage.pane);
  if (col && stage.track && updateLyricsInPlace(col)) col = null;
  if (col) {
    gsap.to(col, {
      autoAlpha: 0, duration: 0.25, ease: 'drift', overwrite: true, onComplete: () => {
        if (!stage || !col.isConnected) return;
        col.innerHTML = lyricsCol(stage.track, lyr.lyrics);
        paintLyrics(player.time());
        gsap.to(col, { autoAlpha: 1, duration: 0.6 });
      },
    });
  }
  if (concertUI?.lyrics) redrawConcertLyrics();
}

// ---------- Folio Engine lists in Settings: saved and removed lyrics, tag changes, history ----------
async function openEngineList(kind) {
  if (kind === 'history') {
    const { el, close } = panel(`<div class="eyebrow">Folio Engine</div><h2 class="s">Clear listening history?</h2>
      <p class="m">Yourself starts again from zero. This cannot be undone.</p>
      <div class="foot"><span class="sp"></span><button class="textlink" data-close>Cancel</button><button class="btn sm" data-ok>Clear history</button></div>`, 'plpanel');
    $('[data-ok]', el).onclick = async () => { await listens.clearHistory(); sfx('done'); toast('Listening history cleared'); close(); refreshEngineRows(); };
    return;
  }
  const rowsFor = async () => {
    if (kind === 'lyrics') return (await allSaved()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).map(e => ({ key: e.key, t: e.title, m: `${e.artist} · ${e.synced ? 'synced' : 'plain'} · ${e.source === 'lrclib' ? 'from LRCLIB' : e.source === 'paste' ? 'pasted' : 'imported'}`, act: 'Remove', info: e }));
    if (kind === 'hidden') return (await hiddenList()).map(e => ({ key: e.key, t: e.title || 'Unknown song', m: `${e.artist || ''}${e.inFile ? ' · lyrics in the file, hidden' : ''}`, act: 'Show again' }));
    return [...new Set([...lib.edits.keys(), ...lib.before.keys()])].map(id => lib.tracks.get(id)).filter(Boolean).map(tr => ({ key: tr.id, t: tr.title, m: `${tr.artist} · ${tr.album}${lib.edits.has(tr.id) ? ' · not in the file yet' : ''}`, act: lib.edits.has(tr.id) ? 'Undo' : 'Old tags back' }));
  };
  const title = { lyrics: 'Saved lyrics', hidden: 'Removed lyrics', tags: 'Tag editor' }[kind];
  const note = { lyrics: 'Found, pasted or imported. Removing one also stops it being looked up again on its own.', hidden: 'Songs whose lyrics you removed. Show again brings back the file’s own lyrics, or lets Folio look them up.', tags: 'Songs with tags you changed. Undo drops a change that is not in the file yet; Old tags back writes the tags the file had before into it again (covers stay).' }[kind];
  const { el } = panel(`<div class="eyebrow">Folio Engine</div><h2 class="s">${title}</h2><p class="m">${note}</p><div class="englist" data-list></div><div class="foot"><span class="sp"></span><button class="textlink" data-close>Close</button></div>`, 'plpanel');
  let rows = [];
  const draw = async () => {
    rows = await rowsFor();
    $('[data-list]', el).innerHTML = rows.length ? rows.map((r, i) => `<div class="engrow"><span class="tt"><span>${esc(r.t)}</span><small>${esc(r.m)}</small></span><button class="textlink" data-row="${i}">${esc(r.act)}</button></div>`).join('') : '<p class="m">Nothing here</p>';
  };
  draw();
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-row]');
    if (!b) return;
    const r = rows[+b.dataset.row];
    if (kind === 'lyrics') await dropByKey(r.key, r.info);
    if (kind === 'hidden') await unhide(r.key);
    if (kind === 'tags') {
      if (lib.edits.has(r.key)) await resetTagEdit([r.key]);
      else { await saveTagEdit([r.key], lib.before.get(r.key)); await forgetBefore(r.key); intoFiles([r.key], 'Old tags are back'); }
      afterTagChange([r.key]);
    }
    sfx('tap');
    await draw();
    refreshEngineRows();
    if (stage) refreshLyrics(false);
  });
}

// ---------- ImLyrics: each word lights and rises as it is sung ----------
function imTimes() {
  const ly = lyr.lyrics;
  if (!ly?.synced) return null;
  if (lyr.imFor !== ly) { lyr.imFor = ly; lyr.im = wordTimes(ly.lines, lyr.lang); }
  return lyr.im;
}
// The audio clock moves in uneven steps (it is read when the sound card asks for more), which made the
// words stutter. ImLyrics follows a steady clock instead, gently pulled back to the audio if they drift.
// It only ever goes forward while playing: when the audio is a little behind (a late report from the
// phone's player), the clock slows down until they meet instead of stepping back, which made a word
// that had just been sung light and rise again for a moment. A real jump (a seek) is followed at once.
const imClock = { base: 0, at: 0 };
function steadyTime(audio) {
  const now = performance.now(), dt = Math.min(0.1, (now - imClock.at) / 1000);
  const est = imClock.base + dt, diff = audio - est;
  if (!player.playing() || diff > 0.6 || diff < -1.2) { imClock.base = audio; imClock.at = now; return audio; }
  imClock.base = Math.max(imClock.base + dt * 0.25, est + diff * (diff > 0 ? 0.12 : 0.06));
  imClock.at = now;
  return imClock.base;
}
const DIM = 0.45, LIFT = 0.1; // unsung words at 45%; a word rises by a tenth of its height
// a word is written only when it changes: most words of the line are at rest on most frames
const setWord = (w, b, l) => {
  const o = (DIM + (1 - DIM) * b).toFixed(3), t = `translateY(${l > 0.001 ? (-l * LIFT).toFixed(4) : 0}em)`;
  if (w._o !== o) { w._o = o; w.style.opacity = o; }
  if (w._t !== t) { w._t = t; w.style.transform = t; }
};
function paintWords(audioTime) {
  const ly = lyr.lyrics, wt = imTimes();
  if (!ly || !wt) return;
  const time = steadyTime(audioTime);
  const idx = lyricIndex(ly.lines, time);
  for (const vp of lyricViewports()) {
    const list = $('.list', vp);
    if (!list) continue;
    if (list._im !== idx) {
      // the line just left eases back to unlit, like the coming line, so both sides of the sung line look
      // the same; it leaves its own layer. Only the line being sung changes each frame
      const old = list.children[list._im];
      if (old) {
        old.classList.remove('imcur');
        for (const w of old.querySelectorAll('.wd')) { w.style.transition = `opacity .6s ${LY_EASE}, transform .6s ${LY_EASE}`; setWord(w, 0, 0); }
      }
      list._im = idx;
      const now = list.children[idx];
      if (now) { now.classList.add('imcur'); for (const w of now.querySelectorAll('.wd')) w.style.transition = ''; }
      // the coming line waits unlit, so its words do not dim all at once when it starts
      for (const w of list.children[idx + 1]?.querySelectorAll('.wd') || []) setWord(w, 0, 0);
    }
    const el = list.children[idx], words = wt[idx];
    if (!el || !words) continue;
    const spans = el.querySelectorAll('.wd');
    for (let j = 0; j < spans.length && j < words.length; j++) {
      const [b, l] = wordState(words[j], time);
      setWord(spans[j], b, l);
    }
  }
}
function imButton() {
  for (const b of lyrBtns('im')) {
    b.hidden = !(shownIn(b.closest('.stage, .concert')) && lyr.lyrics?.synced);
    b.classList.toggle('on', settings.imLyrics);
    b.setAttribute('aria-pressed', String(settings.imLyrics));
  }
}
function toggleIm() {
  settings.imLyrics = !settings.imLyrics;
  saveSettings();
  sfx('toggle');
  imButton();
  redrawLyrics();
}

// ---------- removing lyrics ----------
// They leave Folio Engine and the song's own file; a .lrc next to it is only hidden. The text is kept, so Undo and
// Settings › Removed lyrics can bring it back. The song is not looked up again on its own.
async function removeSongLyrics() {
  const t = stage?.track;
  if (!t) return;
  const before = await dropLyrics(t);
  sfx('tap');
  const own = t.lyrics && t.lyricsSrc === 'tags';
  toast('Lyrics removed', 'Undo', async () => {
    await undoDrop(t, before);
    if (stage?.track.id === t.id) refreshLyrics(false);
    if (own && !t.lyrics) intoFiles([t.id], 'Lyrics are back');
  });
  if (stage?.track.id === t.id) refreshLyrics(false);
  // the song is open now, so its file is changed once the player lets go of it; permission is asked for here
  if (own && !files.cannot(t) && (await files.allow([t]).catch(() => false))) files.write([t.id]);
}

// ---------- tag editor ----------
// By hand, or filled from the catalogues in online.js. A change shows everywhere at once and is then written
// into the song's own file (files.js), so other players and other devices see it too.
function openTagEditor(ids) {
  ids = ids.filter(id => lib.tracks.has(id));
  if (!ids.length) return;
  const first = lib.tracks.get(ids[0]);
  const album = lib.albumMap.get(first.albumKey);
  const many = ids.length > 1;
  const albumIds = album ? album.tracks.map(t => t.id) : ids;
  let newCover = null; // a new cover Blob, when one is chosen
  const f = (k, label, v, attrs = '') => `<label class="tfield${k === 'track' || k === 'disc' || k === 'year' ? ' short' : ''}"><span class="lbl">${label}</span><input class="field" data-tag="${k}" value="${esc(v ?? '')}" ${attrs} autocomplete="off" spellcheck="false"></label>`;
  const { el, close } = panel(`
    <div class="eyebrow">Folio Engine · ${many ? `album, ${plural(ids.length, 'song')}` : 'song'}</div>
    <h2 class="s">Tag editor</h2>
    <div class="tedit">
      <button class="tcover" data-tcover aria-label="Choose a cover">${cover(album)}</button>
      <div class="tfields">
        ${many ? '' : f('title', 'Title', first.title, 'maxlength="200"') + f('artist', 'Artist', first.artist, 'maxlength="200"')}
        ${f('album', 'Album', first.album, 'maxlength="200"')}${f('albumArtist', 'Album artist', first.albumArtist || '', 'maxlength="200"')}
        <div class="trow">${f('year', 'Year', first.year || '', 'maxlength="4" inputmode="numeric"')}${many ? '' : f('track', 'Track', first.track || '', 'maxlength="3" inputmode="numeric"') + f('disc', 'Disc', first.disc || '', 'maxlength="2" inputmode="numeric"')}</div>
        ${!many && album && album.tracks.length > 1 ? `<label class="tcheck"><input type="checkbox" data-whole checked><span>Use album, album artist, year and cover for all ${album.tracks.length} songs of this album</span></label>` : ''}
      </div>
    </div>
    <div class="tfind"><button class="btn ghost sm" data-tfind>${icon.search(16)}Find tags online</button><span class="m">Compares iTunes, MusicBrainz and LRCLIB by title, artist and length</span></div>
    <div class="tresults" data-tresults></div>
    <p class="tnote">${fileNote(ids)}</p>
    <div class="foot">${ids.some(id => lib.edits.has(id)) ? '<button class="textlink" data-treset>Undo changes not in the file yet</button>' : ''}<span class="sp"></span><button class="textlink" data-close>Cancel</button><button class="btn sm" data-tsave>Save</button></div>`, 'plpanel tagpanel');
  hydrateCovers(el);
  const val = k => $(`[data-tag="${k}"]`, el)?.value;
  const showCover = blob => { const u = URL.createObjectURL(blob); $('.tcover', el).innerHTML = `<div class="cover plc"><img src="${esc(u)}" alt="" class="ready now"></div>`; setTimeout(() => URL.revokeObjectURL(u), 60000); };
  let found = [];
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-tcover]')) {
      const file = await pickOne('image/jpeg,image/png,image/webp');
      if (!file) return;
      if (file.size > 15 * 1024 * 1024) { toast('That picture is larger than 15 MB.'); return; }
      newCover = file; showCover(file); sfx('tap');
      return;
    }
    const fb = e.target.closest('[data-tfind]');
    if (fb) {
      if (!navigator.onLine) { toast('Finding tags needs the internet.'); return; }
      const box = $('[data-tresults]', el);
      fb.disabled = true;
      box.innerHTML = `<div class="skel-lines"><span class="skel"></span><span class="skel"></span><span class="skel" style="width:70%"></span></div>`;
      const song = { title: many ? first.title : val('title'), artist: many ? first.artist : val('artist'), album: val('album'), duration: first.duration };
      const show = (list, asking) => {
        if (!el.isConnected || $('.tres.on', box)) return;      // one was picked already: the list stays as it is
        found = list;
        box.innerHTML = list.map((r, i) => `<button class="tres" data-tmb="${i}"><span class="tt"><span>${esc(r.album)}${r.best ? '<i class="tbest">Best match</i>' : ''}</span><small>${esc(r.title)} · ${esc(r.artist)}${r.year ? ' · ' + esc(r.year) : ''}${r.diff != null ? ` · ${r.diff < 2 ? 'same length' : Math.round(r.diff) + ' s apart'}` : ''}</small><small class="tfrom">${esc(r.from.join(' + '))}</small></span><span class="m">Use</span></button>`).join('')
          + (asking ? '<p class="m">Still asking…</p>' : list.length ? '' : '<p class="m">Nobody knows a song like this. Check the title and artist above, then try again.</p>');
      };
      try { show(await findRecordings(song, (l, left) => { if (left) show(l, left); }), 0); }
      catch { box.innerHTML = `<p class="m">None of the catalogues answered. Try again in a moment.</p>`; }
      fb.disabled = false;
      return;
    }
    const pk = e.target.closest('[data-tmb]');
    if (pk) {
      const r = found[+pk.dataset.tmb];
      const set = (k, v) => { const i = $(`[data-tag="${k}"]`, el); if (i && v !== undefined && v !== null && v !== '') i.value = v; };
      if (!many) { set('title', r.title); set('artist', r.artist); set('track', r.track || ''); set('disc', r.disc || ''); }
      set('album', r.album); set('albumArtist', r.albumArtist); set('year', r.year);
      $$('.tres', el).forEach(b => b.classList.toggle('on', b === pk));
      sfx('tap');
      const c = await releaseCover(r).catch(() => null);
      if (c && pk.classList.contains('on')) { newCover = c; showCover(c); }
      return;
    }
    if (e.target.closest('[data-treset]')) {
      await resetTagEdit(many ? ids : [ids[0]]);
      sfx('done'); toast('Back to the tags in the file'); close(); afterTagChange(ids);
      return;
    }
    if (e.target.closest('[data-tsave]')) {
      const albumFields = { album: val('album'), albumArtist: val('albumArtist'), year: val('year') };
      if (!albumFields.album?.trim()) { toast('An album needs a name.'); return; }
      const whole = many || $('[data-whole]', el)?.checked;
      const sb = e.target.closest('[data-tsave]');
      sb.disabled = true;
      try {
        const touched = whole ? [...new Set([...ids, ...(many ? [] : albumIds)])] : [ids[0]];
        if (!many) await saveTagEdit([ids[0]], { title: val('title') || first.title, artist: val('artist') || first.artist, track: val('track'), disc: val('disc'), ...(whole ? {} : albumFields) }, whole ? null : newCover);
        if (whole) await saveTagEdit(many ? ids : albumIds, albumFields, newCover);
        sfx('done'); close(); afterTagChange(touched);
        intoFiles(touched, 'Tags saved');
      } catch (err) { console.warn('[tags]', err); sb.disabled = false; sfx('error'); toast('The tags could not be saved.'); }
    }
  });
}
// Everything that shows a song picks up the change: the page, the bar, Now Playing, ImConcert, Up next, and
// the notification. The bar used to keep the old name until FolioPlayer was opened again, because it only
// looks when the song itself changes.
function afterTagChange(ids = []) {
  refreshView();
  lastTrackId = null;
  updateDock(true);
  fillConcertBar();
  drawQueue();
  refreshInfo(ids);
  if (stage) { const t = player.current(); if (t) { stage.track = t; swapPane({ travel: false }); if (stage.under) stage.under._track = null; } }
}

// ---------- into the song's own file ----------
const fileNote = ids => {
  const why = files.cannot(lib.tracks.get(ids[0]));
  if (why === 'format') return 'This format has no place for tags, so the change is kept in Folio Engine on this device.';
  if (why) return 'FolioPlayer has no lasting access to this file, so the change is kept in Folio Engine on this device.';
  return ids.includes(player.current()?.id) ? 'Written into the file itself, so other players see it too. This song is open now: it is written when the song changes or is closed.' : 'Written into the file itself, so other players see it too. The sound is not touched.';
};
// Called right after a press on Save: the browser or Android only asks for permission then
async function intoFiles(ids, said) {
  const tracks = await files.changed(ids.map(id => lib.tracks.get(id)).filter(Boolean)), able = tracks.filter(t => !files.cannot(t));
  if (!tracks.length) { toast(said); return; }
  if (!able.length) { toast(`${said} in Folio Engine`); return; }
  let ok = false;
  try { ok = await files.allow(able); } catch (err) { console.warn('[files]', err); }
  if (!ok) { toast(`${said} in Folio Engine only. The ${able.length > 1 ? 'files were' : 'file was'} not changed`, 'Allow', () => intoFiles(ids, said)); refreshEngineRows(); return; }
  if (able.length > 3) toast(`Writing ${plural(able.length, 'file')}…`);
  tellFiles(await files.write(able.map(t => t.id)), said);
}
function tellFiles(r, said) {
  const n = r.done.length;
  refreshEngineRows();
  if (r.failed.length) { const [t, why] = r.failed[0]; sfx('error'); toast(`${r.failed.length === 1 ? `${t.title} was not changed` : `${plural(r.failed.length, 'file')} not changed`}: ${why}. The change stays in Folio Engine`, null, null, { wait: true }); }
  else if (r.playing.length) toast(`${said}. ${n ? `${plural(n, 'file')} written; the song playing now follows` : 'It goes into the file'} when the song changes or is closed`);
  else if (n) toast(n > 1 ? `${said} in ${plural(n, 'file')}` : `${said} in the file`);
}
// The player let go of a song: what was waiting for its file is written now
const filesLater = () => files.writeLater(r => {
  refreshEngineRows();
  if (r.failed.length) tellFiles(r, '');
  else toast(r.done.length === 1 ? `${r.done[0].title}: changes are in the file now` : `Changes are in ${plural(r.done.length, 'file')} now`, null, null, { wait: true });
});
player.addEventListener('track', filesLater);
// Everything that still lives only in Folio Engine, written in one go (Settings)
async function writeWaiting(b) {
  const list = await files.waiting();
  if (!list.length) { refreshEngineRows(); return; }
  b.disabled = true;
  await intoFiles(list.map(t => t.id), 'Changes saved');
  b.disabled = false;
}

// The artist page's photo: choose one, or go back to the one found online
async function openArtistPhoto(name) {
  const b = $('[data-aphotoset]')?.getBoundingClientRect();
  const has = (await cachedArtist(name).catch(() => null))?.ownPhoto;
  const choose = async () => {
    const file = await pickOne('image/jpeg,image/png,image/webp');
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { toast('That picture is larger than 15 MB.'); return; }
    try { await setArtistPhoto(name, file); sfx('done'); fillArtist(name); } catch { toast('That picture could not be read.'); }
  };
  if (!has) { choose(); return; }
  openMenu(b ? b.left : 200, b ? b.bottom + 6 : 200, [
    { label: 'Choose a photo…', icon: icon.image(16), run: choose },
    { label: 'Use the photo found online', icon: icon.artists(16), run: async () => { await setArtistPhoto(name, null); refreshView(); } },
  ]);
}

// ---------- Translate (rebuilt in v2.2.6) ----------
// Press Translate: it starts. Below it hang English, Indonesian and Latin (for songs in another script).
// Hold Translate (or right-click it): Translate turns off. The words go to the browser's own translator
// on this device; nothing is sent anywhere (see FolioEngine/translate.js for how it works).
const trCache = new Map();                                  // `${target}|${lyrics}` -> translated lines
const otherTo = k => (k === 'id' ? 'en' : 'id');
const setTr = (status, msg = '') => {
  // a translation that did not work says so once per song, with what to try
  if (status === 'error' && lyr.tr?.status !== 'error' && lyr.track && lyr.track.id !== lyr.trSorry) {
    lyr.trSorry = lyr.track.id;
    toast(`Sorry, this song could not be translated${msg ? ` (${msg.replace(/\.$/, '')})` : ''}. Hold Translate to turn it off, then press it again`);
  }
  lyr.tr = { ...lyr.tr, status, msg };
  lyricButtons();
};
// when a language has finished downloading, the song is translated with it right away (on the phone the
// first press used to stop at the download, and Translate had to be turned off and on again)
let trAgain = 0;
// A language download is said out loud with a note when it starts and when it ends: the phone's own
// download notice is easy to miss. ML Kit reports no percentage, so the phone shows how many megabytes
// have arrived instead, read from its model folder.
const langName = c => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(base(c)); } catch { return c; } };
let trDl = null, trDlCount = 0;   // downloads running now (a song can need two: into English, then onward)
function trDownloadWatch(on) {
  const P = window.Capacitor?.Plugins?.FolioTranslate;
  trDlCount = Math.max(0, trDlCount + (on ? 1 : -1));
  if (on && !trDl) {
    const pair = `${langName(lyr.src || 'en')} and ${langName(effTarget() || 'en')}`;
    trDl = { pair, base: null, mb: 0, timer: 0 };
    toast(`Downloading ${pair} for translation. This happens once per language (about 30 MB each); after that it works offline`, null, null, { wait: true });
    const poll = async () => {
      if (!trDl || !P?.downloadedBytes) return;
      try {
        const { bytes } = await P.downloadedBytes();
        if (trDl.base == null) trDl.base = bytes;
        trDl.mb = Math.max(0, Math.round((bytes - trDl.base) / 1048576));
        lyricButtons();
      } catch { /* no number, the label says Downloading */ }
      if (trDl) trDl.timer = setTimeout(poll, 700);
    };
    poll();
  } else if (!on && trDl && !trDlCount) {
    clearTimeout(trDl.timer);
    const pair = trDl.pair;
    trDl = null;
    sfx('done');
    toast(`${pair} downloaded. Translating now`, null, null, { wait: true });
  }
}
const onTrProgress = loaded => {
  lyr.tr = { ...lyr.tr, status: 'progress', pct: loaded };
  if (NATIVE) trDownloadWatch(loaded < 1);
  lyricButtons();
  if (loaded >= 1) { clearTimeout(trAgain); trAgain = setTimeout(() => { if (settings.translate && effTarget() && !trCache.has(trKey())) runTranslation(true); }, 120); }
};
// the language the words go into: the one chosen below Translate, or the other one if the song is already in it
const effTarget = () => { const to = settings.translateTo; return to && lyr.src && base(lyr.src) === to ? otherTo(to) : to; };
const trKey = () => `${effTarget()}|${romanKey()}`;
const needLatin = () => !!lyr.lang;
const trHTML = k => `<button class="ib" data-${k}="tr" aria-pressed="false" aria-label="Translate" title="Press to translate · hold to turn off" hidden>${icon.translate()}<span class="lbl">Translate</span></button>`;
// what hangs below the bar sits in one row, in order, so nothing overlaps
const hangHTML = k => `<div class="hang">
  <button class="ib imb" data-${k}="toen" aria-pressed="false" hidden>English</button><button class="ib imb" data-${k}="toid" aria-pressed="false" hidden>Indonesian</button><button class="ib imb" data-${k}="latin" aria-pressed="false" title="Show this script in Latin letters" hidden>Latin</button><button class="ib imb" data-${k}="im" aria-pressed="false" title="Light each word as it is sung" hidden>ImLyrics</button></div>`;
const lyrBtns = name => [stage?.el, concertUI?.el].filter(Boolean).flatMap(r => $$(`[data-s="${name}"], [data-c="${name}"]`, r)).filter(b => !b.closest('.topghost'));
const shownIn = r => (r === stage?.el ? stage.mode === 'lyrics' : !!concertUI?.lyrics);
const pressed = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };

function lyricButtons() {
  imButton();
  const st = lyr.tr?.status || 'idle';
  const can = supported(), words = can || needLatin();
  for (const b of lyrBtns('tr')) {
    b.hidden = !(shownIn(b.closest('.stage, .concert')) && lyr.lyrics && words);
    const busy = st === 'busy' || romanLoading;
    $('.lbl', b).textContent = 'Translate' + (!settings.translate ? '' : trDl ? (trDl.mb ? ` · ${trDl.mb} MB` : ' · downloading') : st === 'progress' ? ` ${Math.round((lyr.tr.pct || 0) * 100)}%` : busy ? ' ·' : st === 'download' ? ' ↓' : st === 'error' ? ' !' : '');
    b.title = !settings.translate ? 'Press to translate · hold to turn off'
      : st === 'download' ? `Press to download ${TARGETS[effTarget()] || 'the language'} (once) · hold to turn off`
      : st === 'error' ? `${lyr.tr.msg || 'Translation failed'} · press to try again · hold to turn off`
      : 'Translate is on · press to refresh · hold to turn off';
    pressed(b, settings.translate);
  }
  const showRow = el => shownIn(el.closest('.stage, .concert')) && lyr.lyrics && settings.translate;
  for (const k of ['en', 'id']) for (const b of lyrBtns('to' + k)) {
    b.hidden = !(showRow(b) && can);
    const songs = lyr.src && base(lyr.src) === k;
    pressed(b, effTarget() === k);
    b.classList.toggle('song', !!songs);
    b.title = songs ? `This song is in ${TARGETS[k]}` : effTarget() === k ? `Into ${TARGETS[k]} · press again for no translation` : `Translate into ${TARGETS[k]}`;
  }
  for (const b of lyrBtns('latin')) { b.hidden = !(showRow(b) && needLatin()); pressed(b, settings.latin !== false); }
  // on phones the song's name sits right under the bar: it keeps clear of the row hanging there
  // on phones what sits right under the bar moves down by the height of the row hanging there
  // (written only when it changes: writing it every time made the browser lay the stage out twice in one frame)
  requestAnimationFrame(() => { for (const r of [stage?.el, concertUI?.el]) { const hg = r && $('.hang', r); if (!hg) continue; const v = `${hg.offsetHeight ? hg.offsetHeight + 8 : 0}px`; if (r._hangh !== v) { r._hangh = v; r.style.setProperty('--hangh', v); } } });
}

async function runTranslation(fromClick) {
  if (!settings.translate || !lyr.lyrics || !lyricsShown() || !supported()) { lyricButtons(); return; }
  const t = lyr.track, text = romanKey();
  if (!lyr.srcAsked) {
    lyr.srcAsked = true;
    // a song in Latin letters whose words do not say clearly is taken as English; if it comes back
    // unchanged, it is Indonesian after all and goes the other way (below)
    lyr.src = (await sourceOf(text, lyr.lang)) || (lyr.lang ? null : 'en');
    if (lyr.track !== t) return;
    lyricButtons();
  }
  const to = effTarget();
  if (!to || trCache.has(trKey())) { setTr('done'); return; }
  if (!lyr.src) { setTr('error', 'The song\'s language was not recognised'); return; }
  const state = await songState(lyr.lyrics.lines.map(l => l.text), lyr.src, to);
  if (lyr.track !== t) return;
  if (state === 'same') { setTr('done'); return; }
  if (state === 'unsupported') { setTr('error', `${TARGETS[to]} is not available for this song's language in this browser`); return; }
  // a browser only downloads from a press; the phone's translator can download at any time
  if (state === 'download' && !fromClick && !NATIVE) { setTr('download'); return; }
  if (state === 'download' && NATIVE) prepareSong(lyr.lyrics.lines.map(l => l.text), lyr.src, to, onTrProgress);
  setTr('busy');
  try {
    const out = await translate(lyr.lyrics.lines.map(l => l.text), lyr.src, to);
    if (lyr.track !== t) return;
    trCache.set(`${to}|${text}`, out);
    setTr('done');
    redrawLyrics();
  } catch (err) {
    if (lyr.track !== t) return;
    // came back unchanged: the song is already in that language; it goes into the other one, once
    if (err.code === 'same' && !lyr.flipped && (to === 'en' || to === 'id')) { lyr.flipped = true; lyr.src = to; return runTranslation(fromClick); }
    if (err.code === 'same') { setTr('done'); return; }
    if (err.code === 'download') { setTr('download'); if (NATIVE) prepareSong(lyr.lyrics.lines.map(l => l.text), lyr.src, to, onTrProgress); return; }
    setTr('error', err.message);
    console.warn('[translate]', err);
  }
}

// a press: Translate starts (or tries again); everything a download needs is started inside the press
function startTranslate(fromClick = true) {
  settings.translate = true;
  saveSettings();
  // the first time: what to expect, and what to do when nothing shows
  if (fromClick && !localStorage.getItem('folio.trTip')) {
    localStorage.setItem('folio.trTip', '1');
    toast(NATIVE ? 'The translation appears in a moment (the first time, the language downloads). If nothing shows, hold Translate to turn it off, then press it again'
      : 'The translation appears in a moment. If nothing shows, hold Translate to turn it off, then press it again');
  }
  if (!lyr.srcAsked && !lyr.src) lyr.src = quickSource(romanKey(), lyr.lang);
  const to = effTarget();
  if (fromClick && to && lyr.src && supported()) prepareSong(lyr.lyrics?.lines.map(l => l.text) || [], lyr.src, to, onTrProgress);
  if (fromClick && !lyr.src && 'LanguageDetector' in self) self.LanguageDetector.create().catch(() => {});
  if (lyr.tr?.status === 'error') lyr.tr = { status: 'idle' };
  lyricButtons();
  const pending = (needLatin() && settings.latin !== false && !romanCache.has(romanKey())) || (to && !trCache.has(trKey()));
  ensureRoman();
  runTranslation(fromClick);
  if (!pending) redrawLyrics();
}
function stopTranslate(quiet = false) {
  if (!settings.translate) return;
  settings.translate = false;
  saveSettings();
  if (!quiet) { sfx('toggle'); toast('Translate is off. Press it to start again.'); }
  lyricButtons();
  redrawLyrics();
}
// the choices hanging below Translate
function chooseTarget(k) {
  if (lyr.src && base(lyr.src) === k) { toast(`This song is already in ${TARGETS[k]}`); return; }
  // pressing the chosen one again: no translation. With nothing else to show (no Latin letters for
  // this song), Translate turns off at once; the language is kept for the next press
  if (effTarget() === k && !(needLatin() && settings.latin !== false)) { stopTranslate(); return; }
  settings.translateTo = effTarget() === k ? '' : k;
  saveSettings();
  sfx('toggle');
  startTranslate(true);
}
function toggleLatin() {
  // Latin off with no language chosen leaves nothing to show: Translate turns off
  if (settings.latin !== false && !effTarget()) { settings.latin = false; stopTranslate(); return; }
  settings.latin = settings.latin === false;
  saveSettings();
  sfx('toggle');
  lyricButtons();
  if (settings.latin && !romanCache.has(romanKey())) ensureRoman(); else redrawLyrics();
}
function lyricAction(a) {
  if (a === 'tr') { sfx('tap'); startTranslate(true); return true; }
  if (a === 'toen' || a === 'toid') { chooseTarget(a.slice(2)); return true; }
  if (a === 'latin') { toggleLatin(); return true; }
  return false;
}
// hold Translate (550 ms) or right-click it: off
function holdToStop(root) {
  let timer = 0, held = null;
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-s="tr"], [data-c="tr"]');
    if (!b || e.button > 0) return;
    b.classList.add('holding');
    timer = setTimeout(() => { held = b; b.classList.remove('holding'); feel('long'); stopTranslate(); }, 550);
    const up = () => { clearTimeout(timer); b.classList.remove('holding'); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  // the click that ends a hold is not a press
  root.addEventListener('click', e => { if (held && e.target.closest('[data-s="tr"], [data-c="tr"]') === held) { held = null; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  root.addEventListener('contextmenu', e => { if (e.target.closest('[data-s="tr"], [data-c="tr"]')) { e.preventDefault(); stopTranslate(); } });
}

// ---------- immersive: only the artwork and the words (and in Now Playing, the waveform) ----------
let idleTimer = 0;
function setImmersive(on, quiet = false) {
  if (!stage) return;
  const el = stage.el;
  el.classList.toggle('immersive', on);
  $('[data-s="immersive"]', el)?.setAttribute('aria-pressed', String(on));
  $('[data-s="immersive"]', el)?.classList.toggle('on', on);
  const lb = $('[data-s="immersive"] .lbl', el);
  if (lb) lb.textContent = on ? 'Exit immersive' : 'Immersive';
  $('[data-s="immersive"]', el)?.setAttribute('aria-label', on ? 'Exit immersive' : 'Immersive');
  if (!quiet) { settings.immersive = on; saveSettings(); }
  // the pointer hides itself when still, so nothing is on the picture
  el.onpointermove = on ? () => { el.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => stage?.el.classList.add('idle'), 2500); } : null;
  if (!on) { el.classList.remove('idle'); clearTimeout(idleTimer); }
  else el.onpointermove();
}

// Now Playing and Lyrics: the new layout is laid under the old one, the artwork travels to its
// new place and size, and the rest cross-fades.
const SHARED = ['.art .cover']; // only the artwork travels; everything else cross-fades in place
const SONG_PARTS = '.art, .info > :not(.ctrls):not(.np-actions), .col, .lyrics-foot > .wave, .lyrics-foot > .sbar, .lyrics-foot > .clock';
function swapPane({ travel = true } = {}) {
  if (!stage) return;
  stage.intro?.progress(1);
  landFlights();
  const content = $('.content', stage.el);
  $$('.pane.out', content).forEach(p => { gsap.killTweensOf(p); p.remove(); });
  const old = stage.pane;
  const pane = document.createElement('div');
  pane.className = 'pane';
  pane.innerHTML = stageInner(stage.mode);
  if (old.classList.contains('sheet')) pane.classList.add('sheet');
  old.classList.add('out');
  old.inert = true;
  content.appendChild(pane);
  stage.pane = pane;
  wireStage(!travel);
  if (!travel) {
    // Next and Previous: the picture, the words and the waveform of the last song fade out, then the new ones
    // fade in. The buttons stay as they are and can be pressed all the way through (the new page lies over
    // the old one from the start, still see-through). Only opacity moves, so it runs on the compositor.
    if (!Element.prototype.animate) { old.remove(); return; }
    const OUT = 150, IN = 320;
    for (const x of $$(SONG_PARTS, old)) x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT, easing: CSS_EASE.drift, fill: 'forwards' });
    for (const x of $$(SONG_PARTS, pane)) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN, delay: OUT, easing: CSS_EASE.drift, fill: 'backwards' });
    pane.animate([{ opacity: 0 }, { opacity: 0 }], { duration: OUT }).finished.then(() => old.remove(), () => old.remove());
    return;
  }
  // "Lift": the artwork travels and resizes; what was there lifts up and away;
  // the new words rise in one after another; the controls settle at the bottom last.
  for (const sel of SHARED) flight($(sel, old), $(sel, pane), { duration: 0.9 });
  gsap.to(old, { autoAlpha: 0, y: -28, duration: 0.42, ease: 'power2.out', onComplete: () => old.remove() });
  liftIn(pane);
}

// The pieces of the new layout that rise in, in reading order; lyric lines only where they can be seen
function liftIn(pane) {
  if (isMobile.matches) {
    // phones: the new page rises as one piece, on the compositor
    gsap.fromTo(pane, { autoAlpha: 0, y: 22 }, { autoAlpha: 1, y: 0, duration: 0.55, delay: 0.06, ease: 'cozy', clearProps: 'transform' });
    return;
  }
  const vp = $('.lyrics .viewport', pane);
  let words;
  if (vp) {
    // the lines move by CSS; the viewport carries their entrance as one piece
    words = [...$$('.lyrics .col > .eyebrow', pane), vp, ...$$('.lyrics .col > .lsrc', pane)];
  } else words = $$('.lyrics .col > *, .np .info > *', pane);
  for (const w of words) w.style.willChange = 'transform, opacity';
  gsap.from(words, { autoAlpha: 0, y: 28, duration: 0.7, delay: 0.09, stagger: 0.055, ease: 'cozy', overwrite: 'auto',
    onComplete: () => { for (const w of words) w.style.willChange = ''; } });
  const foot = $$('.lyrics-foot > *', pane);
  if (foot.length) gsap.from(foot, { autoAlpha: 0, y: 12, duration: 0.6, delay: 0.26, stagger: 0.03, ease: 'cozy' });
}

function switchStage(mode) {
  if (!stage || stage.mode === mode) return;
  sfx('nav');
  const phone = isMobile.matches;
  if (phone && mode === 'lyrics') barGhost();   // Now Playing's bar as it is, before it turns into the Lyrics bar
  stage.mode = mode;
  const settle = () => {
    if (!stage) return;
    stage.el.classList.toggle('is-lyrics', stage.mode === 'lyrics');
    $('[data-s="mode"]', stage.el)?.classList.toggle('on', stage.mode === 'lyrics');
    lyricButtons();
  };
  if (phone) {
    // phones: the sheet moves first; Latin letters and the translation are worked out once it has landed.
    // Closing, the bar keeps its Lyrics buttons (Translate, Latin, ImLyrics) while it slides away with them.
    if (mode === 'lyrics') settle();
    sheetTo(mode, mode === 'now' ? settle : null);
    if (mode === 'lyrics' && settings.translate) setTimeout(() => { if (stage?.mode === 'lyrics') { ensureRoman(); runTranslation(false); } }, 560);
    return;
  }
  settle();
  if (mode === 'lyrics' && settings.translate) { ensureRoman(); runTranslation(false); }
  swapPane();
}

// The bar at the top belongs to the Lyrics sheet on phones: it slides with it. Underneath waits a still
// copy of Now Playing's own bar, so the page below always has its bar (the copy cannot be pressed).
function barGhost() {
  if (stage.ghost?.isConnected) return stage.ghost;
  const top = $('.top', stage.el);
  const g = top.cloneNode(true);
  g.classList.add('topghost');
  for (const x of g.querySelectorAll('.hang, [data-s="tr"]')) x.remove();
  for (const x of g.querySelectorAll('.on')) x.classList.remove('on');
  // the copy keeps the label as Now Playing shows it, whatever the Lyrics bar does with it afterwards
  const m = $('.mid', top), gm = $('.mid', g);
  if (m && gm) gm.style.display = stage.mode === 'now' ? getComputedStyle(m).display : '';
  g.inert = true;
  g.setAttribute('aria-hidden', 'true');
  g.style.visibility = 'hidden';
  top.after(g);
  stage.ghost = g;
  return g;
}
// Slide elements up or down on the compositor (Web Animations), from wherever GSAP last put them. The
// motion keeps going smoothly while the page is busy building what it shows. A finger, or another glide,
// takes over from the exact spot.
function glideStop(els) {
  for (const n of [].concat(els)) {
    const a = n?._glide;
    if (!a) continue;
    n._glide = null;
    const m = new DOMMatrixReadOnly(getComputedStyle(n).transform === 'none' ? undefined : getComputedStyle(n).transform);
    a.cancel();
    gsap.set(n, { y: m.m42 });
  }
}
function glideY(els, to, dur, ease = 'cozy', done) {
  els = [].concat(els).filter(Boolean);
  glideStop(els);
  if (!Element.prototype.animate || !CSS_EASE[ease]) { gsap.to(els, { y: to, duration: dur, ease, overwrite: true, onComplete: done }); return; }
  gsap.killTweensOf(els, 'y');
  let left = els.length;
  if (!left) { done?.(); return; }
  for (const n of els) {
    const from = +gsap.getProperty(n, 'y') || 0;
    gsap.set(n, { y: to });
    const a = n.animate([{ transform: `translate(0px, ${from}px)` }, { transform: `translate(0px, ${to}px)` }], { duration: dur * 1000, easing: CSS_EASE[ease] });
    n._glide = a;
    glides++;
    a.finished.then(() => { glides--; if (n._glide === a) n._glide = null; if (!--left) done?.(); }, () => { glides--; });
  }
}
// Move the Lyrics sheet and its bar together; Now Playing (and its bar) show underneath while it is moved
function sheetY(y, dur = 0, ease = 'cozy', done) {
  const p = stage?.pane, top = stage && $('.top', stage.el);
  if (!p || !top) return;
  if (!stage.ghost?.isConnected) barGhost();
  const moving = y > 0 || dur > 0;
  if (moving) { stage.ghost.style.visibility = ''; if (stage.under) stage.under.style.visibility = ''; }
  const rest = () => { if (stage?.mode === 'lyrics' && y === 0) { if (stage.ghost) stage.ghost.style.visibility = 'hidden'; if (stage.under) stage.under.style.visibility = 'hidden'; } done?.(); };
  if (!dur) { glideStop([p, top]); gsap.set([p, top], { y }); if (!y) rest(); return; }
  glideY([p, top], y, dur, ease, rest);
}

// Phones: Lyrics are a sheet over Now Playing. Opening slides it up; closing slides it down and shows the
// Now Playing that waited underneath, already built, so nothing is rebuilt and only one layer moves.
function sheetTo(mode, done) {
  stage.intro?.progress(1);
  landFlights();
  const content = $('.content', stage.el);
  $$('.pane.out', content).forEach(p => { gsap.killTweensOf(p); p.remove(); });
  if (mode === 'lyrics') {
    const under = stage.pane;
    const sheet = document.createElement('div');
    sheet.className = 'pane sheet';
    sheet.innerHTML = stageInner('lyrics');
    content.appendChild(sheet);
    under._track = stage.track.id;
    under.inert = true;
    stage.under = under;
    stage.pane = sheet;
    wireStage(false);
    // the sheet and its bar rise together from below the screen; once they cover it, Now Playing is not drawn
    gsap.set([sheet, $('.top', stage.el)], { y: stage.el.clientHeight });
    afterPaint(() => { if (stage?.pane !== sheet) return; measure('Lyrics open', 500); sheetY(0, 0.5, 'cozy'); });
    return;
  }
  const sheet = stage.pane;
  sheet.classList.add('sheet');
  let under = stage.under;
  if (!under || !under.isConnected || under._track !== stage.track.id) {
    // opened straight into Lyrics, or the song changed meanwhile: build Now Playing underneath first
    under?.remove();
    under = document.createElement('div');
    under.className = 'pane';
    under.innerHTML = stageInner('now');
    content.insertBefore(under, sheet);
    stage.pane = under;
    wireStage(false);
  } else {
    stage.pane = under;
    paintModes();
  }
  under.style.visibility = '';
  under.inert = false;
  stage.under = null;
  sheet.inert = true;
  const top = $('.top', stage.el), ghost = stage.ghost;
  if (ghost) ghost.style.visibility = '';
  measure('Lyrics close', 420);
  glideY([sheet, top], stage.el.clientHeight, 0.42, 'power2.inOut', () => {
    sheet.remove();
    // the bar becomes Now Playing's bar in place, exactly over its still copy, then the copy goes
    done?.();
    gsap.set(top, { clearProps: 'transform' });
    ghost?.remove();
    if (stage?.ghost === ghost) stage.ghost = null;
  });
  paint();
}

// Phones: hold anywhere on the Lyrics sheet, then drag it down to close it. A plain drag still scrolls the
// lyrics and a tap still jumps to a line; only a finger that rests first (a quarter of a second) takes the sheet.
function sheetHold(el) {
  let st = null;
  el.addEventListener('pointerdown', e => {
    if (!isMobile.matches || e.pointerType === 'mouse' || stage?.mode !== 'lyrics' || !stage.pane?.classList.contains('sheet') && !stage.pane?.querySelector('.lyrics')) return;
    if (!e.target.closest('.content') || e.target.closest('input, textarea')) return;
    st = { id: e.pointerId, x: e.clientX, y: e.clientY, t: 0, on: false, last: e.clientY, lt: performance.now(), v: 0 };
    st.timer = setTimeout(() => {
      if (!st) return;
      st.on = true;
      stage.held = true;
      feel('long');
      try { el.setPointerCapture(st.id); } catch {}
    }, SHEET_HOLD);
  }, true);
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    if (!st.on) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 5) { clearTimeout(st.timer); st = null; } return; }
    const now = performance.now();
    st.v = (e.clientY - st.last) / Math.max(1, now - st.lt) * 1000; st.last = e.clientY; st.lt = now;
    const p = stage?.pane;
    if (p) { p.classList.add('sheet'); sheetY(Math.max(0, e.clientY - st.y)); }
    e.stopPropagation();
  }, true);
  const end = e => {
    if (!st || e.pointerId !== st.id) return;
    clearTimeout(st.timer);
    const s0 = st; st = null;
    if (!s0.on) return;
    stage.el.dataset.dragged = Date.now();   // the lift is not a tap on a line
    setTimeout(() => { if (stage) stage.held = false; }, 0);
    const dy = e.clientY - s0.y, p = stage?.pane;
    if (dy > 110 || s0.v > 700) requestClose();
    else if (p) sheetY(0, 0.45);
  };
  el.addEventListener('pointerup', end, true);
  el.addEventListener('pointercancel', end, true);
}

function refreshStageTrack() {
  if (!stage) return;
  const t = player.current();
  if (!t || t.id === stage.track.id) return;
  stage.track = t;
  lyrFor(t);
  swapPane({ travel: false });
  // phones in Lyrics: Now Playing waits underneath the sheet. It is brought up to the new song in a quiet
  // moment after the change, so closing Lyrics shows the right song at once, with nothing left to build.
  if (stage.under?.isConnected && stage.mode === 'lyrics') {
    const under = stage.under, id = t.id;
    const prime = () => {
      if (!stage || stage.under !== under || stage.track.id !== id || under._track === id) return;
      under.innerHTML = stageInner('now');
      wireSeek(under, t, false);
      hydrateCovers(under);
      under._track = id;
      paintModes();
      syncPP();
    };
    setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(prime, { timeout: 1500 }) : prime()), 700);
  }
}

// Lyrics sit one layer above Now Playing: closing them (button, Back, swipe) returns there.
function toggleLyrics() {
  if (!stage) return;
  if (stage.mode === 'lyrics') requestClose();
  else { pushLayer(() => switchStage('now')); switchStage('lyrics'); }
}

// Closing fades the whole stage as one piece (controls never linger over the page behind),
// while the artwork flies back into the dock and becomes the dock's cover in the same frame.
function closeStage() {
  if (!stage) return;
  const { el, mode, dragClose, pane, intro, quiet } = stage;
  stage = null;
  if (isMobile.matches && !concertUI) { sceneClose(el, quiet); return; }
  if (quiet) { el.remove(); sceneRest(); return; }
  intro?.progress(1);
  landFlights();
  el.style.pointerEvents = 'none';
  sfx('close');
  // a pull-down closes exactly as the Close button and Back do, from wherever the finger left it
  void dragClose;
  { const d = $('.dock'); gsap.killTweensOf(d); gsap.set(d, { autoAlpha: 1, y: 0 }); }   // back in place under the fading stage
  flight($(artSel(mode), pane), $('.dock .now .cover'), { duration: 0.8 });
  gsap.to(el, { autoAlpha: 0, duration: 0.42, ease: 'power2.out', overwrite: true, onComplete: () => el.remove() });
}

// =====================================================================
// FolioAudio and FolioSnL in the interface: the EQ panel and the ImConcert page.
// ImConcert is a place, like Immersive: it opens over everything, shows the venue, and keeps a
// small player at the bottom. Close leaves the concert playing; Exit concert turns it off.
// =====================================================================
let concertUI = null;
let audioSaveTimer = 0;
const venueName = id => VENUES.find(v => v.id === id)?.name || '';

// Android: every change of the equaliser goes to the phone's player, at most once a frame
let eqSendQueued = false;
function sendEq() {
  if (!NATIVE || eqSendQueued) return;
  eqSendQueued = true;
  requestAnimationFrame(() => { eqSendQueued = false; window.Capacitor?.Plugins?.FolioPlayback?.setEq?.(eqNow()).catch(() => {}); });
}
audio.addEventListener('change', () => {
  sendEq();
  settings.audio = exportState();
  clearTimeout(audioSaveTimer);
  audioSaveTimer = setTimeout(saveSettings, 300);
  paintFmt();
  paintAudioButtons();
  if (eqUI) drawEq();
  if (viewRoute === 'settings') paintEngineLines();
});

audio.addEventListener('overload', () => toast('ImConcert was too heavy for this device just now, so it turned itself off'));
audio.addEventListener('unavailable', () => toast('ImConcert cannot start in this browser'));

// the format tag in the bar says Concert while ImConcert is on; the concert page keeps the real format
function paintFmt(t = player.current()) {
  const tag = $('.dock .fmt');
  if (!tag || !t) return;
  const on = !!audio.state.concert;
  tag.textContent = on ? 'Concert' : `${t.format}${res(t) ? ' ' + res(t) : ''}`;
  tag.classList.toggle('on', on);
  tag.title = on ? `ImConcert · ${venueName(audio.state.concert)}` : '';
}
function paintAudioButtons() {
  if (!stage) return;
  const c = $('[data-s="concert"]', stage.el), e = $('[data-s="eq"]', stage.el);
  if (c) { c.classList.toggle('lit', !!audio.state.concert); c.setAttribute('aria-pressed', String(!!audio.state.concert)); }
  if (e) e.classList.toggle('lit', audio.state.eqOn);
}

// ---------- the venues, drawn from above: walls, stage, you, and the sound reaching you ----------
const VENUE_ART = {
  studio: { o: '320 92', svg: `<rect class="w" x="200" y="50" width="240" height="220" rx="6"/><path class="pad" d="M200 90v20M200 140v20M200 190v20M440 90v20M440 140v20M440 190v20"/><rect class="s" x="262" y="78" width="16" height="22" rx="3"/><rect class="s" x="362" y="78" width="16" height="22" rx="3"/><path class="w" d="M260 168h120"/><g class="a"><path d="M270 92 A50 50 0 0 0 370 92" opacity=".55"/><path d="M230 92 A90 90 0 0 0 410 92" opacity=".25"/></g>`, me: [320, 205] },
  club: { o: '320 96', clip: '<rect x="140" y="60" width="360" height="200" rx="4"/>', svg: `<rect class="w" x="140" y="60" width="360" height="200" rx="4"/><rect class="s" x="230" y="60" width="180" height="36"/><path class="pad" d="M478 130v100"/><g class="crowd"><circle cx="250" cy="130" r="3"/><circle cx="280" cy="126" r="3"/><circle cx="310" cy="132" r="3"/><circle cx="340" cy="127" r="3"/><circle cx="370" cy="131" r="3"/><circle cx="396" cy="126" r="3"/><circle cx="262" cy="152" r="3"/><circle cx="294" cy="150" r="3"/><circle cx="352" cy="153" r="3"/><circle cx="384" cy="149" r="3"/></g>`, arcs: `<path d="M260 96 A60 60 0 0 0 380 96" opacity=".55"/><path d="M210 96 A110 110 0 0 0 430 96" opacity=".32"/><path d="M160 96 A160 160 0 0 0 480 96" opacity=".16"/>`, me: [320, 200] },
  hall: { o: '320 80', clip: '<rect x="170" y="30" width="300" height="260" rx="4"/>', svg: `<rect class="w" x="170" y="30" width="300" height="260" rx="4"/><path class="w dash" d="M186 110v164M454 110v164"/><path class="st" d="M226 74 Q320 30 414 74M214 80h212"/><path class="rows" d="M214 150h212M214 166h212M214 182h212M214 214h212M214 230h212M214 246h212M214 262h212"/>`, arcs: `<path d="M250 80 A70 70 0 0 0 390 80" opacity=".55"/><path d="M200 80 A120 120 0 0 0 440 80" opacity=".38"/><path d="M150 80 A170 170 0 0 0 490 80" opacity=".24"/><path d="M100 80 A220 220 0 0 0 540 80" opacity=".12"/>`, me: [320, 198] },
  arena: { o: '320 112', clip: '<ellipse cx="320" cy="165" rx="270" ry="140"/>', svg: `<ellipse class="w" cx="320" cy="165" rx="270" ry="140"/><ellipse class="w dash" cx="320" cy="165" rx="228" ry="114"/><ellipse class="w" cx="320" cy="170" rx="176" ry="84" opacity=".7"/><rect class="s" x="270" y="88" width="100" height="24" rx="2"/>`, arcs: `<path d="M240 112 A80 80 0 0 0 400 112" opacity=".5"/><path d="M180 112 A140 140 0 0 0 460 112" opacity=".32"/><path d="M120 112 A200 200 0 0 0 520 112" opacity=".2"/><path d="M60 112 A260 260 0 0 0 580 112" opacity=".1"/>`, me: [320, 222] },
  outdoor: { o: '320 100', svg: `<path class="st" d="M226 74 L320 42 L414 74"/><rect class="s" x="240" y="74" width="160" height="26" rx="2"/><g class="trees"><circle cx="120" cy="96" r="14"/><circle cx="96" cy="128" r="11"/><circle cx="528" cy="104" r="14"/><circle cx="552" cy="136" r="10"/></g><path class="w ground" d="M60 290h520"/><g class="a open"><path d="M250 100 A70 70 0 0 0 390 100" opacity=".5"/><path d="M190 100 A130 130 0 0 0 450 100" opacity=".28"/><path d="M130 100 A190 190 0 0 0 510 100" opacity=".12"/></g>`, me: [320, 228] },
};
function venueSvg(v) {
  const a = VENUE_ART[v.id];
  const origin = a.o.split(' ').map(n => n + 'px').join(' ');
  const arcs = a.arcs ? `<clipPath id="vc-${v.id}">${a.clip}</clipPath><g clip-path="url(#vc-${v.id})"><g class="a" style="transform-origin:${origin}">${a.arcs}</g></g>` : '';
  const svg = a.svg.replace('<g class="a open">', `<g class="a open" style="transform-origin:${origin}">`).replace('<g class="a">', `<g class="a" style="transform-origin:${origin}">`);
  return `<svg class="vart" data-v="${v.id}" viewBox="0 0 640 320" role="img" aria-label="${esc(v.name)}: ${esc(v.line)}">${svg}${arcs}<circle class="halo" cx="${a.me[0]}" cy="${a.me[1]}" r="16"/><circle class="me" cx="${a.me[0]}" cy="${a.me[1]}" r="6"/></svg>`;
}

function concertHTML() {
  return `<div class="top">
      <button class="ib" data-c="close" aria-label="Close. ImConcert stays on">${icon.down()}<span class="lbl">Close</span></button>
      <div class="right">
        ${trHTML('c')}
        <span class="modewrap">
          <button class="ib" data-c="lyrics" aria-pressed="false">${icon.lyrics()}<span class="lbl">Lyrics</span></button>
        </span>
        <button class="ib" data-c="eq" aria-label="Equaliser">${icon.eq()}<span class="lbl">EQ</span></button>
        <button class="ib on" data-c="exit" aria-label="Exit concert">${icon.x()}<span class="lbl">Exit concert</span></button>
        ${hangHTML('c')}
      </div>
    </div>
    <div class="cbody">
      <div class="varts">${VENUES.map(venueSvg).join('')}</div>
      <div class="clyr lyrics" hidden><div class="col"></div></div>
      <div class="vtexts" aria-live="polite">${VENUES.map(v => `<div class="vt" data-v="${v.id}"><div class="eyebrow">ImConcert</div><div class="vn s">${esc(v.name)}</div><div class="vl">${esc(v.line)}</div><div class="vm num">${esc(v.meta)}</div></div>`).join('')}</div>
      <div class="seg vseg" role="group" aria-label="Venue"><div class="vpill"></div>${VENUES.map(v => `<button data-venue="${v.id}" aria-pressed="false"><span>${esc(v.name)}</span></button>`).join('')}</div>
    </div>
    <div class="cbar">
      <div class="now">${cover(null)}<div class="txt"><div class="t"></div><div class="a"></div></div></div>
      <div class="ctrls">${modeHTML('c', 'shuffle')}<button class="ib" data-c="prev" aria-label="Previous">${icon.prev()}</button>${ppHTML('data-c="toggle"', 52)}<button class="ib" data-c="next" aria-label="Next">${icon.next()}</button>${modeHTML('c', 'repeat')}</div>
      <div class="time num"><span class="cur">0:00</span><div class="seek"><div class="bar"><i></i></div><div class="knob"></div></div><span class="dur">0:00</span></div>
      <span class="tag fmt num"></span>
    </div>`;
}

function fillConcertBar() {
  if (!concertUI) return;
  const t = player.current();
  if (!t) return;
  const el = concertUI.el, a = lib.albumMap.get(t.albumKey);
  const now = $('.cbar .now', el);
  $('.cover', now).outerHTML = cover(a, a?.index);
  const c = $('.cover', now);
  if (c.dataset.key) loadCover(c);
  $('.t', now).textContent = t.title;
  $('.a', now).textContent = t.artist;
  $('.cbar .dur', el).textContent = fmt(t.duration);
  $('.cbar .fmt', el).textContent = `${t.format}${res(t) ? ' ' + res(t) : ''}`;
}

function openConcert({ pull = false } = {}) {
  const t = player.current();
  if (!t) { toast('Play a song first, then open ImConcert'); return; }
  if (concertUI) return;
  if (!audio.state.concert) setConcert(settings.concertLast || 'hall');
  if (!NATIVE) ensureAudio();
  const el = document.createElement('div');
  el.className = 'concert';
  el.innerHTML = concertHTML();
  layer.appendChild(el);
  concertUI = { el, venue: null, lyrics: false };
  // the buttons at the top step back after a few still seconds, as in Immersive; any movement brings them back
  let idleT = 0;
  const wake = () => { el.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => el.classList.add('idle'), 3000); };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) el.addEventListener(ev, wake, { passive: true });
  wake();
  lyrFor(t);
  lyricScrolling(el);
  holdToStop(el);
  fillConcertBar();
  syncPP();
  bindSeek($('.cbar .seek', el));
  el.addEventListener('click', e => {
    const v = e.target.closest('[data-venue]');
    if (v) { if (v.dataset.venue !== audio.state.concert) { sfx('toggle'); settings.concertLast = v.dataset.venue; setConcert(v.dataset.venue); showVenue(v.dataset.venue); } return; }
    if (lyricClick(e)) return;
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const a = b.dataset.c;
    if (a === 'lyrics') { toggleConcertLyrics(); return; }
    if (a === 'im') { toggleIm(); return; }
    if (lyricAction(a)) return;
    if (a === 'close') requestClose();
    if (a === 'exit') { sfx('toggle'); concertUI.exiting = true; setConcert(null); requestClose(); }
    if (a === 'eq') { sfx('tap'); openEq(); }
    if (a === 'toggle') { sfx(player.playing() ? 'pause' : 'play'); press(b); toggle(); }
    if (a === 'next') { sfx('skip'); next(); }
    if (a === 'prev') { sfx('skip'); prev(); }
    if (a === 'shuffle' || a === 'repeat') toggleMode(a);
  });
  pushLayer(closeConcert);
  concertGestures(el);
  showVenue(audio.state.concert, true);
  if (settings.concertLyrics) setConcertLyrics(true, true);
  refreshLyrics();
  lastSec = -1;
  paint();
  kick();
  // Phones, from the bar: the same motion as Now Playing (sceneOpen)
  if (isMobile.matches && !stage) { addEventListener('resize', placeVenuePill); sceneOpen(el, pull); return; }
  sfx('open');
  // the same entrance as Now Playing: the page fades in as one piece, its parts settle into place
  landFlights();
  concertUI.intro = gsap.timeline()
    .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, ease: 'power2.out' })
    .from($$('.top > *, .varts:not([hidden]), .clyr:not([hidden]), .vtexts, .vseg, .cbar', el), { autoAlpha: 0, y: 14, stagger: 0.05, duration: 0.9, clearProps: 'opacity,visibility,transform' }, 0.12)
    // once ImConcert covers it, Now Playing below stops being drawn at all
    .add(() => { if (stage && concertUI?.el === el) stage.el.style.visibility = 'hidden'; }, 0.5);
  if (!stage) flight($('.dock .now .cover'), $('.cbar .now .cover', el), { duration: 1 });
  addEventListener('resize', placeVenuePill);
}

function closeConcert() {
  if (!concertUI) return;
  const { el, intro, exiting } = concertUI;
  concertUI = null;
  removeEventListener('resize', placeVenuePill);
  if (stage) { stage.el.style.visibility = ''; resetLyricViews(); lastSec = -1; paint(); }
  // said once the page has stepped aside, unless something else was pressed and answered in the meantime
  const said = toastCount;
  const later = () => { if (!exiting && audio.state.concert) setTimeout(() => toastCount === said && toast(`ImConcert on · ${venueName(audio.state.concert)}`, 'Turn off', () => setConcert(null)), 350); };
  if (isMobile.matches && !stage) { sceneClose(el); later(); return; }
  intro?.progress(1);
  landFlights();
  el.style.pointerEvents = 'none';
  sfx('close');
  if (!stage) flight($('.cbar .now .cover', el), $('.dock .now .cover'), { duration: 0.8 });
  gsap.to(el, { autoAlpha: 0, duration: 0.42, ease: 'power2.out', overwrite: true, onComplete: () => el.remove() });
  later();
}

// Phones: pull ImConcert down by its top bar or the venue to close it, the same way as Now Playing
function concertGestures(el) {
  drag(el, {
    slop: t => (t.closest('button') ? 24 : 12),
    filter: e => isMobile.matches && !stage && !e.target.closest('input, .cbar, .clyr, .vseg, [data-venue]') && !!e.target.closest('.top, .cbody'),
    onStart: axis => axis === 'y',
    onMove: (dx, dy) => { if (scene.el === el && (dy > 0 || scene.p < 1)) { scene.tw?.kill(); sceneAt(el, 1 - Math.max(0, dy) / scene.span); } },
    onEnd: (dx, dy, axis, vx, vy) => {
      if (scene.el !== el) return;
      if (axis !== 'cancel' && (dy > 90 || vy > 700)) requestClose();
      else if (scene.p < 1) sceneTo(el, 1, () => sceneSettled(el), true);
    },
  });
}

// Lyrics in ImConcert: the words take the venue's place in the middle, and the venue folds into one line
function setConcertLyrics(on, instant = false) {
  if (!concertUI) return;
  const el = concertUI.el;
  concertUI.lyrics = on;
  const b = $('[data-c="lyrics"]', el);
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  const art = $('.varts', el), ly = $('.clyr', el);
  const swap = () => {
    el.classList.toggle('lyr', on);
    art.hidden = on;
    ly.hidden = !on;
    if (on) redrawConcertLyrics(true);
    placeVenuePill(true);
    lyricButtons();
  };
  if (instant) { swap(); return; }
  gsap.to([art, ly, $('.vtexts', el)], { autoAlpha: 0, duration: 0.25, ease: 'drift', overwrite: true, onComplete: () => {
    swap();
    gsap.fromTo([on ? ly : art, $('.vtexts', el)], { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.7, stagger: 0.06, overwrite: true });
    if (!on) showVenue(audio.state.concert, true);
  } });
}
function toggleConcertLyrics() {
  settings.concertLyrics = !concertUI.lyrics;
  saveSettings();
  sfx('nav');
  setConcertLyrics(settings.concertLyrics);
  if (settings.concertLyrics && settings.translate) { ensureRoman(); runTranslation(false); }
}
function redrawConcertLyrics(instant = false) {
  const col = concertUI && $('.clyr .col', concertUI.el);
  if (!col) return;
  const fill = () => { col.innerHTML = lyricsBody(lyr.lyrics, 'concert'); concertUI.drawn = lyr.track?.id; paintLyrics(player.time()); };
  if (instant) { fill(); return; }
  gsap.to(col, { autoAlpha: 0, duration: 0.25, ease: 'drift', overwrite: true, onComplete: () => {
    if (!concertUI || !col.isConnected) return;
    fill();
    gsap.to(col, { autoAlpha: 1, duration: 0.6 });
  } });
}
function refreshConcertTrack() {
  if (!concertUI) return;
  const t = player.current();
  if (!t) return;
  lyrFor(t);
  if (concertUI.lyrics && concertUI.drawn !== t.id) redrawConcertLyrics();
  lyricButtons();
}

function placeVenuePill(instant) {
  if (!concertUI) return;
  const el = concertUI.el;
  const btn = $(`[data-venue="${audio.state.concert}"]`, el), pill = $('.vpill', el);
  if (!btn || !pill) return;
  const vars = { x: btn.offsetLeft, y: btn.offsetTop, width: btn.offsetWidth, height: btn.offsetHeight, autoAlpha: 1 };
  if (instant === true) gsap.set(pill, vars);
  else gsap.to(pill, { ...vars, duration: 0.75, overwrite: true });
}

// moving between venues: the old room fades and shrinks a little, the new one settles in, and the
// sound spreads out from its stage again
function showVenue(id, instant = false) {
  if (!concertUI) return;
  const el = concertUI.el;
  const prev = concertUI.venue;
  concertUI.venue = id;
  $$('[data-venue]', el).forEach(b => { const on = b.dataset.venue === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  placeVenuePill(instant);
  for (const s of $$('.vart', el)) {
    const on = s.dataset.v === id;
    const arcs = $('.a', s);
    if (instant) {
      gsap.set(s, { autoAlpha: on ? 1 : 0, scale: 1, transformOrigin: '50% 50%' });
      continue;
    }
    if (on) {
      gsap.fromTo(s, { autoAlpha: 0, scale: 0.96, transformOrigin: '50% 50%' }, { autoAlpha: 1, scale: 1, duration: 0.9, delay: prev ? 0.12 : 0, overwrite: true });
      if (arcs) gsap.fromTo(arcs, { '--k': 0.4, autoAlpha: 0 }, { '--k': 1, autoAlpha: 1, duration: 1.2, delay: 0.25, overwrite: true });
    } else if (s.dataset.v === prev) {
      gsap.to(s, { autoAlpha: 0, scale: 0.96, duration: 0.55, ease: 'drift', overwrite: true });
    } else gsap.set(s, { autoAlpha: 0 });
  }
  for (const v of $$('.vt', el)) {
    const on = v.dataset.v === id;
    if (instant) { gsap.set(v, { autoAlpha: on ? 1 : 0, y: 0 }); continue; }
    if (on) gsap.fromTo(v, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.8, delay: 0.15, overwrite: true });
    else if (v.dataset.v === prev) gsap.to(v, { autoAlpha: 0, y: -6, duration: 0.35, ease: 'drift', overwrite: true });
    else gsap.set(v, { autoAlpha: 0 });
  }
}

// ---------- the equaliser panel ----------
// Graphic (ten sliders) or Parametric (any filters, dragged on the curve or typed in), one curve
// drawn above both from the same maths the browser's filters use, so what you see is what plays.
let eqUI = null;
const dbText = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toString().replace('.5', '½').replace(/^0½/, '½');
const CURVE_DB = 15;                     // the curve shows ±15 dB
const fx = (f, w) => Math.log(f / 20) / Math.log(1000) * w;
const xf = (x, w) => 20 * Math.pow(1000, Math.min(1, Math.max(0, x / w)));
const dy = (db, h) => h / 2 - db * (h / 2) / CURVE_DB;
const yd = (y, h) => (h / 2 - y) / (h / 2) * CURVE_DB;
const hzText = f => (f >= 1000 ? `${+(f / 1000).toFixed(f >= 10000 ? 1 : 2)}k` : `${Math.round(f)}`);

function openEq() {
  if (eqUI) return;
  if (!NATIVE) ensureAudio();
  const p = panel(`<div class="eyebrow">FolioAudio</div>
    <div class="eqhead"><h2 class="s">Equaliser</h2><div class="eqhbtns"><button class="btn ghost sm" data-eqpara aria-pressed="false">Parametric</button><button class="btn ghost sm" data-eqon></button></div></div>
    <div class="eqcurve"><svg data-curve aria-hidden="true"></svg><div class="eqaxis num">${[20, 100, 1000, 10000, 20000].map(f => `<span style="left:${(Math.log(f / 20) / Math.log(1000) * 100).toFixed(2)}%">${hzText(f)}</span>`).join('')}</div></div>
    <div class="eqgraph" data-graphic role="group" aria-label="Bands">${BANDS.map((f, i) => `<label class="band"><span class="db num" data-db="${i}">0</span><input type="range" min="${-MAX_DB}" max="${MAX_DB}" step="0.5" value="0" data-band="${i}" aria-label="${BAND_LABELS[i]} hertz"><span class="hz num">${BAND_LABELS[i]}</span></label>`).join('')}</div>
    <div class="peq" data-param hidden><div class="peqhead m"><span>Filter</span><span>Frequency</span><span>Gain</span><span>Q</span><span></span></div><div data-prows></div><button class="textlink" data-padd>Add a filter</button></div>
    <div class="eqpresets" data-presets></div>
    <div class="eqfoot" data-eqfoot></div>`, 'eqp');
  eqUI = p;
  const el = p.el;
  const off = new MutationObserver(() => { if (!el.isConnected) { eqUI = null; off.disconnect(); removeEventListener('resize', drawCurve); } });
  off.observe(layer, { childList: true });
  addEventListener('resize', drawCurve);
  el.addEventListener('input', e => {
    const r = e.target.closest('[data-band]');
    if (r) { setBand(+r.dataset.band, +r.value); return; }
    const pf = e.target.closest('[data-pf]');
    if (pf && pf.tagName === 'INPUT' && pf.value !== '' && !isNaN(+pf.value)) setPeqBand(+pf.dataset.i, { [pf.dataset.pf]: +pf.value });
  });
  el.addEventListener('change', e => {
    const pf = e.target.closest('[data-pf]');
    if (pf) { setPeqBand(+pf.dataset.i, { [pf.dataset.pf]: pf.tagName === 'SELECT' ? pf.value : +pf.value }); drawEq(true); }
    const file = e.target.closest('[data-eqfile]');
    if (file?.files?.[0]) readEqFile(file.files[0]);
  });
  el.addEventListener('dblclick', e => { const r = e.target.closest('[data-band]'); if (r) { setBand(+r.dataset.band, 0); sfx('soft'); } });
  el.addEventListener('click', e => {
    if (e.target.closest('[data-eqon]')) { sfx('toggle'); setEq(!audio.state.eqOn); return; }
    if (e.target.closest('[data-eqpara]')) { sfx('toggle'); setMode(audio.state.mode === 'parametric' && audio.state.eqOn ? 'graphic' : 'parametric'); return; }
    const pr = e.target.closest('[data-preset]');
    if (pr) { sfx('toggle'); usePreset(pr.dataset.preset); return; }
    const del = e.target.closest('[data-pdel]');
    if (del) { sfx('soft'); removePeqBand(+del.dataset.pdel); return; }
    if (e.target.closest('[data-padd]')) { if (addPeqBand()) sfx('tap'); else toast(`${PEQ_MAX} filters is the most`); return; }
    if (e.target.closest('[data-eqsave]')) { sfx('tap'); askPresetName(); return; }
    if (e.target.closest('[data-eqdel]')) { const id = audio.state.preset, name = presetName(id); sfx('toggle'); deletePreset(id); toast(`Deleted ${name}`); return; }
    if (e.target.closest('[data-eqcancel]')) { sfx('tap'); $('[data-eqfoot]', el).classList.remove('import'); drawEqFoot(); return; }
    if (e.target.closest('[data-eqok]')) { finishSave(); return; }
    if (e.target.closest('[data-eqimport]')) { sfx('tap'); askImport(); return; }
    if (e.target.closest('[data-eqdoimport]')) { doImport($('[data-eqtext]', el).value, ''); return; }
    if (e.target.closest('[data-eqexport]')) { sfx('tap'); doExport(); return; }
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-eqname]')) { e.preventDefault(); finishSave(); } });
  bindCurveDrag($('[data-curve]', el));
  drawEq(true);
}

function drawEq(rebuild = false) {
  if (!eqUI) return;
  const el = eqUI.el, st = audio.state, para = st.mode === 'parametric';
  const on = $('[data-eqon]', el);
  on.textContent = st.eqOn ? 'On' : 'Off';
  on.setAttribute('aria-pressed', String(st.eqOn));
  const pb = $('[data-eqpara]', el);
  pb.setAttribute('aria-pressed', String(para));
  pb.classList.toggle('on', para);
  el.classList.toggle('eqoff', !st.eqOn);
  $('[data-graphic]', el).hidden = para;
  $('[data-param]', el).hidden = !para;
  st.gains.forEach((g, i) => {
    const r = $(`[data-band="${i}"]`, el);
    if (r && document.activeElement !== r) r.value = g;
    const d = $(`[data-db="${i}"]`, el);
    if (d) d.textContent = dbText(g);
    r?.style.setProperty('--p', ((g + MAX_DB) / (2 * MAX_DB) * 100).toFixed(1) + '%');
  });
  if (para) drawRows(rebuild);
  drawCurve();
  const box = $('[data-presets]', el);
  const groups = GROUPS.map(([g, title]) => {
    const list = g === 'mine' ? st.mine : PRESETS.filter(p => p.group === g);
    if (!list.length) return '';
    return `<div class="eqgroup"><div class="eqgh">${title}</div><div class="chips">${list.map(p => `<button class="chip${st.preset === p.id ? ' on' : ''}" data-preset="${esc(p.id)}" aria-pressed="${st.preset === p.id}">${esc(p.name)}${p.kind === 'parametric' ? '<span class="chipk"> · P</span>' : ''}</button>`).join('')}</div></div>`;
  }).join('');
  if (box.dataset.sig !== groups) { box.innerHTML = groups; box.dataset.sig = groups; }
  else $$('[data-preset]', box).forEach(b => { const o = b.dataset.preset === st.preset; b.classList.toggle('on', o); b.setAttribute('aria-pressed', String(o)); });
  if (!$('[data-eqname]', el) && !$('[data-eqtext]', el)) drawEqFoot();
}

// the parametric rows: rebuilt only when the number of filters changes, so typing is never interrupted
function drawRows(rebuild) {
  const box = $('[data-prows]', eqUI.el), bands = audio.state.peq.bands;
  if (rebuild || box.children.length !== bands.length) {
    box.innerHTML = bands.map((b, i) => `<div class="prow" data-row="${i}">
      <select class="field sm" data-pf="type" data-i="${i}" aria-label="Filter ${i + 1} type">${PEQ_TYPES.map(([t, , n]) => `<option value="${t}"${t === b.type ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <label class="unit"><input class="field sm num" type="number" min="20" max="20000" step="1" data-pf="f" data-i="${i}" aria-label="Filter ${i + 1} frequency"><span>Hz</span></label>
      <label class="unit"><input class="field sm num" type="number" min="-20" max="20" step="0.1" data-pf="g" data-i="${i}" aria-label="Filter ${i + 1} gain"><span>dB</span></label>
      <input class="field sm num" type="number" min="0.1" max="20" step="0.01" data-pf="q" data-i="${i}" aria-label="Filter ${i + 1} Q">
      <button class="ib" data-pdel="${i}" aria-label="Remove filter ${i + 1}">${icon.x(14)}</button>
    </div>`).join('');
  }
  bands.forEach((b, i) => {
    const row = box.children[i];
    if (!row) return;
    for (const k of ['f', 'g', 'q']) {
      const inp = $(`[data-pf="${k}"]`, row);
      if (inp && document.activeElement !== inp) inp.value = k === 'f' ? Math.round(b.f) : k === 'g' ? b.g : b.q;
    }
    const gi = $('[data-pf="g"]', row);
    gi.disabled = !hasGain(b.type);
    const sel = $('[data-pf="type"]', row);
    if (document.activeElement !== sel) sel.value = b.type;
  });
  $('[data-padd]', eqUI.el).hidden = bands.length >= PEQ_MAX;
}

function drawCurve() {
  if (!eqUI) return;
  const svg = $('[data-curve]', eqUI.el);
  const w = Math.max(200, svg.clientWidth || 600), h = Math.max(100, svg.clientHeight || 150);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const st = audio.state, curve = curveNow();
  const pts = FREQS.map((f, i) => `${fx(f, w).toFixed(1)},${dy(Math.max(-CURVE_DB, Math.min(CURVE_DB, curve[i])), h).toFixed(1)}`);
  const grid = [100, 1000, 10000].map(f => `<line class="gl" x1="${fx(f, w)}" x2="${fx(f, w)}" y1="0" y2="${h}"/>`).join('')
    + [-12, -6, 6, 12].map(d => `<line class="gl" x1="0" x2="${w}" y1="${dy(d, h)}" y2="${dy(d, h)}"/>`).join('')
    + `<line class="zero" x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}"/>`;
  const fill = `M0,${h / 2} L${pts.join(' L')} L${w},${h / 2} Z`;
  let handles = '';
  if (st.mode === 'parametric') {
    handles = st.peq.bands.map((b, i) => {
      const x = fx(b.f, w), y = dy(hasGain(b.type) ? Math.max(-CURVE_DB, Math.min(CURVE_DB, b.g)) : 0, h);
      return `<g class="hd${b.on === false ? ' offb' : ''}" data-h="${i}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="11" class="hit"/><circle r="6"/><text y="-12" text-anchor="middle">${i + 1}</text></g>`;
    }).join('');
  } else {
    handles = BANDS.map((f, i) => `<circle class="gd" cx="${fx(f, w).toFixed(1)}" cy="${dy(st.gains[i], h).toFixed(1)}" r="3"/>`).join('');
  }
  svg.innerHTML = `${grid}<path class="cf" d="${fill}"/><polyline class="cl" points="${pts.join(' ')}"/>${handles}`;
}

// drag a parametric filter on the curve: sideways for frequency, up and down for gain,
// the wheel (or two fingers) for Q
function bindCurveDrag(svg) {
  let drag = null;
  svg.addEventListener('pointerdown', e => {
    const hnd = e.target.closest('[data-h]');
    if (!hnd || audio.state.mode !== 'parametric') return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    drag = { i: +hnd.dataset.h };
    sfx('tap');
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    const r = svg.getBoundingClientRect();
    const b = audio.state.peq.bands[drag.i];
    if (!b) return;
    const patch = { f: Math.round(xf(e.clientX - r.left, r.width)) };
    if (hasGain(b.type)) patch.g = Math.round(yd(e.clientY - r.top, r.height) * 10) / 10;
    setPeqBand(drag.i, patch);
  });
  const end = () => { if (drag) { drag = null; drawEq(); } };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', e => {
    const hnd = e.target.closest('[data-h]');
    if (!hnd) return;
    e.preventDefault();
    const i = +hnd.dataset.h, b = audio.state.peq.bands[i];
    if (b) setPeqBand(i, { q: b.q * (e.deltaY > 0 ? 0.9 : 1.1) });
  }, { passive: false });
}

function drawEqFoot() {
  if (!eqUI) return;
  const st = audio.state, foot = $('[data-eqfoot]', eqUI.el);
  const curve = curveNow(), top = Math.max(...curve);
  const pre = st.mode === 'parametric' && st.peq.preamp != null ? ` Preamp ${dbText(Math.round(st.peq.preamp * 10) / 10)} dB from the file.` : '';
  const note = !st.eqOn ? 'Off. Songs play exactly as they are'
    : `${presetName(st.preset)}.${top > 0.1 ? ' Turned down a little overall, so boosts never clip.' : ''}${pre}`;
  foot.innerHTML = `<span class="m">${esc(note)}</span>
    <button class="textlink" data-eqimport>Import</button><button class="textlink" data-eqexport>Export</button>
    ${st.preset.startsWith('u:') ? '<button class="textlink" data-eqdel>Delete preset</button>' : ''}<button class="btn ghost sm" data-eqsave>Save as preset</button>`;
}

// ---------- import and export ----------
function askImport() {
  const foot = $('[data-eqfoot]', eqUI.el);
  foot.classList.add('import');
  foot.innerHTML = `<div class="eqimp">
      <p class="m">Paste the Parametric EQ text from Squiglink, AutoEQ, Equalizer APO or Peace, or a GraphicEQ line from AutoEQ or Wavelet. Or choose the .txt file.</p>
      <textarea class="field" data-eqtext rows="5" spellcheck="false" placeholder="Preamp: -6.2 dB&#10;Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70&#10;Filter 2: ON PK Fc 210 Hz Gain -2.1 dB Q 0.53" aria-label="EQ text"></textarea>
      <div class="eqimpb"><label class="btn ghost sm">Choose file<input type="file" accept=".txt,.csv,text/plain" data-eqfile hidden></label><span class="grow"></span><button class="textlink" data-eqcancel>Cancel</button><button class="btn sm" data-eqdoimport>Import</button></div>
    </div>`;
  $('[data-eqtext]', foot).focus();
}
async function readEqFile(file) {
  if (file.size > 512 * 1024) { toast('That file is too big to be an EQ'); return; }
  const text = await file.text();
  doImport(text, file.name.replace(/\.[^.]+$/, '').replace(/\s*ParametricEQ\s*$/i, '').slice(0, 40));
}
function doImport(text, name) {
  const r = importEq(text, name);
  if (!r.ok) { sfx('error'); toast('No EQ found in that text'); return; }
  sfx('done');
  $('[data-eqfoot]', eqUI.el).classList.remove('import');
  drawEqFoot();
  drawEq(true);
  const what = r.kind === 'parametric' ? plural(r.bands, 'filter') : 'GraphicEQ curve, on the ten bands';
  toast(`Imported ${what}${r.skipped ? ` · ${plural(r.skipped, 'line')} FolioPlayer cannot use` : ''}${name ? ` · saved as ${name}` : ''}`);
}
async function doExport() {
  const text = exportEq();
  try { await navigator.clipboard.writeText(text); } catch {}
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = `FolioPlayer EQ - ${presetName(audio.state.preset)}.txt`.replace(/[\\/:*?"<>|]/g, '');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Exported as Equalizer APO text, and copied');
}

function askPresetName() {
  const foot = $('[data-eqfoot]', eqUI.el);
  foot.innerHTML = `<input class="field" data-eqname maxlength="40" placeholder="Name this preset" aria-label="Preset name"><button class="textlink" data-eqcancel>Cancel</button><button class="btn sm" data-eqok>Save</button>`;
  const f = $('[data-eqname]', foot);
  f.value = audio.state.preset === 'custom' ? '' : `${presetName(audio.state.preset)} (mine)`.slice(0, 40);
  f.focus();
  f.select();
}
function finishSave() {
  const f = $('[data-eqname]', eqUI?.el || document);
  if (!f) return;
  const name = f.value.trim() || `My preset ${audio.state.mine.length + 1}`;
  savePreset(name);
  sfx('done');
  toast(`Saved ${name}`);
  drawEqFoot();
}

// ---------- Settings: Folio Engine as four modules that open in place ----------
const openModules = new Set();
const FORMATS = [['FLAC', 'audio/flac'], ['MP3', 'audio/mpeg'], ['AAC and ALAC', 'audio/mp4'], ['Opus', 'audio/ogg; codecs="opus"'], ['Ogg Vorbis', 'audio/ogg; codecs="vorbis"'], ['WAV', 'audio/wav']];
function outputLine() {
  const { device, work } = rates();
  if (!device) return 'Starts with the first song';
  if (device === work) return `${khz(work)} kHz, the rate your device asks for`;
  return `Your device runs at ${khz(device)} kHz. FolioPlayer works at ${khz(work)} kHz and the system raises it, so effects stay light and the sound stays steady`;
}
function playableFormats() {
  const a = document.createElement('audio');
  return FORMATS.filter(([, m]) => a.canPlayType(m)).map(([n]) => n).join(', ');
}
function engModule(id, name, desc, rows) {
  const open = openModules.has(id);
  return `<div class="emod${open ? ' open' : ''}" data-emod="${id}">
    <button class="set ehead" data-emodt="${id}" aria-expanded="${open}"><div class="grow"><div class="t">${name}</div><div class="m">${desc}</div></div><span class="chev">${icon.down(16)}</span></button>
    <div class="ebody"${open ? '' : ' hidden'}><div class="einner">${rows}</div></div>
  </div>`;
}
function eqLine() { const st = audio.state; return st.eqOn ? `${presetName(st.preset)} · on` : 'Off · songs play exactly as they are'; }
function concertLine() { return audio.state.concert ? `${venueName(audio.state.concert)} · on` : 'Off'; }
const tagCount = () => { const n = new Set([...(lib.edits?.keys() || []), ...(lib.before?.keys() || [])]).size; return n ? `${plural(n, 'song')} with your own tags` : 'No changes yet'; };
function engineModules() {
  return [
    engModule('transcript', 'FolioTranscript', 'Lyrics: saved, removed, synced and translated', `
      <div class="set"><div class="grow"><div class="t">Saved lyrics</div><div class="m" data-savedcount>Counting…</div></div><button class="btn ghost sm" data-eng="lyrics">Manage</button><button class="btn ghost sm" data-set="import">Import</button><button class="btn ghost sm" data-set="export">Export</button></div>
      <div class="set"><div class="grow"><div class="t">Removed lyrics</div><div class="m" data-hiddencount>Counting…</div></div><button class="btn ghost sm" data-eng="hidden">Manage</button></div>`),
    NATIVE ? engModule('audio', 'FolioAudio', 'Playback on this phone', `
      <div class="set"><div class="grow"><div class="t">Player</div><div class="m">Android's own player: keeps going with the screen off, with controls in the notification and on the lock screen</div></div></div>
      <div class="set"><div class="grow"><div class="t">Check for updates</div><div class="m">Once a day Folio asks folioplayer.web.app which Android build is newest, and tells you when yours is behind. Nothing about you is sent</div></div>${toggleBtn('updateCheck', settings.updateCheck !== false)}</div>
      <div class="set"><div class="grow"><div class="t">Equaliser</div><div class="m" data-eqline>${esc(eqLine())}</div></div><button class="btn ghost sm" data-aud="eqtoggle" data-eqtgl>${audio.state.eqOn ? 'On' : 'Off'}</button><button class="btn ghost sm" data-aud="eq">Open</button></div>
      <div class="set"><div class="grow"><div class="t">Safety limiter</div><div class="m">Comes on with the EQ or ImConcert and keeps peaks under −1 dB. With both off, nothing touches the sound</div></div></div>`) :
    engModule('audio', 'FolioAudio', 'Formats, equaliser and the safety limiter', `
      <div class="set"><div class="grow"><div class="t">Equaliser</div><div class="m" data-eqline>${esc(eqLine())}</div></div><button class="btn ghost sm" data-aud="eqtoggle" data-eqtgl>${audio.state.eqOn ? 'On' : 'Off'}</button><button class="btn ghost sm" data-aud="eq">Open</button></div>
      <div class="set"><div class="grow"><div class="t">Formats</div><div class="m">${esc(playableFormats())} in this browser</div></div></div>
      <div class="set"><div class="grow"><div class="t">Output</div><div class="m">${esc(outputLine())}</div></div></div>
      <div class="set"><div class="grow"><div class="t">Safety limiter</div><div class="m">Comes on with the EQ or ImConcert and keeps peaks under −1 dB. With both off, nothing touches the sound</div></div></div>`),
    engModule('snl', 'FolioSnL', 'Space and Live, together as ImConcert', `
      <div class="set"><div class="grow"><div class="t">ImConcert</div><div class="m" data-concertline>${esc(concertLine())}</div></div><span data-concertbtns>${concertBtns()}</span></div>`),
    engModule('library', 'FolioLibrary', 'Tags, listening history and artist info', `
      <div class="set" data-filing hidden><div class="grow"><div class="t">Not in the files yet</div><div class="m" data-filingcount></div></div><button class="btn sm" data-writeall>Write to files</button></div>
      <div class="set"><div class="grow"><div class="t">Tag editor</div><div class="m" data-tagcount>${tagCount()}</div></div><button class="btn ghost sm" data-eng="tags">Manage</button></div>
      <div class="set"><div class="grow"><div class="t">Listening history</div><div class="m" data-playcount>Counting…</div></div><a class="btn ghost sm" href="#/yourself">Yourself</a><button class="btn ghost sm" data-eng="history">Clear</button></div>
      <div class="set"><div class="grow"><div class="t">Artist info</div><div class="m">Photo from TheAudioDB, introduction from Wikipedia</div></div>${toggleBtn('artistInfo', settings.artistInfo)}</div>`),
  ].join('');
}
function concertBtns() {
  return `${audio.state.concert ? '<button class="btn ghost sm" data-aud="concertoff">Turn off</button>' : ''}<button class="btn ghost sm" data-aud="concert"${player.current() ? '' : ' disabled title="Play a song first"'}>Open</button>`;
}
function paintEngineLines() {
  const e = $('[data-eqline]'); if (e) e.textContent = eqLine();
  const t = $('[data-eqtgl]'); if (t) t.textContent = audio.state.eqOn ? 'On' : 'Off';
  const c = $('[data-concertline]'); if (c) c.textContent = concertLine();
  const b = $('[data-concertbtns]'); if (b) b.innerHTML = concertBtns();
}
function toggleModule(head) {
  const mod = head.closest('.emod'), body = $('.ebody', mod), id = mod.dataset.emod;
  const open = !mod.classList.contains('open');
  sfx('tap');
  mod.classList.toggle('open', open);
  head.setAttribute('aria-expanded', String(open));
  open ? openModules.add(id) : openModules.delete(id);
  gsap.killTweensOf(body);
  if (open) {
    body.hidden = false;
    gsap.fromTo(body, { height: 0, autoAlpha: 0 }, { height: 'auto', autoAlpha: 1, duration: 0.6, clearProps: 'height' });
    gsap.from($$('.set', body), { y: 8, autoAlpha: 0, stagger: 0.04, duration: 0.6, delay: 0.05 });
  } else {
    gsap.to(body, { height: 0, autoAlpha: 0, duration: 0.4, ease: 'drift', onComplete: () => { body.hidden = true; gsap.set(body, { clearProps: 'all' }); } });
  }
}

// lyrics follow the music
function lyricIndex(lines, time) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= time + 0.15) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

// Blurred text is costly to redraw on phone GPUs, so the soft focus is for desktops
// Past and coming lines are soft (blurred) on every device. Each line carries a soft copy of itself, but
// only the lines that can be seen in the lyrics window draw theirs (class "vis"); the rest skip the blur
// completely. The window is measured in real pixels, so it holds at any screen density or text size.
// Phones use a smaller blur, which costs less to draw.
// Phones with little memory (the entry models) draw the lyrics without the soft-focus copy of each
// line and change a line's colour at once instead of easing it: both are drawn by the phone's graphics
// chip on every frame of a move, which those phones cannot keep up with
const LITE = NATIVE && (navigator.deviceMemory || 8) <= 4;
if (LITE) document.documentElement.classList.add('lite');
const SOFT_LYRICS = !LITE;
// Lines are set at the size of the line being sung and the others are drawn smaller. The sung line
// therefore rests at its natural size, sharp, and nothing is re-drawn bigger when it settles.
const REST_SCALE = () => (isMobile.matches ? 1 / 1.12 : 0.8);

// ---------- lyric views: Lyrics in Now Playing and in ImConcert follow the song the same way.
// The sung line always rests in the middle. Scroll or drag to read ahead or back: the view lets go
// of the song, "Back to the song" points to where the sung line is, and the view returns after a while.
// The edges fade only where there are more lines beyond them. ----------
const lyricsShown = () => stage?.mode === 'lyrics' || !!concertUI?.lyrics;
function lyricViewports() {
  const out = [];
  // Now Playing under ImConcert is covered, so it is not drawn while ImConcert is open
  if (stage?.mode === 'lyrics' && !concertUI) { const v = $('.lyrics .viewport', stage.pane); if (v) out.push(v); }
  if (concertUI?.lyrics) { const v = $('.clyr .viewport', concertUI.el); if (v) out.push(v); }
  return out;
}
// a view that changes size (a bar wraps, the venue folds away, the window is resized) centres again
const lyRO = typeof ResizeObserver === 'function' ? new ResizeObserver(es => {
  let any = false;
  for (const e of es) { const v = e.target._ly; if (v && v.h !== e.contentRect.height) { if (v.h != null) { v.idx = -2; v.snap = true; any = true; } v.h = e.contentRect.height; } }
  if (any) paint();
}) : null;
const lv = vp => vp._ly || (lyRO?.observe(vp), vp._ly = { idx: -2, snap: true, free: false, y: 0, timer: 0 });
function resetLyricViews(snap = true) { for (const vp of lyricViewports()) { const v = lv(vp); v.idx = -2; if (snap) v.snap = true; } }
const RETURN_AFTER = 1000;     // a view let go by scrolling follows the song again 1 s after the last touch or wheel
const lineMid = el => el.offsetTop + el.offsetHeight / 2;
const centreOf = (vp, el) => Math.round(vp.clientHeight / 2 - lineMid(el));
// how far the list may move: any line can be brought to the middle, no further
function lyricBounds(vp, list) {
  const n = list.children;
  return n.length ? [centreOf(vp, n[n.length - 1]), centreOf(vp, n[0])] : [0, 0];
}
// the edges fade only where lines go on past them. It is worked out from where the list is going and
// eased by the browser (--ft and --fb are animatable), so the fade is not redrawn on every frame.
function fadeEdges(vp, y = lv(vp).y) {
  const list = vp.firstElementChild;
  if (!list) return;
  const h = vp.clientHeight, f = h * 0.16;
  const top = Math.round(Math.max(0, Math.min(f, -y)));
  const bottom = Math.round(Math.max(0, Math.min(f, y + list.offsetHeight - h)));
  const v = lv(vp);
  if (v.ft === top && v.fb === bottom) return;
  v.ft = top; v.fb = bottom;
  // Now Playing on phones: two shades over the edges, faded in and out by the compositor (a mask
  // with animated edges re-drew the whole lyrics window on every frame while the lines moved)
  if (isMobile.matches && vp.closest('.stage')) {
    vp.classList.add('shade');
    vp.style.setProperty('--sh', `${Math.round(f)}px`);
    vp.style.setProperty('--sht', (top / f).toFixed(2));
    vp.style.setProperty('--shb', (bottom / f).toFixed(2));
    return;
  }
  vp.style.setProperty('--ft', `${top}px`);
  vp.style.setProperty('--fb', `${bottom}px`);
}
// while you scroll, every line is sharp and readable, so you can find the one you want and press it
function readStyle(vp, dur = 0.35) {
  const v = lv(vp), lines = vp.firstElementChild?.children || [];
  const rest = REST_SCALE();
  for (let i = 0; i < lines.length; i++) lineTo(lines[i], i === v.idx ? 1 : 0.62, 0, i === v.idx ? 1 : rest, i === v.idx ? tc.accent : tc.text, dur);
}
// The lyrics move with CSS transitions on transform, opacity and filter, which the browser runs on its
// compositor: the page sets each line once per change instead of on every frame, so nothing on the
// page (a busy moment, a cover loading) can make the words stutter.
const LY_EASE = 'cubic-bezier(.215, .61, .355, 1)';   // the app's 'cozy' (power3.out)
function moveTo(list, y, dur, ease = LY_EASE) {
  list.style.transition = dur ? `transform ${dur}s ${ease}` : 'none';
  list.style.transform = `translate3d(0, ${y}px, 0)`;
}
const SOFT_MAX = 3;   // the soft copy's blur, px; a line at blur b shows b/3 of it
function lineTo(el, o, b, sc, c, dur) {
  const t = dur ? `opacity ${dur}s ${LY_EASE}, transform ${dur}s ${LY_EASE}${LITE ? '' : `, color ${Math.min(dur, 0.6)}s ${LY_EASE}`}` : 'none';
  if (el.style.transition !== t) el.style.transition = t;
  el.style.opacity = o;
  el.style.transform = sc === 1 ? 'none' : `scale(${sc})`;
  el.style.color = c;
  if (SOFT_LYRICS && el.lastElementChild?.classList.contains('bl')) {
    if (el._lc !== c) { el._lc = c; el.style.setProperty('--lc', c); }   // the soft copy's shadow takes the line's colour
    const k = Math.min(1, b / SOFT_MAX), sh = el.firstElementChild, bl = el.lastElementChild;
    const ft = dur ? `opacity ${dur}s ${LY_EASE}` : 'none';
    if (sh.style.transition !== ft) { sh.style.transition = ft; bl.style.transition = ft; }
    sh.style.opacity = (1 - k).toFixed(3);
    bl.style.opacity = k.toFixed(3);
  }
}
// Mark the lines inside the lyrics window (where the list is and where it is going, plus a line of margin)
// so only those draw their soft copy
function softWindow(vp, ...ys) {
  const list = vp.firstElementChild, lines = list?.children;
  if (!SOFT_LYRICS || !lines?.length || !(list._soft ??= !!list.querySelector('.bl'))) return;
  const v = lv(vp), h = vp.clientHeight || 0;
  // a jump further than the window: only where it lands (the lines rushing past are dim and brief)
  if (ys.length > 1 && Math.abs(ys[0] - ys[1]) > h) ys = [ys[ys.length - 1]];
  const top = -Math.max(...ys) - 80, bot = h - Math.min(...ys) + 80;
  const find = edge => { let lo = 0, hi = lines.length; while (lo < hi) { const m = (lo + hi) >> 1; if (edge(lines[m])) hi = m; else lo = m + 1; } return lo; };
  const a = find(l => l.offsetTop + l.offsetHeight > top);
  const b = find(l => l.offsetTop >= bot) - 1;
  if (v.va === a && v.vb === b) return;
  const pa = v.va ?? 0, pb = v.vb ?? lines.length - 1;
  const fresh = [];
  for (let i = Math.min(a, pa); i <= Math.max(b, pb) && i < lines.length; i++) {
    if (i < 0) continue;
    const on = i >= a && i <= b;
    if (lines[i]._vis !== on) { lines[i]._vis = on; lines[i].classList.toggle('vis', on); if (on && !lines[i]._fit) fresh.push(lines[i]); }
  }
  v.va = a; v.vb = b;
  // The soft copy must break onto exactly the same lines as the line itself, or it shows as a second,
  // offset image of the words. Checked once per line when it first comes into view (one read for all of
  // them); a copy that does not match is removed, and that line simply stays sharp.
  if (fresh.length) {
    // the words' own boxes (.o, Latin letters, translation) are compared; the soft copy's outer box also holds the line's padding
    const h = fresh.map(l => [l.firstElementChild.scrollHeight, l.lastElementChild.scrollHeight - (parseFloat(getComputedStyle(l).paddingTop) || 0) - (parseFloat(getComputedStyle(l).paddingBottom) || 0)]);
    fresh.forEach((l, k) => { l._fit = true; if (Math.abs(h[k][0] - h[k][1]) > 1) { l.lastElementChild.remove(); l.firstElementChild.style.transition = 'none'; l.firstElementChild.style.opacity = '1'; } });
  }
}
function paintBack(vp) {
  const v = lv(vp), b = vp.parentElement?.querySelector('[data-lback]');
  if (!b) return;
  const list = vp.firstElementChild, line = list?.children[Math.max(0, v.idx)];
  if (v.free && line) {
    const up = v.y + lineMid(line) < vp.clientHeight / 2;
    if (v.up !== up) {
      v.up = up;
      b.classList.toggle('up', up);   // only the arrow turns; the button stays where it is
      b.setAttribute('aria-label', `Back to the song, ${up ? 'above' : 'below'}`);
    }
  }
  if (b.hidden === !v.free) return;
  if (v.free) { b.hidden = false; gsap.fromTo(b, { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: 0.35, overwrite: true }); }
  else gsap.to(b, { autoAlpha: 0, y: 6, duration: 0.25, ease: 'drift', overwrite: true, onComplete: () => { b.hidden = true; } });
}
function follow(vp) {
  const v = lv(vp);
  clearTimeout(v.timer);
  v.free = false;
  vp.classList.remove('reading');
  paintBack(vp);
  // the depth of field comes back, and the list glides to the sung line
  const i = v.idx;
  v.idx = -99;
  paintView(vp, i);
}
function letGo(vp) {
  const v = lv(vp);
  if (!v.free) { v.free = true; vp.classList.add('reading'); readStyle(vp); }
  clearTimeout(v.timer);
  const back = () => { if (!vp.isConnected || !v.free) return; if (v.held) { v.timer = setTimeout(back, 1000); return; } follow(vp); };
  v.timer = setTimeout(back, RETURN_AFTER);   // a finger still resting on the lines puts it off
}
function moveList(vp, to, dur) {
  const v = lv(vp), list = vp.firstElementChild;
  const [lo, hi] = lyricBounds(vp, list);
  const was = v.y;
  v.y = Math.max(lo, Math.min(hi, to));
  fadeEdges(vp);
  paintBack(vp);
  softWindow(vp, was, v.y);
  moveTo(list, v.y, dur);
}

function paintLyrics(time) {
  const ly = lyr.lyrics;
  if (!ly?.synced) return;
  const idx = lyricIndex(ly.lines, time - (lyr.offset || 0));
  for (const vp of lyricViewports()) paintView(vp, idx);
}
function paintView(vp, idx) {
  const v = lv(vp);
  if (idx === v.idx) return;
  const jump = Math.abs(idx - v.idx) > 2;
  v.idx = idx;
  const list = vp.firstElementChild;
  if (!list) return;
  const lines = list.children;
  const focus = Math.max(0, idx);
  const target = lines[focus];
  if (!target) return;
  const snap = v.snap;
  v.snap = false;
  const dur = snap ? 0 : jump ? 0.7 : 1.15;
  if (v.free) { paintBack(vp); readStyle(vp, 0.5); return; }
  const was = snap ? null : v.y;
  v.y = centreOf(vp, target);
  fadeEdges(vp);
  if (snap || v.va == null) { v.va = v.vb = null; for (const l of lines) l._vis = undefined; }
  softWindow(vp, ...(was == null ? [v.y] : [was, v.y]));
  moveTo(list, v.y, dur);
  // only the lines near the focus change; the rest stay dim (a fresh list sets every line once)
  const all = snap || jump;
  const from = all ? 0 : Math.max(0, focus - 4), to = all ? lines.length : Math.min(lines.length, focus + 5);
  const rest = REST_SCALE();
  for (let i = from; i < to; i++) {
    const d = Math.abs(i - idx);
    // lines three or more away rest dim and soft; only the few near the sung line are eased
    // Past and coming lines soften a little more the further they are from the one being sung, the same
    // on both sides. The depth settles quickly (0.6 s) while the list glides: a slower settle left the
    // line just sung clearer than the one coming for a second after every change.
    lineTo(lines[i],
      i === idx ? 1 : idx < 0 && i === 0 ? 0.45 : d === 1 ? 0.42 : d === 2 ? 0.24 : 0.12,
      i === idx ? 0 : idx < 0 && i === 0 ? 1 : d === 1 ? 1.2 : d === 2 ? 2.2 : 3,
      i === idx ? 1 : rest, i === idx ? tc.accent : tc.text, Math.min(dur, 0.6));
  }
}

// scrolling the lyrics: the wheel anywhere, dragging with a finger or pen (a mouse click on a line seeks)
function lyricScrolling(root) {
  root.addEventListener('wheel', e => {
    const vp = e.target.closest('.viewport');
    if (!vp || !lyr.lyrics?.synced || !vp.firstElementChild) return;
    e.preventDefault();
    const v = lv(vp);
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * vp.clientHeight : e.deltaY;
    letGo(vp);
    moveList(vp, v.y - dy, 0.45);
  }, { passive: false });
  root.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    if (stage?.held) return;
    const vp = e.target.closest('.viewport');
    if (!vp || !lyr.lyrics?.synced || !vp.firstElementChild) return;
    const v = lv(vp), list = vp.firstElementChild;
    const y0 = v.y, p0 = e.clientY;
    let last = e.clientY, lastT = performance.now(), vel = 0, moved = false;
    v.held = true;
    v.dragged = false;
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (stage?.held && !moved) return;   // the finger rested first: it is lifting the sheet, not scrolling
      const d = ev.clientY - p0;
      if (!moved && Math.abs(d) < 6) return;
      if (!moved) { moved = true; v.dragged = true; letGo(vp); }
      const now = performance.now();
      vel = (ev.clientY - last) / Math.max(1, now - lastT) * 1000;
      last = ev.clientY; lastT = now;
      const [lo, hi] = lyricBounds(vp, list);
      v.y = Math.max(lo - 60, Math.min(hi + 60, y0 + d));
      moveTo(list, v.y, 0);
      fadeEdges(vp);
      paintBack(vp);
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      v.held = false;
      if (moved) { moveList(vp, v.y + vel * 0.25, 0.8); letGo(vp); }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
}
// a click on a line plays from it; a click on "Back to the song" follows the song again
function lyricClick(e) {
  const back = e.target.closest('[data-lback]');
  if (back) { const vp = back.parentElement.querySelector('.viewport'); if (vp) { sfx('soft'); follow(vp); } return true; }
  const ln = e.target.closest('.viewport .ln');
  if (!ln || !lyr.lyrics?.synced) return false;
  const vp = ln.closest('.viewport');
  if (vp._ly?.dragged) { vp._ly.dragged = false; return true; }
  seek(lyr.lyrics.lines[+ln.dataset.i].t + (lyr.offset || 0));
  sfx('soft');
  kick();
  follow(vp);
  return true;
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (stage) { $$('.wave', stage.pane).forEach(w => fillWave(w, stage.track, false)); }
    resetLyricViews(); paint();
    if (shellReady) movePill(NAV_OF[route()] || route(), true);
  }, 200);
});

// ---------- phone gestures on the stage ----------
// Now Playing: a swipe down anywhere closes it, a swipe up opens Up next; both also work after a hold.
// Taps, the waveform's sideways seek and the buttons are left alone, and Now Playing stays still under the
// finger: the swipe acts when it ends. Lyrics: the header drags the sheet down, as the hold-drag does.
function stageGestures(el) {
  let sheet = null;
  drag(el, {
    // a tap that wobbles a little is still a tap: on a button the finger may drift further before it counts as a swipe
    slop: t => (t.closest('button, [data-s]') ? 24 : stage?.mode === 'now' ? 14 : 8),
    filter: e => isMobile.matches && !e.target.closest('input, textarea') && (stage?.mode === 'lyrics' ? e.target.closest('.top, .lhead') : e.target.closest('.top, .np')),
    onStart: axis => {
      if (axis !== 'y') return false;
      sheet = stage?.mode === 'lyrics' ? stage.pane : null;
      return true;
    },
    onMove: (dx, dy) => {
      if (sheet) { sheet.classList.add('sheet'); sheetY(Math.max(0, dy)); return; }
      // Now Playing follows the finger down, and the bar and the tab bar come back as it goes
      if (stage?.mode === 'now' && scene.el === stage.el && (dy > 0 || scene.p < 1)) { scene.tw?.kill(); sceneAt(stage.el, 1 - Math.max(0, dy) / scene.span); }
    },
    onEnd: (dx, dy, axis, vx, vy) => {
      const p = sheet; sheet = null;
      if (!p) {   // Now Playing: a swipe down closes it, a swipe up opens Up next (with or without a hold first)
        if (stage?.mode !== 'now') return;
        const moved = scene.el === stage.el && scene.p < 1;
        if (axis !== 'cancel' && (dy > 90 || vy > 700)) { requestClose(); return; }
        if (moved) { const el = stage.el; sceneTo(el, 1, () => sceneSettled(el), true); }
        if (axis !== 'cancel' && (dy < -70 || vy < -600)) { sfx('open'); openQueue(); }
        return;
      }
      if (axis !== 'cancel' && (dy > 110 || vy > 700)) requestClose();
      else sheetY(0, axis === 'cancel' ? 0.3 : 0.45);
    },
  });
  let st = null;
  el.addEventListener('pointerdown', e => {
    clearTimeout(st?.timer); st = null;
    if (!isMobile.matches || e.pointerType === 'mouse' || stage?.mode !== 'now' || !e.target.closest('.top, .np') || e.target.closest('input, textarea')) return;
    st = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, last: e.clientY, lt: performance.now(), v: 0 };
    st.timer = setTimeout(() => {
      if (!st) return;
      st.on = true;
      feel('long');
      try { el.setPointerCapture(st.id); } catch {}
    }, SHEET_HOLD);
  }, true);
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    if (!st.on) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) { clearTimeout(st.timer); st = null; } return; }
    const now = performance.now();
    st.v = (e.clientY - st.last) / Math.max(1, now - st.lt) * 1000; st.last = e.clientY; st.lt = now;
    e.stopPropagation();
  }, true);
  const end = e => {
    if (!st || e.pointerId !== st.id) return;
    clearTimeout(st.timer);
    const s0 = st; st = null;
    if (!s0.on) return;
    el.dataset.dragged = Date.now();   // the lift after a hold is never a tap on a button
    if (e.type === 'pointercancel' || stage?.mode !== 'now') return;
    const dy = e.clientY - s0.y;
    if (dy < -60 || s0.v < -600) { sfx('open'); openQueue(); }
    else if (dy > 80 || s0.v > 700) requestClose();
  };
  el.addEventListener('pointerup', end, true);
  el.addEventListener('pointercancel', end, true);
}

// ---------- Up next ----------
let queuePanel = null;
const QUEUE_STEP = 40;
let queueShown = QUEUE_STEP, pastShown = QUEUE_STEP, queueAt = '';
function openQueue() {
  const { el } = panel(`<div class="grab"></div>
    <div class="eyebrow">Up next</div>
    <h2 class="s">Queue</h2>
    <div class="q"></div>
    <div class="foot"><button class="textlink" data-clear>Clear up next</button><button class="textlink" data-close>Close</button></div>`, 'queue');
  queuePanel = el;
  queueShown = pastShown = QUEUE_STEP; queueAt = '';
  drawQueue();
  el.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { sfx('tap'); removeAt(+rm.dataset.rm); return; }
    const go = e.target.closest('[data-go]');
    if (go) { sfx('play'); jumpTo(+go.dataset.go); return; }
    if (e.target.closest('[data-clear]')) { sfx('tap'); clearUpNext(); }
    if (e.target.closest('[data-qpast]')) { sfx('tap'); const q = $('.q', el), h = q.scrollHeight - q.scrollTop; pastShown += QUEUE_STEP; drawQueue(); q.scrollTop = q.scrollHeight - h; return; }
    if (e.target.closest('[data-qmore]')) { sfx('tap'); queueShown += QUEUE_STEP; drawQueue(); }
  });
}

function drawQueue() {
  const el = queuePanel;
  if (!el?.isConnected) { queuePanel = null; return; }
  const q = $('.q', el);
  const cur = player.current();
  // The whole queue stays in view: songs before this one are dimmed (played), the one playing and the one right
  // after it are not, and the ones further on are dimmed until it is their turn.
  const soon = upNextIndex();
  const item = (t, i, now) => {
    const past = i < player.index;
    const a = lib.albumMap.get(t.albumKey);
    return `<div class="qi${now ? ' now' : past ? ' past' : ''}${now || i === soon ? '' : ' dim'}" data-qi="${i}">
      ${now || past ? '<span class="qh still"></span>' : `<span class="qh" aria-label="Drag to reorder">${icon.grip()}</span>`}
      <button class="qt" ${now ? '' : `data-go="${i}"`}>${cover(a)}<span class="tt"><span>${esc(t.title)}</span><small>${esc(t.artist)}</small></span></button>
      ${now ? '<span class="qnow">Playing</span>' : `<button class="ib" data-rm="${i}" aria-label="Remove">${icon.x()}</button>`}
    </div>`;
  };
  // Only the next stretch is drawn: a whole library queued (thousands of songs, each with artwork and a
  // drag handle) made the panel slow to open and to scroll. More is drawn when asked for.
  const left = player.queue.length - player.index - 1;
  const shown = Math.min(left, queueShown);
  const upcoming = player.queue.slice(player.index + 1, player.index + 1 + shown).map((id, k) => [lib.tracks.get(id), player.index + 1 + k]).filter(([t]) => t);
  const from = Math.max(0, player.index - pastShown);
  const past = player.queue.slice(from, Math.max(0, player.index)).map((id, k) => [lib.tracks.get(id), from + k]).filter(([t]) => t);
  const top = q.scrollTop;
  q.innerHTML = (from > 0 ? `<button class="textlink qmore" data-qpast>Show ${Math.min(QUEUE_STEP, from)} earlier</button>` : '')
    + past.map(([t, i]) => item(t, i, false)).join('')
    + (cur ? item(cur, player.index, true) : '')
    + (upcoming.length ? upcoming.map(([t, i]) => item(t, i, false)).join('') : '<p class="hint">Nothing after this song. Use the queue button on any song to add it.</p>')
    + (left > shown ? `<button class="textlink qmore" data-qmore>Show ${Math.min(QUEUE_STEP, left - shown)} more · ${plural(left, 'song')} in all</button>` : '');
  hydrateCovers(q);
  // opened, or on to another song: the song playing now sits near the top with the last one just above it
  if (queueAt !== player.index + '|' + cur?.id) {
    queueAt = player.index + '|' + cur?.id;
    const now = $('.qi.now', q), prev = now?.previousElementSibling;
    q.scrollTop = now ? now.offsetTop - q.offsetTop - (prev ? prev.offsetHeight + 4 : 0) : 0;
  } else q.scrollTop = top;
  // drag a handle to reorder
  for (const h of $$('.qh:not(.still)', q)) {
    const row = h.closest('.qi');
    drag(h, {
      onStart: axis => axis === 'y',
      onMove: (dx, dy) => { gsap.set(row, { y: dy, zIndex: 2, boxShadow: '0 8px 24px rgba(0,0,0,.35)' }); },
      onEnd: (dx, dy) => {
        const from = +row.dataset.qi;
        const rows = $$('.qi:not(.now):not(.past)', q);
        const hgt = row.offsetHeight || 60;
        const steps = Math.round(dy / hgt);
        const pos = rows.indexOf(row);
        const target = Math.max(0, Math.min(rows.length - 1, pos + steps));
        gsap.set(row, { clearProps: 'all' });
        if (target !== pos) { sfx('soft'); moveItem(from, +rows[target].dataset.qi); }
      },
    });
  }
}
player.addEventListener('queue', drawQueue);
player.addEventListener('modes', drawQueue);
player.addEventListener('track', drawQueue);

// ---------- phone search: a full screen of its own ----------
function playTrack(t) {
  const a = lib.albumMap.get(t.albumKey);
  if (a) playAlbum(a, a.tracks.indexOf(t)); else playQueue([t.id], 0);
}
function openSearchSheet() {
  const el = document.createElement('div');
  el.className = 'msheet';
  el.innerHTML = `<div class="mtop"><button class="ib" data-close aria-label="Back">${icon.left(20)}</button>
    <label class="search">${icon.search()}<input type="search" placeholder="Search songs and folders" aria-label="Search songs and folders" autocomplete="off" spellcheck="false"></label></div>
    <div class="mcount"></div><div class="mres"></div>`;
  layer.appendChild(el);
  const close = () => gsap.to(el, { autoAlpha: 0, y: 12, duration: 0.35, ease: 'drift', onComplete: () => el.remove() });
  pushLayer(close);
  gsap.fromTo(el, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.5 });
  const input = $('input', el), out = $('.mres', el), count = $('.mcount', el);
  let items = [], folders = [];
  const draw = () => {
    items = search(input.value, 40);
    folders = input.value.trim() ? searchAll(input.value, { artists: 0, albums: 0, folders: 3, songs: 0 }).folders : [];
    const q = input.value.trim();
    count.innerHTML = q ? `<span>${plural(items.length, 'song')}${folders.length ? ' · ' + plural(folders.length, 'folder') : ''}</span><span>Tap one and it plays</span>` : '<span>Title, artist, album or folder. Romaji works too.</span>';
    out.innerHTML = folders.map((f, i) => `<button class="sr-row" data-mf="${i}"><span class="cover srf">${icon.folders(20)}</span><span class="tt"><span>${esc(f.name)}</span><small>Folder${f.parent ? ' · ' + esc(f.parent) : ''} · ${plural(f.tracks.length, 'song')}</small></span></button>`).join('')
      + items.map((t, i) => `<button class="sr-row" data-sr="${i}">${cover(lib.albumMap.get(t.albumKey))}<span class="tt"><span>${esc(t.title)}</span><small>${esc(t.artist)} · ${esc(t.album)}</small></span><span class="d num">${t.duration ? fmt(t.duration) : '–'}</span></button>`).join('');
    hydrateCovers(out);
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && items[0]) { sfx('play'); playTrack(items[0]); requestClose(); } });
  el.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { requestClose(); return; }
    const mf = e.target.closest('[data-mf]');
    if (mf) { sfx('nav'); const f = folders[+mf.dataset.mf]; input.blur(); requestClose(); setTimeout(() => goToFolder(f.dir), 380); return; }
    const b = e.target.closest('[data-sr]');
    if (b) { sfx('play'); playTrack(items[+b.dataset.sr]); input.blur(); requestClose(); }
  });
  // hold a song or a folder (or right-click it): the same menu as everywhere else, Add to playlist… included.
  // Going somewhere from it closes the search first.
  el.addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-sr], [data-mf]');
    if (!b) return;
    e.preventDefault();
    input.blur();
    const it = b.dataset.sr != null ? { kind: 'song', t: items[+b.dataset.sr] } : { kind: 'folder', f: folders[+b.dataset.mf] };
    openItemMenu(it, e.clientX, e.clientY, null, { leaving: true });
  });
  draw();
  setTimeout(() => input.focus(), 250);
}

// =====================================================================
// Folio Engine panels: find lyrics, song info
// =====================================================================
function panel(html, cls = '') {
  const el = document.createElement('div');
  el.className = 'modal ' + cls;
  el.innerHTML = `<div class="panel wide" role="dialog">${html.includes('class="grab"') ? '' : '<div class="grab"></div>'}${html}</div>`;
  layer.appendChild(el);
  const box = $('.panel', el);
  // Phones: the panel is a sheet that comes up from the bottom edge and goes back down, like Lyrics
  const sheet = isMobile.matches && !!Element.prototype.animate;
  // the dimming behind it is a layer of its own, so only that fades: the panel itself stays solid and
  // just slides, the way the Lyrics sheet does (fading the whole panel made the phone blend it every frame)
  let scrim = null;
  if (sheet) { el.classList.add('sheeted'); scrim = document.createElement('div'); scrim.className = 'scrim'; el.prepend(scrim); }
  const what = cls === 'queue' ? 'Up next' : cls === 'info' ? 'Info' : 'Panel';
  const close = sheet
    ? () => {
      measure(`${what} close`, 340);
      el.style.pointerEvents = 'none';
      scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340, easing: CSS_EASE.drift, fill: 'forwards' });
      glideY(box, box.offsetHeight + 24, 0.34, 'power2.in', () => el.remove());
    }
    : () => gsap.to(el, { autoAlpha: 0, duration: 0.35, ease: 'drift', onComplete: () => el.remove() });
  pushLayer(close);
  // a tap beside the panel closes it (not the tap or swipe that opened it, whose click can land a moment later)
  const opened = performance.now();
  el.addEventListener('click', e => { if (((e.target === el || e.target === scrim) && performance.now() - opened > 350) || e.target.closest('[data-close]')) { sfx('close'); requestClose(); } });
  sheetDrag(el);
  if (sheet) {
    gsap.set(box, { y: box.offsetHeight + 24 });
    scrim.style.opacity = '0';
    afterPaint(() => {
      if (!el.isConnected || el.style.pointerEvents === 'none') return;
      measure(`${what} open`, 500);
      scrim.style.opacity = '';
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: CSS_EASE.cozy });
      glideY(box, 0, 0.5, 'cozy', () => gsap.set(box, { clearProps: 'transform' }));
    });
  } else gsap.timeline().fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45 }).from(box, { y: 18, duration: 0.8 }, 0);
  sfx('open');
  return { el, close: () => requestClose() };
}

function openFind(t, mode = 'search') {
  const { el, close } = panel(`
    <div class="eyebrow">Folio Engine</div>
    <h2 class="s">Lyric editor</h2>
    <label class="search big">${icon.search()}<input value="${esc(t.title + '  ' + t.artist)}" aria-label="Title and artist" spellcheck="false"></label>
    <div class="hint">${icon.globe()}Only title, artist and length leave this device</div>
    <div class="results"></div>
    <div class="paste" hidden><textarea spellcheck="false" placeholder="Paste lyrics. Lines like [01:23.45] make them synced."></textarea><button class="btn sm" data-savepaste>Save</button></div>
    <div class="foot"><button class="textlink" data-pastemode>Paste lyrics</button><button class="textlink" data-lrc>Load a .lrc file</button>${stage?.track.id === t.id && lyr.lyrics ? '<button class="textlink danger" data-dropl>Remove lyrics</button>' : ''}<span class="sp"></span><button class="textlink" data-close>Close</button></div>`, 'find');
  const input = $('input', el), out = $('.results', el);
  let found = [];
  const saved = async (raw, source, ref) => {
    await saveLyrics(t, raw, source, ref);
    sfx('done');
    close();
    if (stage?.track.id === t.id) refreshLyrics(false);
    intoFiles([t.id], 'Lyrics saved');
  };
  const draw = () => {
    out.innerHTML = found.length ? found.map((r, i) => `<div class="hit${i === 0 ? ' first' : ''}">
        <div class="hrow"><span class="ht">${esc(r.title)}</span><span class="tag${r.synced ? ' on' : ''}">${r.synced ? 'Synced' : 'Plain'}</span></div>
        <div class="hm">${esc(r.artist)}${r.album ? ' · ' + esc(r.album) : ''} · <span class="mo">${fmt(r.duration)}</span> <span class="${Math.abs(r.diff ?? 99) <= 2 ? 'same' : ''}">${r.diff == null ? '' : Math.abs(r.diff) <= 2 ? 'Same length' : (r.diff > 0 ? '+' : '') + r.diff + ' s'}</span></div>
        <div class="hp" data-pv="${i}">${preview(r.raw).map(esc).join('<br>')}</div>
        <div class="ha"><button class="btn ${i === 0 ? '' : 'ghost '}sm" data-pick="${i}">${i === 0 ? 'Save' : 'Preview'}</button></div>
      </div>`).join('') : '';
    gsap.from($$('.hit', out), { autoAlpha: 0, y: 10, stagger: 0.05, duration: 0.6 });
  };
  const run = async () => {
    out.innerHTML = '<div class="hint">Searching LRCLIB…</div>';
    try {
      found = await findOnline(input.value.trim(), t);
      if (!found.length) { out.innerHTML = '<div class="hint">Nothing found. Try fewer words, or paste the lyrics.</div>'; return; }
      draw();
    } catch (err) {
      out.innerHTML = `<div class="hint">${err.message === 'offline' ? 'You are offline. Finding lyrics needs the internet; everything else works without it.' : 'LRCLIB did not answer. Try again in a moment.'}</div>`;
    }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); } if (e.key === 'Escape') close(); });
  el.addEventListener('click', async e => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const r = found[+pick.dataset.pick];
      if (pick.textContent === 'Preview') {
        const pv = pick.closest('.hit')?.querySelector('[data-pv]');
        if (!pv) return;
        pv.innerHTML = r.raw.replace(/\[[^\]]*\]/g, '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 10).map(esc).join('<br>');
        pick.textContent = 'Save';
        sfx('tap');
      } else saved(r.raw, 'lrclib', r.id);
    }
    if (e.target.closest('[data-dropl]')) { close(); removeSongLyrics(); return; }
    if (e.target.closest('[data-pastemode]')) { $('.paste', el).hidden = false; out.hidden = true; $('textarea', el).focus(); sfx('tap'); }
    if (e.target.closest('[data-savepaste]')) { const v = $('textarea', el).value.trim(); if (v) saved(v, 'paste'); }
    if (e.target.closest('[data-lrc]')) { const f = await pickOne('.lrc,.txt,text/plain'); if (f) saved(await f.text(), 'lrc-file'); }
  });
  if (mode === 'paste') { $('.paste', el).hidden = false; out.hidden = true; $('textarea', el).value = t.__raw || ''; }
  else run();
}

// The song's own facts from its tags: when it came out, who wrote it, its label and so on (only those it has)
const released = d => {
  const m = String(d || '').match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
  if (!m) return '';
  if (!m[2]) return m[1];
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1)));
  return dt.toLocaleDateString('en-GB', m[3] ? { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
function songRows(t, a, row) {
  const names = splitArtists(t.artist);
  const rows = [
    ['Released', released(t.date || t.year)],
    [names.length > 1 ? 'Artists' : 'Artist', names.length > 1 ? names.map(esc).join(', ') : ''],
    ['Album artist', t.albumArtist && t.albumArtist !== t.artist ? esc(t.albumArtist) : ''],
    ['Track', t.track ? `${t.track}${a?.tracks.length > 1 ? ` of ${a.tracks.length}` : ''}${t.disc > 1 ? ` · disc ${t.disc}` : ''}` : ''],
    ['Genre', t.genre ? esc(t.genre) : ''],
    ['Composer', t.composer ? esc(t.composer) : ''],
    ['Label', t.label ? esc(t.label) : ''],
    ['Copyright', t.copyright ? esc(t.copyright) : ''],
    ['Tempo', t.bpm ? `${t.bpm} BPM` : ''],
    ['ISRC', t.isrc ? `<span class="mo">${esc(t.isrc)}</span>` : ''],
  ].filter(r => r[1]);
  return rows.length ? `<div class="eyebrow">Song</div>${rows.map(([k, v]) => row(k, v)).join('')}` : '';
}
async function openInfo(t) {
  const r = await resolveLyrics(t);
  const copies = lib.copies.get(t.id) || [];
  const lang = r.lyrics ? lyricLang(r.lyrics.lines.map(l => l.text).join('\n')) : null;
  const row = (k, v, cls = '') => `<div class="irow"><span>${k}</span><span class="${cls}">${v}</span></div>`;
  const a = lib.albumMap.get(t.albumKey);
  const { el, close } = panel(`
    <div class="ihead">${cover(a)}<div><h2 class="s">${esc(t.title)}</h2><div class="muted">${esc(t.artist)} · ${esc(t.album)}</div></div></div>
    ${songRows(t, a, row)}
    <div class="eyebrow">File</div>
    ${row('Format', esc(t.format))}
    ${row('Resolution', [t.bitDepth && t.bitDepth + '-bit', t.sampleRate && khz(t.sampleRate) + ' kHz'].filter(Boolean).join(' · ') || '—', hiRes(t) ? 'accent' : '')}
    ${row('Length', fmt(t.duration))}
    ${row('Size', t.size ? (t.size / 1e6).toFixed(1) + ' MB' : '—')}
    ${row('Location', esc((t.src === 'root' ? lib.rootName + '/' : '') + (t.path || []).join('/')), 'mo')}
    <div class="eyebrow">Folio Engine</div>
    ${row('Lyrics', r.source ? esc(sourceText(r)) : 'None yet')}
    ${row('Latin letters', lang && LANGS[lang] ? `${LANGS[lang].name} · ${LANGS[lang].system}` : 'Not needed')}
    ${row('Duplicates', copies.length ? `${plural(copies.length, 'copy')} hidden · ${copies.map(c => esc(c.format + (res(c) ? ' ' + res(c) : ''))).join(', ')}`.replace('copys', 'copies') : 'None')}
    ${row('Played', plural(player.plays[t.id] || 0, 'time'))}
    <div class="iact"><button class="btn ghost sm" data-find>Find lyrics${r.source ? ' again' : ''}</button><button class="btn ghost sm" data-edit>Edit lyrics</button>${r.saved ? '<button class="btn ghost sm" data-remove>Remove saved lyrics</button>' : ''}<button class="textlink" data-close>Close</button></div>`, 'info');
  hydrateCovers(el);
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-find]')) { close(); openFind(t); }
    if (e.target.closest('[data-edit]')) { close(); openFind(Object.assign(Object.create(t), { __raw: r.saved?.raw || t.lyrics || '' }), 'paste'); }
    if (e.target.closest('[data-remove]')) { await removeLyrics(t); sfx('tap'); toast('Saved lyrics removed'); close(); if (stage?.track.id === t.id) refreshLyrics(false); }
  });
}

// =====================================================================
// End of album (the peak at the end)
// =====================================================================
function showEnd(album) {
  if (!album || !shellReady) return;
  const plays = player.plays;
  const best = album.tracks.map((t, i) => ({ t, i, n: plays[t.id] || 0 }))
    .sort((x, y) => y.n - x.n || ((y.t.bitDepth || 0) * (y.t.sampleRate || 0)) - ((x.t.bitDepth || 0) * (x.t.sampleRate || 0)) || x.i - y.i)[0];
  const others = Object.keys(player.progress).filter(k => k !== album.key && lib.albumMap.has(k)).map(k => lib.albumMap.get(k));
  for (let step = 1; others.length < 3 && step < lib.albums.length; step++) {
    const a = lib.albums[(album.index - 1 + step) % lib.albums.length];
    if (a && a.key !== album.key && !others.includes(a)) others.push(a);
  }
  const words = `That was ${album.title}.`.split(' ');
  const m = mins(album.duration);
  const el = document.createElement('div');
  el.className = 'end';
  el.innerHTML = `
    <button class="ib close textlink">${icon.down()}Close</button>
    <div class="center">
      <div class="eyebrow">End of album</div>
      <h1 class="s">${words.map(w => `<span class="w">${esc(w)}</span>`).join(' ')}</h1>
      <div class="stats num"><span>${plural(album.tracks.length, 'track')}</span><span>${plural(m, 'minute')}</span>${best ? `<span>Best moment: <b>Track ${pad2(best.t.track || best.i + 1)}${res(best.t) ? ', ' + res(best.t) : ''}</b></span>` : ''}</div>
      <button class="btn" data-again>Play it again</button>
      ${others.length ? `<div class="eyebrow try">Or try next</div>
      <div class="next">${others.slice(0, 3).map(a => `<button class="card" data-next="${esc(a.key)}">${cover(a)}<div class="t">${esc(a.title)}</div></button>`).join('')}</div>` : ''}
    </div>`;
  layer.appendChild(el);
  hydrateCovers(el);
  sfx('chime');
  const close = () => gsap.to(el, { autoAlpha: 0, duration: 0.6, ease: 'drift', onComplete: () => { el.remove(); if (route() === 'home') refreshView(); } });
  pushLayer(close);
  // phones: pull the screen down to close it, like Now Playing
  drag(el, {
    filter: e => isMobile.matches && !e.target.closest('button, a, .card'),
    onStart: axis => axis === 'y',
    onMove: (dx, dy) => gsap.set(el, { y: Math.max(0, dy) }),
    onEnd: (dx, dy, axis, vx, vy) => {
      if (dy > 110 || vy > 700) { sfx('close'); requestClose(); }
      else gsap.to(el, { y: 0, duration: 0.5 });
    },
  });
  gsap.timeline()
    .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 1, ease: 'drift' })
    .from($('.eyebrow', el), { autoAlpha: 0, y: 8, duration: 1 }, 0.3)
    .from($$('h1 .w', el), { autoAlpha: 0, y: 30, rotation: 2, stagger: 0.12, duration: 1.4 }, 0.45)
    .from($$('.stats span', el), { autoAlpha: 0, y: 10, stagger: 0.12, duration: 1 }, 1)
    .from($('[data-again]', el), { autoAlpha: 0, y: 10, duration: 1 }, 1.3)
    .from($$('.try, .next .card', el), { autoAlpha: 0, y: 18, stagger: 0.1, duration: 1.1 }, 1.5);
  el.addEventListener('click', e => {
    if (e.target.closest('.close')) { sfx('close'); requestClose(); return; }
    if (e.target.closest('[data-again]')) { sfx('play'); playAlbum(album, 0); requestClose(); return; }
    const n = e.target.closest('[data-next]');
    if (n) { sfx('play'); const a = lib.albumMap.get(n.dataset.next); const p = player.progress[a.key]; playAlbum(a, p?.i || 0, p?.pos || 0); requestClose(); }
  });
}

// =====================================================================
// Player events
// =====================================================================
player.addEventListener('track', () => { updateDock(); updateTrackHighlights(); refreshStageTrack(); refreshConcertTrack(); refreshLyrics(); lastSec = -1; kick(); });
// Folio Engine keeps what you listen to, for Yourself on Home (only on this device)
player.addEventListener('track', () => listens.begin(player.current()));
setInterval(() => listens.tick(player.playing()), 1000);
addEventListener('pagehide', () => listens.flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) listens.flush(); });
player.addEventListener('state', () => { syncPP(); updateDock(); kick(); });
player.addEventListener('seek', kick);
// The album ended: whatever covers the page (ImConcert, Lyrics, Now Playing) steps aside, then End of album
player.addEventListener('albumend', e => {
  const n = (concertUI ? 1 : 0) + (stage ? (stage.mode === 'lyrics' ? 2 : 1) : 0);
  if (n) requestClose(n);
  setTimeout(() => showEnd(e.detail), n ? 800 : 0);
});
player.addEventListener('error', e => {
  const r = e.detail?.reason;
  sfx('error');
  if ((r === 'permission' || r === 'file') && lib.needsFolder) { toast(`Choose ${lib.rootName} again so Firefox can play it`, 'Choose', chooseAgain); return; }
  if (r === 'permission') toast('FolioPlayer needs to see your music folder again.', 'Allow', async () => { if (await permission(lib.root, true) === 'granted') { folderState = 'granted'; renderMeta(); play(); } });
  else if (r === 'file') toast('This file could not be opened. It may have moved.');
  else if (r === 'decode') {
    const name = e.detail?.track?.title ? `“${e.detail.track.title}”` : 'This song';
    toast(`${name} could not be played ${NATIVE ? 'on this phone' : 'here'}${e.detail?.code ? ` (code ${e.detail.code})` : ''}. Skipping to the next one.`);
  }
});

// keyboard
document.addEventListener('keydown', e => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'Escape') { if (stage?.el.classList.contains('immersive') && !$('.modal')) { setImmersive(false); return; } requestClose(); return; }
  if (!shellReady) return;
  if ((e.key === '/' || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) && !stage) { e.preventDefault(); $('.search input')?.focus(); return; }
  if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); if (player.current()) { sfx(player.playing() ? 'pause' : 'play'); toggle(); } }
  if (e.key === 'ArrowRight' && !e.target.closest?.('.wave')) { e.shiftKey ? next() : seek(player.time() + 10); }
  if (e.key === 'ArrowLeft' && !e.target.closest?.('.wave')) { e.shiftKey ? prev() : seek(player.time() - 10); }
  if (e.key.toLowerCase() === 'l' && !e.metaKey && !e.ctrlKey) { if (stage) toggleLyrics(); else openStage('lyrics'); }
});

// drag and drop
let dropEl = null, dragDepth = 0;
window.addEventListener('dragenter', e => {
  if (!settings.drop || !shellReady || !e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  if (dragDepth++ === 0) {
    dropEl = document.createElement('div');
    dropEl.className = 'drop';
    dropEl.innerHTML = '<div class="s">Drop to add</div>';
    document.body.appendChild(dropEl);
    gsap.fromTo(dropEl, { autoAlpha: 0, scale: 0.985 }, { autoAlpha: 1, scale: 1, duration: 0.5 });
  }
});
window.addEventListener('dragover', e => { if (settings.drop && shellReady) e.preventDefault(); });
const clearDrop = () => { dragDepth = 0; if (dropEl) { const d = dropEl; dropEl = null; gsap.to(d, { autoAlpha: 0, duration: 0.35, onComplete: () => d.remove() }); } };
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) clearDrop(); });
async function readEntries(dir, path, out = []) {
  const reader = dir.createReader();
  for (;;) {
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej)).catch(() => []);
    if (!batch.length) break;
    for (const en of batch) {
      if (en.name.startsWith('.')) continue;
      if (en.isDirectory) await readEntries(en, `${path}/${en.name}`, out);
      else out.push({ file: await new Promise((res, rej) => en.file(res, rej)), path: `${path}/${en.name}` });
    }
  }
  return out;
}
window.addEventListener('drop', async e => {
  if (!settings.drop || !shellReady) return;
  e.preventDefault();
  clearDrop();
  const items = [...(e.dataTransfer?.items || [])].filter(i => i.kind === 'file');
  const handles = await Promise.all(items.map(i => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null)));
  let dir = handles.find(h => h?.kind === 'directory');
  // Firefox: a dropped folder is read through the older entries API, for this session
  if (!dir && folderMode === 'session') {
    const entry = items.map(i => i.webkitGetAsEntry?.()).find(en => en?.isDirectory);
    if (entry) { const list = await readEntries(entry, entry.name); dir = list.length ? sessionRoot(list) : null; }
  }
  if (dir) {
    await setRoot(dir);
    folderState = 'granted';
    toast(`Reading ${dir.name}`);
    await backgroundScan();
    refreshView();
    sfx('done');
    return;
  }
  const files = handles.some(Boolean) ? handles.filter(h => h && isAudio(h.name)) : [...e.dataTransfer.files].filter(f => isAudio(f.name));
  await addAndAnnounce(files);
});

// opened from the OS ("Open with FolioPlayer")
let readyResolve;
const ready = new Promise(r => { readyResolve = r; });
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    if (!params.files?.length) return;
    await ready;
    await addFiles(params.files);
    if (!shellReady) { location.hash = '#/library'; renderShell(); } else refreshView();
    const names = new Set(params.files.map(h => h.name));
    const ids = lib.songs.filter(t => names.has(t.name)).map(t => t.id);
    if (ids.length) playQueue(ids, 0);
  });
}

// =====================================================================
// Boot
// =====================================================================
async function startApp() {
  if (appStarted) return;
  appStarted = true;
  appTheme();   // the site wore the default theme; the app wears the one chosen in it
  if (landingClean) { window.removeEventListener('hashchange', landingClean); landingClean = null; }
  if (isStandalone()) localStorage.setItem('folio.installed', '1');
  const seen = localStorage.getItem('folio.seen');
  localStorage.setItem('folio.seen', VERSION);
  if (NATIVE) phoneWhatsNew();
  else if (seen && newer(VERSION, seen)) {
    const list = RELEASES.filter(r => newer(r.version, seen));
    if (list.length) setTimeout(() => showWhatsNew(list, `Updated to v${VERSION}`), 1200);
  }
  lib.dedupe = settings.dedupe;
  await loadCached();
  await syncPlaylists().catch(() => {});
  refreshPacks().then(st => { if (st.zh) openPinyinIfPresent().then(() => setSearchRomanizer(romanizeText)); }).catch(() => {});
  if (lib.root) folderState = await permission(lib.root, false);
  else if (lib.needsFolder) folderState = 'session';
  if (!lib.tracks.size && !lib.root && !lib.needsFolder) {
    renderOnboard();
    readyResolve();
    return;
  }
  setSearchRomanizer(romanizeText);
  await restore();
  renderShell();
  readyResolve();
  setTimeout(() => checkAndroidUpdate().catch(() => {}), 4000);
  // kanji titles become searchable by romaji once the dictionary is on this device
  if (lib.songs.some(t => /[\u4e00-\u9fff]/.test(t.title + t.artist + t.album))) {
    dictionaryCached().then(ok => ok && (window.requestIdleCallback || setTimeout)(() => loadTokenizer().then(() => setSearchRomanizer(romanizeText)).catch(() => {}), { timeout: 4000 }));
  }
  if (lib.root && folderState === 'granted') backgroundScan().then(filesLater);
  files.finishCutOff().then(left => left && toast('A change to a song was cut off last time. FolioPlayer can finish it', 'Finish', () => files.finishCutOff(true).then(l => toast(l ? 'Not finished. The song may not play until it is' : 'Finished. The song is whole again')), { wait: true }));
  if (folderState === 'session') setTimeout(() => toast(`Firefox needs ${lib.rootName} chosen again before songs play`, 'Choose', chooseAgain, { wait: true }), 1400);
}

async function boot() {
  // No service worker inside the APK: an update ships as a new APK, and a cached shell would outlive it
  if (!NATIVE && 'serviceWorker' in navigator && location.protocol === 'https:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('/sw.js').then(reg => {
      // look for a new release whenever the app comes back to the front
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      // the download page has nothing to lose, so it simply reloads; the player asks first
      if (!appStarted) location.reload();
      else toast('A new version of FolioPlayer is ready.', 'Reload', () => location.reload(), { wait: true });
    }, { once: true });
  }
  Object.assign(settings, (await db.get('kv', 'settings').catch(() => null)) || {});
  // v2.2.3: Latin letters and translation became one Translate button
  if ('romaji' in settings) { if (settings.romaji) settings.translate = true; delete settings.romaji; }
  setSoundsEnabled(settings.sounds);
  setFades(settings.fades);
  if (settings.awake) keepAwake();
  setOption('replaygain', settings.replaygain);
  setOption('gapless', settings.gapless);
  // Android: the equaliser and ImConcert run in the phone's own player
  importState(settings.audio);
  if (NATIVE) sendEq();
  if (installed()) return startApp();
  renderLanding();
  readyResolve();
}

boot().catch(err => {
  console.error(err);
  app.innerHTML = `<div class="center"><h1 class="s" style="font-size:40px">Something went quiet.</h1><p class="muted" style="margin-top:12px">${esc(err.message)}</p></div>`;
});

// test hook
window.__folio = { lib, player, addFiles: addAndAnnounce, showEnd, renderShell: () => { location.hash = '#/library'; renderShell(); } };

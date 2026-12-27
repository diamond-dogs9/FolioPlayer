// Playback engine.
// Two decks (audio elements). The next song waits, loaded, on the idle deck and starts the moment
// the current one ends: a gapless workaround for the web. Each deck runs through its own
// ReplayGain and fade gain, so levelling and gentle fades never fight each other. Both decks then
// meet on one bus in FolioAudio (audio.js).
import { fileUrl, dropUrl } from '../FolioEngineM/music.js';
import { db } from './db.js';
import { lib, getFile, coverUrl } from './library.js';
import { readGain } from './meta.js';
import { audioCtx } from '../sounds.js';
import { cachedLoudness, loudness } from './peaks.js';
import { busIn } from './audio.js';
import { NATIVE_PLAYBACK as NP, native, onNativeState, onNativeError } from '../FolioEngineM/playback.js';

const opts = { fades: true, gapless: true, replaygain: true };
let saveTimer = 0;
let loadToken = 0;

function makeDeck() {
  const el = new Audio();
  el.preload = 'auto';
  return { el, url: '', id: null, src: null, rg: null, fade: null };
}
const decks = [makeDeck(), makeDeck()];
let cur = 0;
const deck = () => decks[cur];
const other = () => decks[1 - cur];

export const player = new EventTarget();
Object.assign(player, {
  queue: [],
  index: -1,
  context: null,     // { type: 'album', key } | null
  loaded: false,     // file attached to the current deck
  pendingSeek: 0,
  progress: {},      // albumKey -> { i, pos, at }
  plays: {},
  shuffle: false,
  repeat: 'off',     // 'off' | 'all' | 'one'
  get audio() { return deck().el; },
});

const emit = (type, detail) => player.dispatchEvent(new CustomEvent(type, { detail }));

function wire(d) {
  if (d.src) return;
  const c = audioCtx();
  d.src = c.createMediaElementSource(d.el);
  d.rg = c.createGain();
  d.fade = c.createGain();
  d.src.connect(d.rg).connect(d.fade).connect(busIn()); // FolioAudio: EQ, ImConcert, limiter (or straight through)
}

function ramp(d, to, seconds) {
  if (!d.fade) return Promise.resolve();
  const g = d.fade.gain;
  const now = audioCtx().currentTime;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  if (!opts.fades || seconds <= 0) { g.setValueAtTime(to, now); return Promise.resolve(); }
  g.setTargetAtTime(to, now, seconds / 3.2); // slow-in: unhurried, never clicks
  return new Promise(r => setTimeout(r, seconds * 1000));
}

export function setOption(key, value) {
  opts[key] = value;
  if (NP) { if (key === 'replaygain' && nat.sent) syncNative(); return; }
  if (key === 'replaygain') applyGain(deck(), player.current());
  if (key === 'gapless' && !value) release(other());
}
export const setFades = v => setOption('fades', v);

player.current = () => lib.tracks.get(player.queue[player.index]) || null;
player.playing = () => (NP ? native.playing() : !deck().el.paused && !deck().el.ended);
player.time = () => (player.loaded ? (NP ? native.time() : deck().el.currentTime) : player.pendingSeek) || 0;
player.duration = () => {
  if (NP) return (player.loaded && native.duration()) || player.current()?.duration || 0;
  return player.loaded && Number.isFinite(deck().el.duration) ? deck().el.duration : player.current()?.duration || 0;
};

// ---------- ReplayGain ----------
// Album gain while an album plays in order, track gain otherwise; never louder than the peak allows.
async function loadGain(t, file) {
  if (t.rg !== undefined) return t.rg;
  t.rg = await readGain(file).catch(() => null);
  return t.rg;
}
function gainLin(t) {
  let db_ = 0, peak = 0;
  const rg = t?.rg;
  if (opts.replaygain && rg && (rg.track != null || rg.album != null)) {
    const album = player.context?.type === 'album' && rg.album != null;
    db_ = album ? rg.album : rg.track ?? rg.album ?? 0;
    peak = album ? rg.albumPeak || rg.trackPeak : rg.trackPeak || rg.albumPeak;
  } else if (opts.replaygain && t?.autoGain != null) {
    db_ = t.autoGain; // measured by Folio for songs without ReplayGain tags
  }
  let lin = Math.pow(10, db_ / 20);
  if (peak > 0) lin = Math.min(lin, 1 / peak);
  return lin;
}
function applyGain(d, t, glide = false) {
  if (!d.rg) return;
  const lin = gainLin(t);
  const now = audioCtx().currentTime;
  d.rg.gain.cancelScheduledValues(now);
  if (glide) d.rg.gain.setTargetAtTime(lin, now, 0.6); // a late measurement eases in, never jumps
  else d.rg.gain.setValueAtTime(lin, now);
}

// Songs without ReplayGain tags: measure how loud the song is (from the same decode as the waveform)
// and bring it to a common level. Quieter songs get at most +6 dB so nothing clips; loud ones come down.
const TARGET_RMS = 0.12; // about -18 dBFS
function gainFromRms(rms) {
  if (!rms?.length) return null;
  const sorted = rms.filter(x => x > 0.002).sort((a, b) => a - b);
  if (!sorted.length) return null;
  // ignore the quietest quarter (intros, fades, silence) so a quiet start does not count as a quiet song
  const body = sorted.slice(Math.floor(sorted.length * 0.25));
  const level = Math.sqrt(body.reduce((s, x) => s + x * x, 0) / body.length);
  return Math.max(-12, Math.min(6, 20 * Math.log10(TARGET_RMS / level)));
}
async function autoLevel(d, t) {
  if (!t || t.autoGain !== undefined) return;
  const cached = await cachedLoudness(t).catch(() => null);
  if (cached) { t.autoGain = gainFromRms(cached); return; }
  t.autoGain = null;
  // measure in the background; the gain eases in when it is ready
  loudness(t).then(rms => {
    t.autoGain = gainFromRms(rms);
    if (d.id === t.id) applyGain(d, t, true);
  });
}

// ---------- loading ----------
async function load(d, t, request) {
  const file = await getFile(t, request).catch(() => null);
  if (!file) return false;
  dropUrl(d.url);
  d.url = fileUrl(file);
  d.id = t.id;
  d.el.src = d.url;
  await loadGain(t, file);
  if (!t.rg || (t.rg.track == null && t.rg.album == null)) await autoLevel(d, t);
  // the file may have finished loading while the gain was read: then there is nothing to wait for
  if (d.el.readyState < 1) await new Promise(res => {
    const ok = () => { d.el.removeEventListener('loadedmetadata', ok); d.el.removeEventListener('error', ok); res(); };
    d.el.addEventListener('loadedmetadata', ok);
    d.el.addEventListener('error', ok);
    setTimeout(ok, 4000);
  });
  // durations not known at scan time (some formats) are filled in on first play
  if (!t.duration && Number.isFinite(d.el.duration)) { t.duration = d.el.duration; db.set('tracks', t.id, t); }
  return true;
}

function release(d) { if (d !== deck()) empty(d); }
function empty(d) {
  d.el.pause();
  d.el.removeAttribute('src');
  d.el.load();
  dropUrl(d.url);
  d.url = '';
  d.id = null;
}

async function attach(t, request) {
  const token = ++loadToken;
  const d = deck();
  const ok = await load(d, t, request);
  if (token !== loadToken) return false;
  player.loaded = ok;
  if (!ok) return false;
  if (player.pendingSeek) { d.el.currentTime = Math.min(player.pendingSeek, d.el.duration || player.pendingSeek); player.pendingSeek = 0; }
  return true;
}

async function startTrack(i, { autoplay = true, at = 0, request = true, fade = true } = {}) {
  if (i < 0 || i >= player.queue.length) return;
  if (NP) return startNative(i, { autoplay, at });
  const wasPlaying = player.playing();
  if (wasPlaying && fade) await ramp(deck(), 0, 0.28);
  player.index = i;
  player.pendingSeek = at;
  player.loaded = false;
  deck().el.pause();
  release(other());
  emit('track', player.current());
  updateSession();
  const ok = await attach(player.current(), request);
  if (!ok) { emit('state'); if (autoplay) emit('error', { reason: 'file' }); return; }
  if (autoplay) await play(fade && wasPlaying ? 0.55 : 0.7);
  else emit('state');
  persist();
}

export async function play(fadeIn = 0.7) {
  const t = player.current();
  if (!t) return;
  if (NP) return playNative();
  const d = deck();
  wire(d);
  const c = audioCtx();
  // Firefox can leave resume() pending when it blocks sound; the song still starts and the sound follows when allowed
  if (c.state === 'suspended') await Promise.race([c.resume(), new Promise(r => setTimeout(r, 800))]);
  if (!player.loaded) {
    const ok = await attach(t, true);
    if (!ok) { emit('error', { reason: 'permission' }); return; }
  }
  applyGain(d, t);
  d.fade.gain.cancelScheduledValues(c.currentTime);
  d.fade.gain.setValueAtTime(opts.fades ? 0 : 1, c.currentTime);
  try { await d.el.play(); } catch (err) { emit('error', { reason: 'play', err }); return; }
  ramp(d, 1, fadeIn);
  emit('state');
}

export async function pause() {
  if (!player.playing()) return;
  if (NP) { await native.pause().catch(() => {}); persist(); emit('state'); return; }
  emit('state', { pausing: true });
  await ramp(deck(), 0, 0.38);
  deck().el.pause();
  persist();
  emit('state');
}

export const toggle = () => (player.playing() ? pause() : play());

export function playQueue(ids, index = 0, context = null, at = 0) {
  nat.sent = false; // a new queue: send it whole
  player.queue = ids.slice();
  player.context = context;
  if (player.shuffle) { unshuffled = ids.slice(); shuffleAround(index); index = 0; }
  emit('queue');
  return startTrack(index, { at });
}

export function playAlbum(album, index = 0, at = 0) {
  return playQueue(album.tracks.map(t => t.id), index, { type: 'album', key: album.key }, at);
}

// Where the queue goes after the current song: repeat one stays, repeat all wraps around
function nextIndex({ manual = false } = {}) {
  const n = player.queue.length;
  if (!n) return -1;
  if (player.repeat === 'one' && !manual) return player.index;
  if (player.index < n - 1) return player.index + 1;
  return player.repeat === 'all' || (manual && player.repeat === 'one') ? 0 : -1;
}

export function next() {
  const i = nextIndex({ manual: true });
  return i >= 0 ? startTrack(i) : null;
}

// ---------- shuffle and repeat ----------
let unshuffled = null; // the queue as it was before shuffle, to go back to
const mix = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// The song playing now stays first; everything else plays in a random order after it
function shuffleAround(index) {
  const cur = player.queue[index];
  player.queue = cur == null ? mix(player.queue.slice()) : [cur, ...mix(player.queue.filter((_, k) => k !== index))];
  player.index = cur == null ? -1 : 0;
}
export function setShuffle(on) {
  if (player.shuffle === on) return;
  player.shuffle = on;
  const id = player.queue[player.index];
  if (on) {
    unshuffled = player.queue.slice();
    shuffleAround(player.index);
  } else if (unshuffled) {
    const back = unshuffled.filter(x => player.queue.includes(x));
    player.queue.forEach(x => { if (!back.includes(x)) back.push(x); }); // songs added while shuffled stay
    player.queue = back;
    player.index = Math.max(0, back.indexOf(id));
    unshuffled = null;
  }
  saveModes();
  queueChanged();
}
export function setRepeat(mode) {
  player.repeat = ['off', 'all', 'one'].includes(mode) ? mode : 'off';
  if (NP) native.setRepeat(player.repeat).catch(() => {});
  if (other().id && other().id !== player.queue[nextIndex()]) release(other());
  saveModes();
  emit('modes');
}
const saveModes = () => db.set('kv', 'modes', { shuffle: player.shuffle, repeat: player.repeat });

export function prev() {
  if (player.time() > 3 || player.index === 0) { seek(0); return null; }
  return startTrack(player.index - 1);
}

export function seek(sec) {
  if (!player.current()) return;
  const d = player.duration();
  sec = Math.max(0, Math.min(d ? d - 0.05 : sec, sec));
  if (NP) {
    if (player.loaded) native.seek(sec).catch(() => {}); else player.pendingSeek = sec;
    emit('seek');
    return;
  }
  if (player.loaded) deck().el.currentTime = sec; else player.pendingSeek = sec;
  emit('seek');
  updatePosition();
}

// ---------- Up next ----------
function queueChanged() {
  if (NP && nat.sent) syncNative();
  if (other().id && other().id !== player.queue[nextIndex()]) release(other());
  emit('queue');
  persist();
}
export function playNext(id) {
  if (!player.current()) return playQueue([id], 0);
  player.queue.splice(player.index + 1, 0, id);
  queueChanged();
}
export function addToQueue(id) {
  if (!player.current()) return playQueue([id], 0);
  player.queue.push(id);
  queueChanged();
}
export function removeAt(i) {
  if (i === player.index || i < 0 || i >= player.queue.length) return;
  player.queue.splice(i, 1);
  if (i < player.index) player.index--;
  queueChanged();
}
export function moveItem(from, to) {
  if (from === to || from === player.index) return;
  const [id] = player.queue.splice(from, 1);
  player.queue.splice(to, 0, id);
  if (from < player.index && to >= player.index) player.index--;
  else if (from > player.index && to <= player.index) player.index++;
  queueChanged();
}
export const jumpTo = i => startTrack(i);
export function clearUpNext() {
  player.queue.splice(player.index + 1);
  queueChanged();
}

// Where the queue goes next by itself, as shown in Up next (repeat one still shows what Next would play)
export const upNextIndex = () => nextIndex({ manual: true });

// ---------- closing a song ----------
// The music stops, nothing is loaded and the queue is empty: the bar goes away. Answers what was there,
// so it can be brought back.
export async function closeSong() {
  const t = player.current();
  if (!t) return null;
  const was = { queue: player.queue.slice(), index: player.index, context: player.context, at: player.time(), playing: player.playing(), unshuffled };
  persist();
  if (was.playing && !NP) await ramp(deck(), 0, 0.28);
  if (player.current()?.id !== t.id) return null;      // another song was started meanwhile
  loadToken++;
  clearTimeout(handoff); handoff = 0;
  clearTimeout(saveTimer); saveTimer = 0;
  player.queue = []; player.index = -1; player.context = null; player.loaded = false; player.pendingSeek = 0;
  unshuffled = null; counted = '';
  if (NP) { nat.sent = false; nat.map = []; await native.stop().catch(() => {}); }
  else {
    for (const d of decks) empty(d);
    if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; }
  }
  await db.del('kv', 'state');
  emit('queue'); emit('track', null); emit('state');
  return was;
}
// Undo of closeSong: the same queue, at the same moment
export function reopen(was) {
  const ids = was.queue.filter(id => lib.tracks.has(id)), i = ids.indexOf(was.queue[was.index]);
  if (i < 0) return;
  nat.sent = false;
  player.queue = ids; player.context = was.context;
  unshuffled = was.unshuffled;
  emit('queue');
  return startTrack(i, { at: was.at, autoplay: was.playing, fade: false });
}
// ---------- the song's file ----------
// Can this song's file be changed or deleted now? Not while it is the song in the bar: the player reads
// from it. A song only waiting its turn is let go of first.
export async function freeFile(id) {
  if (player.current()?.id === id) return false;
  if (NP) {
    // the phone's player opens the next song about a minute early
    const left = player.duration() - player.time();
    return !(nat.sent && player.queue[nextIndex()] === id && left < 75);
  }
  if (other().id === id) empty(other());
  return true;
}
// A deleted song leaves the queue
export function dropFromQueue(id) {
  if (unshuffled) unshuffled = unshuffled.filter(x => x !== id);
  if (!player.queue.includes(id)) return;
  const cur = player.queue[player.index];
  player.queue = player.queue.filter(x => x !== id);
  player.index = player.queue.indexOf(cur);
  queueChanged();
}
// New tags: the notification and the media keys show them too, and the music carries on
export function refreshInfo(ids) {
  const t = player.current();
  if (!t) return;
  if (NP) {
    for (const id of ids) {
      const n = nat.map.findIndex(qi => player.queue[qi] === id), x = lib.tracks.get(id);
      if (n >= 0 && x) native.setInfo(n, x).catch(() => {});
    }
  } else if (ids.includes(t.id)) updateSession();
}

// ---------- gapless: prepare the next song, then hand over on time ----------
let handoff = 0;
async function prepareNext() {
  if (player.repeat === 'one') return; // the same song starts over in place
  const nextId = player.queue[nextIndex()];
  const o = other();
  if (!opts.gapless || !nextId || o.id === nextId) return;
  const t = lib.tracks.get(nextId);
  if (!t) return;
  o.id = nextId; // claim before awaiting so it is prepared once
  const ok = await load(o, t, false);
  if (!ok || o.id !== nextId) { if (o.id === nextId) o.id = null; return; }
  wire(o);
  o.el.currentTime = 0;
}

function handOver() {
  const o = other();
  const ni = nextIndex();
  const nextId = player.queue[ni];
  if (!opts.gapless || !nextId || o.id !== nextId || o.el.readyState < 3) return false;
  const t = lib.tracks.get(nextId);
  const c = audioCtx();
  applyGain(o, t);
  o.fade.gain.cancelScheduledValues(c.currentTime);
  o.fade.gain.setValueAtTime(1, c.currentTime);
  o.el.play().catch(() => {});
  const finished = player.current();
  cur = 1 - cur;
  player.index = ni;
  player.loaded = true;
  countPlay(finished);
  emit('track', player.current());
  endOfAlbum(finished);
  updateSession();
  emit('state');
  persist();
  return true;
}

function watchEnd(d) {
  if (d !== deck() || !opts.gapless || handoff) return;
  const left = d.el.duration - d.el.currentTime;
  if (!Number.isFinite(left)) return;
  if (left < 25) prepareNext();
  if (left < 0.4 && left > 0) {
    // timers drift a little; aim slightly early so the gap stays under a frame
    handoff = setTimeout(() => { handoff = 0; if (d === deck()) handOver(); }, Math.max(0, left * 1000 - 30));
  }
}

// ---------- events, for whichever deck is current ----------
let counted = '';
for (const d of decks) {
  d.el.addEventListener('ended', () => {
    if (d !== deck()) return; // the old deck finishing after a gapless hand-over
    countPlay(player.current());
    endOfAlbum(player.current());
    const ni = nextIndex();
    if (ni >= 0) startTrack(ni, { fade: false });
    else emit('state');
  });
  d.el.addEventListener('play', () => { if (d === deck()) emit('state'); });
  d.el.addEventListener('pause', () => { if (d === deck()) emit('state'); });
  d.el.addEventListener('error', () => { if (d === deck() && player.loaded) recover(d); });
  d.el.addEventListener('timeupdate', () => {
    if (d !== deck()) return;
    const t = player.current();
    if (!t) return;
    if (counted !== t.id && d.el.duration && d.el.currentTime > d.el.duration * 0.5) countPlay(t);
    watchEnd(d);
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = 0; persist(); }, 4000);
  });
  d.el.addEventListener('loadedmetadata', () => { if (d === deck()) updatePosition(); });
  d.el.addEventListener('seeked', () => { if (d === deck()) { updatePosition(); clearTimeout(handoff); handoff = 0; } });
}

// A media error is not always the end: a dropped read can recover. Keep playing if it still plays,
// retry once from the same spot, and only then skip the song and say why.
let retried = '';
function recover(d) {
  const t = player.current();
  if (!t) return;
  const at = d.el.currentTime || 0;
  setTimeout(async () => {
    if (d !== deck() || player.current()?.id !== t.id) return;
    if (!d.el.paused && !d.el.error) return; // it carried on by itself
    if (retried !== t.id) {
      retried = t.id;
      const ok = await attach(t, false);
      if (ok && d === deck()) { d.el.currentTime = at; try { await d.el.play(); emit('state'); return; } catch { /* fall through */ } }
    }
    emit('error', { reason: 'decode', track: t, code: d.el.error?.code });
    const ni = nextIndex({ manual: true });
    if (ni >= 0 && ni !== player.index) setTimeout(() => startTrack(ni, { fade: false }), 1200);
  }, 400);
}

// The end-of-album moment follows the album's last track, wherever it sits in the queue
function endOfAlbum(t) {
  const ctx = player.context;
  if (ctx?.type !== 'album' || !t) return;
  const album = lib.albumMap.get(ctx.key);
  if (!album || album.tracks[album.tracks.length - 1]?.id !== t.id) return;
  delete player.progress[ctx.key];
  db.set('kv', 'progress', player.progress);
  // with repeat or shuffle on, the music keeps going, so there is no end-of-album moment
  if (player.repeat === 'off' && !player.shuffle) emit('albumend', album);
}

function countPlay(t) {
  if (!t || counted === t.id) return;
  counted = t.id;
  player.plays[t.id] = (player.plays[t.id] || 0) + 1;
  db.set('kv', 'plays', player.plays);
}

// ---------- persistence ----------
function persist() {
  const t = player.current();
  if (!t) return;
  const pos = player.time();
  db.set('kv', 'state', { queue: player.queue, index: player.index, context: player.context, pos });
  const ctx = player.context;
  const ended = NP ? native.snap().state === 'ended' : deck().el.ended;
  if (ctx?.type === 'album' && !ended) {
    const album = lib.albumMap.get(ctx.key);
    const i = album ? album.tracks.findIndex(x => x.id === t.id) : -1;
    if (i >= 0) { player.progress[ctx.key] = { i, pos, at: Date.now() }; db.set('kv', 'progress', player.progress); }
  }
}

export async function restore() {
  const [state, progress, plays, modes] = await Promise.all([db.get('kv', 'state'), db.get('kv', 'progress'), db.get('kv', 'plays'), db.get('kv', 'modes')]);
  player.shuffle = !!modes?.shuffle;
  player.repeat = modes?.repeat || 'off';
  emit('modes');
  player.progress = progress || {};
  player.plays = plays || {};
  for (const k of Object.keys(player.progress)) if (!lib.albumMap.has(k)) delete player.progress[k];
  if (!state) return;
  const queue = state.queue.filter(id => lib.tracks.has(id));
  if (!queue.length) return;
  player.queue = queue;
  player.context = state.context;
  player.index = Math.min(Math.max(0, queue.indexOf(state.queue[state.index])), queue.length - 1);
  player.pendingSeek = state.pos || 0;
  emit('track', player.current());
  emit('queue');
  if (NP) { adoptNative(); return; }
  updateSession();
  attach(player.current(), false).then(() => emit('state'));
}

// ---------- media session ----------
async function updateSession() {
  if (NP || !('mediaSession' in navigator)) return; // Android: the native player shows the controls
  const t = player.current();
  if (!t) return;
  const art = await coverUrl(t.albumKey);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title, artist: t.artist, album: t.album,
    artwork: art ? [{ src: art, sizes: '640x640', type: 'image/webp' }] : [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
}

function updatePosition() {
  const el = deck().el;
  if (!('mediaSession' in navigator) || !player.loaded || !el.duration) return;
  try { navigator.mediaSession.setPositionState({ duration: el.duration, position: el.currentTime, playbackRate: 1 }); } catch { /* ignore */ }
}

if (!NP && 'mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => play());
  ms.setActionHandler('pause', () => pause());
  ms.setActionHandler('previoustrack', () => prev());
  ms.setActionHandler('nexttrack', () => next());
  try { ms.setActionHandler('seekto', e => seek(e.seekTime)); } catch { /* older browsers */ }
}

// ---------- Android: the native player ----------
// The native queue mirrors Folio's queue (songs the phone cannot reach are left out); map[n] is the
// position in Folio's queue of native song n.
const nat = { sent: false, map: [], busy: 0 };
let endedAt = null;

async function nativeItems() {
  const items = [], map = [];
  for (let qi = 0; qi < player.queue.length; qi++) {
    const t = lib.tracks.get(player.queue[qi]);
    if (!t) continue;
    if (!t.mediaId) {
      // a song read before this version: ask the folder tree for its id once
      const f = await getFile(t, false).catch(() => null);
      if (f?.mediaId == null) continue;
      t.mediaId = String(f.mediaId);
      db.set('tracks', t.id, t);
    }
    items.push({ id: t.mediaId, title: t.title || '', artist: t.artist || '', album: t.album || '', gain: opts.replaygain ? Math.min(1, gainLin(t)) : 1 });
    map.push(qi);
  }
  return { items, map };
}

async function sendNative(i, at, play, keep) {
  nat.busy++;
  try {
    const { items, map } = await nativeItems();
    const n = map.indexOf(i);
    if (n < 0) return false;
    const first = !nat.sent;
    nat.map = map;
    nat.sent = true;
    await native.setQueue(items, n, at, play, keep);
    if (first) await native.setRepeat(player.repeat);
    return true;
  } catch (err) {
    console.warn('[player] native', err);
    return false;
  } finally {
    nat.busy--;
  }
}

// Levelling on Android: ReplayGain tags, or Folio's own measurement for songs without them.
// The phone's player can only turn a song down, so quieter songs stay as they are.
async function levelNative(qi) {
  const id = player.queue[qi];
  const t = lib.tracks.get(id);
  if (!t || !opts.replaygain) return null;
  if (t.rg === undefined) { const f = await getFile(t, false).catch(() => null); if (f) await loadGain(t, f); }
  if ((!t.rg || (t.rg.track == null && t.rg.album == null)) && t.autoGain === undefined) {
    const cached = await cachedLoudness(t).catch(() => null);
    if (cached) t.autoGain = gainFromRms(cached);
    else {
      t.autoGain = null;
      loudness(t).then(rms => {
        t.autoGain = gainFromRms(rms);
        if (player.queue[player.index] === id) native.setGain(Math.min(1, gainLin(t))).catch(() => {});
      }).catch(() => {});
    }
  }
  return Math.min(1, gainLin(t));
}
// The song now gets its level; the next one is measured ahead so it starts at the right level
async function levelAround() {
  const i = player.index;
  const g = await levelNative(i);
  if (g != null && player.index === i) native.setGain(g).catch(() => {});
  const ni = nextIndex();
  const nt = lib.tracks.get(player.queue[ni]);
  if (ni < 0 || ni === i || !nt) return;
  const before = nt.rg === undefined || nt.autoGain === undefined;
  const ng = await levelNative(ni);
  // only that one song is updated in the native queue, never the whole queue
  const n = nat.map.indexOf(ni);
  if (before && ng != null && n >= 0 && player.index === i) native.setGainAt(n, nt.mediaId, ng).catch(() => {});
}

// Up next, shuffle or levels changed: the song playing now carries on untouched
function syncNative() {
  if (player.index < 0) return;
  sendNative(player.index, player.time(), player.playing(), true);
}

async function startNative(i, { autoplay = true, at = 0 } = {}) {
  player.index = i;
  player.pendingSeek = at;
  player.loaded = false;
  emit('track', player.current());
  let ok;
  const n = nat.sent ? nat.map.indexOf(i) : -1;
  if (n >= 0) {
    nat.busy++;
    ok = await native.skipTo(n, at, autoplay).then(() => true, () => false);
    nat.busy--;
  } else ok = await sendNative(i, at, autoplay, false);
  if (player.index !== i) return; // another song was chosen meanwhile
  player.loaded = ok;
  player.pendingSeek = 0;
  if (!ok) { emit('state'); if (autoplay) emit('error', { reason: 'file' }); return; }
  emit('state');
  persist();
  levelAround();
}

async function playNative() {
  if (nat.sent && player.loaded) { await native.play().catch(() => {}); emit('state'); return; }
  const ok = await sendNative(player.index, player.pendingSeek || 0, true, false);
  player.loaded = ok;
  if (ok) player.pendingSeek = 0;
  else emit('error', { reason: 'permission' });
  emit('state');
}

// Opening Folio while the music plays (from the notification, say): join in, never restart it
async function adoptNative() {
  const s = await native.state().catch(() => null);
  if (s?.count > 0 && s.mediaId) {
    const { items, map } = await nativeItems();
    const qi = player.queue.findIndex(id => lib.tracks.get(id)?.mediaId === s.mediaId);
    if (qi >= 0) {
      player.index = qi;
      player.loaded = true;
      player.pendingSeek = 0;
      nat.map = map;
      nat.sent = true;
      const same = items.length === s.count && items[s.index]?.id === s.mediaId;
      if (!same) syncNative();
      emit('track', player.current());
      emit('state');
      return;
    }
  }
  const ok = await sendNative(player.index, player.pendingSeek || 0, false, false);
  player.loaded = ok;
  if (ok) player.pendingSeek = 0;
  emit('state');
}

if (NP) {
  onNativeState(s => {
    if (!nat.sent) return;
    // the native player moved on by itself: the song ended, or next/previous from the notification
    if (!nat.busy && s.index >= 0) {
      const qi = nat.map[s.index];
      if (qi != null && qi !== player.index && lib.tracks.get(player.queue[qi])?.mediaId === s.mediaId) {
        const finished = player.current();
        const forward = qi === player.index + 1 || (qi === 0 && player.index === player.queue.length - 1);
        player.index = qi;
        player.loaded = true;
        if (forward) endOfAlbum(finished);
        emit('track', player.current());
        persist();
        levelAround();
      }
    }
    const t = player.current();
    const d = native.duration();
    if (t && counted !== t.id && d && native.time() > d * 0.5) countPlay(t);
    if (s.state === 'ended' && endedAt !== player.queue[player.index]) { endedAt = player.queue[player.index]; endOfAlbum(player.current()); persist(); }
    if (s.state !== 'ended') endedAt = null;
    if (!saveTimer && s.playing) saveTimer = setTimeout(() => { saveTimer = 0; persist(); }, 4000);
    emit('state');
  });
  onNativeError(e => {
    const id = player.queue.find(x => lib.tracks.get(x)?.mediaId === e.mediaId);
    emit('error', { reason: 'decode', track: id ? lib.tracks.get(id) : player.current(), code: e.code });
  });
}

// Folio Engine M playback (Android): the phone's own player, ExoPlayer in a media session service.
// It keeps the music going with the screen off and gives Folio the notification, lock screen and
// headset controls. Folio still decides the queue; this module sends it over and keeps a local copy
// of where playback is, so lyrics and the progress bar move smoothly between reports.
import { NATIVE } from './music.js';

const plugin = () => window.Capacitor?.Plugins?.FolioPlayback;
export const NATIVE_PLAYBACK = NATIVE && !!plugin();

let snap = { state: 'idle', playing: false, playWhenReady: false, index: -1, mediaId: '', count: 0, position: 0, duration: 0, at: 0 };
const watchers = new Set();
let onErr = null;

// A report asked for before the latest jump still carries the old position: it must not pull playback back
let sent = 0, lastSeek = 0;
function take(s, seq = Infinity, at = performance.now()) {
  if (!s || typeof s !== 'object') return snap;
  if (seq < lastSeek && Math.abs(s.position - (snap.position + (snap.playing ? performance.now() - snap.at : 0))) > 1500) {
    const { position, ...rest } = s;
    snap = { ...snap, ...rest };
  } else snap = { ...snap, ...s, at };
  for (const f of watchers) { try { f(snap); } catch (err) { console.warn('[playback]', err); } }
  return snap;
}

async function call(method, args = {}) {
  const seq = ++sent, t0 = performance.now();
  if (method === 'seek') lastSeek = seq;
  const s = await plugin()[method](args);
  // the phone read the position somewhere during the round trip: halfway is the best guess, so a
  // report does not pull the clock back by the time the answer took to arrive
  return take(s, seq, (t0 + performance.now()) / 2);
}

export const onNativeState = f => watchers.add(f);
export const onNativeError = f => { onErr = f; };

if (NATIVE_PLAYBACK) {
  plugin().addListener('state', s => take(s));
  plugin().addListener('error', e => onErr?.(e));
  // Coming back to the app: ask where the music is now; while playing, correct any drift now and then
  document.addEventListener('visibilitychange', () => { if (!document.hidden) call('state').catch(() => {}); });
  setInterval(() => { if (!document.hidden && snap.playing) call('state').catch(() => {}); }, 2000);
}

export const native = {
  snap: () => snap,
  state: () => call('state'),
  setQueue: (items, index, sec, play, keep = false) =>
    call('setQueue', { items, index, positionMs: Math.max(0, Math.round(sec * 1000)), play, keep }),
  play: () => call('play'),
  pause: () => call('pause'),
  seek(sec) {
    // move the local clock at once, so a tapped lyric line does not flick back while the player catches up
    snap = { ...snap, position: Math.max(0, sec * 1000), at: performance.now() };
    return call('seek', { ms: Math.max(0, Math.round(sec * 1000)) });
  },
  skipTo: (index, sec = 0, play = true) => call('skipTo', { index, ms: Math.max(0, Math.round(sec * 1000)), play }),
  stop: () => call('stop'),
  setInfo: (index, t) => call('setInfo', { index, id: t.mediaId, title: t.title || '', artist: t.artist || '', album: t.album || '' }),
  setRepeat: mode => call('setRepeat', { mode }),
  setGain: gain => call('setGain', { gain: Math.max(0, Math.min(1, gain)) }),
  setGainAt: (index, id, gain) => call('setGainAt', { index, id, gain: Math.max(0, Math.min(1, gain)) }),
  playing: () => snap.playing || (snap.playWhenReady && snap.state === 'buffering'),
  time() {
    let ms = snap.position;
    if (snap.playing) ms += performance.now() - snap.at;
    return Math.max(0, snap.duration ? Math.min(ms, snap.duration) : ms) / 1000;
  },
  duration: () => (snap.duration || 0) / 1000,
};

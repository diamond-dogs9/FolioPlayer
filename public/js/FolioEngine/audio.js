// FolioAudio · the sound path every song takes after its own levelling and fades.
//
//   decks -> bus -> [EQ] -> [ImConcert] -> [safety limiter] -> speakers
//
// When the EQ and ImConcert are both off, the bus goes straight to the speakers: nothing in between
// touches the samples, so a FLAC plays exactly as it was decoded. Anything that is on brings the
// limiter with it, because boosting bands or adding a room can push peaks past full scale.
import { audioCtx } from '../sounds.js';
import { makeVenue, loadConcert, venue as venueOf, VENUES } from './concert.js';

// ISO octave centres, the usual ten bands of a graphic equaliser
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const BAND_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const MAX_DB = 12;

// FolioPlayer's own curves, written from what the common players describe each preset as doing
// (Apple Music, Spotify and others publish the names and intent, not the numbers). Kept within
// ±6 dB: genre presets are a starting point, and big boosts mostly add distortion.
export const PRESETS = [
  { id: 'flat', name: 'Flat', group: 'device', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'laptop', name: 'Laptop speakers', group: 'device', gains: [-6, -3, 2, 3, 1, 0, 1, 2, 1, 0] },
  { id: 'small', name: 'Small speakers', group: 'device', gains: [0, 3, 3, 2, 1, 0, -1, -2, -3, -3] },
  { id: 'bassup', name: 'Bass booster', group: 'device', gains: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0] },
  { id: 'bassdown', name: 'Bass reducer', group: 'device', gains: [-6, -5, -4, -2, -1, 0, 0, 0, 0, 0] },
  { id: 'trebleup', name: 'Treble booster', group: 'device', gains: [0, 0, 0, 0, 0, 1, 2, 3, 4, 5] },
  { id: 'trebledown', name: 'Treble reducer', group: 'device', gains: [0, 0, 0, 0, 0, -1, -2, -3, -4, -5] },
  { id: 'vocal', name: 'Vocal booster', group: 'situation', gains: [-2, -2, -1, 0, 2, 3, 3, 2, 0, -1] },
  { id: 'spoken', name: 'Spoken word', group: 'situation', gains: [-4, -3, -1, 0, 2, 3, 3, 2, 1, 0] },
  { id: 'loudness', name: 'Loudness', group: 'situation', gains: [5, 4, 2, 0, -1, -1, 0, 2, 3, 3] },
  { id: 'night', name: 'Late night', group: 'situation', gains: [-2, -1, 0, 1, 2, 2, 1, 0, -1, -2], compress: true },
  { id: 'acoustic', name: 'Acoustic', group: 'genre', gains: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1] },
  { id: 'classical', name: 'Classical', group: 'genre', gains: [3, 2, 1, 0, -1, -1, 0, 1, 2, 3] },
  { id: 'electronic', name: 'Electronic', group: 'genre', gains: [4, 4, 1, 0, -1, 1, 0, 1, 3, 4] },
  { id: 'hiphop', name: 'Hip-hop', group: 'genre', gains: [5, 4, 2, 3, -1, -1, 1, 0, 1, 2] },
  { id: 'jazz', name: 'Jazz', group: 'genre', gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { id: 'pop', name: 'Pop', group: 'genre', gains: [-1, 0, 1, 2, 3, 3, 2, 0, -1, -1] },
  { id: 'rnb', name: 'R&B', group: 'genre', gains: [3, 5, 4, 1, -2, -1, 2, 2, 3, 3] },
  { id: 'rock', name: 'Rock', group: 'genre', gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
];
export const GROUPS = [['device', 'For your speakers'], ['situation', 'For the moment'], ['genre', 'By genre'], ['mine', 'Your presets']];

const clampDb = x => Math.max(-MAX_DB, Math.min(MAX_DB, Math.round(Number(x) * 2) / 2 || 0));

export const audio = new EventTarget();
const state = {
  eqOn: false,
  preset: 'flat',                      // a preset id, a saved preset id ('u:<n>'), or 'custom'
  gains: BANDS.map(() => 0),
  mine: [],                            // [{ id, name, gains }]
  concert: null,                       // venue id or null
};
audio.state = state;

let g = null;           // the graph, built on first use
let route = '';         // what the bus currently feeds: 'bypass' | 'chain'
let concertCur = null;  // { v, input, output, dispose }
let limiterReady = null;

function graph() {
  if (g) return g;
  const c = audioCtx();
  const bus = c.createGain();
  const gate = c.createGain();          // a quick dip that hides the switch between routes
  bus.connect(gate);

  const preamp = c.createGain();
  const filters = BANDS.map((f, i) => {
    const b = c.createBiquadFilter();
    b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
    b.frequency.value = f;
    if (b.type === 'peaking') b.Q.value = 1.41;  // one octave wide, so neighbours meet smoothly
    b.gain.value = 0;
    return b;
  });
  const comp = c.createDynamicsCompressor();     // only does anything for Late night
  const makeup = c.createGain();
  preamp.connect(filters[0]);
  filters.reduce((a, b) => a.connect(b));
  filters[filters.length - 1].connect(comp).connect(makeup);

  const concertIn = c.createGain();
  const concertDirect = c.createGain();          // the plain path, faded against the venue
  const concertOut = c.createGain();
  concertIn.connect(concertDirect).connect(concertOut);

  // stand-in limiter until the worklet loads (or if it never can): a hard compressor at -1 dB
  const fallback = c.createDynamicsCompressor();
  fallback.threshold.value = -1; fallback.knee.value = 0; fallback.ratio.value = 20;
  fallback.attack.value = 0.001; fallback.release.value = 0.1;
  const limitIn = c.createGain();
  const limitOut = c.createGain();
  limitIn.connect(fallback).connect(limitOut);
  limitOut.connect(c.destination);

  g = { c, bus, gate, preamp, filters, comp, makeup, concertIn, concertDirect, concertOut, limitIn, limitOut, fallback, worklet: null };
  makeup.connect(concertIn);
  concertOut.connect(limitIn);
  loadLimiter();
  loadConcert(c).catch(() => {});   // ready before the first venue is picked
  startWatch();
  applyEq(true);
  setRoute(wanted(), true);
  return g;
}

function loadLimiter() {
  if (limiterReady || !g.c.audioWorklet) return;
  limiterReady = g.c.audioWorklet.addModule(new URL('./limiter.worklet.js', import.meta.url))
    .then(() => {
      const w = new AudioWorkletNode(g.c, 'folio-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      g.limitIn.disconnect();
      g.limitIn.connect(w).connect(g.limitOut);
      try { g.fallback.disconnect(); } catch {}
      g.worklet = w;
    })
    .catch(() => {});              // the compressor stays: still safe, a little less clean
}

// A guard: if the audio thread ever falls behind while the chain runs (the audio clock moving
// slower than real time, which is what breaks the music up or silences it), ImConcert steps aside
// on its own instead of leaving the listener with nothing.
let watchTimer = 0;
function startWatch() {
  clearInterval(watchTimer);
  let a0 = g.c.currentTime, w0 = performance.now(), strikes = 0;
  watchTimer = setInterval(() => {
    const a = g.c.currentTime, w = performance.now();
    const ratio = (a - a0) / Math.max(0.001, (w - w0) / 1000);
    a0 = a; w0 = w;
    if (route !== 'chain' || g.c.state !== 'running' || document.hidden) { strikes = 0; return; }
    strikes = ratio < 0.9 ? strikes + 1 : 0;
    if (strikes >= 2 && state.concert) {
      strikes = 0;
      setConcert(null);
      audio.dispatchEvent(new Event('overload'));
    }
  }, 2000);
}
export const sampleRateNow = () => (g ? g.c.sampleRate : null);

// The bus input. The decks connect here instead of straight to the speakers.
export function busIn() { return ensure().bus; }

const wanted = () => (state.eqOn || state.concert ? 'chain' : 'bypass');

function setRoute(to, instant = false) {
  if (!g || route === to) return;
  const { c, gate } = g;
  const swap = () => {
    gate.disconnect();
    if (to === 'chain') gate.connect(g.preamp);
    else gate.connect(c.destination);
    route = to;
  };
  if (instant || c.state !== 'running') { swap(); return; }
  const t = c.currentTime;
  gate.gain.cancelScheduledValues(t);
  gate.gain.setValueAtTime(gate.gain.value, t);
  gate.gain.linearRampToValueAtTime(0, t + 0.03);
  setTimeout(() => {
    swap();
    const n = c.currentTime;
    gate.gain.setValueAtTime(0, n);
    gate.gain.linearRampToValueAtTime(1, n + 0.04);
  }, 40);
}

// the gains the EQ uses right now (Flat when it is off, so the chain stays neutral for ImConcert)
function activeGains() {
  if (!state.eqOn) return BANDS.map(() => 0);
  return state.gains;
}
function presetOf(id) { return PRESETS.find(p => p.id === id) || state.mine.find(p => p.id === id) || null; }

function applyEq(instant = false) {
  if (!g) return;
  const t = g.c.currentTime, tc = instant ? 0 : 0.05;
  const gains = activeGains();
  g.filters.forEach((f, i) => {
    f.gain.cancelScheduledValues(t);
    if (tc) f.gain.setTargetAtTime(gains[i], t, tc); else f.gain.setValueAtTime(gains[i], t);
  });
  // automatic preamp: turn down by the biggest boost so the EQ itself cannot clip
  const boost = Math.max(0, ...gains);
  const pre = Math.pow(10, -boost / 20);
  g.preamp.gain.cancelScheduledValues(t);
  if (tc) g.preamp.gain.setTargetAtTime(pre, t, tc); else g.preamp.gain.setValueAtTime(pre, t);
  const night = state.eqOn && presetOf(state.preset)?.compress;
  const cp = g.comp;
  cp.threshold.setValueAtTime(night ? -26 : 0, t);
  cp.ratio.setValueAtTime(night ? 4 : 1, t);
  cp.knee.setValueAtTime(night ? 8 : 0, t);
  cp.attack.setValueAtTime(0.01, t);
  cp.release.setValueAtTime(0.25, t);
  g.makeup.gain.setTargetAtTime(night ? Math.pow(10, 5 / 20) : 1, t, 0.05);
}

const changed = () => audio.dispatchEvent(new Event('change'));

// ---------- EQ ----------
export function setEq(on) {
  state.eqOn = !!on;
  if (g) { applyEq(); setRoute(wanted()); }
  changed();
}
export function usePreset(id) {
  const p = presetOf(id);
  if (!p) return;
  state.preset = id;
  state.gains = p.gains.map(clampDb);
  state.eqOn = true;
  if (g) { applyEq(); setRoute(wanted()); }
  changed();
}
export function setBand(i, db) {
  if (i < 0 || i >= BANDS.length) return;
  state.gains = state.gains.slice();
  state.gains[i] = clampDb(db);
  state.preset = 'custom';
  state.eqOn = true;
  if (g) { applyEq(); setRoute(wanted()); }
  changed();
}
export function savePreset(name) {
  const clean = String(name || '').trim().slice(0, 40) || `My preset ${state.mine.length + 1}`;
  const id = `u:${Date.now().toString(36)}`;
  state.mine = [...state.mine, { id, name: clean, gains: state.gains.slice() }];
  state.preset = id;
  changed();
  return id;
}
export function deletePreset(id) {
  state.mine = state.mine.filter(p => p.id !== id);
  if (state.preset === id) state.preset = 'custom';
  changed();
}
export const presetName = id => (id === 'custom' ? 'Custom' : presetOf(id)?.name || 'Custom');

// ---------- ImConcert ----------
export function setConcert(id) {
  const v = id ? venueOf(id) : null;
  if ((v?.id || null) === state.concert && (!v || concertCur?.v.id === v.id)) return;
  state.concert = v ? v.id : null;
  if (g) crossfadeConcert(v);
  changed();
}
let fadeToken = 0;
function crossfadeConcert(v) {
  if (v) setRoute('chain');
  const token = ++fadeToken;
  if (!v) { fadeTo(null); return; }
  loadConcert(g.c)
    .then(() => { if (token === fadeToken) fadeTo(v); })
    .catch(() => { if (token === fadeToken) { state.concert = null; setRoute(wanted()); audio.dispatchEvent(new Event('unavailable')); changed(); } });
}
function fadeTo(v) {
  const { c, concertIn, concertDirect, concertOut } = g;
  const t = c.currentTime, fade = 0.8;
  const old = concertCur;
  if (old) {
    old.output.gain.cancelScheduledValues(t);
    old.output.gain.setValueAtTime(old.output.gain.value, t);
    old.output.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => old.dispose(), (fade + 0.4) * 1000);
  }
  concertCur = null;
  if (v) {
    const nv = makeVenue(c, v);
    concertIn.connect(nv.input);
    nv.output.connect(concertOut);
    nv.output.gain.setValueAtTime(0, t);
    nv.output.gain.linearRampToValueAtTime(1, t + fade);
    concertCur = nv;
  }
  concertDirect.gain.cancelScheduledValues(t);
  concertDirect.gain.setValueAtTime(concertDirect.gain.value, t);
  concertDirect.gain.linearRampToValueAtTime(v ? 0 : 1, t + fade);
  if (!v) setTimeout(() => { if (!state.concert) setRoute(wanted()); }, (fade + 0.1) * 1000);
}

// ---------- saved state ----------
export function exportState() {
  return { eqOn: state.eqOn, preset: state.preset, gains: state.gains.slice(), mine: state.mine.map(p => ({ ...p, gains: p.gains.slice() })), concert: state.concert };
}
export function importState(s) {
  if (!s || typeof s !== 'object') return;
  if (Array.isArray(s.gains) && s.gains.length === BANDS.length) state.gains = s.gains.map(clampDb);
  if (Array.isArray(s.mine)) {
    state.mine = s.mine
      .filter(p => p && typeof p.id === 'string' && p.id.startsWith('u:') && Array.isArray(p.gains) && p.gains.length === BANDS.length)
      .slice(0, 50)
      .map(p => ({ id: p.id.slice(0, 24), name: String(p.name || 'My preset').slice(0, 40), gains: p.gains.map(clampDb) }));
  }
  state.preset = typeof s.preset === 'string' && (s.preset === 'custom' || presetOf(s.preset)) ? s.preset : 'custom';
  state.eqOn = !!s.eqOn;
  state.concert = s.concert && venueOf(s.concert) ? s.concert : null;
  if (g) {
    applyEq();
    if (state.concert) crossfadeConcert(venueOf(state.concert)); else setRoute(wanted());
  }
  changed();
}
// build the graph lazily, but bring the saved concert in as soon as it exists
export function ensure() {
  const had = !!g;
  graph();
  if (!had && state.concert) crossfadeConcert(venueOf(state.concert));
  return g;
}

export { VENUES };
export const routeNow = () => route;   // for tests and the Settings line

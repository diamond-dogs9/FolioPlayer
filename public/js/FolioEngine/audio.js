// FolioAudio · the sound path every song takes after its own levelling and fades.
//
//   decks -> bus -> [EQ] -> [ImConcert] -> [safety limiter] -> speakers
//
// When the EQ and ImConcert are both off, the bus goes straight to the speakers: nothing in between
// touches the samples, so a FLAC plays exactly as it was decoded. Anything that is on brings the
// limiter with it, because boosting bands or adding a room can push peaks past full scale.
import { audioCtx, rates } from '../sounds.js';
import { makeVenue, loadConcert, calibrate, calibration, venue as venueOf, VENUES } from './concert.js';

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

// Two paths leave the bus and both stay connected the whole time: the plain one straight to the
// speakers, and the chain (EQ, ImConcert, limiter). Switching only fades their gains. Nothing is
// unplugged and replugged while music plays, so no switch can leave a path cut off.
function graph() {
  if (g) return g;
  const c = audioCtx();
  const bus = c.createGain();
  const plain = c.createGain();
  const toChain = c.createGain();
  plain.gain.value = 1;
  toChain.gain.value = 0;
  bus.connect(plain).connect(c.destination);
  bus.connect(toChain);

  const preamp = c.createGain();
  toChain.connect(preamp);
  const filters = BANDS.map((f, i) => {
    const b = c.createBiquadFilter();
    b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
    b.frequency.value = f;
    if (b.type === 'peaking') b.Q.value = 1.41;  // one octave wide, so neighbours meet smoothly
    b.gain.value = 0;
    return b;
  });
  // Late night: a compressor with fixed settings on a path of its own. Switching presets only fades
  // between the plain path and this one; the compressor's settings are never changed while music
  // plays, because the browser steps them block by block and every step was a click (measured).
  // The plain path waits 6 ms, the compressor's own look-ahead, so the two stay in line.
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -26; comp.knee.value = 12; comp.ratio.value = 3;
  comp.attack.value = 0.03; comp.release.value = 0.4;
  const nightUp = c.createGain();
  nightUp.gain.value = Math.pow(10, 5 / 20);
  const nightMix = c.createGain(); nightMix.gain.value = 0;
  const plainDelay = c.createDelay(0.05); plainDelay.delayTime.value = 0.006;
  const plainMix = c.createGain(); plainMix.gain.value = 1;
  const makeup = c.createGain();                 // where the two meet
  preamp.connect(filters[0]);
  filters.reduce((a, b) => a.connect(b));
  const lastBand = filters[filters.length - 1];
  lastBand.connect(plainDelay).connect(plainMix).connect(makeup);
  lastBand.connect(comp).connect(nightUp).connect(nightMix).connect(makeup);

  const concertIn = c.createGain();
  const concertDirect = c.createGain();          // the plain path, faded against the venue
  const concertOut = c.createGain();
  concertIn.connect(concertDirect).connect(concertOut);
  makeup.connect(concertIn);

  // The safety limiter, from native nodes: a fast compressor holds peaks near -1 dBFS, and a
  // waveshaper clamps anything that still slips past at exactly -1 dBFS, so nothing ever clips.
  // The compressor's own makeup gain is taken back out (measured), so quiet music is unchanged.
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 2; limiter.ratio.value = 20;
  limiter.attack.value = 0.002; limiter.release.value = 0.12;
  const limTrim = c.createGain();
  limTrim.gain.value = LIMITER_TRIM;
  const clamp = c.createWaveShaper();
  clamp.curve = clampCurve();
  const limitOut = c.createGain();
  concertOut.connect(limiter).connect(limTrim).connect(clamp).connect(limitOut);
  limitOut.connect(c.destination);

  g = { c, bus, plain, toChain, preamp, filters, comp, nightMix, plainMix, makeup, concertIn, concertDirect, concertOut, limiter, limitOut };
  startWatch();
  applyEq(true);
  setRoute(wanted(), true);
  return g;
}
const LIMITER_TRIM = 0.854;   // measured: undoes the compressor's own +1.37 dB makeup (Chromium and Firefox alike)
function clampCurve() {
  const n = 4097, ceil = Math.pow(10, -1 / 20), curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.max(-ceil, Math.min(ceil, x)); }
  return curve;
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
export { rates };

// The bus input. The decks connect here instead of straight to the speakers.
export function busIn() { return ensure().bus; }

const wanted = () => (state.eqOn || state.concert ? 'chain' : 'bypass');

let chainLinked = true;     // whether the bus currently feeds the chain at all
let unlinkTimer = 0;
function setRoute(to, instant = false) {
  if (!g) return;
  const { c, plain, toChain, bus } = g;
  if (route === to && !instant) return;
  route = to;
  clearTimeout(unlinkTimer);
  if (to === 'chain' && !chainLinked) { bus.connect(toChain); chainLinked = true; }
  const t = c.currentTime;
  for (const [node, v, at] of [[plain, to === 'chain' ? 0 : 1, to === 'chain' ? 0.03 : 0], [toChain, to === 'chain' ? 1 : 0, to === 'chain' ? 0 : 0.03]]) {
    node.gain.cancelScheduledValues(t);
    if (instant) node.gain.setValueAtTime(v, t);
    else node.gain.setTargetAtTime(v, t + at, 0.01);   // one fades out, then the other fades in
  }
  // with only the plain path in use, stop feeding the chain so it costs nothing; its gain is
  // already at zero, so this never touches what you hear
  if (to === 'bypass') unlinkTimer = setTimeout(() => { if (route === 'bypass' && chainLinked) { try { bus.disconnect(toChain); } catch {} chainLinked = false; } }, 400);
}
export const routeNow = () => route;

// the gains the EQ uses right now (Flat when it is off, so the chain stays neutral for ImConcert)
function activeGains() {
  if (!state.eqOn) return BANDS.map(() => 0);
  return state.gains;
}
function presetOf(id) { return PRESETS.find(p => p.id === id) || state.mine.find(p => p.id === id) || null; }

// Move a parameter to a new value without a jump: hold it where it is right now, then glide.
// (Cancelling a glide halfway can snap the value back for an instant, which is a click.)
function glide(param, v, t, tc) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else { const now = param.value; param.cancelScheduledValues(t); param.setValueAtTime(now, t); }
  if (tc) param.setTargetAtTime(v, t, tc); else param.setValueAtTime(v, t);
}

function applyEq(instant = false) {
  if (!g) return;
  const t = g.c.currentTime, tc = instant ? 0 : 0.04;
  const gains = activeGains();
  g.filters.forEach((f, i) => glide(f.gain, gains[i], t, tc));
  // automatic preamp: turn down by the biggest boost so the EQ itself cannot clip
  const boost = Math.max(0, ...gains);
  glide(g.preamp.gain, Math.pow(10, -boost / 20), t, tc);
  const night = state.eqOn && presetOf(state.preset)?.compress;
  if (night !== g.night) {
    g.night = night;
    glide(g.nightMix.gain, night ? 1 : 0, t, tc || 0.04);
    glide(g.plainMix.gain, night ? 0 : 1, t, tc || 0.04);
  }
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
  const t = c.currentTime;
  const old = concertCur;
  if (old) {
    glide(old.output.gain, 0, t, 0.2);            // ~0.6 s to silence
    setTimeout(() => old.dispose(), 1500);
  }
  concertCur = null;
  if (v) {
    const nv = makeVenue(c, v);
    concertIn.connect(nv.input);
    nv.output.connect(concertOut);
    nv.output.gain.setValueAtTime(0, t);
    glide(nv.output.gain, 1, t, 0.2);
    concertCur = nv;
    // first use on this device and rate: measure the venues, then settle this one at its true level
    if (!calibration(c.sampleRate)) {
      calibrate(c.sampleRate).then(cal => {
        if (concertCur === nv && cal[v.id]) glide(nv.makeup.gain, cal[v.id], c.currentTime, 0.3);
      }).catch(() => {});
    }
  }
  glide(concertDirect.gain, v ? 0 : 1, t, 0.2);
  if (!v) setTimeout(() => { if (!state.concert) setRoute(wanted()); }, 900);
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

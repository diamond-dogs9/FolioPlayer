// FolioAudio · the sound path every song takes after its own levelling and fades.
//
//   decks -> bus -> [EQ] -> [ImConcert] -> [safety limiter] -> speakers
//
// When the EQ and ImConcert are both off, the bus goes straight to the speakers: nothing in between
// touches the samples, so a FLAC plays exactly as it was decoded. Anything that is on brings the
// limiter with it, because boosting bands or adding a room can push peaks past full scale.
import { audioCtx, rates } from '../sounds.js';
import { makeVenue, loadConcert, calibrate, calibration, venue as venueOf, VENUES } from './concert.js';
import { PEQ_MAX, cleanBand, hasGain, qForNode, parseEq, toApoText, response, peakDb, pointsToBands } from './eqfile.js';
export { PEQ_MAX, PEQ_TYPES, hasGain, response, FREQS } from './eqfile.js';

// ISO octave centres, the usual ten bands of a graphic equaliser
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const BAND_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const MAX_DB = 12;

// Where a published preset exists, each curve is the majority of the published curves and our own
// (v2.2.0) curve, mapped onto these ten bands on a log-frequency scale and averaged:
//   - Android's built-in equaliser presets (AOSP, 5 bands: 60, 230, 910, 3600, 14000 Hz)
//   - Winamp's built-in presets (10 bands: 60 Hz to 16 kHz)
// Rock and Pop draw on both; Classical on both; Electronic on Winamp's Techno and Dance and
// Android's Dance; Hip-hop, Jazz and Acoustic (Folk) on Android; Laptop speakers, Bass booster,
// Treble booster and Loudness (Full Bass and Treble) on Winamp. The boosters keep only their
// boosted side; the reducers mirror them. Presets no one publishes numbers for (Vocal booster,
// Spoken word, Late night, Small speakers, R&B) keep our curves.
export const PRESETS = [
  { id: 'flat', name: 'Flat', group: 'device', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'laptop', name: 'Laptop speakers', group: 'device', gains: [-1.5, 0, 4, 4, 0, -1, 0.5, 2, 2.5, 4.5] },
  { id: 'small', name: 'Small speakers', group: 'device', gains: [0, 3, 3, 2, 1, 0, -1, -2, -3, -3] },
  { id: 'bassup', name: 'Bass booster', group: 'device', gains: [6, 5.5, 5, 4, 2.5, 0.5, 0, 0, 0, 0] },
  { id: 'bassdown', name: 'Bass reducer', group: 'device', gains: [-6, -5.5, -5, -4, -2.5, -0.5, 0, 0, 0, 0] },
  { id: 'trebleup', name: 'Treble booster', group: 'device', gains: [0, 0, 0, 0, 0, 1.5, 3.5, 5.5, 7, 8] },
  { id: 'trebledown', name: 'Treble reducer', group: 'device', gains: [0, 0, 0, 0, 0, -1.5, -3.5, -5.5, -7, -8] },
  { id: 'vocal', name: 'Vocal booster', group: 'situation', gains: [-2, -2, -1, 0, 2, 3, 3, 2, 0, -1] },
  { id: 'spoken', name: 'Spoken word', group: 'situation', gains: [-4, -3, -1, 0, 2, 3, 3, 2, 1, 0] },
  { id: 'loudness', name: 'Loudness', group: 'situation', gains: [5, 4, 3, 0.5, -2, -2, 0, 2.5, 4.5, 5] },
  { id: 'night', name: 'Late night', group: 'situation', gains: [-2, -1, 0, 1, 2, 2, 1, 0, -1, -2], compress: true },
  { id: 'acoustic', name: 'Acoustic', group: 'genre', gains: [3, 3, 1.5, 0.5, 0.5, 0.5, 1.5, 2, 1, 0] },
  { id: 'classical', name: 'Classical', group: 'genre', gains: [2.5, 2.5, 1.5, 1, -0.5, -1, 0.5, 1, 0.5, 0.5] },
  { id: 'electronic', name: 'Electronic', group: 'genre', gains: [5, 5, 3, 1, -0.5, 0, 0, 0.5, 1.5, 2.5] },
  { id: 'hiphop', name: 'Hip-hop', group: 'genre', gains: [5, 4.5, 3, 3, 0, -0.5, 1, 0.5, 1.5, 2.5] },
  { id: 'jazz', name: 'Jazz', group: 'genre', gains: [3.5, 3, 2, 2, -0.5, -1.5, 0, 1.5, 3, 4] },
  { id: 'pop', name: 'Pop', group: 'genre', gains: [-1, -0.5, 1, 2.5, 4, 3.5, 2, 0, -1, -1.5] },
  { id: 'rnb', name: 'R&B', group: 'genre', gains: [3, 5, 4, 1, -2, -1, 2, 2, 3, 3] },
  { id: 'rock', name: 'Rock', group: 'genre', gains: [4.5, 4.5, 3, 1, -1.5, -1.5, 0.5, 3, 4.5, 5] },
];
export const GROUPS = [['device', 'For your speakers'], ['situation', 'For the moment'], ['genre', 'By genre'], ['mine', 'Your presets']];

const clampDb = x => Math.max(-MAX_DB, Math.min(MAX_DB, Math.round(Number(x) * 2) / 2 || 0));

export const audio = new EventTarget();
const state = {
  eqOn: false,
  preset: 'flat',                      // a preset id, a saved preset id ('u:<n>'), or 'custom'
  gains: BANDS.map(() => 0),
  mode: 'graphic',                     // 'graphic' (ten bands) | 'parametric'
  peq: { preamp: null, bands: [] },    // parametric: bands [{ type, f, g, q, on }], preamp from a file or null (automatic)
  mine: [],                            // [{ id, name, kind: 'graphic', gains } | { id, name, kind: 'parametric', peq }]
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

  // The EQ has three slots fed at once, and only one is heard: the ten graphic bands, and two
  // parametric slots (A and B). A parametric change of shape (a band added, removed or retyped)
  // is built in the silent slot and crossfaded, because retyping a live filter is a click.
  const eqIn = c.createGain();
  toChain.connect(eqIn);
  const preamp = c.createGain();
  eqIn.connect(preamp);
  const gOut = c.createGain(); gOut.gain.value = 1;
  const eqSum = c.createGain();
  gOut.connect(eqSum);
  const slot = () => { const pre = c.createGain(), out = c.createGain(); pre.gain.value = 0; out.gain.value = 0; eqIn.connect(pre); out.connect(eqSum); pre.connect(out); return { pre, out, filters: [], sig: '' }; };
  const pslots = [slot(), slot()];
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
  filters[filters.length - 1].connect(gOut);
  const lastBand = eqSum;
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

  g = { c, bus, plain, toChain, preamp, filters, gOut, pslots, pslot: 0, comp, nightMix, plainMix, makeup, concertIn, concertDirect, concertOut, limiter, limitOut };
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

// The automatic preamp: the true peak of the whole curve, worked out the way the browser filters
// do (neighbouring bands add up, so the biggest single band is not enough). It leaves 1.5 dB of
// that peak to the safety limiter, which only rarely has anything to catch: a fully cautious
// preamp made every boosted preset sound quieter, and quieter reads as duller.
const HEADROOM_LEFT = 1.5;
const graphicFilters = gains => BANDS.map((f, i) => ({ type: i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking', f, g: gains[i], q: 1.41 }));
const peqFilters = bands => bands.filter(b => b.on !== false).map(b => ({ type: b.type, f: b.f, g: hasGain(b.type) ? b.g : 0, q: qForNode(b.type, b.q) }));
// the curve the current settings make (drawn even while the EQ is off, dimmed)
export function curveNow() {
  return state.mode === 'parametric' ? response(peqFilters(state.peq.bands)) : response(graphicFilters(state.gains));
}
function autoPre(curve) { return Math.pow(10, -Math.max(0, peakDb(curve) - HEADROOM_LEFT) / 20); }

function buildSlot(sl, bands) {
  for (const f of sl.filters) { try { f.disconnect(); } catch {} }
  try { sl.pre.disconnect(); } catch {}
  const c = g.c;
  sl.filters = peqFilters(bands).map(x => {
    const n = c.createBiquadFilter();
    n.type = x.type; n.frequency.value = x.f; n.Q.value = x.q;
    if (hasGain(x.type)) n.gain.value = x.g;
    return n;
  });
  let head = sl.pre;
  for (const n of sl.filters) { head.connect(n); head = n; }
  head.connect(sl.out);
  sl.sig = sig(bands);
}
const sig = bands => bands.filter(b => b.on !== false).map(b => b.type).join(',');

function applyEq(instant = false) {
  if (!g) return;
  const t = g.c.currentTime, tc = instant ? 0 : 0.04;
  const para = state.eqOn && state.mode === 'parametric';
  // graphic slot: flat whenever it is not the one in use, so switching never jumps
  const gains = state.eqOn && !para ? state.gains : BANDS.map(() => 0);
  g.filters.forEach((f, i) => glide(f.gain, gains[i], t, tc));
  glide(g.preamp.gain, autoPre(response(graphicFilters(gains))), t, tc);
  let live = g.pslots[g.pslot];
  if (para) {
    const bands = state.peq.bands;
    if (live.sig !== sig(bands) || !live.filters.length && bands.some(b => b.on !== false)) {
      // a new shape: build it in the silent slot and fade over
      const next = 1 - g.pslot, sl = g.pslots[next];
      buildSlot(sl, bands);
      glide(live.out.gain, 0, t, 0.02);
      g.pslot = next; live = sl;
    } else {
      peqFilters(bands).forEach((x, i) => {
        const n = live.filters[i];
        glide(n.frequency, x.f, t, tc); glide(n.Q, x.q, t, tc);
        if (hasGain(x.type)) glide(n.gain, x.g, t, tc);
      });
    }
    const curve = response(peqFilters(bands));
    const auto = autoPre(curve);
    const fromFile = state.peq.preamp != null ? Math.pow(10, state.peq.preamp / 20) : 1;
    glide(live.pre.gain, Math.min(auto, fromFile), t, tc);
    glide(live.out.gain, 1, t, 0.02);
    glide(g.gOut.gain, 0, t, 0.02);
  } else {
    glide(live.out.gain, 0, t, 0.02);
    glide(g.gOut.gain, 1, t, 0.02);
  }
  const night = state.eqOn && !para && presetOf(state.preset)?.compress;
  if (night !== g.night) {
    g.night = night;
    glide(g.nightMix.gain, night ? 1 : 0, t, tc || 0.04);
    glide(g.plainMix.gain, night ? 0 : 1, t, tc || 0.04);
  }
}

const changed = () => audio.dispatchEvent(new Event('change'));

// ---------- EQ ----------
const apply = () => { if (g) { applyEq(); setRoute(wanted()); } changed(); };
export function setEq(on) { state.eqOn = !!on; apply(); }
export function usePreset(id) {
  const p = presetOf(id);
  if (!p) return;
  state.preset = id;
  if (p.kind === 'parametric') { state.mode = 'parametric'; state.peq = clonePeq(p.peq); }
  else { state.mode = 'graphic'; state.gains = p.gains.map(clampDb); }
  state.eqOn = true;
  apply();
}
export function setBand(i, db) {
  if (i < 0 || i >= BANDS.length) return;
  state.gains = state.gains.slice();
  state.gains[i] = clampDb(db);
  state.preset = 'custom';
  state.mode = 'graphic';
  state.eqOn = true;
  apply();
}
const clonePeq = q => ({ preamp: q?.preamp ?? null, bands: (q?.bands || []).slice(0, PEQ_MAX).map(cleanBand) });
// switching to Parametric for the first time starts from what the graphic EQ does now
export function setMode(mode) {
  if (mode !== 'graphic' && mode !== 'parametric') return;
  if (mode === 'parametric' && !state.peq.bands.length) {
    state.peq = { preamp: null, bands: graphicFilters(state.gains).map(x => cleanBand({ ...x, q: x.type === 'peaking' ? 1.41 : 0.71 })) };
  }
  state.mode = mode;
  state.preset = 'custom';
  state.eqOn = true;
  apply();
}
export function setPeqBand(i, patch) {
  const b = state.peq.bands[i];
  if (!b) return;
  state.peq = { ...state.peq, bands: state.peq.bands.map((x, k) => (k === i ? cleanBand({ ...x, ...patch }) : x)) };
  state.preset = 'custom';
  apply();
}
export function addPeqBand() {
  if (state.peq.bands.length >= PEQ_MAX) return false;
  state.peq = { ...state.peq, bands: [...state.peq.bands, cleanBand({ type: 'peaking', f: 1000, g: 0, q: 1 })] };
  state.preset = 'custom';
  apply();
  return true;
}
export function removePeqBand(i) {
  state.peq = { ...state.peq, bands: state.peq.bands.filter((_, k) => k !== i) };
  state.preset = 'custom';
  apply();
}
export function setPeqPreamp(db) { state.peq = { ...state.peq, preamp: db == null ? null : Math.max(-30, Math.min(10, Number(db) || 0)) }; apply(); }

// Import: returns { ok, kind, bands, skipped } or { ok: false }
export function importEq(text, name) {
  const r = parseEq(text);
  if (!r) return { ok: false };
  if (r.kind === 'graphic') {
    const gains = pointsToBands(r.points, BANDS);
    const top = Math.max(...gains);
    state.gains = gains.map(x => clampDb(x - Math.max(0, top - MAX_DB)));
    state.mode = 'graphic';
  } else {
    state.peq = { preamp: r.preamp, bands: r.bands };
    state.mode = 'parametric';
  }
  state.preset = 'custom';
  state.eqOn = true;
  apply();
  if (name) savePreset(name);
  return { ok: true, kind: r.kind, bands: r.kind === 'parametric' ? r.bands.length : BANDS.length, skipped: r.skipped || 0 };
}
export function exportEq() {
  if (state.mode === 'parametric') {
    const pre = state.peq.preamp ?? 20 * Math.log10(autoPre(response(peqFilters(state.peq.bands))));
    return toApoText(state.peq.bands, pre);
  }
  const bands = graphicFilters(state.gains).map(x => cleanBand({ ...x, q: x.type === 'peaking' ? 1.41 : 0.71 }));
  return toApoText(bands, 20 * Math.log10(autoPre(response(graphicFilters(state.gains)))));
}

export function savePreset(name) {
  const clean = String(name || '').trim().slice(0, 40) || `My preset ${state.mine.length + 1}`;
  const id = `u:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const item = state.mode === 'parametric'
    ? { id, name: clean, kind: 'parametric', peq: clonePeq(state.peq) }
    : { id, name: clean, kind: 'graphic', gains: state.gains.slice() };
  state.mine = [...state.mine, item];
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
  return {
    eqOn: state.eqOn, preset: state.preset, gains: state.gains.slice(), mode: state.mode, peq: clonePeq(state.peq),
    mine: state.mine.map(p => (p.kind === 'parametric' ? { ...p, peq: clonePeq(p.peq) } : { ...p, gains: p.gains.slice() })),
    concert: state.concert,
  };
}
export function importState(s) {
  if (!s || typeof s !== 'object') return;
  if (Array.isArray(s.gains) && s.gains.length === BANDS.length) state.gains = s.gains.map(clampDb);
  if (Array.isArray(s.mine)) {
    state.mine = s.mine
      .filter(p => p && typeof p.id === 'string' && p.id.startsWith('u:') && (p.kind === 'parametric' ? p.peq && Array.isArray(p.peq.bands) : Array.isArray(p.gains) && p.gains.length === BANDS.length))
      .slice(0, 50)
      .map(p => (p.kind === 'parametric'
        ? { id: p.id.slice(0, 24), name: String(p.name || 'My preset').slice(0, 40), kind: 'parametric', peq: clonePeq(p.peq) }
        : { id: p.id.slice(0, 24), name: String(p.name || 'My preset').slice(0, 40), kind: 'graphic', gains: p.gains.map(clampDb) }));
  }
  if (s.peq && Array.isArray(s.peq.bands)) state.peq = clonePeq(s.peq);
  state.mode = s.mode === 'parametric' ? 'parametric' : 'graphic';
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

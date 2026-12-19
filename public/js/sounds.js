// Interface sounds, synthesised so they stay soft and in tune with each other.
// Everything runs through a low-pass "felt" filter and a tiny room so nothing clicks harshly.
//
// Two audio contexts, on purpose:
// - music (audioCtx): 'playback' latency, a bigger buffer, so a busy moment on the page (typing,
//   scrolling, a heavy animation) cannot starve the sound and make it crackle. Above 96 kHz (some
//   DACs run at 192 or 384 kHz) the music is processed at 96 kHz and the system raises it to the
//   device rate: every node would otherwise cost 2 to 4 times more for sound no one can hear, and
//   96 kHz still carries 24/96 files untouched.
// - interface sounds (their own context): 'interactive' latency so a tap sounds with the tap,
//   at 48 kHz at most, and asleep when nothing has played for a while. A hiccup in this stream
//   can never reach the music, because the system mixes the two streams itself.
let ctx, sctx, bus, room, sleepTimer = 0;
let enabled = true;

const MAX_RATE = 96000;
const SFX_RATE = 48000;
let deviceRate = 0;
const AC = () => window.AudioContext || window.webkitAudioContext;
// what the output device asked for, and what FolioPlayer processes music at
export const rates = () => ({ device: deviceRate, work: ctx ? ctx.sampleRate : 0 });

function capped(latencyHint, max) {
  const C = AC();
  let c = new C({ latencyHint });
  const native = c.sampleRate;
  if (native > max) {
    try { c.close(); } catch {}
    try { c = new C({ latencyHint, sampleRate: max }); }
    catch { c = new C({ latencyHint }); }
  }
  return { c, native };
}

export function audioCtx() {
  if (!ctx) {
    const made = capped('playback', MAX_RATE);
    ctx = made.c;
    deviceRate = made.native;
  }
  return ctx;
}

function sfxCtx() {
  if (!sctx) {
    sctx = capped('interactive', SFX_RATE).c;
    bus = sctx.createGain();
    bus.gain.value = 2.8; // about 10 dB louder than before (v2.2.7): easy to notice, still well under the music
    const felt = sctx.createBiquadFilter();
    felt.type = 'lowpass';
    felt.frequency.value = 2400;
    felt.Q.value = 0.4;
    room = makeRoom(sctx);
    bus.connect(felt);
    felt.connect(sctx.destination);
    felt.connect(room.input);
    room.output.connect(sctx.destination);
  }
  return sctx;
}

function makeRoom(c) {
  // a short, warm room from four feedback delays (two per ear), darkened inside the loop.
  // It replaces a 1.4 s convolution reverb whose cost grew with the sample rate: at 192 kHz each
  // tap or chime used about a third of a CPU core, enough to break up the music playing under it.
  // This costs almost nothing at any rate; the level was matched to the old room by measurement.
  const input = c.createGain(), output = c.createGain();
  output.gain.value = 0.15;
  const merge = c.createChannelMerger(2);
  for (const [d, ch] of [[0.0297, 0], [0.0371, 1], [0.0411, 0], [0.0437, 1]]) {
    const dl = c.createDelay(0.1);
    dl.delayTime.value = d;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.5;
    const fb = c.createGain();
    fb.gain.value = Math.pow(10, -3 * d / 0.75);   // about 0.75 s to fade away
    input.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl);
    lp.connect(merge, 0, ch);
  }
  merge.connect(output);
  return { input, output };
}

export function setSoundsEnabled(v) { enabled = v; }
export function soundsEnabled() { return enabled; }

function tone({ freq, to, type = 'sine', at = 0, attack = 0.006, decay = 0.18, gain = 0.03, detune = 0 }) {
  const c = sfxCtx();
  const t0 = c.currentTime + 0.005 + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + attack + decay);
  o.detune.value = detune;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  o.connect(g);
  g.connect(bus);
  o.start(t0);
  o.stop(t0 + attack + decay + 0.05);
}

function breath({ at = 0, dur = 0.35, gain = 0.018, from = 600, to = 1400 }) {
  const c = sfxCtx();
  const t0 = c.currentTime + 0.005 + at;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.8;
  bp.frequency.setValueAtTime(from, t0);
  bp.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.45);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  src.connect(bp); bp.connect(g); g.connect(bus);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// A small palette in D major pentatonic so every sound sits together.
const N = { D4: 293.66, E4: 329.63, Fs4: 369.99, A4: 440, B4: 493.88, D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880 };

const SOUNDS = {
  tap: () => tone({ freq: N.A5, to: N.Fs5, decay: 0.07, gain: 0.018 }),
  nav: () => { tone({ freq: N.D5, decay: 0.12, gain: 0.016 }); breath({ dur: 0.18, gain: 0.006, from: 900, to: 1800 }); },
  play: () => { tone({ freq: N.A4, decay: 0.22, gain: 0.022, type: 'triangle' }); tone({ freq: N.D5, at: 0.07, decay: 0.32, gain: 0.02, type: 'triangle' }); },
  pause: () => { tone({ freq: N.D5, decay: 0.2, gain: 0.02, type: 'triangle' }); tone({ freq: N.A4, at: 0.07, decay: 0.3, gain: 0.018, type: 'triangle' }); },
  skip: () => { tone({ freq: N.E5, to: N.Fs5, decay: 0.1, gain: 0.014 }); breath({ dur: 0.22, gain: 0.007 }); },
  open: () => { breath({ dur: 0.55, gain: 0.014, from: 400, to: 1600 }); tone({ freq: N.D4, decay: 0.7, gain: 0.014, attack: 0.08 }); tone({ freq: N.A4, decay: 0.7, gain: 0.01, attack: 0.1, detune: 4 }); },
  close: () => { breath({ dur: 0.45, gain: 0.012, from: 1500, to: 450 }); tone({ freq: N.A4, decay: 0.5, gain: 0.01, attack: 0.05 }); tone({ freq: N.D4, at: 0.06, decay: 0.6, gain: 0.012, attack: 0.05 }); },
  toggle: () => tone({ freq: N.Fs5, to: N.A5, decay: 0.09, gain: 0.016 }),
  done: () => { [N.D5, N.Fs5, N.A5].forEach((f, i) => tone({ freq: f, at: i * 0.09, decay: 0.5, gain: 0.014 })); },
  chime: () => {
    [N.D4, N.A4, N.D5, N.Fs5, N.A5].forEach((f, i) => tone({ freq: f, at: i * 0.16, attack: 0.02, decay: 1.8, gain: 0.012, detune: (i % 2 ? 3 : -3) }));
  },
  soft: () => tone({ freq: N.B4, decay: 0.16, gain: 0.012 }),
  error: () => { tone({ freq: N.E4, decay: 0.2, gain: 0.02, type: 'triangle' }); tone({ freq: N.D4, at: 0.1, decay: 0.3, gain: 0.018, type: 'triangle' }); },
};

// Phones: every interface sound can also be felt (set by the app; independent of the sound setting)
let feel = null;
export const setTouchFeedback = fn => { feel = fn; };

export function sfx(name) {
  try { feel?.(name); } catch { /* no vibration */ }
  if (!enabled || !SOUNDS[name]) return;
  try {
    const c = sfxCtx();
    if (c.state === 'suspended') c.resume();
    // a tap also counts as the click browsers wait for before music may play
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    SOUNDS[name]();
    // let the interface stream sleep once the last sound (and its room) has died away
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => { if (sctx && sctx.state === 'running') sctx.suspend().catch(() => {}); }, 6000);
  } catch { /* audio not available */ }
}

// Interface sounds, synthesised so they stay soft and in tune with each other.
// Everything runs through a low-pass "felt" filter and a tiny room so nothing clicks harshly.
let ctx, bus, room;
let enabled = true;

export function audioCtx() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    bus = ctx.createGain();
    bus.gain.value = 0.9;
    const felt = ctx.createBiquadFilter();
    felt.type = 'lowpass';
    felt.frequency.value = 2400;
    felt.Q.value = 0.4;
    room = makeRoom(ctx);
    bus.connect(felt);
    felt.connect(ctx.destination);
    felt.connect(room.input);
    room.output.connect(ctx.destination);
  }
  return ctx;
}

function makeRoom(c) {
  // short, warm reverb tail from decaying filtered noise
  const len = Math.floor(c.sampleRate * 1.4);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.86 + white * 0.14; // darken
      d[i] = last * Math.pow(1 - i / len, 3.2);
    }
  }
  const conv = c.createConvolver();
  conv.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.32;
  conv.connect(wet);
  return { input: conv, output: wet };
}

export function setSoundsEnabled(v) { enabled = v; }
export function soundsEnabled() { return enabled; }

function tone({ freq, to, type = 'sine', at = 0, attack = 0.006, decay = 0.18, gain = 0.03, detune = 0 }) {
  const c = audioCtx();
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
  const c = audioCtx();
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

export function sfx(name) {
  if (!enabled || !SOUNDS[name]) return;
  try {
    const c = audioCtx();
    if (c.state === 'suspended') c.resume();
    SOUNDS[name]();
  } catch { /* audio not available */ }
}

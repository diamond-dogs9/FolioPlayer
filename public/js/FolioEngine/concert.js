// FolioSnL · ImConcert. Live and Space as one effect: each venue is a room (Live) and a way of
// placing the sound around you (Space), tuned together.
//
// Room: a reverb made by convolution. The impulse response (the room's "fingerprint") is generated
// here, never downloaded: first reflections off near walls, then a tail that dies away over the
// venue's reverb time and loses its highs faster than its lows, like air and soft seats do.
// Space: the left and right channels become two speakers in front of you, rendered with the
// browser's HRTF (a model of how a head and ears shape sound from each direction), blended with
// the plain stereo so voices keep their weight in the middle.
//
// Every venue is level-matched: turning ImConcert on, or moving between venues, does not make the
// music louder or quieter. Each makeup value was measured: stereo pink noise at -20 dBFS through the
// venue in an OfflineAudioContext, RMS after the tail has built up, matched back to the input.

export const VENUES = [
  {
    id: 'studio', name: 'Studio', line: 'Close and dry. The room stays out of the way.', meta: 'Reverb about 0.3 s',
    rt60: 0.3, predelay: 0.002, wet: 0.16, space: 0.35, angle: 30, low: 0, high: 0, damp: [9000, 4000],
    early: [[0.005, 0.5, -0.6], [0.007, 0.45, 0.6], [0.011, 0.3, -0.3], [0.013, 0.28, 0.4]], makeup: 1.396,
  },
  {
    id: 'club', name: 'Live Club', line: 'A low room with the band a few metres away.', meta: 'Reverb about 0.8 s',
    rt60: 0.8, predelay: 0.008, wet: 0.3, space: 0.5, angle: 35, low: 1.5, high: -1.5, damp: [7000, 2500],
    early: [[0.009, 0.5, -0.5], [0.012, 0.45, 0.5], [0.017, 0.35, 0.2], [0.023, 0.3, -0.3]], makeup: 1.41,
  },
  {
    id: 'hall', name: 'Concert Hall', line: 'A tall wooden hall with a long, warm tail.', meta: 'Reverb about 2.0 s',
    rt60: 2.0, predelay: 0.022, wet: 0.4, space: 0.6, angle: 40, low: 1, high: -1, damp: [8000, 2500],
    early: [[0.017, 0.45, -0.7], [0.021, 0.42, 0.7], [0.031, 0.32, -0.4], [0.038, 0.3, 0.5], [0.047, 0.22, 0]], makeup: 1.409,
  },
  {
    id: 'arena', name: 'Arena', line: 'A huge bowl. Echoes come back late from far walls.', meta: 'Reverb about 3.2 s',
    rt60: 3.2, predelay: 0.045, wet: 0.48, space: 0.55, angle: 45, low: 2, high: -3, damp: [6000, 1500],
    early: [[0.055, 0.35, -0.5], [0.07, 0.32, 0.6], [0.095, 0.25, 0], [0.13, 0.2, -0.4]], makeup: 1.33,
  },
  {
    id: 'outdoor', name: 'Outdoor Stage', line: 'No walls. The sound spreads into open air.', meta: 'Delay only, no room',
    rt60: 0.35, predelay: 0.004, wet: 0.24, space: 0.6, angle: 50, low: -1, high: -2, damp: [9000, 3000],
    early: [[0.006, 0.4, 0], [0.18, 0.18, -0.3], [0.31, 0.1, 0.4]], makeup: 1.502,
  },
];
export const venue = id => VENUES.find(v => v.id === id) || null;

// a small fixed random generator: the same venue always sounds the same
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
}

const irCache = new Map();
export function impulse(c, v) {
  const key = `${v.id}@${c.sampleRate}`;
  if (irCache.has(key)) return irCache.get(key);
  const sr = c.sampleRate;
  const tailLen = Math.min(4.5, Math.max(0.4, v.rt60 * 1.25));
  const lastEcho = Math.max(...v.early.map(e => e[0]));
  const len = Math.ceil((Math.max(tailLen, lastEcho + 0.05)) * sr);
  const ir = c.createBuffer(2, len, sr);
  const firstTail = v.early.length ? Math.min(...v.early.map(e => e[0])) : 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    const rand = rng(0x5eed + ch * 977 + v.id.length * 131);
    let lp = 0;
    const decay = -6.907755 / v.rt60;            // ln(1/1000): 60 dB down after rt60
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const k = Math.min(1, t / Math.max(0.05, v.rt60));
      const fc = v.damp[0] + (v.damp[1] - v.damp[0]) * k;    // highs die faster than lows
      const a = 1 - Math.exp(-2 * Math.PI * fc / sr);
      lp += (rand() - lp) * a;
      const onset = Math.min(1, Math.max(0, (t - firstTail) / 0.02));   // the tail grows out of the first reflections
      d[i] = lp * Math.exp(decay * t) * onset * 0.5;
    }
    for (const [at, g, pan] of v.early) {
      const i = Math.round(at * sr);
      if (i >= len) continue;
      const side = ch === 0 ? (1 - pan) / 2 : (1 + pan) / 2;
      d[i] += g * Math.sqrt(side);
      if (i + 1 < len) d[i + 1] += g * Math.sqrt(side) * 0.35;      // a reflection is never a perfect click
    }
  }
  irCache.set(key, ir);
  return ir;
}

// One venue as a little graph: input -> tone -> (direct stereo + HRTF speakers) + room -> output
export function makeVenue(c, v) {
  const input = c.createGain();
  const output = c.createGain();
  output.gain.value = 0;

  const lowShelf = c.createBiquadFilter();
  lowShelf.type = 'lowshelf'; lowShelf.frequency.value = 180; lowShelf.gain.value = v.low;
  const highShelf = c.createBiquadFilter();
  highShelf.type = 'highshelf'; highShelf.frequency.value = 6000; highShelf.gain.value = v.high;
  input.connect(lowShelf).connect(highShelf);

  // Space: plain stereo plus two virtual speakers
  const plain = c.createGain();
  plain.gain.value = 1 - v.space;
  highShelf.connect(plain);

  const split = c.createChannelSplitter(2);
  highShelf.connect(split);
  const speakers = c.createGain();
  speakers.gain.value = v.space;
  const panners = [-1, 1].map((side, ch) => {
    const p = c.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'linear';
    p.refDistance = 1; p.maxDistance = 10000; p.rolloffFactor = 0;   // placement only, no level change
    const az = (v.angle * Math.PI) / 180;
    const x = Math.sin(az) * side, z = -Math.cos(az);
    if (p.positionX) { p.positionX.value = x; p.positionY.value = 0; p.positionZ.value = z; }
    else p.setPosition(x, 0, z);
    split.connect(p, ch);
    p.connect(speakers);
    return p;
  });
  const dry = c.createGain();
  dry.gain.value = 1 - v.wet * 0.5;
  plain.connect(dry);
  speakers.connect(dry);

  // Live: the room
  const pre = c.createDelay(0.2);
  pre.delayTime.value = v.predelay;
  const conv = c.createConvolver();
  conv.normalize = true;
  conv.buffer = impulse(c, v);
  const wet = c.createGain();
  wet.gain.value = v.wet;
  highShelf.connect(pre).connect(conv).connect(wet);

  const makeup = c.createGain();
  makeup.gain.value = v.makeup;
  dry.connect(makeup);
  wet.connect(makeup);
  makeup.connect(output);

  const nodes = [input, lowShelf, highShelf, plain, split, speakers, ...panners, dry, pre, conv, wet, makeup, output];
  return {
    v, input, output,
    dispose() { for (const n of nodes) { try { n.disconnect(); } catch {} } },
  };
}

// FolioSnL · ImConcert. Live and Space as one effect: each venue is a room (Live) and a way of
// placing the sound around you (Space), tuned together.
//
// Built only from the browser's own audio nodes, never an AudioWorklet: native nodes run on the
// real-time audio thread, while a worklet moves all of a page's audio to a thread the system may
// put behind typing, scrolling or a busy page, and that is when music crackles. Every part costs
// the same however long the room rings.
//
//   input -> venue tone -> Space: crossfeed (the far ear hears each speaker a little later and
//                          duller) and stage width ----------------------------------------> dry
//                       -> mono -> early reflections (delay taps, panned) ------------------+
//                               -> predelay -> two allpasses -> 4 damped combs per ear -> 2 allpasses per ear -> wet
//
// Every venue is level-matched and its reverb time measured (Schroeder integration); see the
// tests. Turning ImConcert on, or moving between venues, does not make the music louder.

export const VENUES = [
  {
    id: 'studio', name: 'Studio', line: 'Close and dry. The room stays out of the way.', meta: 'Reverb about 0.3 s',
    rt60: 0.3, predelay: 0.002, wet: 0.16, space: 0.35, angle: 30, low: 0, high: 0, damp: [9000, 4000],
    early: [[0.005, 0.5, -0.6], [0.007, 0.45, 0.6], [0.011, 0.3, -0.3], [0.013, 0.28, 0.4]], size: 0.35, width: 1.0, makeup: 1.148,
  },
  {
    id: 'club', name: 'Live Club', line: 'A low room with the band a few metres away.', meta: 'Reverb about 0.8 s',
    rt60: 0.8, predelay: 0.008, wet: 0.3, space: 0.5, angle: 35, low: 1.5, high: -1.5, damp: [7000, 2500],
    early: [[0.009, 0.5, -0.5], [0.012, 0.45, 0.5], [0.017, 0.35, 0.2], [0.023, 0.3, -0.3]], size: 0.6, width: 1.05, makeup: 1.018,
  },
  {
    id: 'hall', name: 'Concert Hall', line: 'A tall wooden hall with a long, warm tail.', meta: 'Reverb about 2.0 s',
    rt60: 2.0, predelay: 0.022, wet: 0.4, space: 0.6, angle: 40, low: 1, high: -1, damp: [8000, 2500],
    early: [[0.017, 0.45, -0.7], [0.021, 0.42, 0.7], [0.031, 0.32, -0.4], [0.038, 0.3, 0.5], [0.047, 0.22, 0]], size: 1.0, width: 1.1, makeup: 0.98,
  },
  {
    id: 'arena', name: 'Arena', line: 'A huge bowl. Echoes come back late from far walls.', meta: 'Reverb about 3.2 s',
    rt60: 3.2, predelay: 0.045, wet: 0.48, space: 0.55, angle: 45, low: 2, high: -3, damp: [6000, 1500],
    early: [[0.055, 0.35, -0.5], [0.07, 0.32, 0.6], [0.095, 0.25, 0], [0.13, 0.2, -0.4]], size: 1.7, width: 1.2, makeup: 0.825,
  },
  {
    id: 'outdoor', name: 'Outdoor Stage', line: 'No walls. The sound spreads into open air.', meta: 'Delay only, no room',
    rt60: 0.35, predelay: 0.004, wet: 0.24, space: 0.6, angle: 50, low: -1, high: -2, damp: [9000, 3000],
    early: [[0.006, 0.4, 0], [0.18, 0.18, -0.3], [0.31, 0.1, 0.4]], size: 0.45, width: 1.15, makeup: 1.263,
  },
];
export const venue = id => VENUES.find(v => v.id === id) || null;



export function loadConcert() { return Promise.resolve(); }   // nothing to load: native nodes only

// ---------- self-calibration ----------
// The same venue comes out a little louder or quieter depending on the sample rate and the browser
// (delay lines inside feedback loops are not quite identical everywhere): up to 2 dB in our tests.
// So each device measures its own venues once, silently and offline, at its own rate, the same way
// the tests do: stereo pink noise at -20 dBFS, RMS after the tail has built up, matched to the
// input. The result is kept on the device. Until it is ready, the table's values are used.
const CAL_V = 4;   // 4: the allpass form changed
const calKey = rate => `folio.concert.cal.v${CAL_V}.${rate}`;
const calMem = new Map();
export function calibration(rate) {
  if (calMem.has(rate)) return calMem.get(rate);
  try { const s = JSON.parse(localStorage.getItem(calKey(rate)) || 'null'); if (s && typeof s === 'object') { calMem.set(rate, s); return s; } } catch {}
  return null;
}
let calRunning = null;
export function calibrate(rate) {
  if (calibration(rate)) return Promise.resolve(calibration(rate));
  if (calRunning) return calRunning;
  calRunning = (async () => {
    const secs = 8, n = Math.round(rate * secs), out = {};
    const pink = seed => {
      let st = seed >>> 0; const r = () => { st = (st * 1664525 + 1013904223) >>> 0; return st / 4294967296 * 2 - 1; };
      const x = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, e = 0;
      for (let i = 0; i < n; i++) {
        const w = r();
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; e += x[i] * x[i];
      }
      const k = 0.1 / Math.sqrt(e / n);
      for (let i = 0; i < n; i++) x[i] *= k;
      return x;
    };
    const L = pink(7), R = pink(99);
    for (const v of VENUES) {
      const c = new OfflineAudioContext(2, n, rate);
      const b = c.createBuffer(2, n, rate); b.copyToChannel(L, 0); b.copyToChannel(R, 1);
      const src = c.createBufferSource(); src.buffer = b;
      const vn = makeVenue(c, v, 1);
      vn.output.gain.value = 1;
      src.connect(vn.input); vn.output.connect(c.destination); src.start();
      const res = await c.startRendering();
      // compare like with like: the output against the input over the very same stretch of time
      let e = 0, ei = 0;
      const from = Math.round(rate * 3);   // after even the arena's tail has built up
      for (let ch = 0; ch < 2; ch++) {
        const d = res.getChannelData(ch), x = ch ? R : L;
        for (let i = from; i < n; i++) { e += d[i] * d[i]; ei += x[i] * x[i]; }
      }
      const ratio = Math.sqrt(e / ei);
      out[v.id] = ratio > 0.05 && ratio < 20 ? +(1 / ratio).toFixed(4) : v.makeup;   // never trust a broken render
      await new Promise(r => setTimeout(r, 30));    // breathe between venues: the page stays smooth
    }
    calMem.set(rate, out);
    try { localStorage.setItem(calKey(rate), JSON.stringify(out)); } catch {}
    return out;
  })().finally(() => { calRunning = null; });
  return calRunning;
}

// comb lengths for a "size 1" room, ms: four per ear, spread like Freeverb's so the ears differ
const COMBS_L = [25.3, 29.0, 32.3, 35.3], COMBS_R = [26.9, 30.4, 33.8, 36.7];
const AP_IN = [5.0, 1.7], AP_OUT_L = [12.6, 7.7], AP_OUT_R = [10.0, 5.1];
const RT_FIX = 1.06;  // measured (Schroeder T20): without it the big rooms ring about 8% short

function allpass(c, ms, g = 0.5) {
  // Schroeder allpass: v = x + g·v[n-D],  y = -g·v + v[n-D]  =  -g·x + (1-g²)·v[n-D]
  // Written in the second form on purpose. A browser runs a feedback loop one block late at the point where
  // it re-enters the loop, and with the first form (the output fed from both v and v[n-D]) that point
  // depended on how the browser happened to order the nodes: the same venue sounded a little different
  // from one session to the next. Here the loop is only entered through the delay, so every session, and
  // the Android player that copies it, hears the same room.
  const input = c.createGain(), sum = c.createGain(), out = c.createGain();
  const d = c.createDelay(0.1); d.delayTime.value = ms / 1000;
  const fb = c.createGain(); fb.gain.value = g;
  const ff = c.createGain(); ff.gain.value = -g;
  const through = c.createGain(); through.gain.value = 1 - g * g;
  input.connect(sum); sum.connect(d); d.connect(fb); fb.connect(sum);
  input.connect(ff); ff.connect(out); d.connect(through); through.connect(out);
  return { input, output: out, nodes: [input, sum, out, d, fb, ff, through] };
}

// makeupOverride: used by the calibration itself (1 = measure the raw level)
export function makeVenue(c, v, makeupOverride) {
  const nodes = [];
  const n = x => (nodes.push(x), x);
  const gain = g => { const x = n(c.createGain()); x.gain.value = g; return x; };
  const delay = sec => { const x = n(c.createDelay(Math.max(1, sec + 0.01))); x.delayTime.value = sec; return x; };
  const filt = (type, f, extra = {}) => { const x = n(c.createBiquadFilter()); x.type = type; x.frequency.value = f; if (extra.gain != null) x.gain.value = extra.gain; if (extra.Q != null) x.Q.value = extra.Q; return x; };

  const input = gain(1);
  const output = gain(0);
  const makeup = gain(makeupOverride ?? calibration(c.sampleRate)?.[v.id] ?? v.makeup);
  makeup.connect(output);

  // venue tone
  const low = filt('lowshelf', 180, { gain: v.low });
  const high = filt('highshelf', 6000, { gain: v.high });
  input.connect(low).connect(high);

  // Space: crossfeed with the head's delay and shadow
  const az = v.angle * Math.PI / 180;
  const itd = 0.0875 / 343 * (az + Math.sin(az));          // Woodworth's spherical head, seconds
  const cross = v.space * 0.75, norm = 1 / (1 + cross * 0.55);
  const split = n(c.createChannelSplitter(2));
  high.connect(split);
  const mix = n(c.createChannelMerger(2));
  [0, 1].forEach(ch => {
    const same = gain(norm);
    split.connect(same, ch); same.connect(mix, 0, ch);
    const far = delay(itd);
    const shade = filt('lowpass', 650 + 1400 * (1 - Math.sin(az)), { Q: 0.5 });
    const g = gain(cross * norm);
    split.connect(far, ch); far.connect(shade).connect(g); g.connect(mix, 0, 1 - ch);
  });
  // stage width, as mid/side: L' = a·L + b·R, R' = a·R + b·L
  const w = v.width, a = (1 + w) / 2, b = (1 - w) / 2;
  const split2 = n(c.createChannelSplitter(2)), wide = n(c.createChannelMerger(2));
  mix.connect(split2);
  [[0, 0, a], [1, 0, b], [1, 1, a], [0, 1, b]].forEach(([from, to, k]) => { const g = gain(k); split2.connect(g, from); g.connect(wide, 0, to); });
  const dry = gain(1 - v.wet * 0.5);
  wide.connect(dry).connect(makeup);

  // the room hears the mid of the stage
  const mono = n(c.createGain());
  mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.channelInterpretation = 'speakers';
  high.connect(mono);
  const wet = gain(v.wet);
  wet.connect(makeup);

  // early reflections
  const er = n(c.createChannelMerger(2));
  for (const [t, g, pan] of v.early) {
    const d = delay(t + v.predelay);
    mono.connect(d);
    const gl = gain(g * Math.sqrt((1 - pan) / 2)), gr = gain(g * Math.sqrt((1 + pan) / 2));
    d.connect(gl); d.connect(gr); gl.connect(er, 0, 0); gr.connect(er, 0, 1);
  }
  const erLp = filt('lowpass', v.damp[0], { Q: 0.5 });
  er.connect(erLp).connect(wet);

  // the tail
  const pre = delay(Math.max(0.001, v.predelay));
  mono.connect(pre);
  let x = pre;
  for (const ms of AP_IN) { const ap = allpass(c, ms); nodes.push(...ap.nodes); x.connect(ap.input); x = ap.output; }
  const rt = Math.max(0.1, v.rt60) * RT_FIX;
  const tail = n(c.createChannelMerger(2));
  [[COMBS_L, AP_OUT_L, 0], [COMBS_R, AP_OUT_R, 1]].forEach(([combs, aps, ch]) => {
    const sum = gain(0.35 / combs.length * 4);
    for (const ms of combs) {
      const d = ms * v.size / 1000;
      const loop = gain(1), line = delay(d);
      // a gentle one-pole lowpass (6 dB per octave) inside the loop: highs fade a little faster
      // each time round, as in a real room; a steeper filter would empty the tail too soon
      const k = 1 - Math.exp(-2 * Math.PI * v.damp[1] / c.sampleRate);
      const damp = n(c.createIIRFilter([k], [1, -(1 - k)]));
      const fb = gain(Math.pow(10, -3 * d / rt));
      x.connect(loop); loop.connect(line); line.connect(damp); damp.connect(fb); fb.connect(loop);
      damp.connect(sum);
    }
    let y = sum;
    for (const ms of aps) { const ap = allpass(c, ms * Math.max(0.5, v.size)); nodes.push(...ap.nodes); y.connect(ap.input); y = ap.output; }
    y.connect(tail, 0, ch);
  });
  tail.connect(wet);

  return {
    v, input, output, makeup,
    dispose() { for (const x of nodes) { try { x.disconnect(); } catch {} } },
  };
}

// FolioSnL · ImConcert, running on the audio thread.
//
// One venue = one of these processors. The cost per sample is fixed: it does not grow with how long
// the room rings, so a 3-second arena costs the same as a small studio, and a DAC at 192 kHz only
// costs what 192 kHz costs. (A convolution reverb grows with both, and at high sample rates it could
// not keep up: the music broke up or went silent.)
//
//   input -> venue tone -> Space (two virtual speakers in front of you) ----------------> dry
//                       -> predelay -> early reflections (the near walls) ------------+
//                                   -> diffusion -> 8-line feedback delay network ----+-> wet
//
// Space: each ear hears its own speaker, and the other one a fraction of a millisecond later and
// duller, because the head is in the way (the interaural time difference and head shadow). That
// is what makes headphones sound like speakers in front of you instead of inside your head.
// The tail: eight delay lines feed back into each other through a Householder matrix; each line
// loses energy so the whole room is 60 dB down after the venue's reverb time, and loses highs
// faster than lows, like air and soft seats.

const TAU = Math.PI * 2;

function shelf(type, f, db, sr) {
  // RBJ cookbook shelf, slope 1
  const A = Math.pow(10, db / 40), w = TAU * f / sr, c = Math.cos(w), s = Math.sin(w);
  const al = s / 2 * Math.SQRT2, sq = 2 * Math.sqrt(A) * al;
  let b0, b1, b2, a0, a1, a2;
  if (type === 'low') {
    b0 = A * ((A + 1) - (A - 1) * c + sq); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - sq);
    a0 = (A + 1) + (A - 1) * c + sq; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - sq;
  } else {
    b0 = A * ((A + 1) + (A - 1) * c + sq); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sq);
    a0 = (A + 1) - (A - 1) * c + sq; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sq;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
}
function biq(f, x) {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y;
  return y;
}
const onePole = (fc, sr) => 1 - Math.exp(-TAU * fc / sr);

// delay line lengths for a "size 1" room, in milliseconds: spread out, no common factors
const BASE_MS = [29.7, 37.1, 41.1, 43.7, 47.9, 53.3, 59.9, 67.1];

class FolioConcert extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const v = options.processorOptions || {};
    const sr = sampleRate;
    this.lowS = [shelf('low', 180, v.low || 0, sr), shelf('low', 180, v.low || 0, sr)];
    this.highS = [shelf('high', 6000, v.high || 0, sr), shelf('high', 6000, v.high || 0, sr)];

    // Space
    const az = (v.angle || 30) * Math.PI / 180;
    const itd = 0.0875 / 343 * (az + Math.sin(az));            // Woodworth's spherical head, seconds
    this.xd = Math.max(1, Math.round(itd * sr));
    this.xbuf = [new Float32Array(this.xd + 1), new Float32Array(this.xd + 1)];
    this.xp = 0;
    this.shadow = onePole(650 + 1400 * (1 - Math.sin(az)), sr);   // the far ear hears less treble
    this.xlp = [0, 0];
    this.cross = (v.space || 0) * 0.75;
    this.dryNorm = 1 / (1 + this.cross * 0.55);
    this.width = v.width || 1;

    // predelay + early reflections, from one shared buffer of the mid signal
    const erMax = Math.max(0.01, ...(v.early || []).map(e => e[0]));
    this.blen = Math.ceil((erMax + (v.predelay || 0) + 0.06) * sr) + 2;
    this.buf = new Float32Array(this.blen);
    this.bp = 0;
    this.pre = Math.max(1, Math.round((v.predelay || 0) * sr));
    this.taps = (v.early || []).map(([t, g, pan]) => ({
      d: Math.max(1, Math.round((t + (v.predelay || 0)) * sr)),
      l: g * Math.sqrt((1 - pan) / 2), r: g * Math.sqrt((1 + pan) / 2),
    }));
    this.erLp = onePole((v.damp || [8000])[0], sr);
    this.erl = 0; this.err = 0;

    // diffusion: two short allpasses smear the input before it enters the tail
    this.ap = [0.0047, 0.0071].map(s => ({ b: new Float32Array(Math.max(2, Math.round(s * sr))), p: 0 }));

    // the tail
    // the damping filter in the loop also takes energy out, which shortens the tail by about a
    // quarter; measured with Schroeder integration and corrected here so each venue rings as long
    // as its reverb time says
    const size = v.size || 1, rt = Math.max(0.1, v.rt60 || 1) * 1.37;
    this.lines = BASE_MS.map(ms => {
      const n = Math.max(8, Math.round(ms * size / 1000 * sr));
      return { b: new Float32Array(n), p: 0, n, g: Math.pow(10, -3 * n / (rt * sr)), lp: 0 };
    });
    // highs fade faster: the loop filter's cutoff, from bright at first to the venue's darker end
    this.tailLp = onePole((v.damp || [8000, 3000])[1], sr);
    this.out = new Float32Array(8);

    this.wet = v.wet || 0;
    this.dry = 1 - this.wet * 0.5;
    this.makeup = v.makeup || 1;
    this.tailGain = 0.35;
  }

  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!out || !out.length) return true;
    const iL = inp && inp[0], iR = inp && (inp[1] || inp[0]);
    const oL = out[0], oR = out[1] || out[0];
    const n = oL.length;
    const { lowS, highS, xbuf, xd, shadow, xlp, cross, dryNorm, width, buf, blen, taps, pre, erLp, ap, lines, tailLp, wet, dry, makeup, tailGain } = this;
    let xp = this.xp, bp = this.bp, erl = this.erl, err = this.err;
    const o = this.out;
    for (let i = 0; i < n; i++) {
      let l = iL ? iL[i] : 0, r = iR ? iR[i] : 0;
      l = biq(highS[0], biq(lowS[0], l));
      r = biq(highS[1], biq(lowS[1], r));

      // Space: crossfeed with the head's delay and shadow, then the stage width
      const dl = xbuf[0][xp], dr = xbuf[1][xp];
      xbuf[0][xp] = l; xbuf[1][xp] = r;
      xp = xp + 1 > xd ? 0 : xp + 1;
      xlp[0] += (dr - xlp[0]) * shadow;       // right speaker reaching the left ear
      xlp[1] += (dl - xlp[1]) * shadow;
      let sl = (l + cross * xlp[0]) * dryNorm, sr = (r + cross * xlp[1]) * dryNorm;
      const mid = (sl + sr) * 0.5, side = (sl - sr) * 0.5 * width;
      sl = mid + side; sr = mid - side;

      // the room hears the mid of what reaches the stage
      buf[bp] = (l + r) * 0.5;
      let el = 0, er = 0;
      for (let k = 0; k < taps.length; k++) {
        const t = taps[k];
        let j = bp - t.d; if (j < 0) j += blen;
        const s = buf[j];
        el += s * t.l; er += s * t.r;
      }
      erl += (el - erl) * erLp; err += (er - err) * erLp;

      let j = bp - pre; if (j < 0) j += blen;
      let x = buf[j];
      bp = bp + 1 >= blen ? 0 : bp + 1;
      for (let a = 0; a < 2; a++) {             // allpass, g = 0.6
        const A = ap[a], z = A.b[A.p];
        const y = z - 0.6 * x;
        A.b[A.p] = x + 0.6 * y;
        A.p = A.p + 1 >= A.b.length ? 0 : A.p + 1;
        x = y;
      }

      // eight lines, Householder feedback: each gets the input plus its own output minus a quarter of all
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const L = lines[k];
        let y = L.b[L.p];
        L.lp += (y - L.lp) * tailLp;            // damping inside the loop
        y = L.lp * L.g;
        o[k] = y; sum += y;
      }
      const h = sum * 0.25;
      let tl = 0, tr = 0;
      for (let k = 0; k < 8; k++) {
        const L = lines[k];
        L.b[L.p] = o[k] - h + ((k & 1) ? -x : x) * 0.5;
        L.p = L.p + 1 >= L.n ? 0 : L.p + 1;
        if (k & 1) tr += o[k]; else tl += o[k];
      }

      oL[i] = (sl * dry + (erl + tl * tailGain) * wet) * makeup;
      if (oR !== oL) oR[i] = (sr * dry + (err + tr * tailGain) * wet) * makeup;
    }
    this.xp = xp; this.bp = bp; this.erl = erl; this.err = err;
    return true;
  }
}
registerProcessor('folio-concert', FolioConcert);

// FolioAudio · the safety limiter. Runs on the audio thread.
// Looks 5 ms ahead, so it can turn a peak down before it arrives instead of clipping it, then lets go
// slowly (about 120 ms) so the music does not pump. The ceiling sits 1 dB under full scale.
class FolioLimiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = Math.max(1, Math.round(sampleRate * 0.005));    // lookahead in samples
    this.bufL = new Float32Array(this.n);
    this.bufR = new Float32Array(this.n);
    this.pos = 0;
    this.ceil = Math.pow(10, -1 / 20);
    this.g = 1;          // the gain applied now
    this.hold = 1;       // the lowest gain asked for inside the lookahead window
    this.holdLeft = 0;
    this.attack = 1 - Math.exp(-1 / (this.n / 5));           // reaches the target well inside the window
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.12));
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!out || !out.length) return true;
    const inL = inp && inp[0], inR = inp && (inp[1] || inp[0]);
    const oL = out[0], oR = out[1] || null;
    const frames = oL.length, n = this.n, ceil = this.ceil;
    for (let i = 0; i < frames; i++) {
      const l = inL ? inL[i] : 0, r = inR ? inR[i] : 0;
      const peak = Math.max(Math.abs(l), Math.abs(r));
      const want = peak > ceil ? ceil / peak : 1;
      if (want <= this.hold) { this.hold = want; this.holdLeft = n; }
      else if (this.holdLeft > 0) this.holdLeft--;
      else this.hold = want;
      this.g += (this.hold - this.g) * (this.hold < this.g ? this.attack : this.release);
      const dl = this.bufL[this.pos], dr = this.bufR[this.pos];
      this.bufL[this.pos] = l; this.bufR[this.pos] = r;
      this.pos = (this.pos + 1) % n;
      let yl = dl * this.g, yr = dr * this.g;
      if (yl > ceil) yl = ceil; else if (yl < -ceil) yl = -ceil;   // last guard, almost never reached
      if (yr > ceil) yr = ceil; else if (yr < -ceil) yr = -ceil;
      oL[i] = yl;
      if (oR) oR[i] = yr;
    }
    return true;
  }
}
registerProcessor('folio-limiter', FolioLimiter);

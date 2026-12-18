// FolioAudio · reading and writing equaliser settings, and drawing what they do.
//
// Import understands the text other tools give you:
//   - Equalizer APO / Peace "Parametric EQ" text, which Squiglink (squig.link), AutoEQ (autoeq.app)
//     and many headphone sites export:   Preamp: -6.2 dB
//                                         Filter 1: ON PK Fc 105 Hz Gain 5.5 dB Q 0.70
//   - AutoEQ / Wavelet "GraphicEQ" lines: GraphicEQ: 20 -6.2; 21 -6.1; ...
// Export writes the Equalizer APO form, so a FolioPlayer EQ can go back to those tools.
//
// Everything read is checked and clamped: a file can only ever set filters within safe ranges.

export const PEQ_MAX = 20;           // filters per parametric EQ (AutoEQ uses 10, some sites 15)
export const PEQ_TYPES = [
  ['peaking', 'PK', 'Peak'],
  ['lowshelf', 'LSC', 'Low shelf'],
  ['highshelf', 'HSC', 'High shelf'],
  ['lowpass', 'LP', 'Low pass'],
  ['highpass', 'HP', 'High pass'],
];
export const hasGain = type => type === 'peaking' || type === 'lowshelf' || type === 'highshelf';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = s => { const x = parseFloat(String(s).replace(',', '.')); return Number.isFinite(x) ? x : NaN; };

export function cleanBand(b) {
  const type = PEQ_TYPES.some(t => t[0] === b?.type) ? b.type : 'peaking';
  const f = clamp(Math.round(num(b?.f) || 1000), 20, 20000);
  const g = hasGain(type) ? clamp(Math.round((num(b?.g) || 0) * 10) / 10, -20, 20) : 0;
  const q = clamp(Math.round((num(b?.q) || 0.71) * 100) / 100, 0.1, 20);
  return { type, f, g, q, on: b?.on !== false };
}

// ---------- import ----------
const TYPE_OF = { PK: 'peaking', PEQ: 'peaking', LS: 'lowshelf', LSC: 'lowshelf', HS: 'highshelf', HSC: 'highshelf', LP: 'lowpass', LPQ: 'lowpass', HP: 'highpass', HPQ: 'highpass' };
export function parseEq(text) {
  const src = String(text || '').slice(0, 200000);
  // GraphicEQ: "GraphicEQ: f g; f g; ..."
  const ge = src.match(/GraphicEQ\s*:\s*([^\n]+)/i);
  if (ge) {
    const pts = ge[1].split(';').map(p => p.trim().split(/\s+/).map(num)).filter(p => p.length >= 2 && p[0] > 0 && Number.isFinite(p[1]))
      .map(([f, g]) => [clamp(f, 10, 24000), clamp(g, -30, 30)]).sort((a, b) => a[0] - b[0]);
    if (pts.length >= 2) return { kind: 'graphic', points: pts.slice(0, 2000) };
  }
  let preamp = null, skipped = 0;
  const bands = [];
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const pre = line.match(/^Preamp\s*:\s*([-+]?[\d.,]+)\s*dB/i);
    if (pre) { const p = num(pre[1]); if (Number.isFinite(p)) preamp = clamp(p, -30, 10); continue; }
    const m = line.match(/^Filter\s*\d*\s*:\s*(ON|OFF)\s+([A-Z]+)(?:\s+[\d.]+\s*dB)?\s+Fc\s+([\d.,]+)\s*Hz(?:\s+Gain\s+([-+]?[\d.,]+)\s*dB)?(?:\s+Q\s+([\d.,]+))?/i);
    if (!m) { if (/^Filter/i.test(line)) skipped++; continue; }
    const type = TYPE_OF[m[2].toUpperCase()];
    if (!type) { skipped++; continue; }
    if (bands.length >= PEQ_MAX) { skipped++; continue; }
    bands.push(cleanBand({ type, f: num(m[3]), g: m[4] != null ? num(m[4]) : 0, q: m[5] != null ? num(m[5]) : (type.endsWith('shelf') ? 0.71 : 0.71), on: m[1].toUpperCase() === 'ON' }));
  }
  if (!bands.length) return null;
  return { kind: 'parametric', preamp, bands, skipped };
}

// ---------- export ----------
const CODE = Object.fromEntries(PEQ_TYPES.map(([t, c]) => [t, c]));
export function toApoText(bands, preamp) {
  const lines = [`Preamp: ${(Math.round(preamp * 10) / 10).toFixed(1)} dB`];
  bands.forEach((b, i) => {
    const gain = hasGain(b.type) ? ` Gain ${b.g.toFixed(1)} dB` : '';
    lines.push(`Filter ${i + 1}: ${b.on === false ? 'OFF' : 'ON'} ${CODE[b.type]} Fc ${Math.round(b.f)} Hz${gain} Q ${b.q.toFixed(2)}`);
  });
  return lines.join('\n') + '\n';
}

// ---------- the response, worked out exactly as the browser's BiquadFilterNode does ----------
// (Audio EQ Cookbook formulas, with the Web Audio spec's choices: shelves have a fixed slope of 1,
// and lowpass/highpass take Q in dB, so a linear Q from a file is converted when it is applied.)
export const qForNode = (type, q) => (type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(q) : q);
function coeffs(type, f, g, qNode, sr) {
  const w = 2 * Math.PI * clamp(f, 1, sr / 2 - 1) / sr, cw = Math.cos(w), sw = Math.sin(w);
  const A = Math.pow(10, g / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'peaking') {
    const al = sw / (2 * qNode);
    b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
  } else if (type === 'lowshelf' || type === 'highshelf') {
    const al = sw / 2 * Math.SQRT2, sq = 2 * Math.sqrt(A) * al, s = type === 'lowshelf' ? 1 : -1;
    b0 = A * ((A + 1) - s * (A - 1) * cw + sq); b1 = 2 * s * A * ((A - 1) - s * (A + 1) * cw); b2 = A * ((A + 1) - s * (A - 1) * cw - sq);
    a0 = (A + 1) + s * (A - 1) * cw + sq; a1 = -2 * s * ((A - 1) + s * (A + 1) * cw); a2 = (A + 1) + s * (A - 1) * cw - sq;
  } else {
    const al = sw / (2 * Math.pow(10, qNode / 20));
    if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
    else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function magDb([b0, b1, b2, a1, a2], f, sr) {
  const w = 2 * Math.PI * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2);
  const dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-20);
}
export const FREQS = Array.from({ length: 160 }, (_, i) => 20 * Math.pow(1000, i / 159));
// filters: [{ type, f, g, q (as the node takes it) }]  ->  dB at each of FREQS
export function response(filters, sr = 48000) {
  const cs = filters.map(x => coeffs(x.type, x.f, x.g, x.q, sr));
  return FREQS.map(f => cs.reduce((s, c) => s + magDb(c, f, sr), 0));
}
export const peakDb = curve => Math.max(...curve);

// a GraphicEQ curve, read at the ten graphic bands (the average over each band's octave)
export function pointsToBands(points, bands) {
  const at = f => {
    if (f <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) if (f <= points[i][0]) {
      const [f0, g0] = points[i - 1], [f1, g1] = points[i];
      return g0 + (g1 - g0) * (Math.log(f / f0) / Math.log(f1 / f0));
    }
    return points[points.length - 1][1];
  };
  return bands.map(fc => {
    let s = 0; const n = 9;
    for (let k = 0; k < n; k++) s += at(fc * Math.pow(2, -0.5 + k / (n - 1)));
    return s / n;
  });
}

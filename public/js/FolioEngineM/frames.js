// The frame meter (Settings › Other › Frame meter, Android only, off by default).
// While it is on, every big motion (Now Playing, ImConcert, Lyrics, Up next, Info) is measured twice:
// by Android, which counts the frames that really reach the screen (FolioFrames.java), and by the page,
// which counts its own animation frames. The results stay in memory on this phone until they are copied.
const P = () => window.Capacitor?.Plugins?.FolioFrames;
let cur = null;
export const results = [];
export const meter = { on: false };

export function measure(name, ms) {
  if (!meter.on) return;
  if (cur) finish();
  const c = cur = { name, t0: performance.now(), ms, raf: [], android: P()?.start?.().catch(() => null) };
  const tick = t => {
    if (cur !== c) return;
    c.raf.push(t);
    if (t - c.t0 < ms + 120) requestAnimationFrame(tick); else finish();
  };
  requestAnimationFrame(tick);
}

async function finish() {
  const c = cur;
  cur = null;
  if (!c) return;
  await c.android;
  let a = null;
  try { a = await P()?.stop?.(); } catch { a = null; }
  // the first gap is the wait before the motion starts; the rest is the motion itself
  const start = c.raf.length ? c.raf[0] - c.t0 : 0;
  const gaps = c.raf.slice(1).map((t, i) => t - c.raf[i]);
  const span = c.raf.length > 1 ? c.raf[c.raf.length - 1] - c.raf[0] : 0;
  const r = {
    name: c.name,
    screen: a && a.frames > 1 ? a : null,
    page: gaps.length ? { fps: Math.round(gaps.length / (span / 1000)), worst: Math.round(Math.max(...gaps) * 10) / 10, ms: Math.round(span), start: Math.round(start) } : null,
  };
  results.unshift(r);
  if (results.length > 60) results.length = 60;
  dispatchEvent(new CustomEvent('folio-frames', { detail: r }));
}

export const line = r => {
  const s = r.screen, p = r.page;
  return `${r.name}: ` + (s ? `start ${s.start} ms, then ${s.fps} fps at ${s.hz} Hz over ${s.ms} ms, ${s.missed} missed, worst gap ${s.worstGap} ms, worst frame ${s.worstWork} ms, ${s.slow} slow` : 'screen: no frames reported')
    + (p ? ` | page ${p.fps} fps, worst ${p.worst} ms` : '');
};

export function report(header) {
  return [header, ...results.slice().reverse().map(line)].join('\n');
}

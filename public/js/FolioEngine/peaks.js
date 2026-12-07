// Waveform from the song itself: loudness per slice, decoded once at a low rate and cached.
// Mastered music is loud almost everywhere, so the raw numbers draw a flat block.
// shape() keeps the data but tunes it: a light smoothing, then each song is stretched
// between its own quiet and loud moments, so its intro, verses and drops stay visible.
import { db } from './db.js';
import { getFile } from './library.js';
import { nativePeaks } from '../FolioEngineM/music.js';

export const PEAK_COUNT = 160;
const KEY = id => 'rms1:' + id;
const pending = new Map();

export async function cachedLoudness(track) {
  return db.get('peaks', KEY(track.id));
}

export function loudness(track) {
  if (pending.has(track.id)) return pending.get(track.id);
  const job = (async () => {
    const cached = await db.get('peaks', KEY(track.id));
    if (cached) return cached;
    const file = await getFile(track, false);
    if (!file) return null;
    // On Android, Folio Engine M decodes with the phone's own decoder instead of loading the whole file here
    if (file.mediaId != null) {
      const rms = await nativePeaks(file.mediaId, PEAK_COUNT);
      if (rms) db.set('peaks', KEY(track.id), rms);
      return rms;
    }
    if (file.size > 300 * 1024 * 1024) return null;
    const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer());
    const data = audio.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / PEAK_COUNT));
    const rms = [];
    for (let i = 0; i < PEAK_COUNT; i++) {
      let sum = 0;
      const end = Math.min(data.length, (i + 1) * step);
      for (let j = i * step; j < end; j++) sum += data[j] * data[j];
      rms.push(Math.sqrt(sum / Math.max(1, end - i * step)));
    }
    db.set('peaks', KEY(track.id), rms);
    return rms;
  })().catch(err => { console.warn('[peaks]', track.name, err); return null; }).finally(() => pending.delete(track.id));
  pending.set(track.id, job);
  return job;
}

export function shape(rms) {
  const n = rms.length;
  // 1. light smoothing: neighbours blend in, so the outline flows instead of jittering
  const smooth = rms.map((_, i) => {
    let s = 0, w = 0;
    for (let k = -3; k <= 3; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      const wt = 4 - Math.abs(k);
      s += rms[j] * wt; w += wt;
    }
    return s / w;
  });
  // 2. stretch between this song's own quiet floor and loud ceiling
  const sorted = [...smooth].sort((a, b) => a - b);
  const hi = sorted[Math.floor(n * 0.97)] || 1;
  // a song that barely changes keeps a calm, even outline instead of magnified noise
  const lo = Math.min(sorted[Math.floor(n * 0.08)], hi * 0.65);
  // 3. ease the curve and keep headroom, so loud parts stay under the top edge
  return smooth.map(v => {
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
    return 0.14 + 0.72 * Math.pow(t, 1.6);
  });
}

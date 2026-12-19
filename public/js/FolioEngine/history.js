// Folio Engine, listening history: what you played, when, and for how long. Kept only on this device.
// A listen counts as a play after 30 seconds or half the song, whichever comes first (the rule Last.fm
// uses, with a shorter floor); anything shorter is kept as a skip. Nothing leaves the device.
import { db } from './db.js';
import { splitArtists } from './library.js';

const fold = s => (s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export const songKey = t => `${fold(t.artist)}|${fold(t.title)}`;
const pad = n => String(n).padStart(15, '0');

let cur = null, lastTick = 0, saveAt = 0;
function snapshot(t) {
  return {
    k: songKey(t), id: t.id, title: t.title, artist: t.artist, albumArtist: t.albumArtist || t.artist,
    album: t.album, albumKey: t.albumKey, year: parseInt(t.year) || null, format: t.format || '',
    hires: (t.sampleRate || 0) > 48000 || (t.bitDepth || 0) > 16, lossless: /flac|alac|wav|aiff/i.test(t.format || ''),
    dur: Math.round(t.duration || 0), start: Date.now(), ms: 0,
  };
}
const counts = e => e.ms >= 30000 || (e.dur && e.ms >= e.dur * 500);
async function store(e) {
  if (!e || e.ms < 5000) return;
  await db.set('plays', pad(e.start), { ...e, play: counts(e) }).catch(() => {});
}

// Called when a new song starts: the last one is finished and kept
export function begin(t) {
  const done = cur;
  cur = t ? snapshot(t) : null;
  lastTick = performance.now();
  return store(done);
}
// Called about once a second while music plays; only real listening time is added, so pauses and
// a sleeping computer do not count
export function tick(playing) {
  const now = performance.now();
  const dt = now - lastTick;
  lastTick = now;
  if (!cur || !playing || dt > 3000) return;
  cur.ms += dt;
  if (now - saveAt > 30000) { saveAt = now; store(cur); }
}
export const flush = () => store(cur);

export async function allPlays() { return (await db.all('plays').catch(() => [])) || []; }
export async function playCount() { return (await db.keys('plays').catch(() => [])).length; }
export async function clearHistory() { cur = cur && { ...cur, start: Date.now(), ms: 0 }; await db.clear('plays'); }

// ---------- the numbers for Yourself ----------
const DAY = 86400000;
const dayOf = ms => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export function periodRange(p, now = Date.now()) {
  const d = new Date(now);
  if (p === 'week') { const s = dayOf(now) - ((d.getDay() + 6) % 7) * DAY; return [s, s + 7 * DAY, s - 7 * DAY]; }
  if (p === 'month') { const s = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); return [s, new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(), new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()]; }
  if (p === 'year') { const s = new Date(d.getFullYear(), 0, 1).getTime(); return [s, new Date(d.getFullYear() + 1, 0, 1).getTime(), new Date(d.getFullYear() - 1, 0, 1).getTime()]; }
  return [0, Infinity, null];
}
function top(list, key, label, n = 5) {
  const m = new Map();
  for (const e of list) {
    const k = key(e);
    if (!k) continue;
    const v = m.get(k) || { key: k, ...label(e), plays: 0, ms: 0 };
    v.plays += e.play ? 1 : 0; v.ms += e.ms;
    m.set(k, v);
  }
  // only what you listened to properly ranks: a song you skipped every time is not a favourite
  return [...m.values()].filter(v => v.plays).sort((a, b) => b.ms - a.ms || b.plays - a.plays).slice(0, n);
}
function streaks(days) {
  const s = [...new Set(days)].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const d of s) { run = prev != null && Math.round((d - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  // the current streak counts today, or yesterday if nothing has played yet today
  const today = dayOf(Date.now()), have = new Set(s);
  let c = 0, d = have.has(today) ? today : today - DAY;
  while (have.has(d)) { c++; d -= DAY; }
  return { best, current: c };
}

export function stats(all, period) {
  const [from, to, prevFrom] = periodRange(period);
  const list = all.filter(e => e.start >= from && e.start < to);
  const prev = prevFrom != null ? all.filter(e => e.start >= prevFrom && e.start < from) : null;
  const plays = list.filter(e => e.play);
  const ms = list.reduce((a, e) => a + e.ms, 0);
  const days = list.map(e => dayOf(e.start));
  const dayMs = new Map();
  for (const e of list) dayMs.set(dayOf(e.start), (dayMs.get(dayOf(e.start)) || 0) + e.ms);
  const busiestDay = [...dayMs].sort((a, b) => b[1] - a[1])[0] || null;
  const clock = Array(24).fill(0), week = Array(7).fill(0);
  for (const e of list) { const d = new Date(e.start); clock[d.getHours()] += e.ms; week[(d.getDay() + 6) % 7] += e.ms; }
  // "new": first heard in this period, compared with everything before it
  // every artist of a song counts on their own ("A & B" is a play for A and for B)
  const each = e => splitArtists(e.artist).map(n => ({ ...e, artist: n }));
  const before = new Set(all.filter(e => e.start < from && e.play).flatMap(each).map(e => fold(e.artist)));
  const beforeSongs = new Set(all.filter(e => e.start < from && e.play).map(e => e.k));
  const artists = new Set(plays.flatMap(each).map(e => fold(e.artist)).filter(Boolean));
  const songs = new Set(plays.map(e => e.k));
  const decades = new Map();
  for (const e of list) if (e.year > 1900) { const d = Math.floor(e.year / 10) * 10; decades.set(d, (decades.get(d) || 0) + e.ms); }
  const firstOf = list.length ? list.reduce((a, b) => (a.start < b.start ? a : b)) : null;
  const activeDays = new Set(days).size;
  const spanDays = period === 'all' ? Math.max(1, Math.ceil((Date.now() - (all[0]?.start || Date.now())) / DAY)) : Math.max(1, Math.ceil((Math.min(Date.now(), to) - from) / DAY));
  return {
    from, to, ms, prevMs: prev ? prev.reduce((a, e) => a + e.ms, 0) : null,
    plays: plays.length, skips: list.length - plays.length, sessions: list.length,
    perDay: plays.length / spanDays, activeDays,
    songs: songs.size, artists: artists.size,
    newSongs: [...songs].filter(k => !beforeSongs.has(k)).length, newArtists: [...artists].filter(a => !before.has(a)).length,
    topSongs: top(list, e => e.k, e => ({ title: e.title, artist: e.artist, id: e.id, albumKey: e.albumKey })),
    topArtists: top(list.flatMap(each), e => fold(e.artist), e => ({ name: e.artist })),
    topAlbums: top(list, e => e.albumKey || fold(e.album), e => ({ album: e.album, artist: e.albumArtist, albumKey: e.albumKey })),
    clock, week, busiestDay,
    streak: streaks(all.map(e => dayOf(e.start))).current, bestStreak: streaks(days).best,
    decades: [...decades].sort((a, b) => a[0] - b[0]),
    lossless: ms ? list.filter(e => e.lossless).reduce((a, e) => a + e.ms, 0) / ms : 0,
    hires: ms ? list.filter(e => e.hires).reduce((a, e) => a + e.ms, 0) / ms : 0,
    first: firstOf, since: all[0]?.start || null,
  };
}

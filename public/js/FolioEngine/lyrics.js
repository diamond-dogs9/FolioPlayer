// Folio Engine, lyrics: find, save, choose. The same module runs in the PC and phone apps.
// Order of sources: tags in the file, a .lrc next to it, lyrics saved here, then online when asked.
// When more than one exists, synced lyrics win over plain ones.
import { db } from './db.js';
import { parseLyrics } from './meta.js';

const LRCLIB = 'https://lrclib.net/api';
const fold = s => (s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// A key that survives moving or renaming the file, so saved lyrics follow the song
// and an export from one device matches songs on another.
export const lyricKey = t => `${fold(t.artist)}|${fold(t.title)}|${Math.round(t.duration || 0)}`;
const isSynced = raw => /\[\d{1,3}:\d{1,2}/.test(raw || '');

export async function savedLyrics(t) { return db.get('lyrics', lyricKey(t)); }

export async function saveLyrics(t, raw, source = 'lrclib', ref = null) {
  const entry = { key: lyricKey(t), title: t.title, artist: t.artist, duration: Math.round(t.duration || 0), raw, synced: isSynced(raw), source, ref, savedAt: Date.now() };
  await db.set('lyrics', entry.key, entry);
  return entry;
}

export const removeLyrics = t => db.del('lyrics', lyricKey(t));

// ---------- timing: shift a song's lyrics earlier or later ----------
let offsets = null;
const loadOffsets = async () => (offsets ||= (await db.get('kv', 'lyricOffsets')) || {});
export async function getOffset(t) { return (await loadOffsets())[lyricKey(t)] || 0; }
export async function setOffset(t, seconds) {
  const o = await loadOffsets();
  const v = Math.round(seconds * 10) / 10;
  if (v) o[lyricKey(t)] = v; else delete o[lyricKey(t)];
  await db.set('kv', 'lyricOffsets', o);
  return v;
}
export async function savedCount() { return (await db.keys('lyrics')).length; }

// Picks what to show for a track: { lyrics, source, saved }
export async function resolveLyrics(t) {
  const file = t.lyrics ? { raw: t.lyrics, source: t.lyricsSrc || 'file' } : null;
  const saved = await savedLyrics(t);
  // lyrics you saved (found, pasted or loaded) are your choice, so they win over the file's own;
  // otherwise synced lyrics win over plain ones
  const pick = saved ? { raw: saved.raw, source: 'saved', from: saved.source }
    : file;
  if (!pick) return { lyrics: null, source: null, saved: null };
  return { lyrics: parseLyrics(pick.raw), source: pick.source, from: pick.from, synced: isSynced(pick.raw), saved };
}

// ---------- online search (only when the person asks) ----------
// Sends title, artist and length; nothing else leaves the device.
const score = r => (Math.abs(r.diff ?? 0) <= 2 ? 0 : 1000) + (r.synced ? 0 : 100) + Math.abs(r.diff ?? 0);

export async function findOnline(query, t) {
  const url = `${LRCLIB}/search?q=${encodeURIComponent(query)}`;
  let res;
  try { res = await fetch(url, { headers: { Accept: 'application/json' } }); }
  catch { throw new Error('offline'); }
  if (!res.ok) throw new Error('service');
  const list = await res.json();
  const want = Math.round(t?.duration || 0);
  return list
    .filter(r => !r.instrumental && (r.syncedLyrics || r.plainLyrics))
    .map(r => ({
      id: r.id, title: r.trackName, artist: r.artistName, album: r.albumName, duration: Math.round(r.duration || 0),
      raw: r.syncedLyrics || r.plainLyrics, synced: !!r.syncedLyrics,
      diff: want ? Math.round((r.duration || 0) - want) : null,
    }))
    // same length first, then synced, then closest length
    .sort((a, b) => score(a) - score(b))
    .slice(0, 8);
}

// Exact match, used when automatic lookup is on
export async function getExact(t) {
  const q = new URLSearchParams({ track_name: t.title, artist_name: t.artist, album_name: t.album || '', duration: Math.round(t.duration || 0) });
  try {
    const res = await fetch(`${LRCLIB}/get?${q}`);
    if (!res.ok) return null;
    const r = await res.json();
    if (r.instrumental) return null;
    return r.syncedLyrics || r.plainLyrics ? { raw: r.syncedLyrics || r.plainLyrics, id: r.id } : null;
  } catch { return null; }
}

export const preview = raw => (raw || '').replace(/\[[^\]]*\]/g, '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2);

// ---------- move saved lyrics between devices ----------
export async function exportLyrics() {
  const lyrics = await db.all('lyrics');
  const blob = new Blob([JSON.stringify({ app: 'FolioPlayer', kind: 'lyrics', v: 1, exportedAt: new Date().toISOString(), lyrics, offsets: await loadOffsets() }, null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `folio-lyrics-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return lyrics.length;
}

export async function importLyrics(file) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'FolioPlayer' || !Array.isArray(data.lyrics)) throw new Error('not a Folio lyrics file');
  const entries = data.lyrics.filter(e => e?.key && typeof e.raw === 'string').map(e => [e.key, e]);
  await db.putMany('lyrics', entries);
  if (data.offsets && typeof data.offsets === 'object') {
    const o = await loadOffsets();
    for (const [k, v] of Object.entries(data.offsets)) if (typeof v === 'number') o[k] = v;
    await db.set('kv', 'lyricOffsets', o);
  }
  return entries.length;
}

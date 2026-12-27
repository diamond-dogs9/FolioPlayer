// Folio Engine, lyrics: find, save, choose. The same module runs in the PC and phone apps.
// Order of sources: tags in the file, a .lrc next to it, lyrics saved here, then online when asked.
// When more than one exists, synced lyrics win over plain ones.
import { db } from './db.js';
import { parseLyrics, cleanLyricLine } from './meta.js';

const LRCLIB = 'https://lrclib.net/api';
const fold = s => (s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// A key that survives moving or renaming the file, so saved lyrics follow the song
// and an export from one device matches songs on another.
export const lyricKey = t => `${fold(t.artist)}|${fold(t.title)}|${Math.round(t.duration || 0)}`;
const isSynced = raw => /\[\d{1,3}:\d{1,2}/.test(raw || '');

export async function savedLyrics(t) { return db.get('lyrics', lyricKey(t)); }

export async function saveLyrics(t, raw, source = 'lrclib', ref = null) {
  await loadHidden();
  if (hidden[lyricKey(t)]) { delete hidden[lyricKey(t)]; await saveHidden(); }
  const entry = { key: lyricKey(t), title: t.title, artist: t.artist, duration: Math.round(t.duration || 0), raw, synced: isSynced(raw), source, ref, savedAt: Date.now() };
  await db.set('lyrics', entry.key, entry);
  return entry;
}

export const removeLyrics = t => db.del('lyrics', lyricKey(t));

// ---------- removing lyrics ----------
// Saved lyrics (found, pasted, imported) are deleted. Lyrics in the file or in a .lrc next to it
// are hidden at once; those inside the file are then taken out of it as well (files.js), a .lrc is left alone.
// Saving new lyrics for the song shows lyrics again.
let hidden = null;
const loadHidden = async () => (hidden ||= (await db.get('kv', 'lyricsHidden')) || {});
const saveHidden = () => db.set('kv', 'lyricsHidden', hidden);
export async function isHidden(t) { return !!(await loadHidden())[lyricKey(t)]; }
// Returns what was there, for Undo
export async function dropLyrics(t) {
  const key = lyricKey(t);
  const before = { saved: await db.get('lyrics', key), hidden: !!(await loadHidden())[key] };
  if (before.saved) await db.del('lyrics', key);
  // marked even when the file has none, so lyrics that were removed are not found again on their own
  // lyrics inside the file are taken out of it too (files.js); the text is kept here, so Show again brings it back
  const own = t.lyrics && t.lyricsSrc === 'tags';
  hidden[key] = { title: t.title, artist: t.artist, inFile: !!t.lyrics && !own, strip: !!own, raw: own ? t.lyrics : before.saved?.raw, at: Date.now() }; await saveHidden();
  return before;
}
export async function undoDrop(t, before) {
  const key = lyricKey(t);
  // the file may have lost them meanwhile: marked as not in the file, so they go back into it
  const raw = hidden?.[key]?.strip && !t.lyrics ? hidden[key].raw : '';
  if (before.saved) await db.set('lyrics', key, { ...before.saved, filed: before.saved.filed && !!t.lyrics });
  else if (raw) await saveLyrics(t, raw, 'file');
  await loadHidden();
  if (before.hidden) hidden[key] = hidden[key] || { title: t.title, artist: t.artist, at: Date.now() }; else delete hidden[key];
  await saveHidden();
}
export async function hiddenList() { return Object.entries(await loadHidden()).map(([key, v]) => ({ key, ...v })); }
export async function unhide(key) {
  await loadHidden();
  const h = hidden[key];
  delete hidden[key];
  await saveHidden();
  if (h?.raw && !(await db.get('lyrics', key))) await db.set('lyrics', key, { key, title: h.title, artist: h.artist, duration: +key.split('|').pop() || 0, raw: h.raw, synced: isSynced(h.raw), source: 'file', savedAt: Date.now() });
}
// ---------- the file's own lyrics (files.js) ----------
export async function wantsRemoval(t) { return !!(await loadHidden())[lyricKey(t)]?.strip; }
export async function markFiled(t) { const s = await savedLyrics(t); if (s) await db.set('lyrics', s.key, { ...s, filed: true }); }
// A song got a new title or artist: what is kept under the old name moves to the new one
export async function followTags(was, t) {
  const a = lyricKey(was), b = lyricKey(t);
  if (a === b) return;
  const s = await db.get('lyrics', a);
  if (s && !(await db.get('lyrics', b))) await db.set('lyrics', b, { ...s, key: b, title: t.title, artist: t.artist });
  if (s) await db.del('lyrics', a);
  await loadHidden();
  if (hidden[a]) { hidden[b] = { ...hidden[a], title: t.title, artist: t.artist }; delete hidden[a]; await saveHidden(); }
  const o = await loadOffsets();
  if (o[a]) { o[b] = o[a]; delete o[a]; await db.set('kv', 'lyricOffsets', o); }
}
export const allSaved = () => db.all('lyrics');
export const deleteSaved = key => db.del('lyrics', key);
// Remove saved lyrics from the list in Settings: deleted, and the song is not looked up again on its own
export async function dropByKey(key, info = {}) {
  await db.del('lyrics', key);
  await loadHidden();
  hidden[key] = { title: info.title, artist: info.artist, at: Date.now() };
  await saveHidden();
}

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
  const off = !saved && (await isHidden(t));
  // lyrics that are in the file by now are read from it, so a later change in another app shows here too
  const pick = saved && !(saved.filed && t.lyrics && t.lyricsSrc === 'tags') ? { raw: saved.raw, source: 'saved', from: saved.source }
    : off ? null : file;
  if (!pick) return { lyrics: null, source: null, saved: null, hidden: !!off };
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

export const preview = raw => (raw || '').split('\n').map(l => cleanLyricLine(l.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/^\[[a-z#]+:.*\]$/i, '').trim())).filter(Boolean).slice(0, 2);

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

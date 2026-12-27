// Library: music sources, scanning, album grouping and file access.
import { NATIVE, nativeRoot, NATIVE_ROOT_MARK } from '../FolioEngineM/music.js';
import { db } from './db.js';
import { readMeta, isAudio, META_V, REREAD } from './meta.js';
import { followTags } from './lyrics.js';

const TONES = ['#38383C', '#2D2D30', '#45454A', '#34343A', '#3E3E42', '#2A2A2D', '#4A4A4F', '#323236', '#404044', '#2F2F33'];
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'artwork'];

export const lib = {
  tracks: new Map(),   // id -> track
  edits: new Map(),    // id -> tag changes that are not in the file yet
  before: new Map(),   // id -> the tags a file had before Folio first changed them
  albums: [],          // sorted list
  albumMap: new Map(), // key -> album
  artists: [],         // [{name, albums}]
  root: null,          // FileSystemDirectoryHandle
  rootName: '',
  coverUrls: new Map(),
  memFiles: new Map(), // id -> File (drops without a handle, not persisted)
  songs: [],           // every visible song, A to Z by title
  folders: [],         // [{ dir, name, parent, tracks }]
  hidden: 0,           // duplicates kept out of sight
  copies: new Map(),   // visible track id -> hidden copies of it
  dedupe: true,
};

// On phones up to 3.1.0-nightly.9 only the start of a file could be read (see FolioEngineMServer): read once more
const READ_V = META_V + (NATIVE ? 1 : 0);
const SCHEMA = 2; // bump when the cached track shape changes, forces a re-read

const dirCache = new Map();

// How a folder is reached: Android's music store, a folder handle the browser keeps (Chrome, Edge), or the
// files of a folder chosen for this session only (Firefox: it does not let sites keep folder access).
export const folderMode = NATIVE ? 'native' : 'showDirectoryPicker' in window ? 'handle' : 'session';
export const supportsFolders = true;

// A folder chosen through a plain file input, shaped like a directory handle so the scan works the same.
// It lives in memory: when the app closes, the browser forgets the files and the folder is chosen again.
export function sessionRoot(files) {
  const mk = name => ({ kind: 'directory', name, session: true, dirs: new Map(), files: new Map(),
    async *values() { yield* this.dirs.values(); yield* this.files.values(); },
    async getDirectoryHandle(n) { const d = this.dirs.get(n); if (!d) throw new DOMException('Not found', 'NotFoundError'); return d; },
    async getFileHandle(n) { const f = this.files.get(n); if (!f) throw new DOMException('Not found', 'NotFoundError'); return f; },
  });
  let root = null;
  for (const it of files) {
    // a File from the folder picker knows its path; one read from a dropped folder comes as { file, path }
    const file = it.file || it;
    const segs = (it.path || file.webkitRelativePath || file.name).split('/');
    root ||= mk(segs.length > 1 ? segs[0] : 'Music');
    let dir = root;
    for (const name of segs.slice(1, -1)) {
      if (!dir.dirs.has(name)) dir.dirs.set(name, mk(name));
      dir = dir.dirs.get(name);
    }
    dir.files.set(file.name, { kind: 'file', name: file.name, getFile: async () => file });
  }
  return root;
}

// ---------- permissions ----------
export async function permission(handle, request = false, mode = 'read') {
  if (!handle?.queryPermission) return 'granted';
  const opts = { mode };
  let state = await handle.queryPermission(opts);
  if (state === 'prompt' && request) state = await handle.requestPermission(opts);
  return state;
}

// ---------- load cached library ----------
export async function loadCached() {
  const [tracks, root, edits, before] = await Promise.all([db.all('tracks'), db.get('kv', 'root'), db.get('kv', 'tagedits').catch(() => null), db.get('kv', 'tagbefore').catch(() => null)]);
  lib.edits = new Map(Object.entries(edits || {}));
  lib.before = new Map(Object.entries(before || {}));
  lib.root = root?.native ? (NATIVE ? nativeRoot() : null) : root?.session ? null : root || null;
  lib.rootName = root?.name || '';
  lib.needsFolder = !!root?.session; // chosen last session: Firefox needs it chosen again to play
  lib.tracks = new Map(tracks.map(t => [t.id, t]));
  rebuild();
}

export async function setRoot(handle) {
  const prev = lib.root;
  lib.root = handle;
  lib.rootName = handle.name;
  dirCache.clear();
  lib.needsFolder = false;
  const stored = await db.get('kv', 'root');
  await db.set('kv', 'root', handle.native ? NATIVE_ROOT_MARK : handle.session ? { session: true, name: handle.name } : handle);
  // the same folder chosen again (by name, as Firefox gives no handle to compare) keeps its songs and play history
  const same = handle.session ? stored?.session && stored.name === handle.name : prev && (await prev.isSameEntry?.(handle));
  if ((prev || stored?.session) && !same) {
    const old = [...lib.tracks.values()].filter(t => t.src === 'root').map(t => t.id);
    old.forEach(id => lib.tracks.delete(id));
    await db.delMany('tracks', old);
  }
}

// ---------- scanning ----------
async function walk(dir, path, out, onFound) {
  const files = [];
  const lrc = new Map();
  const covers = [];
  for await (const entry of dir.values()) {
    if (entry.name.startsWith('.')) continue;
    if (entry.kind === 'directory') {
      dirCache.set([...path, entry.name].join('/'), entry);
      await walk(entry, [...path, entry.name], out, onFound);
    } else {
      const lower = entry.name.toLowerCase();
      if (isAudio(lower)) files.push(entry);
      else if (lower.endsWith('.lrc')) lrc.set(lower.slice(0, -4), entry);
      else if (/\.(jpe?g|png|webp)$/.test(lower) && COVER_NAMES.includes(lower.replace(/\.[^.]+$/, ''))) covers.push(entry);
    }
  }
  for (const f of files) {
    const base = f.name.toLowerCase().replace(/\.[^.]+$/, '');
    out.push({ handle: f, path: [...path, f.name], lrc: lrc.get(base) || null, cover: covers[0] || null });
    onFound?.(out.length);
  }
}

// Android: what Folio could not read in the file itself, the phone's own tag reader (MediaStore) may have.
// Only real tags count: MediaStore puts the file name in the title when a file has none.
function fillFromPhone(t, file) {
  const q = file.quick;
  if (!q) return;
  const bare = file.name.replace(/\.[^.]+$/, '');
  if (!t.title && q.title && q.title !== bare) t.title = q.title;
  t.artist ||= q.artist;
  t.album ||= q.album;
  t.albumArtist ||= q.albumArtist;
  if (!t.track && q.track) { t.track = q.track % 1000 || undefined; t.disc ||= Math.floor(q.track / 1000) || undefined; }
  if (!t.year && q.year) t.year = String(q.year);
  if (!t.duration && q.duration) t.duration = q.duration / 1000;
}

function fallbackFromPath(t, segs) {
  const file = segs[segs.length - 1];
  const dirName = segs.length > 1 ? segs[segs.length - 2] : '';
  const parent = segs.length > 2 ? segs[segs.length - 3] : '';
  let title = file.replace(/\.[^.]+$/, '');
  const num = title.match(/^(\d{1,3})[\s.\-_]+(.+)$/);
  if (num) { t.track ||= parseInt(num[1]); title = num[2]; }
  // "Artist - Title" file names: the artist does not belong in the title
  const dash = !t.title && title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) { t.artist ||= dash[1].trim(); title = dash[2]; }
  t.title ||= title.trim();
  t.album ||= dirName || 'Loose files';
  t.artist ||= parent || 'Unknown artist';
}

function albumKeyOf(t) {
  return (t.album || '').toLowerCase().trim() + '|' + (t.albumArtist || t.dir || '').toLowerCase().trim();
}

// A picture that cannot be decoded is refused (it would show as an empty square for good), so the
// next song of the album, or the phone's own picture, gets its turn
async function toCoverBlob(pic) {
  const blob = pic instanceof Blob ? pic : new Blob([pic.data], { type: pic.mime });
  if (!blob.size) throw new Error('empty picture');
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { throw new Error('not a picture'); }
  try {
    const w = Math.min(640, bmp.width), h = Math.max(1, Math.round(w * bmp.height / bmp.width));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 });
  } catch {
    return blob;
  } finally {
    bmp.close();
  }
}

async function buildTrack(file, id, src, segs, extra = {}) {
  const m = await readMeta(file);
  const t = {
    id, src, path: segs, name: file.name, size: file.size, mtime: file.lastModified,
    dir: segs.slice(0, -1).join('/') || src,
    format: m.format, title: m.title, artist: m.artist, albumArtist: m.albumArtist, album: m.album,
    year: m.year, track: m.track, disc: m.disc, duration: m.duration,
    date: m.date || undefined, genre: m.genre || undefined, composer: m.composer || undefined, label: m.label || undefined,
    copyright: m.copyright || undefined, bpm: m.bpm || undefined, isrc: m.isrc || undefined,
    sampleRate: m.sampleRate, bitDepth: m.bitDepth, channels: m.channels,
    lyrics: m.lyrics || '', lyricsSrc: m.lyrics ? 'tags' : '', md5: m.md5, addedAt: Date.now(), v: SCHEMA, mv: READ_V,
  };
  if (file.mediaId != null) t.mediaId = String(file.mediaId);
  fillFromPhone(t, file);
  fallbackFromPath(t, segs);
  if (extra.lrc) {
    try {
      const text = await (await extra.lrc.getFile()).text();
      if (text.trim() && (!t.lyrics || /\[\d+:\d+/.test(text))) { t.lyrics = text; t.lyricsSrc = 'lrc'; }
    } catch { /* ignore */ }
  }
  t.albumKey = albumKeyOf(t);
  return { track: t, picture: m.picture };
}

// Android: a song as the phone's MediaStore describes it. Lets the library appear in seconds;
// Folio's own read (lyrics, levels, sample rate, covers) replaces it a moment later.
function quickTrack(file, id, segs) {
  const q = file.quick || {};
  const n = q.track || 0;
  const t = {
    id, src: 'root', path: segs, name: file.name, size: file.size, mtime: file.lastModified,
    dir: segs.slice(0, -1).join('/') || 'root',
    format: (file.name.match(/\.([^.]+)$/)?.[1] || '').toUpperCase(),
    title: q.title, artist: q.artist, albumArtist: q.albumArtist, album: q.album,
    year: q.year ? String(q.year) : undefined, track: n % 1000 || undefined, disc: Math.floor(n / 1000) || undefined,
    duration: (q.duration || 0) / 1000, lyrics: '', lyricsSrc: '', addedAt: Date.now(), v: SCHEMA, mv: READ_V,
    quick: true, mediaId: String(file.mediaId),
  };
  fallbackFromPath(t, segs);
  t.albumKey = albumKeyOf(t);
  return t;
}

// Scans the linked folder. Unchanged files keep their cached tags.
export async function scanRoot(onProgress) {
  if (!lib.root) return;
  const found = [];
  onProgress?.({ phase: 'finding', done: 0, total: 0 });
  await walk(lib.root, [], found, n => { if (n % 25 === 0) onProgress?.({ phase: 'finding', done: n, total: 0 }); });

  const seen = new Set();
  const changed = [];
  const covers = new Map();
  const haveCovers = new Set(await db.keys('covers'));
  let done = 0;
  let flushed = 0;
  let flushing = null;
  // Save and show progress in batches, so the library fills in while the scan runs
  // and an interrupted scan picks up where it stopped next time.
  const flush = async () => {
    if (flushing) return flushing;
    flushing = (async () => {
      const batch = changed.slice(flushed);
      flushed = changed.length;
      if (batch.length) await db.putMany('tracks', batch);
      const pending = new Map(covers); covers.clear();
      // only albums whose picture was really saved count as done: when one song has no picture,
      // the next song of the same album still gets its turn
      for (const k of pending.keys()) haveCovers.add(k);
      const saved = await saveCovers(pending);
      for (const k of pending.keys()) if (!saved.has(k)) haveCovers.delete(k);
      if (batch.length) rebuild();
      if (batch.length || saved.size) onProgress?.({ phase: 'batch', done, total: found.length });
    })();
    await flushing;
    flushing = null;
  };
  // Android: show every new song at once from MediaStore, then read the files themselves
  if (NATIVE) {
    const quick = [];
    for (const item of found) {
      const id = 'root:' + item.path.join('/');
      const file = await item.handle.getFile().catch(() => null);
      if (!file?.quick) continue;
      const cached = lib.tracks.get(id);
      if (cached && cached.v === SCHEMA && cached.size === file.size && cached.mtime === file.lastModified) {
        // MediaStore can give a song a new id after the phone re-indexes; keep it current
        if (cached.mediaId !== String(file.mediaId)) { cached.mediaId = String(file.mediaId); quick.push([id, cached]); }
        continue;
      }
      const t = quickTrack(file, id, item.path);
      if (cached) t.addedAt = cached.addedAt;
      lib.tracks.set(id, t);
      quick.push([id, t]);
    }
    if (quick.length) { await db.putMany('tracks', quick); rebuild(); onProgress?.({ phase: 'batch', done: 0, total: found.length }); }
  }

  const queue = found.slice();
  // phones read fewer files at once so playback and scrolling stay smooth during a scan
  const workers = Array.from({ length: NATIVE ? 3 : 6 }, async () => {
    while (queue.length) {
      const item = queue.shift();
      const id = 'root:' + item.path.join('/');
      seen.add(id);
      try {
        const file = await item.handle.getFile();
        const cached = lib.tracks.get(id);
        // On Android, folder images are hidden from apps; the system thumbnail covers both embedded art and cover.jpg
        const phoneArt = file.artUrl ? { getFile: () => fetch(file.artUrl).then(r => (r.ok ? r.blob() : Promise.reject(new Error('no art')))) } : null;
        // files of a format Folio now reads better are read again once (MP3 and M4A tags and covers)
        const stale = REREAD.test(item.path[item.path.length - 1]) && cached?.mv !== READ_V;
        if (cached && !cached.quick && !stale && cached.v === SCHEMA && cached.size === file.size && cached.mtime === file.lastModified) {
          const art = item.cover || phoneArt;
          if (!haveCovers.has(cached.albumKey) && art && !covers.has(cached.albumKey)) covers.set(cached.albumKey, art);
        } else {
          const { track, picture } = await buildTrack(file, id, 'root', item.path, { lrc: item.lrc });
          if (cached) track.addedAt = cached.addedAt;
          lib.tracks.set(id, track);
          changed.push([id, track]);
          // a re-read file with its own picture replaces a cover that was guessed before
          if (stale && picture && !covers.has(track.albumKey)) covers.set(track.albumKey, picture);
          else if (!haveCovers.has(track.albumKey) && !covers.has(track.albumKey)) {
            if (picture) covers.set(track.albumKey, picture);
            else if (item.cover) covers.set(track.albumKey, item.cover);
            else if (phoneArt) covers.set(track.albumKey, phoneArt);
          }
        }
      } catch (err) {
        console.warn('[scan] skipped', item.path.join('/'), err);
      }
      done++;
      if (done % 4 === 0 || done === found.length) onProgress?.({ phase: 'reading', done, total: found.length });
      if (changed.length - flushed >= 20) await flush();
    }
  });
  await Promise.all(workers);

  const removed = [...lib.tracks.values()].filter(t => t.src === 'root' && !seen.has(t.id)).map(t => t.id);
  removed.forEach(id => lib.tracks.delete(id));
  await flush();
  if (removed.length) { await db.delMany('tracks', removed); rebuild(); }   // nothing new and nothing gone: the library stands as it is
  onProgress?.({ phase: 'done', done: found.length, total: found.length, changed: changed.length, removed: removed.length });
}

async function saveCovers(covers) {
  const entries = [];
  const saved = new Set();
  for (const [key, src] of covers) {
    let pic;
    try { pic = src.getFile ? await src.getFile() : src; entries.push([key, await toCoverBlob(pic)]); saved.add(key); }
    catch { continue; } // no artwork for this album
    // forget what was shown before, including "no picture yet", so the new picture appears
    const old = lib.coverUrls.get(key);
    if (old) URL.revokeObjectURL(old);
    lib.coverUrls.delete(key);
  }
  if (entries.length) await db.putMany('covers', entries);
  return saved;
}

// Adds single files: FileSystemFileHandles (kept across launches) or plain Files (this session only).
export async function addFiles(items) {
  const changed = [];
  const covers = new Map();
  for (const it of items) {
    const isHandle = it.kind === 'file' && it.getFile;
    const file = isHandle ? await it.getFile() : it;
    if (!isAudio(file.name)) continue;
    const id = 'file:' + file.name + ':' + file.size;
    const { track, picture } = await buildTrack(file, id, isHandle ? 'file' : 'drop', ['Added files', file.name]);
    if (isHandle) await db.set('kv', id, it); else lib.memFiles.set(id, file);
    lib.tracks.set(id, track);
    if (isHandle) changed.push([id, track]);
    if (picture && !covers.has(track.albumKey)) covers.set(track.albumKey, picture);
  }
  if (changed.length) await db.putMany('tracks', changed);
  await saveCovers(covers);
  rebuild();
  return changed.length;
}

// ---------- grouping ----------
// ---------- duplicates ----------
// Two entries are the same song when any of these match:
//   1. FLAC audio MD5 (identical music, any tags, any path)
//   2. byte size + duration (a plain copy of the file)
//   3. artist + album + title + disc/track, with durations within 2 s (same song in another format)
// The best copy stays: lossless first, then higher resolution, then the linked folder, then the shorter path.
const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\s*(\(\d+\)|-\s*copy|copy)\s*$/, '').replace(/[^a-z0-9]+/g, '');
const LOSSLESS = new Set(['FLAC', 'WAV', 'AIFF', 'AIF', 'ALAC']);
const better = (a, b) =>
  (LOSSLESS.has(b.format) - LOSSLESS.has(a.format)) ||
  ((b.bitDepth || 16) * (b.sampleRate || 44100) - (a.bitDepth || 16) * (a.sampleRate || 44100)) ||
  ((b.src === 'root') - (a.src === 'root')) ||
  ((a.path?.length || 0) - (b.path?.length || 0)) ||
  (a.name.length - b.name.length) ||
  a.id.localeCompare(b.id);

function dedupe(all) {
  const parent = all.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i, j) => { parent[find(i)] = find(j); };
  const seen = new Map();
  const link = (key, i) => { if (!key) return; seen.has(key) ? join(i, seen.get(key)) : seen.set(key, i); };
  const byTag = new Map();
  all.forEach((t, i) => {
    link(t.md5 && 'm' + t.md5, i);
    link(t.size && t.duration ? `s${t.size}|${Math.round(t.duration * 10)}` : '', i);
    const title = norm(t.title);
    if (!title) return;
    const key = [norm(t.artist), norm(t.album), title, t.disc || 0, t.track || 0].join('|');
    const near = (byTag.get(key) || []).find(j => Math.abs((all[j].duration || 0) - (t.duration || 0)) <= 2);
    if (near !== undefined) join(i, near);
    else byTag.set(key, [...(byTag.get(key) || []), i]);
  });
  const best = new Map();
  const groups = new Map();
  all.forEach((t, i) => {
    const r = find(i);
    const cur = best.get(r);
    if (!cur || better(t, cur) < 0) best.set(r, t);
    groups.set(r, [...(groups.get(r) || []), t]);
  });
  lib.copies = new Map();
  for (const [r, t] of best) { const rest = groups.get(r).filter(x => x !== t); if (rest.length) lib.copies.set(t.id, rest); }
  return [...best.values()];
}

// Tag text as people type it: no doubled or invisible spaces, and several artists joined by commas
// (tags often separate them with a null character or a semicolon, which shows up as odd gaps).
const tidy = v => String(v ?? '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
const tidyNames = v => String(v ?? '').split(/\u0000|\s*;\s*|\s+\/\s+/).map(tidy).filter(Boolean).join(', ');
// One artist per name. Tags join several with commas, "&", "feat.", "x" or "×"; a band whose name has "&" in
// it ("Simon & Garfunkel", "Mumford & Sons", "… & the Machine") stays whole.
const KEEP_WHOLE = new Set(['simon & garfunkel', 'hall & oates', 'daryl hall & john oates', 'earth, wind & fire', 'crosby, stills & nash',
  'crosby, stills, nash & young', 'peter, paul and mary', 'kool & the gang', 'sly & the family stone', 'ike & tina turner',
  'brooks & dunn', 'big & rich', 'dan + shay', 'chase & status', 'above & beyond', 'chloe x halle', 'tyler, the creator',
  'emerson, lake & palmer', 'blood, sweat & tears', 'me & my monkey', 'zedd & alessia cara']);
export const artistKey = n => String(n || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
export function splitArtists(name) {
  const whole = String(name || '').trim();
  if (!whole) return [];
  if (KEEP_WHOLE.has(artistKey(whole))) return [whole];
  const out = [];
  for (const part of whole.split(/\s*[,;，、／]\s*|\s+\/\s+|\s+(?:feat\.?|ft\.?|featuring|vs\.?|×|x)\s+(?=\S)/i)) {
    const p = part.replace(/^[(（\[]|[)）\]]$/g, '').trim();
    if (!p) continue;
    if (KEEP_WHOLE.has(artistKey(p))) { out.push(p); continue; }
    // "A & B" is two people, unless the second half is "the …", "Sons", "Friends", "Co." (a band's name)
    const amp = p.split(/\s*[&＆]\s*/);
    const band = amp.length > 1 && amp.slice(1).some(x => /^(the\s|sons\b|friends\b|co\.?$|company\b|his\s|her\s)/i.test(x));
    out.push(...(amp.length > 1 && !band ? amp : [p]));
  }
  const seen = new Set();
  return out.map(x => x.trim()).filter(x => x && !seen.has(artistKey(x)) && seen.add(artistKey(x)));
}
function tidyTrack(t) {
  if (t.__tidy) return;
  t.title = tidy(t.title) || t.title;
  t.album = tidy(t.album) || t.album;
  t.artist = tidyNames(t.artist) || t.artist;
  if (t.albumArtist) t.albumArtist = tidyNames(t.albumArtist);
  Object.defineProperty(t, '__tidy', { value: true, enumerable: false });
}

// ---------- tag edits ----------
// Changes made in the tag editor are kept by Folio Engine and laid over the file's own tags until they are
// written into the file (files.js). The tags a file had before its first change are kept too, to go back to.
export const EDITABLE = ['title', 'artist', 'album', 'albumArtist', 'year', 'track', 'disc'];
const BLANK = { track: 0, disc: 0 };
const tagOf = (t, k) => t[k] || (BLANK[k] ?? '');
const keepOwn = t => { if (!t.__file) Object.defineProperty(t, '__file', { value: Object.fromEntries(EDITABLE.map(k => [k, t[k]])), enumerable: false, configurable: true }); };
function layOver(t, e) {
  keepOwn(t);
  for (const k of EDITABLE) if (k in e) t[k] = e[k];
  t.albumKey = albumKeyOf(t);
  Object.defineProperty(t, '__edited', { value: true, enumerable: false, configurable: true });
}
function applyEdit(t) {
  const e = lib.edits?.get(t.id);
  if (e && !t.__edited) layOver(t, e);
}
const saveEdits = () => db.set('kv', 'tagedits', Object.fromEntries(lib.edits));
const saveBefore = () => db.set('kv', 'tagbefore', Object.fromEntries(lib.before));
const COVER_KEY = id => 'tagcover:' + id;
const cleanTag = (k, v) => (k in BLANK ? parseInt(v) || 0 : String(v ?? '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200));
// fields: some of EDITABLE; cover: a Blob for these songs' album, or null to keep it. Only what is really
// different is kept, so a field nobody touched is never written into the file.
export async function saveTagEdit(ids, fields, cover = null) {
  const pic = cover ? await embedded(cover) : null;
  const moved = [];
  for (const id of ids) {
    const t = lib.tracks.get(id);
    if (!t) continue;
    const e = { ...(lib.edits.get(id) || {}) }, was = { artist: t.artist, title: t.title, duration: t.duration };
    let n = 0;
    for (const k of EDITABLE) if (k in fields) { const v = cleanTag(k, fields[k]); if (v !== tagOf(t, k)) { e[k] = v; n++; } }
    if (pic) { e.cover = true; n++; await db.set('kv', COVER_KEY(id), pic); }
    if (!n) continue;
    lib.edits.set(id, e);
    layOver(t, e);
    if (was.artist !== t.artist || was.title !== t.title) moved.push([was, t]);
  }
  await saveEdits();
  // saved lyrics, their timing and "removed" marks are filed under artist and title: they follow the new ones
  for (const [was, t] of moved) await followTags(was, t);
  if (cover && ids.length) await saveCovers(new Map([[lib.tracks.get(ids[0]).albumKey, cover]]));
  rebuild();
}
// Drop changes that are not in the file yet: the file's own tags show again
export async function resetTagEdit(ids) {
  for (const id of ids) {
    const t = lib.tracks.get(id);
    lib.edits.delete(id);
    await db.del('kv', COVER_KEY(id));
    if (t?.__file) {
      const was = { artist: t.artist, title: t.title, duration: t.duration };
      Object.assign(t, t.__file); t.albumKey = albumKeyOf(t); delete t.__edited; delete t.__file;
      await followTags(was, t);
    }
  }
  await saveEdits();
  rebuild();
}
// A cover as it goes into a file: a JPEG of at most 1000 pixels
async function embedded(blob) {
  const bmp = await createImageBitmap(blob);
  try {
    const f = Math.min(1, 1000 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * f)), h = Math.max(1, Math.round(bmp.height * f));
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    return { blob: await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), width: w, height: h };
  } finally { bmp.close?.(); }
}
export async function tagCover(id) {
  const c = await db.get('kv', COVER_KEY(id));
  return c ? { mime: 'image/jpeg', data: new Uint8Array(await c.blob.arrayBuffer()), width: c.width, height: c.height } : null;
}
// The changes are in the file now: they stop being an overlay, and the song is known by its new size and
// date, so the next scan does not read it again. written: the changes that went in.
export async function settleTrack(t, file, meta, written) {
  if (!lib.before.has(t.id) && t.__file && EDITABLE.some(k => k in written)) { lib.before.set(t.id, Object.fromEntries(EDITABLE.map(k => [k, t.__file[k] ?? '']))); await saveBefore(); }
  const now = lib.edits.get(t.id);
  if (now) {
    // something changed again while the file was being written: that part stays for the next time
    const left = Object.fromEntries(Object.entries(now).filter(([k, v]) => written[k] !== v));
    if (Object.keys(left).length) lib.edits.set(t.id, left);
    else { lib.edits.delete(t.id); delete t.__edited; delete t.__file; await db.del('kv', COVER_KEY(t.id)); }
    await saveEdits();
  }
  t.size = file.size; t.mtime = file.lastModified;
  if (meta.lyrics || t.lyricsSrc === 'tags') { t.lyrics = meta.lyrics || ''; t.lyricsSrc = meta.lyrics ? 'tags' : ''; }
  if (meta.date) t.date = meta.date;
  await db.set('tracks', t.id, t);
}
// The file holds these tags already (an earlier write that went through): the overlay has nothing left to say
export async function dropEdits(ts) {
  for (const t of ts) { lib.edits.delete(t.id); delete t.__edited; delete t.__file; await db.del('kv', COVER_KEY(t.id)); }
  await saveEdits();
}
export async function forgetBefore(id) { lib.before.delete(id); await saveBefore(); }

// ---------- one song's file ----------
export async function handleOf(t) {
  if (t.src === 'file') return db.get('kv', t.id);
  if (t.src !== 'root' || !lib.root) return null;
  return (await dirFor(t.path.slice(0, -1))).getFileHandle(t.path[t.path.length - 1]);
}
export async function forgetTrack(t) {
  lib.tracks.delete(t.id);
  lib.edits.delete(t.id); lib.before.delete(t.id);
  await Promise.all([db.del('tracks', t.id), db.del('kv', COVER_KEY(t.id)), t.src === 'file' ? db.del('kv', t.id) : null, saveEdits(), saveBefore()]);
  rebuild();
}

// ---------- alphabetical order ----------
// Letters first, A to Z, then other scripts, then names that start with a number. Quotes, brackets and
// other marks in front do not count, and neither does upper case or an accent.
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const fileOrder = new Intl.Collator(undefined, { numeric: true });   // made once: making one per comparison is slow
const sortKeys = new Map();
const sortKey = name => {
  let k = sortKeys.get(name);
  if (!k) {
    const bare = String(name || '').normalize('NFKC').replace(/^[^\p{L}\p{N}]+/u, '');
    k = [/^\p{Script=Latin}/u.test(bare) ? 0 : /^\p{L}/u.test(bare) ? 1 : /^\p{N}/u.test(bare) ? 2 : 3, bare || String(name || '')];
    if (sortKeys.size > 60000) sortKeys.clear();
    sortKeys.set(name, k);
  }
  return k;
};
export const byName = (a, b) => { const x = sortKey(a), y = sortKey(b); return x[0] - y[0] || collator.compare(x[1], y[1]); };

export function rebuild() {
  const all = [...lib.tracks.values()];
  for (const t of all) { applyEdit(t); tidyTrack(t); }
  if (!lib.dedupe) lib.copies = new Map();
  const visible = lib.dedupe ? dedupe(all) : all;
  lib.hidden = all.length - visible.length;
  const map = new Map();
  for (const t of visible) {
    let a = map.get(t.albumKey);
    if (!a) {
      a = { key: t.albumKey, title: t.album, artists: new Map(), albumArtist: t.albumArtist, year: t.year, tracks: [], duration: 0, size: 0, bitDepth: 0, sampleRate: 0, format: t.format, addedAt: t.addedAt };
      map.set(t.albumKey, a);
    }
    a.tracks.push(t);
    a.duration += t.duration || 0;
    a.size += t.size || 0;
    a.year ||= t.year;
    a.addedAt = Math.min(a.addedAt, t.addedAt || Infinity);
    a.artists.set(t.artist, (a.artists.get(t.artist) || 0) + 1);
    if ((t.bitDepth || 0) * (t.sampleRate || 0) > a.bitDepth * a.sampleRate) { a.bitDepth = t.bitDepth; a.sampleRate = t.sampleRate; a.format = t.format; }
  }
  const albums = [...map.values()];
  for (const a of albums) {
    a.tracks.sort((x, y) => (x.disc || 0) - (y.disc || 0) || (x.track || 999) - (y.track || 999) || fileOrder.compare(x.name, y.name));
    const ranked = [...a.artists.entries()].sort((x, y) => y[1] - x[1]);
    a.artist = a.albumArtist || (ranked.length > 2 && ranked[0][1] < a.tracks.length / 2 ? 'Various artists' : ranked[0]?.[0] || 'Unknown artist');
    delete a.artists;
  }
  albums.sort((x, y) => x.artist.localeCompare(y.artist) || (x.year || '').localeCompare(y.year || '') || x.title.localeCompare(y.title));
  albums.forEach((a, i) => { a.index = i + 1; a.tone = TONES[i % TONES.length]; });
  lib.albums = albums;
  lib.albumMap = new Map(albums.map(a => [a.key, a]));

  // Every artist on their own: "MAN WITH A MISSION & milet" is two artists, each with this album and
  // its songs. Someone on one song of another artist's album gets that song, and the album under it.
  const artists = new Map();
  const credit = (name, a, t) => {
    const k = artistKey(name);
    if (!k) return;
    let ar = artists.get(k);
    if (!ar) { ar = { name, albums: [], tracks: [], seen: new Set() }; artists.set(k, ar); }
    if (!ar.albums.includes(a)) ar.albums.push(a);
    if (!ar.seen.has(t.id)) { ar.seen.add(t.id); ar.tracks.push(t); }
  };
  for (const a of albums) {
    const whole = a.artist === 'Various artists' ? ['Various artists'] : splitArtists(a.artist);
    for (const t of a.tracks) {
      for (const n of whole) credit(n, a, t);
      for (const n of splitArtists(t.artist)) credit(n, a, t);
    }
  }
  lib.artists = [...artists.values()].map(({ seen, ...ar }) => ar).sort((x, y) => byName(x.name, y.name));
  lib.songs = albums.flatMap(a => a.tracks).sort((x, y) => byName(x.title, y.title) || byName(x.artist, y.artist));

  const dirs = new Map();
  for (const t of lib.songs) {
    if (!dirs.has(t.dir)) dirs.set(t.dir, []);
    dirs.get(t.dir).push(t);
  }
  lib.folders = [...dirs.entries()].map(([dir, tracks]) => {
    const parts = dir.split('/');
    return {
      dir, name: parts.pop() || dir, parent: parts.join(' / '),
      tracks: tracks.sort((x, y) => fileOrder.compare(x.name, y.name)),
    };
  }).sort((x, y) => fileOrder.compare(x.dir, y.dir));
  searchIndex = null;
}

// ---------- search ----------
let searchIndex = null;
let romanize = () => '';
// Lets search match "hoshi" to 星: the romaniser comes from the Folio Engine dictionary.
export function setSearchRomanizer(fn) { romanize = fn; searchIndex = null; }
const fold = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// tokyo, toukyou and tookyoo all meet: long vowels and spaces fold away
const squash = s => s.replace(/[\s'’-]+/g, '').replace(/ou/g, 'o').replace(/([aeiou])\1+/g, '$1');
// Artists and albums whose name matches, best first (starts with the query, then contains it)
function matchNames(list, q, sq, key) {
  const out = [];
  for (const x of list) {
    const name = fold(key(x));
    let score = name.startsWith(q) ? 0 : name.includes(q) ? 1 : -1;
    if (score < 0 && sq.length > 1) { const r = squash(romanize(key(x))); score = r.startsWith(sq) ? 1 : r.includes(sq) ? 2 : -1; }
    if (score >= 0) out.push([score, x]);
  }
  return out.sort((a, b) => a[0] - b[0] || fold(key(a[1])).localeCompare(fold(key(b[1])))).map(x => x[1]);
}
// Search across artists, albums, folders and songs at once
export function searchAll(query, { artists = 3, albums = 3, folders = 3, songs = 6 } = {}) {
  const q = fold(query).trim();
  if (!q) return { artists: [], albums: [], folders: [], songs: [] };
  const sq = squash(q);
  return {
    artists: matchNames(lib.artists, q, sq, a => a.name).slice(0, artists),
    albums: matchNames(lib.albums, q, sq, a => a.title).slice(0, albums),
    folders: matchNames(lib.folders || [], q, sq, f => f.name).slice(0, folders),
    songs: search(query, songs),
  };
}

export function search(query, limit = 8) {
  const q = fold(query).trim();
  if (!q) return [];
  searchIndex ||= lib.songs.map(t => {
    const rt = romanize(t.title), rr = romanize(t.artist) + ' ' + romanize(t.album);
    return { t, title: fold(t.title), rest: fold(t.artist) + ' ' + fold(t.album), roman: squash(rt + ' ' + rr), romanTitle: squash(rt) };
  });
  const terms = q.split(/\s+/);
  const sq = squash(q);
  const out = [];
  for (const e of searchIndex) {
    const all = e.title + ' ' + e.rest;
    if (!terms.every(w => all.includes(w))) {
      if (e.roman && sq.length > 1 && e.roman.includes(sq)) out.push([e.romanTitle.startsWith(sq) ? 1 : 3, e.t]);
      continue;
    }
    const score = e.title.startsWith(q) ? 0 : e.title.includes(q) ? 1 : terms.every(w => e.title.includes(w)) ? 2 : 3;
    out.push([score, e.t]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title)).slice(0, limit).map(x => x[1]);
}

// ---------- access ----------
const looking = new Map();
export async function coverUrl(key) {
  if (lib.coverUrls.has(key)) return lib.coverUrls.get(key);
  if (looking.has(key)) return looking.get(key);
  const job = (async () => {
    let blob = await db.get('covers', key);
    if (!blob) blob = await findCover(key).catch(() => null);
    const url = blob ? URL.createObjectURL(blob) : '';
    lib.coverUrls.set(key, url);
    return url;
  })();
  looking.set(key, job);
  try { return await job; } finally { looking.delete(key); }
}

// An album shown without a picture: look in its first songs once (the phone's own picture of the song,
// or the picture inside the file) and keep what is found
async function findCover(key) {
  // a song hidden as a duplicate keeps its own album key: look in every song that carries it
  const songs = lib.albumMap.get(key)?.tracks || [...lib.tracks.values()].filter(t => t.albumKey === key);
  for (const t of songs.slice(0, 4)) {
    const file = await getFile(t, false).catch(() => null);
    if (!file) continue;
    // the picture inside the file first (full quality), then the phone's own picture of the song
    const sources = [async () => (await readMeta(file)).picture, async () => {
      if (!file.artUrl) return null;
      const r = await fetch(file.artUrl);
      return r.ok ? r.blob() : null;
    }];
    for (const get of sources) {
      try {
        const pic = await get();
        if (!pic) continue;
        const blob = await toCoverBlob(pic);
        await db.set('covers', key, blob);
        return blob;
      } catch { /* try the next source */ }
    }
  }
  return null;
}

// A saved picture that will not show: forget it, so the next look finds a new one
export async function forgetCover(key) {
  const old = lib.coverUrls.get(key);
  if (old) URL.revokeObjectURL(old);
  lib.coverUrls.delete(key);
  await db.del('covers', key);
}

async function dirFor(segs) {
  let dir = lib.root;
  for (let i = 0; i < segs.length; i++) {
    const p = segs.slice(0, i + 1).join('/');
    let next = dirCache.get(p);
    if (!next) { next = await dir.getDirectoryHandle(segs[i]); dirCache.set(p, next); }
    dir = next;
  }
  return dir;
}

export async function getFile(track, request = true) {
  if (track.src === 'drop') return lib.memFiles.get(track.id) || null;
  if (track.src === 'file') {
    const h = await db.get('kv', track.id);
    if (!h || (await permission(h, request)) !== 'granted') return null;
    return h.getFile();
  }
  if (!lib.root || (await permission(lib.root, request)) !== 'granted') return null;
  const dir = await dirFor(track.path.slice(0, -1));
  const fh = await dir.getFileHandle(track.path[track.path.length - 1]);
  return fh.getFile();
}

export function stats() {
  let size = 0;
  for (const t of lib.songs) size += t.size || 0;
  return { tracks: lib.songs.length, size };
}

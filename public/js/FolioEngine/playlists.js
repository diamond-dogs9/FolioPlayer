// Playlists, kept by Folio Engine in IndexedDB on this device only.
// A playlist holds song ids, a name and, if chosen, a picture that is re-drawn to a small JPEG
// (so a huge or odd file never reaches the screen as it was, and its metadata is dropped).
import { db } from './db.js';

export const LIMITS = Object.freeze({
  playlists: 200,           // per device
  songs: 2000,              // per playlist
  name: 60,                 // characters
  imageBytes: 15 * 1024 * 1024,
  imagePixels: 50e6,        // refuse pictures larger than 50 megapixels
  side: 640,                // stored picture is 640 x 640
});
const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;

const KEY = 'playlists';
const imgKey = id => `plimg:${id}`;
let cache = null;
const urls = new Map(); // id -> { v, url }

const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.name);
const valid = p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.ids);

async function load() {
  if (cache) return cache;
  const raw = await db.get('kv', KEY).catch(() => null);
  cache = (Array.isArray(raw) ? raw : []).filter(valid).map(p => ({
    id: p.id, name: cleanName(p.name) || 'Playlist', ids: p.ids.filter(x => typeof x === 'string').slice(0, LIMITS.songs),
    image: !!p.image, v: p.v || 0, created: p.created || Date.now(), updated: p.updated || Date.now(),
  }));
  return cache;
}
const save = () => db.set('kv', KEY, cache);
const find = async id => (await load()).find(p => p.id === id) || null;
const touch = p => { p.updated = Date.now(); };

export async function playlists() { return (await load()).slice(); }
export const getPlaylist = find;

function nextName(list) {
  const taken = new Set(list.map(p => p.name));
  for (let i = 1; ; i++) { const n = `Playlist ${i}`; if (!taken.has(n)) return n; }
}

export class PlaylistError extends Error {}

export async function createPlaylist(name, ids = []) {
  const list = await load();
  if (list.length >= LIMITS.playlists) throw new PlaylistError(`You can keep up to ${LIMITS.playlists} playlists.`);
  const p = { id: crypto.randomUUID(), name: cleanName(name) || nextName(list), ids: [...new Set(ids)].slice(0, LIMITS.songs), image: false, v: 0, created: Date.now(), updated: Date.now() };
  list.unshift(p);
  await save();
  return p;
}

export async function renamePlaylist(id, name) {
  const p = await find(id);
  const n = cleanName(name);
  if (!p || !n) return p;
  p.name = n;
  touch(p);
  await save();
  return p;
}

// Adds songs that are not in the playlist yet. Returns how many went in and how many were already there.
export async function addToPlaylist(id, ids) {
  const p = await find(id);
  if (!p) return { added: 0, already: 0, full: false };
  const have = new Set(p.ids);
  let added = 0, already = 0, full = false;
  for (const x of ids) {
    if (have.has(x)) { already++; continue; }
    if (p.ids.length >= LIMITS.songs) { full = true; break; }
    p.ids.push(x); have.add(x); added++;
  }
  if (added) { touch(p); await save(); }
  return { added, already, full };
}

export async function removeFromPlaylist(id, index) {
  const p = await find(id);
  if (!p || index < 0 || index >= p.ids.length) return;
  p.ids.splice(index, 1);
  touch(p);
  await save();
}

export async function movePlaylistItem(id, from, to) {
  const p = await find(id);
  if (!p || from === to || from < 0 || to < 0 || from >= p.ids.length || to >= p.ids.length) return;
  const [x] = p.ids.splice(from, 1);
  p.ids.splice(to, 0, x);
  touch(p);
  await save();
}

export async function deletePlaylist(id) {
  const list = await load();
  const i = list.findIndex(p => p.id === id);
  if (i < 0) return;
  list.splice(i, 1);
  await save();
  await db.del('kv', imgKey(id)).catch(() => {});
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u.url); urls.delete(id); }
}

// Re-draws the picture as a centred square JPEG. Anything that is not a readable picture is refused.
export async function setPlaylistImage(id, file) {
  const p = await find(id);
  if (!p) return;
  if (!file || !IMAGE_TYPES.test(file.type)) throw new PlaylistError('Pick a JPEG, PNG, WebP, GIF or AVIF picture.');
  if (file.size > LIMITS.imageBytes) throw new PlaylistError('That picture is larger than 15 MB.');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new PlaylistError('That picture could not be read.'); }
  try {
    if (bmp.width * bmp.height > LIMITS.imagePixels) throw new PlaylistError('That picture is too large.');
    const s = Math.min(bmp.width, bmp.height);
    const side = Math.min(LIMITS.side, s);
    const c = document.createElement('canvas');
    c.width = c.height = side;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, side, side);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
    if (!blob) throw new PlaylistError('That picture could not be read.');
    await db.set('kv', imgKey(id), blob);
  } finally { bmp.close?.(); }
  p.image = true;
  p.v = Date.now();
  touch(p);
  await save();
}

export async function clearPlaylistImage(id) {
  const p = await find(id);
  if (!p) return;
  await db.del('kv', imgKey(id)).catch(() => {});
  p.image = false;
  p.v = Date.now();
  touch(p);
  await save();
}

// An object URL for the picture, made once per picture version
export async function playlistImageUrl(p) {
  if (!p?.image) return '';
  const u = urls.get(p.id);
  if (u?.v === p.v) return u.url;
  const blob = await db.get('kv', imgKey(p.id)).catch(() => null);
  if (u) URL.revokeObjectURL(u.url);
  if (!(blob instanceof Blob)) { urls.delete(p.id); return ''; }
  const url = URL.createObjectURL(blob);
  urls.set(p.id, { v: p.v, url });
  return url;
}
// Synchronous peek, for drawing without a blink when the URL is already made
export const playlistImageNow = p => (p?.image && urls.get(p.id)?.v === p.v ? urls.get(p.id).url : '');

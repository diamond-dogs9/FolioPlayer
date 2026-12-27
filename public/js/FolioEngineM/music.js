// Folio Engine M (Android): the phone's music, shaped like a folder from the
// File System Access API so the scanner, dedupe and player work unchanged.
// File bytes come from /_folio_media_/<id>, whole or a piece of it (?r=first-last).

export const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const plugin = () => window.Capacitor?.Plugins?.FolioEngineM;
const ROOT_NAME = 'Music on this phone';

export async function musicAccess(request = false) {
  const p = plugin();
  if (!p) return 'denied';
  const { state } = await (request ? p.requestAccess() : p.access());
  return state;
}

// A File-like object: size, name, slice().arrayBuffer(), arrayBuffer(), text(), and a url to play
class MediaFile {
  constructor(item) {
    this.name = item.name;
    this.size = item.size;
    this.lastModified = item.mtime;
    this.type = item.mime || '';
    this.mediaId = item.id;
    this.url = `/_folio_media_/${item.id}`;
    this.artUrl = `/_folio_art_/${item.id}`;
    // The phone's own reading of the tags (MediaStore): shown at once, refined by Folio's own read
    this.quick = { title: item.title || '', artist: item.artist || '', albumArtist: item.albumArtist || '', album: item.album || '', track: item.track || 0, year: item.year || 0, duration: item.duration || 0 };
  }
  // The size as the file is right now. The phone's list can be behind it (just after a change, say), and
  // nothing may be written from a size that is out of date: the end of the song would be cut off.
  async measure() {
    const r = await fetch(`${this.url}?r=0-0`);
    const total = +r.headers.get('X-Folio-Size');
    r.body?.cancel().catch(() => {});
    if (!r.ok || !total) throw Object.assign(new Error('size unknown'), { code: 'READ' });
    this.size = total;
    return this;
  }
  slice(start = 0, end = this.size) {
    return new MediaSlice(this, Math.max(0, start), Math.min(end, this.size));
  }
  async arrayBuffer() {
    const r = await fetch(this.url);
    if (!r.ok) throw new Error('read failed');
    return r.arrayBuffer();
  }
  async text() { return new TextDecoder().decode(await this.arrayBuffer()); }
}

class MediaSlice {
  constructor(file, start, end) { this.file = file; this.start = start; this.end = end; this.size = Math.max(0, end - start); }
  async arrayBuffer() {
    if (!this.size) return new ArrayBuffer(0);
    const r = await fetch(`${this.file.url}?r=${this.start}-${this.end - 1}`);
    if (!r.ok) throw Object.assign(new Error('read failed'), { code: 'READ' });
    const b = await r.arrayBuffer(), total = +r.headers.get('X-Folio-Size');
    // fewer bytes than asked for are right only when the file ends there
    if (b.byteLength !== this.size && b.byteLength !== Math.max(0, total - this.start)) throw Object.assign(new Error('short read'), { code: 'READ' });
    return b;
  }
  async text() { return new TextDecoder().decode(await this.arrayBuffer()); }
}

function dirHandle(name) {
  const children = new Map();
  return {
    kind: 'directory', name, children,
    async *values() { yield* children.values(); },
    async getDirectoryHandle(n) { const d = children.get(n); if (d?.kind !== 'directory') throw new DOMException('Not found', 'NotFoundError'); return d; },
    async getFileHandle(n) { const f = children.get(n); if (f?.kind !== 'file') throw new DOMException('Not found', 'NotFoundError'); return f; },
  };
}

function buildTree(items) {
  const root = dirHandle(ROOT_NAME);
  for (const it of items) {
    let dir = root;
    for (const seg of String(it.folder || '').split('/').filter(Boolean)) {
      if (!dir.children.has(seg)) dir.children.set(seg, dirHandle(seg));
      dir = dir.children.get(seg);
      if (dir.kind !== 'directory') break;
    }
    if (dir.kind !== 'directory') continue;
    // Two files with the same name in one folder cannot happen on disk; keep the first
    if (!dir.children.has(it.name)) dir.children.set(it.name, { kind: 'file', name: it.name, getFile: async () => new MediaFile(it) });
  }
  return root;
}

// The root handle stored in place of a real folder. Its contents are read from MediaStore:
// fresh on every scan (values() at the root), and on first use otherwise.
// Folders the user chose to leave out (Settings → Folders on this phone), stored as path prefixes
const EXCLUDE_KEY = 'folio.exclude';
export const excludedFolders = () => { try { return JSON.parse(localStorage.getItem(EXCLUDE_KEY)) || []; } catch { return []; } };
export function setExcluded(list) { localStorage.setItem(EXCLUDE_KEY, JSON.stringify([...new Set(list)])); }
const isExcluded = (folder, ex) => ex.some(p => folder === p || folder.startsWith(p));

let lastItems = [];
// One object per song, kept across every reading of the list: the folder tree holds these same objects, so
// a new size or date reaches everything that knows the song.
const known = new Map();
function setItems(items) {
  lastItems = (items || []).map(it => { const k = String(it.id), o = known.get(k); if (!o) { known.set(k, it); return it; } return Object.assign(o, it); });
  if (known.size > lastItems.length) { const now = new Set(lastItems.map(it => String(it.id))); for (const k of known.keys()) if (!now.has(k)) known.delete(k); }
  return lastItems;
}
// Every folder that holds music, as a tree: each node knows its full path, its song count and its subfolders
export function phoneFolderTree() {
  const root = { name: '', path: '', n: 0, kids: new Map() };
  for (const it of lastItems) {
    let node = root;
    root.n++;
    let path = '';
    for (const seg of String(it.folder || '').split('/').filter(Boolean)) {
      path += seg + '/';
      if (!node.kids.has(seg)) node.kids.set(seg, { name: seg, path, n: 0, kids: new Map() });
      node = node.kids.get(seg);
      node.n++;
    }
  }
  return root;
}
export const phoneFolders = () => [...phoneFolderTree().kids.values()];

// Reads the folder list without scanning, for Settings
export async function refreshPhoneFolders() {
  if (!plugin()) return [];
  const { items } = await plugin().list();
  setItems(items);
  return phoneFolderTree();
}

export function nativeRoot() {
  let tree = null;
  const load = async () => {
    const { items } = await plugin().list();
    setItems(items);
    const ex = excludedFolders();
    tree = buildTree(lastItems.filter(it => !isExcluded(String(it.folder || ''), ex)));
    return tree;
  };
  return {
    kind: 'directory', name: ROOT_NAME, native: true,
    async *values() { yield* (await load()).children.values(); },
    async getDirectoryHandle(n) { return (tree || await load()).getDirectoryHandle(n); },
    async getFileHandle(n) { return (tree || await load()).getFileHandle(n); },
    async queryPermission() { return musicAccess(false); },
    async requestPermission() { return musicAccess(true); },
    async isSameEntry(other) { return !!other?.native; },
  };
}

// New music on the phone: f() runs when MediaStore changes (after a quiet moment)
export function watchPhoneMusic(f) {
  const p = plugin();
  if (!p?.watch || typeof p.addListener !== 'function') return;
  p.addListener('libraryChanged', () => f());
  p.watch().catch(() => {});
}
// A one-line fingerprint of the phone's music; '' when it cannot be read
export async function phoneMusicSignature() {
  try { return (await plugin().signature()).sig || ''; } catch { return ''; }
}

// The installed APK's version, { name, code } (code 0 for a development build)
export async function appInfo() {
  try { return await plugin().appInfo(); } catch { return { name: '', code: 0 }; }
}

// A short vibration (Android follows its own "Touch feedback" setting). kind: tap | confirm | reject | long
let lastBuzz = 0;
// the theme's ground, so the app opens on it before the page has drawn
export function setGround(color) { plugin()?.setGround?.({ color }).catch(() => {}); }

export function touchFeedback(kind = 'tap') {
  const p = plugin();
  if (!p?.haptic) return;
  const now = performance.now();
  if (now - lastBuzz < 45 && kind !== 'long') return; // one buzz per press, never a rattle
  lastBuzz = now;
  p.haptic({ kind }).catch(() => {});
}

// Waveform / loudness outline decoded by the phone's own decoder, piece by piece (low memory)
export async function nativePeaks(id, count) {
  const { rms } = await plugin().peaks({ id, count });
  return Array.isArray(rms) && rms.length ? rms : null;
}

// What gets saved in IndexedDB instead of the handle (functions cannot be stored)
export const NATIVE_ROOT_MARK = { native: true, name: ROOT_NAME };

// ---------- changing and deleting songs ----------
// Only songs the person allowed in Android's own dialog. The new file is described by a Layout
// (tagwrite.js); the phone copies the unchanged parts itself, so only the new bytes cross over.
const files = () => window.Capacitor?.Plugins?.FolioFiles;
const PIECE = 384 * 1024;
const b64 = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const noteItem = (id, r) => { const it = known.get(String(id)); if (it && r?.size) { it.size = r.size; it.mtime = r.mtime || it.mtime; } };
export const phoneFiles = {
  async allow(ids, request) {
    if (!files()) return false;
    const { granted } = await files()[request ? 'request' : 'access']({ ids });
    return !!granted;
  },
  async write(id, lay) {
    const parts = lay.inPlace ? lay.parts.filter(p => p.bytes) : lay.parts;
    await files().begin({ id, size: lay.size, from: lay.file.size });
    for (const p of parts) {
      if (!p.bytes) { await files().copy({ at: p.at, from: p.from, len: p.len }); continue; }
      for (let o = 0; o < p.len; o += PIECE) await files().bytes({ at: p.at + o, data: b64(p.bytes.subarray(o, o + PIECE)) });
    }
    const r = await files().commit();
    noteItem(id, r);
    return r;
  },
  async remove(id) {
    const { removed } = await files().remove({ id });
    if (removed) lastItems = lastItems.filter(x => String(x.id) !== String(id));
    return !!removed;
  },
  async unfinished() { return (await files()?.unfinished())?.ids || []; },
  async finish(ids, request) { if (!(await this.allow(ids, request))) return false; await files().finish(); return true; },
};

// blob: URLs for real files, the media route for phone files
export const fileUrl = file => file.url || URL.createObjectURL(file);
export const dropUrl = url => { if (url?.startsWith('blob:')) URL.revokeObjectURL(url); };

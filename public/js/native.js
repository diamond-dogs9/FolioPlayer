// Android app (Capacitor): the phone's music, shaped like a folder from the
// File System Access API so the scanner, dedupe and player work unchanged.
// File bytes come from /_folio_media_/<id>, served by the app with real byte ranges.

export const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const plugin = () => window.Capacitor?.Plugins?.FolioMusic;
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
    this.url = `/_folio_media_/${item.id}`;
    this.artUrl = `/_folio_art_/${item.id}`;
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
    const r = await fetch(this.file.url, { headers: { Range: `bytes=${this.start}-${this.end - 1}` } });
    if (!r.ok) throw new Error('read failed');
    const b = await r.arrayBuffer();
    // A server that ignores Range sends the whole file
    return r.status === 206 ? b : b.slice(this.start, this.end);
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
// The folders that hold music, for the exclude list: top level, or one level deeper when everything sits in one folder
export function phoneFolders() {
  const norm = f => String(f || '').split('/').filter(Boolean);
  const tops = new Set(lastItems.map(it => norm(it.folder)[0] || ''));
  const depth = tops.size === 1 ? 2 : 1;
  const count = new Map();
  for (const it of lastItems) {
    const segs = norm(it.folder);
    const key = segs.length ? segs.slice(0, depth).join('/') + '/' : '';
    count.set(key, (count.get(key) || 0) + 1);
  }
  return [...count].map(([path, n]) => ({ path, n })).sort((a, b) => a.path.localeCompare(b.path));
}

// Reads the folder list without scanning, for Settings
export async function refreshPhoneFolders() {
  if (!plugin()) return [];
  const { items } = await plugin().list();
  lastItems = items || [];
  return phoneFolders();
}

export function nativeRoot() {
  let tree = null;
  const load = async () => {
    const { items } = await plugin().list();
    lastItems = items || [];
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

// What gets saved in IndexedDB instead of the handle (functions cannot be stored)
export const NATIVE_ROOT_MARK = { native: true, name: ROOT_NAME };

// blob: URLs for real files, the media route for phone files
export const fileUrl = file => file.url || URL.createObjectURL(file);
export const dropUrl = url => { if (url?.startsWith('blob:')) URL.revokeObjectURL(url); };

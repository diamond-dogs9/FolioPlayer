// Small IndexedDB wrapper. Stores: kv (settings, handles, state), tracks, covers, peaks, lyrics, plays (Folio Engine).
const DB_NAME = 'folioplayer';
const DB_VERSION = 3; // 3: plays (listening history)
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['kv', 'tracks', 'covers', 'peaks', 'lyrics', 'plays']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const db = {
  get: (store, key) => tx(store, 'readonly', s => wrap(s.get(key))),
  set: (store, key, val) => tx(store, 'readwrite', s => { s.put(val, key); }),
  del: (store, key) => tx(store, 'readwrite', s => { s.delete(key); }),
  all: store => tx(store, 'readonly', s => wrap(s.getAll())),
  keys: store => tx(store, 'readonly', s => wrap(s.getAllKeys())),
  clear: store => tx(store, 'readwrite', s => { s.clear(); }),
  putMany: (store, entries) => tx(store, 'readwrite', s => { for (const [k, v] of entries) s.put(v, k); }),
  delMany: (store, keys) => tx(store, 'readwrite', s => { for (const k of keys) s.delete(k); }),
};

// App-shell cache. Music never passes through here: it is read straight from your disk.
importScripts('/js/version.js', '/js/build.js');
// One cache per deploy, not per version number: a fix shipped under the same version still replaces old files
const VERSION = 'folio-' + self.FOLIO_VERSION + '-' + self.FOLIO_BUILD;
// The romaji dictionary (18 MB) lives in its own cache so updates never download it again
const DICT = 'folio-dict-v1';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/css/app.css',
  '/js/version.js', '/js/build.js', '/js/app.js', '/js/sounds.js', '/js/icons.js',
  // Folio Engine (shared) and Folio Engine M (Android only)
  '/js/FolioEngine/db.js', '/js/FolioEngine/meta.js', '/js/FolioEngine/library.js', '/js/FolioEngine/player.js',
  '/js/FolioEngine/peaks.js', '/js/FolioEngine/lyrics.js', '/js/FolioEngine/romaji.js', '/js/FolioEngine/kuromoji-worker.js', '/js/FolioEngine/translit.js', '/js/FolioEngine/online.js', '/js/FolioEngine/tagwrite.js', '/js/FolioEngine/files.js', '/js/FolioEngine/translate.js', '/js/FolioEngine/karaoke.js', '/js/FolioEngine/history.js', '/js/FolioEngine/audio.js', '/js/FolioEngine/eqfile.js', '/js/FolioEngine/concert.js', '/js/theme.js', '/js/FolioEngine/playlists.js', '/js/FolioEngineM/music.js', '/js/FolioEngineM/playback.js', '/js/FolioEngineM/translate.js', '/js/FolioEngineM/frames.js',
  '/vendor/gsap.min.js',
  '/fonts/dm-sans-var.woff2', '/fonts/dm-mono-400.woff2',
  '/fonts/dm-sans-100-hinted.woff2', '/fonts/dm-sans-400-hinted.woff2', '/fonts/dm-sans-500-hinted.woff2', '/fonts/dm-sans-600-hinted.woff2', '/fonts/dm-sans-700-hinted.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/favicon-48.png', '/icons/monochrome-512.png',
];

// The romaji dictionary installs with the app, so Japanese lyrics work offline from the first day
const DICT_FILES = ['base', 'cc', 'check', 'tid', 'tid_map', 'tid_pos', 'unk', 'unk_char', 'unk_compat', 'unk_invoke', 'unk_map', 'unk_pos']
  .map(n => `/vendor/kuromoji/dict/${n}.dat.gz`).concat('/vendor/kuromoji/kuromoji.js');
async function cacheDictionary() {
  const c = await caches.open(DICT);
  for (const url of DICT_FILES) {
    if (await c.match(url)) continue; // already here from an earlier version: never downloaded twice
    const r = await fetch(url, { cache: 'reload' });
    if (r.ok) await c.put(url, r);
  }
}

self.addEventListener('install', e => {
  // fetch fresh copies, never from the HTTP cache, so a new version is complete
  e.waitUntil(
    caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => cacheDictionary().catch(() => { /* offline: Settings offers it again */ }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== DICT).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // network first for the page so updates arrive, cache when offline
    e.respondWith(fetch(req).then(r => { caches.open(VERSION).then(c => c.put('/index.html', r.clone())); return r; })
      .catch(() => caches.match('/index.html')));
    return;
  }
  // the Chinese dictionary is kept only once it was downloaded on purpose (Settings > Language)
  if (new URL(req.url).pathname === '/js/android.json') return; // always from the network: it names the newest Android build
  if (new URL(req.url).pathname.startsWith('/vendor/pinyin-pro/')) {
    e.respondWith(caches.open(DICT).then(c => c.match(req).then(hit => hit || fetch(req))));
    return;
  }
  if (new URL(req.url).pathname.startsWith('/vendor/kuromoji/')) {
    e.respondWith(caches.open(DICT).then(c => c.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return r;
  })));
});

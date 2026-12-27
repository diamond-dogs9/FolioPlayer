// Folio Engine, online look-ups. Used only when asked for (artist pages, the tag editor).
//   MusicBrainz   which artist or recording a name means (free for non-commercial use; at most 1 request a second)
//   Wikidata      from a MusicBrainz artist to its Wikipedia article
//   Wikipedia     the artist's short description and introduction (CC BY-SA, credited on the page)
//   TheAudioDB    the artist's photo, asked for by MusicBrainz id so it is the same artist; Wikimedia Commons is the fallback
//   iTunes Search, MusicBrainz, LRCLIB   tags for the tag editor, compared with the song and merged
//   iTunes, Cover Art Archive   album covers for the tag editor
// Results are kept in Folio Engine, so each artist is looked up once.
import { db } from './db.js';

const MB = 'https://musicbrainz.org/ws/2';
const UA_NOTE = 'FolioPlayer (https://folioplayer.web.app)';
const DAY = 864e5;
const fold = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---------- polite fetching ----------
const get = (url, opts = {}) => fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(9000), ...opts });
// MusicBrainz takes one request a second. Requests wait in line here; one a person is waiting for (the tag
// editor) goes to the front, ahead of artist pages. When the server says it is busy, which it does often,
// the request is tried twice more instead of failing at once.
const line = [];
let running = false;
async function runLine() {
  if (running) return;
  running = true;
  while (line.length) {
    const job = line.shift();
    try {
      let r;
      for (let k = 0; ; k++) {
        r = await get(`${MB}/${job.path}${job.path.includes('?') ? '&' : '?'}fmt=json`, { headers: { Accept: 'application/json' } });
        if (r.status !== 503 || k === 2) break;
        await new Promise(res => setTimeout(res, 1300 + k * 900));
      }
      if (!r.ok) throw new Error('musicbrainz ' + r.status);
      job.ok(await r.json());
    } catch (err) { job.no(err); }
    await new Promise(res => setTimeout(res, 1100));
  }
  running = false;
}
function mb(path, urgent = false) {
  return new Promise((ok, no) => { line[urgent ? 'unshift' : 'push']({ path, ok, no }); runLine(); });
}
async function json(url) {
  // Wikipedia's REST API takes an Api-User-Agent to know who is asking; Wikidata's anonymous CORS takes no extra headers
  const headers = url.includes('/api/rest_v1/') ? { Accept: 'application/json', 'Api-User-Agent': UA_NOTE } : { Accept: 'application/json' };
  const r = await get(url, { headers });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}
async function imageBlob(url, side = 640) {
  const r = await get(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw new Error('no image');
  return square(await r.blob(), side, false);
}
// Re-draw a picture (drops metadata, caps the size). crop: centre square; otherwise keep the shape.
export async function square(blob, side = 640, crop = true) {
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width * bmp.height > 50e6) throw new Error('too large');
    const s = Math.min(bmp.width, bmp.height);
    const w = crop ? Math.min(side, s) : Math.min(side, bmp.width);
    const h = crop ? w : Math.round(w * bmp.height / bmp.width);
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    if (crop) g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, w, h);
    else g.drawImage(bmp, 0, 0, w, h);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
  } finally { bmp.close?.(); }
}

// ---------- artists ----------
const MUSIC = /\b(singer|band|musician|rapper|composer|songwriter|producer|dj|disc jockey|duo|trio|group|vocalist|guitarist|pianist|orchestra|ensemble|idol|music|penyanyi|grup musik|musisi|rapper)\b/i;
const VERSION = 4; // 4: photos from TheAudioDB first

async function wikiSummary(lang, title) {
  const d = await json(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
  if (d.type === 'disambiguation' || !d.extract) return null;
  return d;
}
const entities = new Map();
async function entity(qid) {
  if (!entities.has(qid)) entities.set(qid, json(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qid)}&props=sitelinks|claims&sitefilter=enwiki|idwiki&format=json&origin=*`).then(d => d.entities?.[qid] || null).catch(() => null));
  return entities.get(qid);
}
async function wikiFromQid(qid) {
  const s = (await entity(qid))?.sitelinks || {};
  if (s.enwiki) return ['en', s.enwiki.title];
  if (s.idwiki) return ['id', s.idwiki.title];
  return null;
}

// ---------- the artist's photo ----------
// TheAudioDB keeps one chosen, square photo per artist. It is asked for by MusicBrainz id only, the id the text
// was found with, never by name: two artists can share a name (Tulus is a singer in Indonesia and a metal band in
// Norway). The picture is shown from there, as its server does not let pages save it.
async function audioDbPhoto(mbid) {
  if (!mbid) return '';
  const d = await json(`https://www.theaudiodb.com/api/v1/json/123/artist-mb.php?i=${encodeURIComponent(mbid)}`).catch(() => null);
  const u = d?.artists?.[0]?.strArtistThumb || '';
  return /^https:\/\/r2\.theaudiodb\.com\/images\//.test(u) ? u : '';
}
// The picture at the top of an article is often not a photo of the artist: a band's logo, a collage of
// its members, an album cover, a signature. Folio takes the artist's own image from Wikidata first, then
// the article's, and turns down anything that looks like one of those. No photo is better than a wrong one;
// the artist page then shows their album covers instead.
const NOT_A_PHOTO = /logo|wordmark|signature|autograph|emblem|icon|symbol|collage|montage|mosaic|composite|members|lineup|album|cover|single|poster|flyer|banner|flag|map|diagram|chart|discography|ticket|graffiti/i;
const claimFiles = (ent, prop) => (ent?.claims?.[prop] || []).map(c => c.mainsnak?.datavalue?.value).filter(v => typeof v === 'string');
const fileName = url => decodeURIComponent((url || '').split('/').pop().replace(/^\d+px-/, '')).replace(/_/g, ' ');
async function commonsInfo(file) {
  const d = await json(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent('File:' + file)}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=640&format=json&origin=*`);
  const page = Object.values(d.query?.pages || {})[0];
  const ii = page?.imageinfo?.[0];
  return ii ? { url: ii.thumburl || ii.url, w: ii.width, h: ii.height, mime: ii.mime, file } : null;
}
function looksLikePhoto(c, logos) {
  if (!c?.url || !c.w || !c.h) return false;
  if (!/^image\/(jpeg|png|webp)$/.test(c.mime || 'image/jpeg')) return false;       // drawings (SVG) and animations out
  if (NOT_A_PHOTO.test(c.file)) return false;
  if (logos.some(l => l.toLowerCase() === c.file.toLowerCase())) return false;
  const r = c.w / c.h;
  return r <= 2 && r >= 0.45 && Math.min(c.w, c.h) >= 220;                            // strips and slivers are collages or crops
}
async function pickPhoto(qid, summary) {
  const ent = qid ? await entity(qid) : null;
  const logos = claimFiles(ent, 'P154');
  const cands = [];
  for (const f of claimFiles(ent, 'P18').slice(0, 3)) { const c = await commonsInfo(f).catch(() => null); if (c) cands.push(c); }
  const img = summary?.originalimage;
  if (img?.source) cands.push({ url: summary.thumbnail?.source?.replace(/\/(\d+)px-/, '/640px-') || img.source, w: img.width, h: img.height, mime: /\.png$/i.test(img.source) ? 'image/png' : /\.svg/i.test(img.source) ? 'image/svg+xml' : 'image/jpeg', file: fileName(img.source) });
  for (const c of cands) {
    if (!looksLikePhoto(c, logos)) continue;
    const blob = await imageBlob(c.url).catch(() => null);
    if (blob) return blob;
  }
  return null;
}

// Which Wikipedia article is this artist? MusicBrainz first (it knows which "Camino" is which),
// then Wikipedia directly, accepting only an article about music.
let mbDown = false;
// Two artists can share a name (Tulus, Hindia, Camino…). The albums in the library tell them apart: the right one
// is the one who released them.
async function byAlbums(name, albums) {
  const q = x => String(x).replace(/["\\]/g, ' ').trim();
  const list = albums.map(q).filter(Boolean).slice(0, 4);
  if (!list.length) return '';
  const res = await mb(`release/?query=${encodeURIComponent(`artist:"${q(name)}" AND (${list.map(a => `release:"${a}"`).join(' OR ')})`)}&limit=10`);
  const votes = new Map();
  for (const r of res.releases || []) {
    if (!list.some(a => alike(plain(a), plain(r.title)) > 0.8)) continue;
    for (const c of r['artist-credit'] || []) if (c.artist?.id && [c.name, c.artist.name].some(n => fold(n) === fold(name))) votes.set(c.artist.id, (votes.get(c.artist.id) || 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
async function findArticle(name, albums = []) {
  try {
    const q = `artist:"${name.replace(/"/g, '')}"`;
    const res = await mb(`artist/?query=${encodeURIComponent(q)}&limit=5`);
    const want = fold(name);
    const cand = (res.artists || []).filter(a => a.score >= 90 && (fold(a.name) === want || (a.aliases || []).some(x => fold(x.name) === want)));
    if (cand.length > 1) {
      const right = await byAlbums(name, albums);
      if (right) cand.sort((a, b) => (b.id === right) - (a.id === right));
    }
    for (const a of cand.slice(0, 2)) {
      const full = await mb(`artist/${a.id}?inc=url-rels`);
      const rels = full.relations || [];
      const wd = rels.find(r => r.type === 'wikidata')?.url?.resource;
      const wp = rels.find(r => r.type === 'wikipedia')?.url?.resource;
      let page = null;
      if (wd) page = await wikiFromQid(wd.split('/').pop()).catch(() => null);
      if (!page && wp) { const m = wp.match(/^https:\/\/(\w+)\.wikipedia\.org\/wiki\/(.+)$/); if (m) page = [m[1], decodeURIComponent(m[2])]; }
      if (page) return { page, qid: wd ? wd.split('/').pop() : '', mbid: a.id, mbType: a.type, country: a.country, disambiguation: a.disambiguation };
      return { page: null, mbid: a.id, mbType: a.type, country: a.country, disambiguation: a.disambiguation };
    }
    mbDown = false;
  } catch { mbDown = true; /* MusicBrainz busy or offline: try Wikipedia alone */ }
  for (const lang of ['en', 'id']) {
    for (const t of [name, `${name} (band)`, `${name} (musician)`, `${name} (singer)`, `${name} (rapper)`]) {
      try {
        const d = await wikiSummary(lang, t);
        if (d && MUSIC.test(`${d.description || ''} ${d.extract.slice(0, 300)}`)) return { page: [lang, d.title], summary: d };
      } catch { /* next */ }
    }
  }
  return null;
}

// Cached artist info: { found, name, description, extract, url, lang, photoUrl or photo (Blob), credit, at }
export async function cachedArtist(name) {
  const c = await db.get('kv', 'artist:' + fold(name)).catch(() => null);
  return c && c.v === VERSION ? c : null;
}
export async function artistInfo(name, { force = false, albums = [] } = {}) {
  const key = 'artist:' + fold(name);
  const old = await db.get('kv', key).catch(() => null);
  if (!force && old && old.v === VERSION && Date.now() - old.at < (old.soon ? 1 : old.found ? 60 : 7) * DAY) return old;
  if (!navigator.onLine) return old || null;
  let info = { v: VERSION, found: false, name, at: Date.now() };
  const hit = await findArticle(name, albums);
  if (hit?.page) {
    const [lang, title] = hit.page;
    const d = hit.summary || await wikiSummary(lang, title).catch(() => null);
    if (d) {
      info = { ...info, found: true, lang, description: d.description || '', extract: d.extract, url: d.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`, mbid: hit.mbid || '', mbType: hit.mbType || '', country: hit.country || '' };
      // found through Wikipedia alone: Wikidata knows the same MusicBrainz id
      info.mbid ||= d.wikibase_item ? claimFiles(await entity(d.wikibase_item), 'P434')[0] || '' : '';
      info.photoUrl = await audioDbPhoto(info.mbid);
      if (!info.photoUrl) info.photo = await pickPhoto(hit.qid || d.wikibase_item || '', d).catch(() => null);
      info.credit = info.photoUrl ? 'Photo from TheAudioDB, text from Wikipedia, CC BY-SA' : info.photo ? 'Photo from Wikimedia Commons, text from Wikipedia, CC BY-SA' : 'Text from Wikipedia, CC BY-SA';
    }
  } else if (hit) info = { ...info, mbid: hit.mbid, mbType: hit.mbType, country: hit.country };
  if (!info.found) info.photoUrl = await audioDbPhoto(info.mbid);
  if (!info.mbid && mbDown) info.soon = true;                       // MusicBrainz was busy: look again tomorrow
  if (old?.ownPhoto) info.ownPhoto = old.ownPhoto;                 // a photo the person chose always stays
  await db.set('kv', key, info);
  return info;
}
export async function setArtistPhoto(name, blob) {
  const key = 'artist:' + fold(name);
  const old = (await db.get('kv', key).catch(() => null)) || { v: VERSION, found: false, name, at: 0 };
  old.ownPhoto = blob ? await square(blob) : null;
  await db.set('kv', key, old);
  return old;
}

// ---------- tags: find a recording, and its cover ----------
// Several catalogues are asked at the same time and compared with the song: how alike the title and the artist
// are, how close the length is, and whether the album is the one it has now. Only answers that fit are shown,
// best first, at most five. The same album from two places becomes one answer.
const STORY = /\s*[([（［【][^)\]）］】]*\b(feat|ft|featuring|with|remaster(ed)?|deluxe|bonus|explicit|album version|single version|original mix|prod)\b[^)\]）］】]*[)\]）］】]/gi;
const plain = s => String(s || '').replace(STORY, '').replace(/\s+-\s+(\d{4}\s+)?(remaster(ed)?|single version|album version|radio edit)\b.*$/i, '').replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, '').trim();
const OTHER = /\b(live|karaoke|instrumental|remix|cover|acoustic|tribute|sped up|slowed|nightcore|music box|orgel|off vocal|demo|8-?bit|piano version)\b/i;
const grams = s => { const t = ` ${s} `, m = new Map(); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
// 0 (nothing alike) to 1 (the same), by the pairs of letters two names share
export function alike(a, b) {
  a = fold(a); b = fold(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = grams(a), y = grams(b);
  let hit = 0, n = 0;
  for (const [g, c] of x) { n += c; hit += Math.min(c, y.get(g) || 0); }
  for (const c of y.values()) n += c;
  return (2 * hit) / n;
}
const people = s => String(s || '').split(/\s*[,;、，&＆×]\s*|\s+(?:feat\.?|ft\.?|featuring|x)\s+/i).filter(Boolean);
const artistAlike = (a, b) => Math.max(alike(a, b), ...people(a).flatMap(x => people(b).map(y => alike(x, y) * 0.97)));
const FOREIGN = /[^\u0000-\u024f\u2000-\u206f]/;
export function rate(r, song) {
  const title = Math.max(alike(r.title, song.title), alike(plain(r.title), plain(song.title)) * 0.98);
  const artist = song.artist ? artistAlike(r.artist, song.artist) : 0.5;
  const diff = song.duration && r.length ? Math.abs(r.length - song.duration) : null;
  // the same artist and the same length is the same song even when the title is in another script
  const mixed = (x, y) => FOREIGN.test(x) !== FOREIGN.test(y);
  const script = title < 0.55 && artist > 0.9 && diff != null && diff <= 1.5 && mixed(r.title, song.title);
  const who = artist >= 0.5 || (title > 0.9 && diff != null && diff <= 2 && mixed(r.artist, song.artist));
  if (!who || (!script && title < 0.55)) return -1;
  if (diff != null && diff > 25) return -1;
  let n = (script ? 0.7 : title) * 45 + artist * 30;
  n += diff == null ? 5 : diff <= 2 ? 20 : diff <= 5 ? 12 : diff <= 10 ? 2 : -15;
  if (song.album && alike(r.album, song.album) > 0.8) n += 6;
  if (OTHER.test(`${r.title} ${r.album}`) && !OTHER.test(`${song.title} ${song.album || ''}`)) n -= 18;
  if (/various artists/i.test(r.albumArtist || '')) n -= 6;
  return n;
}

async function fromItunes(song) {
  const text = `${song.title} ${song.artist}`;
  // the store where the song is most likely sold under this very name
  const region = (navigator.language || '').split('-')[1]?.toUpperCase();
  const stores = [...new Set([/[\u3040-\u30ff]/.test(text) ? 'JP' : /[\uac00-\ud7af]/.test(text) ? 'KR' : /[\u4e00-\u9fff]/.test(text) ? 'JP' : 'US', /^[A-Z]{2}$/.test(region || '') ? region : /^id/i.test(navigator.language || '') ? 'ID' : 'JP'])];
  const term = `${plain(song.title)} ${people(song.artist)[0] || ''}`.trim();
  const lists = await Promise.allSettled(stores.map(c => json(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=15&country=${c}`)));
  if (lists.every(l => l.status === 'rejected')) throw lists[0].reason;
  return lists.flatMap(l => l.value?.results || []).filter(x => x.kind === 'song').map(x => ({
    from: 'iTunes', title: x.trackName, artist: x.artistName, album: String(x.collectionName || '').replace(/ - (Single|EP)$/, ''), albumArtist: x.collectionArtistName || x.artistName,
    year: (x.releaseDate || '').slice(0, 4), track: x.trackNumber || 0, disc: x.discCount > 1 ? x.discNumber : 0, length: (x.trackTimeMillis || 0) / 1000,
    art: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//.test(x.artworkUrl100 || '') ? x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/1000x1000bb.') : '',
  }));
}
async function fromMusicBrainz(song) {
  const q = s => String(s).replace(/["\\]/g, ' ').trim();
  const t = q(plain(song.title)), a = q(people(song.artist)[0] || '');
  let list = (await mb(`recording/?query=${encodeURIComponent(`recording:"${t}"${a ? ` AND artist:"${a}"` : ''}`)}&limit=20`, true)).recordings || [];
  // nothing under those exact words: ask again loosely, the comparison sorts out what fits
  if (!list.length) list = (await mb(`recording/?query=${encodeURIComponent(`recording:(${t.replace(/[^\p{L}\p{N}\s]/gu, ' ')})${a ? ` AND artist:(${a.replace(/[^\p{L}\p{N}\s]/gu, ' ')})` : ''}`)}&limit=20`, true)).recordings || [];
  const names = c => (c || []).map(x => x.name + (x.joinphrase || '')).join('');
  return list.flatMap(r => (r.releases || []).slice(0, 4).map(rel => ({
    from: 'MusicBrainz', title: r.title, artist: names(r['artist-credit']), album: rel.title, albumArtist: names(rel['artist-credit']) || names(r['artist-credit']),
    year: (rel.date || r['first-release-date'] || '').slice(0, 4), track: parseInt(rel.media?.[0]?.track?.[0]?.number) || 0,
    disc: rel.media?.[0]?.position > 1 ? rel.media[0].position : 0, length: (r.length || 0) / 1000, releaseId: rel.id, groupId: rel['release-group']?.id || '',
  })));
}
async function fromLrclib(song) {
  const list = await json(`https://lrclib.net/api/search?track_name=${encodeURIComponent(plain(song.title))}&artist_name=${encodeURIComponent(people(song.artist)[0] || '')}`);
  return (Array.isArray(list) ? list : []).filter(x => x.albumName && x.albumName !== 'null').slice(0, 15).map(x => ({ from: 'LRCLIB', title: x.trackName, artist: x.artistName, album: x.albumName, albumArtist: '', year: '', track: 0, disc: 0, length: x.duration || 0 }));
}
const RICH = { iTunes: 3, MusicBrainz: 2, LRCLIB: 0 };
// LRCLIB's album names are typed in by listeners (playlists, misspellings): they back up an answer from
// elsewhere, and stand alone only when nobody else knows the song.
export function narrow(all, song, asking = 0) {
  const by = new Map();
  for (const r of all) {
    if (!r.title || !r.album) continue;
    const score = rate(r, song);
    if (score < 0) continue;
    const x = { ...r, score: score + RICH[r.from], from: [r.from], diff: song.duration && r.length ? Math.abs(r.length - song.duration) : null };
    const key = fold(plain(r.album).replace(/ - (single|ep)$/i, '')), old = by.get(key);
    if (!old) { by.set(key, x); continue; }
    const [hi, lo] = x.score > old.score ? [x, old] : [old, x];
    for (const k of ['year', 'track', 'disc', 'albumArtist', 'art', 'releaseId', 'groupId']) hi[k] ||= lo[k];
    hi.from = [...new Set([...hi.from, ...lo.from])];
    by.set(key, hi);
  }
  const known = [...by.values()].filter(x => x.from.some(f => f !== 'LRCLIB'));
  const out = (known.length || asking ? known : [...by.values()].slice(0, 3)).map(x => ({ ...x, score: x.score + (x.from.length - 1) * 3 })).sort((a, b) => b.score - a.score);
  const top = out[0]?.score || 0;
  return out.filter(x => x.score > top - 35).slice(0, 5).map((x, i) => ({ ...x, best: i === 0 && x.score >= 80 }));
}
// song: { title, artist, album, duration }. onPart(list, stillAsking) runs as each catalogue answers.
export async function findRecordings(song, onPart) {
  const asks = [fromItunes, fromMusicBrainz, fromLrclib];
  const all = [];
  let left = asks.length, failed = 0;
  await Promise.all(asks.map(f => f(song).then(l => all.push(...l), err => { failed++; console.warn('[tags]', f.name, err); }).finally(() => { left--; onPart?.(narrow(all, song, left), left); })));
  if (failed === asks.length) throw new Error('no answer');
  return narrow(all, song);
}
export async function releaseCover(r) {
  for (const u of [r.art, r.releaseId && `https://coverartarchive.org/release/${r.releaseId}/front-1200`, r.groupId && `https://coverartarchive.org/release-group/${r.groupId}/front-1200`]) {
    if (!u) continue;
    try { return await imageBlob(u, 1000); } catch { /* next */ }
  }
  return null;
}

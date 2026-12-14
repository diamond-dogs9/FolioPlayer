// Folio Engine, online look-ups. Used only when asked for (artist pages, the tag editor).
//   MusicBrainz   which artist or recording a name means (free for non-commercial use; at most 1 request a second)
//   Wikidata      from a MusicBrainz artist to its Wikipedia article
//   Wikipedia     the artist's short description, introduction and photo (CC BY-SA, credited on the page)
//   Cover Art Archive   album covers for the tag editor
// Results are kept in Folio Engine, so each artist is looked up once and works offline afterwards.
import { db } from './db.js';

const MB = 'https://musicbrainz.org/ws/2';
const UA_NOTE = 'FolioPlayer (https://folioplayer.web.app)';
const DAY = 864e5;
const fold = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---------- polite fetching ----------
let mbNext = 0;
async function mb(path) {
  const wait = mbNext - Date.now();
  mbNext = Math.max(Date.now(), mbNext) + 1100;              // one request a second, as MusicBrainz asks
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const r = await fetch(`${MB}/${path}${path.includes('?') ? '&' : '?'}fmt=json`, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('musicbrainz ' + r.status);
  return r.json();
}
async function json(url) {
  // Wikipedia's REST API takes an Api-User-Agent to know who is asking; Wikidata's anonymous CORS takes no extra headers
  const headers = url.includes('/api/rest_v1/') ? { Accept: 'application/json', 'Api-User-Agent': UA_NOTE } : { Accept: 'application/json' };
  const r = await fetch(url, { headers, referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}
async function imageBlob(url, side = 640) {
  const r = await fetch(url, { referrerPolicy: 'no-referrer' });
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
const VERSION = 3; // 3: photos chosen more carefully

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
async function findArticle(name) {
  try {
    const q = `artist:"${name.replace(/"/g, '')}"`;
    const res = await mb(`artist/?query=${encodeURIComponent(q)}&limit=5`);
    const want = fold(name);
    const cand = (res.artists || []).filter(a => a.score >= 90 && (fold(a.name) === want || (a.aliases || []).some(x => fold(x.name) === want)));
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
  } catch { /* MusicBrainz busy or offline: try Wikipedia alone */ }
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

// Cached artist info: { found, name, description, extract, url, lang, photo (Blob), credit, at }
export async function cachedArtist(name) {
  const c = await db.get('kv', 'artist:' + fold(name)).catch(() => null);
  return c && c.v === VERSION ? c : null;
}
export async function artistInfo(name, { force = false } = {}) {
  const key = 'artist:' + fold(name);
  const old = await db.get('kv', key).catch(() => null);
  if (!force && old && old.v === VERSION && Date.now() - old.at < (old.found ? 60 : 7) * DAY) return old;
  if (!navigator.onLine) return old || null;
  let info = { v: VERSION, found: false, name, at: Date.now() };
  const hit = await findArticle(name);
  if (hit?.page) {
    const [lang, title] = hit.page;
    const d = hit.summary || await wikiSummary(lang, title).catch(() => null);
    if (d) {
      info = { ...info, found: true, lang, description: d.description || '', extract: d.extract, url: d.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`, mbid: hit.mbid || '', mbType: hit.mbType || '', country: hit.country || '' };
      info.photo = await pickPhoto(hit.qid || d.wikibase_item || '', d).catch(() => null);
      info.credit = info.photo ? 'Photo from Wikimedia Commons, text from Wikipedia, CC BY-SA' : 'Text from Wikipedia, CC BY-SA';
    }
  } else if (hit) info = { ...info, mbid: hit.mbid, mbType: hit.mbType, country: hit.country };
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
// Candidates for a song, best first: title, artist, album, year, track, length difference
export async function findRecordings({ title, artist, duration }) {
  const parts = [`recording:"${String(title).replace(/"/g, '')}"`];
  if (artist) parts.push(`artist:"${String(artist).replace(/"/g, '')}"`);
  const res = await mb(`recording/?query=${encodeURIComponent(parts.join(' AND '))}&limit=15`);
  const out = [];
  for (const r of res.recordings || []) {
    const len = r.length ? r.length / 1000 : 0;
    const diff = duration && len ? Math.abs(len - duration) : null;
    for (const rel of (r.releases || []).slice(0, 3)) {
      const medium = rel.media?.[0];
      out.push({
        score: r.score, title: r.title, artist: (r['artist-credit'] || []).map(a => a.name + (a.joinphrase || '')).join('') || artist,
        album: rel.title, albumArtist: (rel['artist-credit'] || []).map(a => a.name + (a.joinphrase || '')).join('') || '',
        year: (rel.date || r['first-release-date'] || '').slice(0, 4), track: parseInt(medium?.track?.[0]?.number) || 0,
        disc: medium?.position || 0, releaseId: rel.id, groupId: rel['release-group']?.id || '', diff,
      });
    }
  }
  // closest length first, then MusicBrainz's own score; one entry per album
  const seen = new Set();
  return out.sort((a, b) => (a.diff ?? 99) - (b.diff ?? 99) || b.score - a.score)
    .filter(x => { const k = fold(x.album + '|' + x.year); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 8);
}
export async function releaseCover(releaseId, groupId) {
  for (const u of [`https://coverartarchive.org/release/${releaseId}/front-500`, groupId && `https://coverartarchive.org/release-group/${groupId}/front-500`]) {
    if (!u) continue;
    try { return await imageBlob(u, 640); } catch { /* next */ }
  }
  return null;
}

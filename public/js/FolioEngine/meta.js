import { fileUrl, dropUrl } from '../FolioEngineM/music.js';
// Reads tags from audio files without loading the whole file.
// FLAC: STREAMINFO, VORBIS_COMMENT, PICTURE. MP3: ID3v2.2/2.3/2.4 and ID3v1. Ogg: Vorbis/Opus comments.
// M4A/MP4 (AAC and ALAC): the iTunes item list, length and sample format from the moov atom.
// Anything else falls back to the file name and folder names.

const ALL_EXT = { flac: 'audio/flac', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', alac: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs="opus"', wav: 'audio/wav', wave: 'audio/wav', weba: 'audio/webm', aiff: 'audio/aiff', aif: 'audio/aiff' };
// Only what this browser can play is added: AIFF, for one, plays in Safari but not in Edge, Chrome or Firefox
const probe = typeof Audio !== 'undefined' ? new Audio() : null;
export const AUDIO_EXT = Object.keys(ALL_EXT).filter(e => !probe || e === 'm4a' || e === 'alac' || probe.canPlayType(ALL_EXT[e]) !== '');
// Bumped when reading of a format improves: those files are read again on the next scan
export const META_V = 5; // 3: Opus and Ogg tags over many pages, WAV tags. 4: FLAC behind an ID3 tag; Android fills gaps from MediaStore. 5: release date, genre, composer, label, copyright, BPM, ISRC
export const REREAD = /\.(flac|mp3|m4a|aac|alac|mp4|ogg|oga|opus|wav|wave)$/i;

const ext = name => (name.split('.').pop() || '').toLowerCase();
export const isAudio = name => AUDIO_EXT.includes(ext(name));

// One read of the file's head serves every small read after it. On phones each file read
// crosses into Android's storage layer, so many tiny reads were the slow part of a scan.
// Android reads through the app's own file route, where every byte counts: a smaller first read there,
// and anything bigger (a large cover) is read at its exact place afterwards
const HEAD = globalThis.Capacitor?.isNativePlatform?.() ? 160 * 1024 : 512 * 1024;
const heads = new WeakMap();
async function bytes(file, start, end) {
  end = Math.min(end, file.size);
  if (end <= HEAD) {
    if (!heads.has(file)) heads.set(file, file.slice(0, Math.min(HEAD, file.size)).arrayBuffer().then(b => new Uint8Array(b)));
    const head = await heads.get(file);
    return head.subarray(start, end);
  }
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');
const utf16le = new TextDecoder('utf-16le');
const utf16be = new TextDecoder('utf-16be');

const u32be = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u32le = (b, o) => b[o] + (b[o + 1] << 8) + (b[o + 2] << 16) + ((b[o + 3] << 24) >>> 0);
const u24be = (b, o) => (b[o] << 16) + (b[o + 1] << 8) + b[o + 2];
const syncsafe = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];

function emptyMeta(file) {
  return {
    format: ext(file.name).toUpperCase(),
    title: '', artist: '', albumArtist: '', album: '', year: '', date: '',
    genre: '', composer: '', label: '', copyright: '', bpm: 0, isrc: '',
    track: 0, trackTotal: 0, disc: 0,
    duration: 0, sampleRate: 0, bitDepth: 0, channels: 0,
    lyrics: '', picture: null, md5: '', rg: null,
  };
}

const gain = meta => (meta.rg ||= {});

// ---------- Vorbis comments (FLAC + Ogg) ----------
function applyVorbis(meta, b, o) {
  const vlen = u32le(b, o); o += 4 + vlen;
  const count = u32le(b, o); o += 4;
  for (let i = 0; i < count && o + 4 <= b.length; i++) {
    const len = u32le(b, o); o += 4;
    if (o + len > b.length) break;
    const str = utf8.decode(b.subarray(o, o + len)); o += len;
    const eq = str.indexOf('=');
    if (eq < 0) continue;
    const key = str.slice(0, eq).toUpperCase();
    const val = str.slice(eq + 1);
    switch (key) {
      case 'TITLE': meta.title ||= val; break;
      case 'ARTIST': meta.artist ||= val; break;
      case 'ALBUMARTIST': case 'ALBUM ARTIST': meta.albumArtist ||= val; break;
      case 'ALBUM': meta.album ||= val; break;
      case 'DATE': case 'YEAR': meta.year ||= val.slice(0, 4); meta.date ||= val.trim(); break;
      case 'ORIGINALDATE': case 'RELEASEDATE': case 'RELEASE DATE': meta.date ||= val.trim(); meta.year ||= val.slice(0, 4); break;
      case 'GENRE': meta.genre ||= val; break;
      case 'COMPOSER': meta.composer ||= val; break;
      case 'LABEL': case 'ORGANIZATION': case 'PUBLISHER': meta.label ||= val; break;
      case 'COPYRIGHT': meta.copyright ||= val; break;
      case 'BPM': meta.bpm ||= Math.round(parseFloat(val)) || 0; break;
      case 'ISRC': meta.isrc ||= val; break;
      case 'TRACKNUMBER': { const [n, t] = val.split('/'); meta.track = parseInt(n) || 0; if (t) meta.trackTotal = parseInt(t) || 0; break; }
      case 'TRACKTOTAL': case 'TOTALTRACKS': meta.trackTotal = parseInt(val) || meta.trackTotal; break;
      case 'DISCNUMBER': meta.disc = parseInt(val) || 0; break;
      case 'LYRICS': case 'UNSYNCEDLYRICS': case 'SYNCEDLYRICS': case 'UNSYNCED LYRICS':
        if (!meta.lyrics || /\[\d+:\d+/.test(val)) meta.lyrics = val; break;
      case 'REPLAYGAIN_TRACK_GAIN': gain(meta).track = parseFloat(val); break;
      case 'REPLAYGAIN_ALBUM_GAIN': gain(meta).album = parseFloat(val); break;
      case 'REPLAYGAIN_TRACK_PEAK': gain(meta).trackPeak = parseFloat(val); break;
      case 'REPLAYGAIN_ALBUM_PEAK': gain(meta).albumPeak = parseFloat(val); break;
      // Opus: Q7.8 dB against -23 LUFS; +5 dB puts it on the ReplayGain scale
      case 'R128_TRACK_GAIN': gain(meta).track ??= parseInt(val) / 256 + 5; break;
      case 'R128_ALBUM_GAIN': gain(meta).album ??= parseInt(val) / 256 + 5; break;
      case 'METADATA_BLOCK_PICTURE':
        if (!meta.picture) {
          try {
            const raw = Uint8Array.from(atob(val), c => c.charCodeAt(0));
            meta.picture = parsePictureBlock(raw, 0);
          } catch { /* ignore */ }
        }
        break;
    }
  }
}

function parsePictureBlock(b, o) {
  const type = u32be(b, o); o += 4;
  const mlen = u32be(b, o); o += 4;
  const mime = latin1.decode(b.subarray(o, o + mlen)); o += mlen;
  const dlen = u32be(b, o); o += 4 + dlen;
  o += 16; // width, height, depth, colours
  const len = u32be(b, o); o += 4;
  return { type, mime: mime || 'image/jpeg', data: b.slice(o, o + len) };
}

// ---------- FLAC ----------
async function readFlac(file, meta, start) {
  let o = start + 4; // after "fLaC"
  for (let guard = 0; guard < 128; guard++) {
    const h = await bytes(file, o, o + 4);
    if (h.length < 4) break;
    const last = h[0] & 0x80;
    const type = h[0] & 0x7f;
    const len = u24be(h, 1);
    o += 4;
    if (type === 0) {
      const b = await bytes(file, o, o + len);
      meta.sampleRate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      meta.channels = ((b[12] >> 1) & 0x07) + 1;
      meta.bitDepth = (((b[12] & 1) << 4) | (b[13] >> 4)) + 1;
      const total = (b[13] & 0x0f) * 2 ** 32 + u32be(b, 14);
      if (meta.sampleRate) meta.duration = total / meta.sampleRate;
      // MD5 of the decoded audio: identical music, whatever the tags or file name
      const md5 = [...b.subarray(18, 34)].map(x => x.toString(16).padStart(2, '0')).join('');
      if (/[^0]/.test(md5)) meta.md5 = md5;
    } else if (type === 4) {
      applyVorbis(meta, await bytes(file, o, o + len), 0);
    } else if (type === 6) {
      const b = await bytes(file, o, o + len);
      const pic = parsePictureBlock(b, 0);
      if (!meta.picture || pic.type === 3) meta.picture = pic;
    }
    o += len;
    if (last) break;
  }
}

// ---------- ID3v2 ----------
function decodeText(enc, b) {
  switch (enc) {
    case 0: return latin1.decode(b);
    case 1: {
      if (b[0] === 0xfe && b[1] === 0xff) return utf16be.decode(b.subarray(2));
      if (b[0] === 0xff && b[1] === 0xfe) return utf16le.decode(b.subarray(2));
      return utf16le.decode(b);
    }
    case 2: return utf16be.decode(b);
    default: return utf8.decode(b);
  }
}
const clean = s => s.replace(/\u0000+$/g, '').replace(/\u0000/g, '/').trim();

function termLen(b, o, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = o; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i - o;
  } else {
    for (let i = o; i < b.length; i++) if (b[i] === 0) return i - o;
  }
  return b.length - o;
}

function unsync(b) {
  const out = [];
  for (let i = 0; i < b.length; i++) { out.push(b[i]); if (b[i] === 0xff && b[i + 1] === 0) i++; }
  return Uint8Array.from(out);
}

async function readId3(file, meta) {
  const head = await bytes(file, 0, 10);
  if (latin1.decode(head.subarray(0, 3)) !== 'ID3') return 0;
  const ver = head[3];
  const flags = head[5];
  const size = syncsafe(head, 6);
  let b = await bytes(file, 10, 10 + size);
  if (flags & 0x80 && ver < 4) b = unsync(b);
  let o = 0;
  if (flags & 0x40 && ver > 2) o += ver === 4 ? syncsafe(b, 0) : u32be(b, 0) + 4;
  // ID3v2.2 (old iTunes) has three-letter frame names and three-byte sizes
  const V22 = { TT2: 'TIT2', TP1: 'TPE1', TP2: 'TPE2', TAL: 'TALB', TRK: 'TRCK', TPA: 'TPOS', TYE: 'TYER', TXX: 'TXXX', ULT: 'USLT', PIC: 'APIC' };
  const hl = ver === 2 ? 6 : 10;
  while (o + hl <= b.length) {
    let id = latin1.decode(b.subarray(o, o + (ver === 2 ? 3 : 4)));
    if (!(ver === 2 ? /^[A-Z0-9]{3}$/ : /^[A-Z0-9]{4}$/).test(id)) break;
    const fsize = ver === 2 ? u24be(b, o + 3) : ver === 4 ? syncsafe(b, o + 4) : u32be(b, o + 4);
    const fflags = ver === 2 ? 0 : b[o + 9];
    let f = b.subarray(o + hl, o + hl + fsize);
    o += hl + fsize;
    const v22pic = ver === 2 && id === 'PIC';
    if (ver === 2) id = V22[id] || id;
    if (ver === 4 && fflags & 0x02) f = unsync(f);
    if (!f.length) continue;
    const enc = f[0];
    if (id === 'TXXX') {
      const dl = termLen(f, 1, enc);
      const desc = decodeText(enc, f.subarray(1, 1 + dl)).toUpperCase().replace(/\u0000/g, '');
      const val = parseFloat(clean(decodeText(enc, f.subarray(1 + dl + (enc === 1 || enc === 2 ? 2 : 1)))));
      if (desc === 'REPLAYGAIN_TRACK_GAIN') gain(meta).track = val;
      else if (desc === 'REPLAYGAIN_ALBUM_GAIN') gain(meta).album = val;
      else if (desc === 'REPLAYGAIN_TRACK_PEAK') gain(meta).trackPeak = val;
      else if (desc === 'REPLAYGAIN_ALBUM_PEAK') gain(meta).albumPeak = val;
    } else if (id[0] === 'T') {
      const v = clean(decodeText(enc, f.subarray(1)));
      if (id === 'TIT2') meta.title ||= v;
      else if (id === 'TPE1') meta.artist ||= v;
      else if (id === 'TPE2') meta.albumArtist ||= v;
      else if (id === 'TALB') meta.album ||= v;
      else if (id === 'TRCK') { const [n, t] = v.split('/'); meta.track = parseInt(n) || 0; meta.trackTotal = parseInt(t) || 0; }
      else if (id === 'TPOS') meta.disc = parseInt(v) || 0;
      else if (id === 'TDRC' || id === 'TYER' || id === 'TDRL') { meta.year ||= v.slice(0, 4); meta.date ||= v; }
      else if (id === 'TCON') meta.genre ||= v.replace(/^\((\d+)\)$/, '');
      else if (id === 'TCOM') meta.composer ||= v;
      else if (id === 'TPUB') meta.label ||= v;
      else if (id === 'TCOP') meta.copyright ||= v;
      else if (id === 'TBPM') meta.bpm ||= Math.round(parseFloat(v)) || 0;
      else if (id === 'TSRC') meta.isrc ||= v;
    } else if (id === 'USLT') {
      let p = 4; // enc + lang
      p += termLen(f, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
      const text = decodeText(enc, f.subarray(p)).replace(/\u0000/g, '').trim();
      if (text && (!meta.lyrics || /\[\d+:\d+/.test(text))) meta.lyrics = text;
    } else if (id === 'APIC') {
      let p = 1, mime;
      if (v22pic) { mime = 'image/' + (latin1.decode(f.subarray(1, 4)).toLowerCase() === 'png' ? 'png' : 'jpeg'); p = 4; }
      else { const ml = termLen(f, p, 0); mime = latin1.decode(f.subarray(p, p + ml)); p += ml + 1; }
      const type = f[p]; p += 1;
      p += termLen(f, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
      if (!meta.picture || type === 3) meta.picture = { type, mime: mime.includes('/') ? mime : 'image/' + (mime || 'jpeg').toLowerCase(), data: f.slice(p) };
    }
  }
  return 10 + size;
}

// ID3v1: the last 128 bytes, used only for what ID3v2 did not give
async function readId3v1(file, meta) {
  if (file.size < 128) return;
  const b = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
  if (latin1.decode(b.subarray(0, 3)) !== 'TAG') return;
  const txt = (a, z) => latin1.decode(b.subarray(a, z)).replace(/\u0000.*$/s, '').trim();
  meta.title ||= txt(3, 33);
  meta.artist ||= txt(33, 63);
  meta.album ||= txt(63, 93);
  meta.year ||= txt(93, 97);
  if (!meta.track && b[125] === 0 && b[126]) meta.track = b[126];
}

// ---------- MP4 / M4A ----------
// Walks the top-level atoms by their headers only, then reads the whole moov (tags, cover, lengths).
async function readMp4(file, meta) {
  let pos = 0, moov = null;
  while (pos + 8 <= file.size) {
    const h = await bytes(file, pos, pos + 16);
    let size = u32be(h, 0);
    const type = latin1.decode(h.subarray(4, 8));
    let hdr = 8;
    if (size === 1) { size = u32be(h, 8) * 2 ** 32 + u32be(h, 12); hdr = 16; }
    else if (size === 0) size = file.size - pos;
    if (size < hdr) break;
    if (type === 'moov') { if (size > 64 * 1024 * 1024) return; moov = await bytes(file, pos + hdr, pos + size); break; }
    pos += size;
  }
  if (!moov) return;
  // children of a container atom: [type, start, end] within b
  const kids = (b, start, end) => {
    const out = [];
    let o = start;
    while (o + 8 <= end) {
      let size = u32be(b, o), hdr = 8;
      const type = latin1.decode(b.subarray(o + 4, o + 8));
      if (size === 1) { size = u32be(b, o + 12); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      out.push([type, o + hdr, o + size]);
      o += size;
    }
    return out;
  };
  const find = (b, s, e, path) => {
    let cur = [[null, s, e]];
    for (const name of path) {
      const next = [];
      for (const [, a, z] of cur) for (const k of kids(b, a, z)) if (k[0] === name) next.push(k);
      if (!next.length) return [];
      cur = next;
    }
    return cur;
  };
  const b = moov;
  const mvhd = find(b, 0, b.length, ['mvhd'])[0];
  if (mvhd) {
    const v = b[mvhd[1]];
    const ts = v === 1 ? u32be(b, mvhd[1] + 20) : u32be(b, mvhd[1] + 12);
    const dur = v === 1 ? u32be(b, mvhd[1] + 24) * 2 ** 32 + u32be(b, mvhd[1] + 28) : u32be(b, mvhd[1] + 16);
    if (ts) meta.duration = dur / ts;
  }
  // the sound track's sample entry: AAC (mp4a) or Apple Lossless (alac)
  for (const stsd of find(b, 0, b.length, ['trak', 'mdia', 'minf', 'stbl', 'stsd'])) {
    const e = stsd[1] + 8;                      // version/flags + entry count
    if (e + 36 > stsd[2]) continue;
    const fmt = latin1.decode(b.subarray(e + 4, e + 8));
    if (fmt !== 'mp4a' && fmt !== 'alac') continue;
    meta.format = fmt === 'alac' ? 'ALAC' : 'AAC';
    meta.channels = (b[e + 24] << 8) | b[e + 25];
    meta.bitDepth = (b[e + 26] << 8) | b[e + 27];
    meta.sampleRate = u32be(b, e + 32) >>> 16;
    if (fmt === 'alac') {                       // the ALAC cookie holds the true depth and rate
      const ck = find(b, e + 36, stsd[2], ['alac'])[0];
      if (ck && ck[2] - ck[1] >= 28) { meta.bitDepth = b[ck[1] + 9]; meta.sampleRate = u32be(b, ck[1] + 24) || meta.sampleRate; }
    } else meta.bitDepth = 0;                   // AAC has no real bit depth
    break;
  }
  const ilst = find(b, 0, b.length, ['udta', 'meta'])[0];
  if (!ilst) return;
  // meta is a full atom: four bytes of version and flags before its children
  for (const [type, a, z] of kids(b, ilst[1] + 4, ilst[2])) {
    if (type !== 'ilst') continue;
    for (const [key, ia, iz] of kids(b, a, z)) {
      let name = key;
      const datas = [];
      for (const [t, da, dz] of kids(b, ia, iz)) {
        if (t === 'name') name = '----:' + utf8.decode(b.subarray(da + 4, dz));
        if (t === 'data') datas.push([u32be(b, da) & 0xffffff, b.subarray(da + 8, dz)]);
      }
      const [dtype, d] = datas[0] || [];
      if (!d) continue;
      const text = () => utf8.decode(d).replace(/\u0000/g, '').trim();
      switch (name) {
        case '\u00a9nam': meta.title ||= text(); break;
        case '\u00a9ART': meta.artist ||= text(); break;
        case 'aART': meta.albumArtist ||= text(); break;
        case '\u00a9alb': meta.album ||= text(); break;
        case '\u00a9day': meta.year ||= text().slice(0, 4); meta.date ||= text(); break;
        case '\u00a9gen': meta.genre ||= text(); break;
        case '\u00a9wrt': meta.composer ||= text(); break;
        case 'cprt': meta.copyright ||= text(); break;
        case 'tmpo': if (d.length >= 2) meta.bpm ||= (d[0] << 8) | d[1]; break;
        case '\u00a9lyr': { const l = text(); if (l) meta.lyrics = l; break; }
        case 'trkn': if (d.length >= 6) { meta.track = (d[2] << 8) | d[3]; meta.trackTotal = (d[4] << 8) | d[5]; } break;
        case 'disk': if (d.length >= 4) meta.disc = (d[2] << 8) | d[3]; break;
        case 'covr': if (!meta.picture) meta.picture = { type: 3, mime: dtype === 14 ? 'image/png' : 'image/jpeg', data: d.slice() }; break;
        default: {
          const n = name.toUpperCase();
          const v = parseFloat(text());
          if (n.endsWith('REPLAYGAIN_TRACK_GAIN')) gain(meta).track = v;
          else if (n.endsWith('REPLAYGAIN_ALBUM_GAIN')) gain(meta).album = v;
          else if (n.endsWith('REPLAYGAIN_TRACK_PEAK')) gain(meta).trackPeak = v;
          else if (n.endsWith('REPLAYGAIN_ALBUM_PEAK')) gain(meta).albumPeak = v;
        }
      }
    }
  }
}

// ---------- Ogg ----------
// Ogg (Opus, Vorbis): the first two packets are the stream header and the tags. The tag packet can run
// over many pages when it carries a cover picture, so pages are joined back into packets before reading.
async function oggPackets(file, want = 2, limit = 24 * 1024 * 1024) {
  const packets = [];
  let parts = [], at = 0;
  const end = Math.min(file.size, limit);
  while (packets.length < want && at + 27 <= end) {
    const h = await bytes(file, at, Math.min(end, at + 27 + 255));
    if (h[0] !== 0x4f || h[1] !== 0x67 || h[2] !== 0x67 || h[3] !== 0x53) break; // "OggS"
    const lacing = h.subarray(27, 27 + h[26]);
    const start = at + 27 + h[26];
    const len = lacing.reduce((n, x) => n + x, 0);
    const body = await bytes(file, start, start + len); // one read per page, never per segment
    let o = 0;
    for (const n of lacing) {
      parts.push(body.subarray(o, o + n));
      o += n;
      if (n < 255) { // a packet ends here
        const buf = new Uint8Array(parts.reduce((k, p) => k + p.length, 0));
        let w = 0;
        for (const p of parts) { buf.set(p, w); w += p.length; }
        packets.push(buf);
        parts = [];
        if (packets.length >= want) break;
      }
    }
    at = start + len;
  }
  return packets;
}
async function readOgg(file, meta) {
  const [head, tags] = await oggPackets(file, 2);
  if (!head) return;
  const id = latin1.decode(head.subarray(0, 8));
  let preSkip = 0;
  if (id === 'OpusHead') { meta.channels = head[9]; meta.sampleRate = 48000; meta.format = 'OPUS'; preSkip = head[10] | (head[11] << 8); }
  else if (id.slice(1, 7) === 'vorbis') { meta.channels = head[11]; meta.sampleRate = u32le(head, 12); meta.format = 'VORBIS'; }
  meta.__preSkip = preSkip;
  if (!tags) return;
  const tid = latin1.decode(tags.subarray(0, 8));
  try {
    if (tid === 'OpusTags') applyVorbis(meta, tags, 8);
    else if (tid.slice(1, 7) === 'vorbis') applyVorbis(meta, tags, 7);
  } catch (err) { console.warn('[meta] ogg tags', file.name, err); }
}

// ---------- WAV: fmt for the sound, data for the length, LIST/INFO or an id3 chunk for the tags ----------
const INFO = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', ITRK: 'track', IPRT: 'track', IGNR: null };
async function readWav(file, meta) {
  const h = await bytes(file, 0, 12);
  if (latin1.decode(h.subarray(0, 4)) !== 'RIFF' || latin1.decode(h.subarray(8, 12)) !== 'WAVE') return;
  let at = 12, byteRate = 0, dataSize = 0;
  while (at + 8 <= file.size) {
    const c = await bytes(file, at, at + 8);
    const id = latin1.decode(c.subarray(0, 4)), size = u32le(c, 4);
    const body = at + 8;
    if (id === 'fmt ') {
      const f = await bytes(file, body, body + Math.min(size, 40));
      meta.channels = f[2] | (f[3] << 8);
      meta.sampleRate = u32le(f, 4);
      byteRate = u32le(f, 8);
      meta.bitDepth = f[14] | (f[15] << 8);
    } else if (id === 'data') {
      dataSize = size && size !== 0xffffffff ? Math.min(size, file.size - body) : file.size - body;
    } else if (id === 'LIST' && size < 1 << 20) {
      const l = await bytes(file, body, body + size);
      if (latin1.decode(l.subarray(0, 4)) === 'INFO') {
        for (let o = 4; o + 8 <= l.length;) {
          const k = latin1.decode(l.subarray(o, o + 4)), n = u32le(l, o + 4);
          const v = utf8.decode(l.subarray(o + 8, o + 8 + n)).replace(/\0+$/, '').trim();
          const f = INFO[k];
          if (f === 'track') meta.track ||= parseInt(v) || 0;
          else if (f === 'year') meta.year ||= v.slice(0, 4);
          else if (f && v) meta[f] ||= v;
          o += 8 + n + (n & 1);
        }
      }
    } else if ((id === 'id3 ' || id === 'ID3 ') && size < 64 << 20) {
      const tag = await bytes(file, body, body + size);
      try { await readId3(new Blob([tag]), meta); } catch { /* ignore */ }
    }
    at = body + size + (size & 1);
  }
  if (byteRate && dataSize) meta.duration = dataSize / byteRate;
  meta.format ||= 'WAV';
}

// ---------- MP3 length from the first frame: Xing/Info or VBRI, else constant bitrate ----------
const MP3_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const MP3_KBPS = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
async function mp3Duration(file, meta, start) {
  const b = await bytes(file, start, start + 64 * 1024);
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    const br = (b[i + 2] >> 4) & 15, sr = (b[i + 2] >> 2) & 3, mono = (b[i + 3] >> 6) === 3;
    if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) continue; // Layer III only
    const rate = MP3_RATES[ver][sr];
    const kbps = MP3_KBPS[ver === 3 ? 1 : 2][br];
    const spf = ver === 3 ? 1152 : 576;
    meta.sampleRate = rate;
    meta.channels = mono ? 1 : 2;
    const side = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const x = i + 4 + side;
    const tag = latin1.decode(b.subarray(x, x + 4));
    if ((tag === 'Xing' || tag === 'Info') && b[x + 7] & 1) { meta.duration = u32be(b, x + 8) * spf / rate; return; }
    if (latin1.decode(b.subarray(i + 36, i + 40)) === 'VBRI') { meta.duration = u32be(b, i + 50) * spf / rate; return; }
    meta.duration = ((file.size - start - i) * 8) / (kbps * 1000);
    return;
  }
}

// ---------- Ogg length from the last page's granule position ----------
async function oggDuration(file, meta, preSkip = 0) {
  if (!meta.sampleRate) return;
  const from = Math.max(0, file.size - 64 * 1024);
  const b = await bytes(file, from, file.size);
  for (let i = b.length - 14; i >= 0; i--) {
    if (b[i] === 0x4f && b[i + 1] === 0x67 && b[i + 2] === 0x67 && b[i + 3] === 0x53) {
      const g = u32le(b, i + 6) + u32le(b, i + 10) * 2 ** 32;
      meta.duration = Math.max(0, g - preSkip) / meta.sampleRate;
      return;
    }
  }
}

// ---------- duration probe for formats without a cheap header ----------
export function probeDuration(file) {
  return new Promise(resolve => {
    const a = document.createElement('audio');
    a.preload = 'metadata';
    const url = fileUrl(file);
    const done = d => { dropUrl(url); a.removeAttribute('src'); resolve(Number.isFinite(d) ? d : 0); };
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    setTimeout(() => done(a.duration || 0), 8000);
    a.src = url;
  });
}

// ---------- entry ----------
// probe: open an <audio> element for formats with no cheap header. Slow on phones,
// so scans skip it and the length is filled in the first time the song plays.
export async function readMeta(file, { probe = false } = {}) {
  const meta = emptyMeta(file);
  const e = ext(file.name);
  try {
    if (e === 'flac') {
      let start = 0;
      const h = await bytes(file, 0, 10);
      // an ID3 tag in front of the FLAC (some taggers add one), with its optional 10-byte footer
      // its tags only fill gaps: the FLAC's own tags come first
      let id3 = null;
      if (latin1.decode(h.subarray(0, 3)) === 'ID3') { start = 10 + syncsafe(h, 6) + (h[5] & 0x10 ? 10 : 0); id3 = emptyMeta(file); await readId3(file, id3).catch(() => 0); }
      let sig = latin1.decode(await bytes(file, start, start + 4));
      if (sig !== 'fLaC') {
        // padding or a stray header before the stream: look for it in the first 256 KB
        const head = await bytes(file, 0, 256 * 1024);
        const at = latin1.decode(head).indexOf('fLaC');
        if (at >= 0) { start = at; sig = 'fLaC'; }
      }
      if (sig === 'fLaC') await readFlac(file, meta, start);
      if (id3) for (const k of ['title', 'artist', 'albumArtist', 'album', 'year', 'date', 'genre', 'composer', 'label', 'copyright', 'bpm', 'isrc', 'track', 'disc', 'lyrics', 'picture', 'rg']) if (!meta[k] && id3[k]) meta[k] = id3[k];
    } else if (e === 'mp3' || e === 'aac') {
      const start = await readId3(file, meta);
      if (e === 'mp3') { await mp3Duration(file, meta, start || 0); await readId3v1(file, meta); }
      if (!meta.sampleRate) meta.sampleRate = 44100;
    } else if (e === 'm4a' || e === 'alac' || e === 'mp4') {
      await readMp4(file, meta);
    } else if (e === 'ogg' || e === 'oga' || e === 'opus') {
      await readOgg(file, meta);
      await oggDuration(file, meta, meta.__preSkip);
    } else if (e === 'wav' || e === 'wave') {
      await readWav(file, meta);
    } else if (e === 'weba') {
      meta.format = 'WEBM'; // no tags to read here; the length is filled in on first play
    }
  } catch (err) {
    console.warn('[meta] could not read tags', file.name, err);
  }
  delete meta.__preSkip;
  if (!meta.duration && probe) meta.duration = await probeDuration(file);
  heads.delete(file);
  return meta;
}

// Just the levelling tags, read when a song starts
export async function readGain(file) {
  const m = await readMeta(file);
  return m.rg && (m.rg.track != null || m.rg.album != null) ? m.rg : null;
}

// ---------- lyrics ----------
// Section marks left in lyrics by the people who typed them ("v1:", "[Chorus]", "Verse 2", "(x2)") are not
// sung, so Folio leaves them out. A line that is only a mark goes; a mark in front of a line or a repeat
// count after it is cut off. The saved lyrics are kept as they were.
const SECTION = String.raw`(?:verse|chorus|pre[-\s]?chorus|post[-\s]?chorus|bridge|hook|intro|outro|refrain|interlude|instrumental|break(?:down)?|drop|coda|solo|rap|spoken|ad[-\s]?libs?|reff?|reffrein)`;
const CODE = String.raw`(?:v|c|ch|pc|b|br|h|r)`; // short forms, only with a number or a colon: v1: c: pc2:
const MARK_LINE = new RegExp(String.raw`^\s*(?:[\[(（【「]\s*${SECTION}(?:\s*\d+)?[^\])）】」]{0,24}[\])）】」]|${SECTION}(?:\s*\d+)?\s*[:：]?|${CODE}\s*\d+\s*[:：]?)\s*$`, 'i');
const MARK_FRONT = new RegExp(String.raw`^\s*(?:[\[(（【]\s*(?:${SECTION}|${CODE})(?:\s*\d+)?\s*[\])）】]\s*[:：]?|(?:${SECTION}|${CODE})\s*\d*\s*[:：])\s*`, 'i');
const REPEAT = /\s*[\[(（]?\s*[x×]\s*\d+\s*[\])）]?\s*$/i;
export function cleanLyricLine(text) {
  if (!text || MARK_LINE.test(text)) return '';
  return text.replace(MARK_FRONT, '').replace(REPEAT, '').trim();
}

// Returns { synced: bool, lines: [{t, text}] } or null.
export function parseLyrics(raw) {
  if (!raw || !raw.trim()) return null;
  const lines = [];
  let offset = 0;
  let synced = false;
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const off = line.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) { offset = parseInt(off[1]) / 1000; continue; }
    if (/^\[(ar|ti|al|by|length|re|ve|au|#):/i.test(line)) continue;
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    // enhanced LRC: <mm:ss.xx> before each word gives the time it is sung
    const body = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '');
    const wt = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)].map(m => ({ t: parseInt(m[1]) * 60 + parseFloat(m[2]), text: m[3] })).filter(w => w.text.trim());
    const bare = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    const text = cleanLyricLine(bare);
    if (bare && !text) continue; // a section mark on its own: not a line at all
    if (stamps.length) {
      synced = true;
      for (const m of stamps) {
        const frac = m[3] ? parseInt(m[3]) / 10 ** m[3].length : 0;
        lines.push({ t: parseInt(m[1]) * 60 + parseInt(m[2]) + frac, text, ...(wt.length > 1 && stamps.length === 1 ? { words: wt } : {}) });
      }
    } else if (text) {
      lines.push({ t: -1, text });
    }
  }
  if (synced) {
    const timed = lines.filter(l => l.t >= 0).map(l => ({ t: Math.max(0, l.t - offset), text: l.text, ...(l.words ? { words: l.words.map(w => ({ t: Math.max(0, w.t - offset), text: w.text })) } : {}) }));
    timed.sort((a, b) => a.t - b.t);
    // drop empty spacer lines but keep their timing as a gap marker
    return { synced: true, lines: timed.map(l => ({ t: l.t, text: l.text || '· · ·', ...(l.words ? { words: l.words } : {}) })) };
  }
  return lines.length ? { synced: false, lines } : null;
}

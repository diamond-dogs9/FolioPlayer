import { fileUrl, dropUrl } from '../FolioEngineM/music.js';
// Reads tags from audio files without loading the whole file.
// FLAC: STREAMINFO, VORBIS_COMMENT, PICTURE. MP3: ID3v2. Ogg: Vorbis/Opus comments.
// Anything else falls back to the file name and folder names.

export const AUDIO_EXT = ['flac', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'aiff', 'aif', 'alac'];

const ext = name => (name.split('.').pop() || '').toLowerCase();
export const isAudio = name => AUDIO_EXT.includes(ext(name));

// One read of the file's head serves every small read after it. On phones each file read
// crosses into Android's storage layer, so many tiny reads were the slow part of a scan.
const HEAD = 512 * 1024;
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
    title: '', artist: '', albumArtist: '', album: '', year: '',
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
      case 'DATE': case 'YEAR': meta.year ||= val.slice(0, 4); break;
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
  if (flags & 0x40) o += ver === 4 ? syncsafe(b, 0) : u32be(b, 0) + 4;
  while (o + 10 <= b.length) {
    const id = latin1.decode(b.subarray(o, o + 4));
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const fsize = ver === 4 ? syncsafe(b, o + 4) : u32be(b, o + 4);
    const fflags = b[o + 9];
    let f = b.subarray(o + 10, o + 10 + fsize);
    o += 10 + fsize;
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
      else if (id === 'TDRC' || id === 'TYER') meta.year ||= v.slice(0, 4);
    } else if (id === 'USLT') {
      let p = 4; // enc + lang
      p += termLen(f, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
      const text = decodeText(enc, f.subarray(p)).replace(/\u0000/g, '').trim();
      if (text && (!meta.lyrics || /\[\d+:\d+/.test(text))) meta.lyrics = text;
    } else if (id === 'APIC' && (!meta.picture || f[0] !== undefined)) {
      let p = 1;
      const ml = termLen(f, p, 0);
      const mime = latin1.decode(f.subarray(p, p + ml)); p += ml + 1;
      const type = f[p]; p += 1;
      p += termLen(f, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
      if (!meta.picture || type === 3) meta.picture = { type, mime: mime.includes('/') ? mime : 'image/' + (mime || 'jpeg').toLowerCase(), data: f.slice(p) };
    }
  }
  return 10 + size;
}

// ---------- Ogg ----------
async function readOgg(file, meta) {
  const b = await bytes(file, 0, Math.min(file.size, 512 * 1024));
  const s = latin1.decode(b);
  let i = s.indexOf('\x01vorbis');
  if (i >= 0) { meta.channels = b[i + 11]; meta.sampleRate = u32le(b, i + 12); }
  let preSkip = 0;
  i = s.indexOf('OpusHead');
  if (i >= 0) { meta.channels = b[i + 9]; meta.sampleRate = 48000; meta.format = 'OPUS'; preSkip = b[i + 10] | (b[i + 11] << 8); }
  meta.__preSkip = preSkip;
  let c = s.indexOf('\x03vorbis');
  if (c >= 0) { try { applyVorbis(meta, b, c + 7); } catch { /* split across pages */ } return; }
  c = s.indexOf('OpusTags');
  if (c >= 0) { try { applyVorbis(meta, b, c + 8); } catch { /* ignore */ } }
}

// ---------- WAV ----------
async function readWav(file, meta) {
  const b = await bytes(file, 0, 64);
  if (latin1.decode(b.subarray(0, 4)) !== 'RIFF') return;
  const s = latin1.decode(b);
  const f = s.indexOf('fmt ');
  if (f < 0) return;
  meta.channels = b[f + 10] | (b[f + 11] << 8);
  meta.sampleRate = u32le(b, f + 12);
  meta.bitDepth = b[f + 22] | (b[f + 23] << 8);
  const byteRate = u32le(b, f + 16);
  if (byteRate) meta.duration = (file.size - 44) / byteRate;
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
      if (latin1.decode(h.subarray(0, 3)) === 'ID3') start = 10 + syncsafe(h, 6);
      const sig = await bytes(file, start, start + 4);
      if (latin1.decode(sig) === 'fLaC') await readFlac(file, meta, start);
    } else if (e === 'mp3' || e === 'aac') {
      const start = await readId3(file, meta);
      if (e === 'mp3') await mp3Duration(file, meta, start || 0);
      if (!meta.sampleRate) meta.sampleRate = 44100;
    } else if (e === 'ogg' || e === 'oga' || e === 'opus') {
      await readOgg(file, meta);
      await oggDuration(file, meta, meta.__preSkip);
    } else if (e === 'wav') {
      await readWav(file, meta);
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
    const text = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    if (stamps.length) {
      synced = true;
      for (const m of stamps) {
        const frac = m[3] ? parseInt(m[3]) / 10 ** m[3].length : 0;
        lines.push({ t: parseInt(m[1]) * 60 + parseInt(m[2]) + frac, text });
      }
    } else if (text) {
      lines.push({ t: -1, text });
    }
  }
  if (synced) {
    const timed = lines.filter(l => l.t >= 0).map(l => ({ t: Math.max(0, l.t - offset), text: l.text }));
    timed.sort((a, b) => a.t - b.t);
    // drop empty spacer lines but keep their timing as a gap marker
    return { synced: true, lines: timed.map(l => ({ t: l.t, text: l.text || '· · ·' })) };
  }
  return lines.length ? { synced: false, lines } : null;
}

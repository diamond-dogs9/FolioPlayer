// Folio Engine, writing tags: puts title, artist, album, lyrics, cover and so on into the song's own file.
//   FLAC            Vorbis comments and pictures
//   MP3, AAC        ID3v2 (kept at the version the file has; 2.3 for a file without one)
//   M4A             the iTunes item list (AAC and ALAC)
//   Ogg, Opus       Vorbis comments, pages renumbered and checksummed again
//   WAV             LIST/INFO and an id3 chunk
//
// Nothing here touches a file. planTags() returns a Layout: a list of pieces, each either new bytes or
// "copy from the original, from a to b". The sound itself is always such a copy, never decoded or
// re-encoded. checkPlan() then reads the finished result back with the normal tag reader and compares it
// with what was asked for, before anyone is allowed to write it.
// Tags Folio does not know are kept as they are.
import { readMeta } from './meta.js';

export class CannotWrite extends Error {}
const refuse = why => { throw new CannotWrite(why); };

const enc8 = new TextEncoder();
const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');
const u32be = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u32le = (b, o) => b[o] + (b[o + 1] << 8) + (b[o + 2] << 16) + ((b[o + 3] << 24) >>> 0);
const u24be = (b, o) => (b[o] << 16) + (b[o + 1] << 8) + b[o + 2];
const syncsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);
const be32 = n => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const le32 = n => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const safe32 = n => Uint8Array.of((n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127);
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
export function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const read = async (file, a, z) => new Uint8Array(await file.slice(a, Math.min(z, file.size)).arrayBuffer());
const ext = name => (name.split('.').pop() || '').toLowerCase();

// ---------- the finished file, described ----------
// Reads like a File (name, size, slice), so the tag reader can check it before it exists.
export class Layout {
  constructor(file) { this.file = file; this.name = file.name; this.size = 0; this.parts = []; }
  add(bytes) { if (bytes.length) { this.parts.push({ at: this.size, len: bytes.length, bytes }); this.size += bytes.length; } return this; }
  copy(from, to) {
    if (to <= from) return this;
    const last = this.parts[this.parts.length - 1];
    if (last && !last.bytes && last.from + last.len === from) last.len += to - from;
    else this.parts.push({ at: this.size, len: to - from, from });
    this.size += to - from;
    return this;
  }
  // Same length, and everything copied stays where it was: only the new bytes need writing
  get inPlace() { return this.size === this.file.size && this.parts.every(p => p.bytes || p.from === p.at); }
  slice(a = 0, z = this.size) {
    const self = this; z = Math.min(z, this.size); a = Math.max(0, Math.min(a, z));
    return { size: z - a, async arrayBuffer() {
      const out = new Uint8Array(z - a);
      for (const p of self.parts) {
        const s = Math.max(a, p.at), e = Math.min(z, p.at + p.len);
        if (s >= e) continue;
        out.set(p.bytes ? p.bytes.subarray(s - p.at, e - p.at) : await read(self.file, p.from + s - p.at, p.from + e - p.at), s - a);
      }
      return out.buffer;
    } };
  }
  // For writers that take a Blob (the original must be a real File)
  blob() { return new Blob(this.parts.map(p => p.bytes || this.file.slice(p.from, p.from + p.len))); }
}

// ---------- what is changed ----------
// fields: { title, artist, album, albumArtist, year, track, disc, lyrics } (only the ones to change; '' or 0
// removes one), cover: { mime, data, width, height } or undefined to leave the picture alone
const has = (f, k) => Object.prototype.hasOwnProperty.call(f, k) && f[k] !== undefined;
const withTotal = (n, old) => { const t = String(old || '').split('/')[1]; return t && parseInt(t) ? `${n}/${t.trim()}` : String(n); };

// ---------- Vorbis comments ----------
const VORBIS = { title: ['TITLE'], artist: ['ARTIST'], album: ['ALBUM'], albumArtist: ['ALBUMARTIST', 'ALBUM ARTIST'], year: ['DATE', 'YEAR'],
  track: ['TRACKNUMBER'], disc: ['DISCNUMBER'], lyrics: ['LYRICS', 'UNSYNCEDLYRICS', 'UNSYNCED LYRICS', 'SYNCEDLYRICS'] };
function parseComments(b, o) {
  const vl = u32le(b, o); o += 4;
  const vendor = b.slice(o, o + vl); o += vl;
  const n = u32le(b, o); o += 4;
  const list = [];
  for (let i = 0; i < n; i++) {
    if (o + 4 > b.length) refuse('broken tags');
    const len = u32le(b, o); o += 4;
    if (o + len > b.length) refuse('broken tags');
    list.push(b.slice(o, o + len)); o += len;
  }
  return { vendor, list, end: o };
}
const keyOf = c => { const e = c.indexOf(61); return e < 0 ? '' : latin1.decode(c.subarray(0, e)).toUpperCase(); };
const valOf = c => utf8.decode(c.subarray(c.indexOf(61) + 1));
function editComments({ vendor, list }, fields, picture) {
  const old = k => { const c = list.find(x => keyOf(x) === k); return c ? valOf(c) : ''; };
  const drop = new Set(), add = [];
  for (const k in VORBIS) {
    if (!has(fields, k)) continue;
    VORBIS[k].forEach(x => drop.add(x));
    if (!fields[k]) continue;
    add.push(enc8.encode(`${VORBIS[k][0]}=${k === 'track' ? withTotal(fields[k], old('TRACKNUMBER')) : k === 'disc' ? withTotal(fields[k], old('DISCNUMBER')) : fields[k]}`));
  }
  if (picture) { drop.add('METADATA_BLOCK_PICTURE'); drop.add('COVERART'); drop.add('COVERARTMIME'); add.push(join([ascii('METADATA_BLOCK_PICTURE='), base64(picture)])); }
  const out = [...add, ...list.filter(c => !drop.has(keyOf(c)))];   // Folio's values first: readers take the first of a kind
  return join([le32(vendor.length), vendor, le32(out.length), ...out.flatMap(c => [le32(c.length), c])]);
}
function base64(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return ascii(btoa(s));
}
const pictureBlock = c => join([be32(3), be32(c.mime.length), ascii(c.mime), be32(0), be32(c.width || 0), be32(c.height || 0), be32(24), be32(0), be32(c.data.length), c.data]);

// ---------- FLAC ----------
const PAD = 8192;   // room left for the next change, so it needs no full rewrite
async function planFlac(file, fields, cover) {
  let start = 0;
  const h = await read(file, 0, 10);
  if (latin1.decode(h.subarray(0, 3)) === 'ID3') start = 10 + syncsafe(h, 6) + (h[5] & 0x10 ? 10 : 0);
  if (latin1.decode(await read(file, start, start + 4)) !== 'fLaC') {
    start = latin1.decode(await read(file, 0, 256 * 1024)).indexOf('fLaC');
    if (start < 0) refuse('not a FLAC file');
  }
  let o = start + 4, comments = null;
  const blocks = [];
  for (let guard = 0; ; guard++) {
    const b = await read(file, o, o + 4);
    if (b.length < 4 || guard > 256) refuse('broken FLAC header');
    const type = b[0] & 127, len = u24be(b, 1);
    if (type === 127 || o + 4 + len > file.size) refuse('broken FLAC header');
    blocks.push({ type, from: o + 4, len });
    o += 4 + len;
    if (b[0] & 128) break;
  }
  if (blocks[0]?.type !== 0) refuse('broken FLAC header');
  const keep = [];
  for (const k of blocks) {
    if (k.type === 1) continue;                                      // padding: laid out again below
    const data = await read(file, k.from, k.from + k.len);
    if (k.type === 4) { comments ||= parseComments(data, 0); continue; }
    if (k.type === 6 && cover && (u32be(data, 0) === 3 || u32be(data, 0) === 0)) continue;
    keep.push([k.type, data]);
  }
  const out = [keep[0], [4, editComments(comments || { vendor: ascii('FolioPlayer'), list: [] }, fields)], ...keep.slice(1)];
  if (cover) out.push([6, pictureBlock(cover)]);
  if (out.some(([, d]) => d.length > 0xffffff)) refuse('the picture or lyrics are too large for FLAC');
  const need = out.reduce((n, [, d]) => n + 4 + d.length, 0), room = o - (start + 4);
  // fits where the old tags were: the sound does not move at all
  const pad = need === room ? -1 : room - need >= 4 ? room - need - 4 : PAD;
  if (pad >= 0) out.push([1, new Uint8Array(pad)]);
  const head = out.flatMap(([t, d], i) => [Uint8Array.of(t | (i === out.length - 1 ? 128 : 0), d.length >> 16, (d.length >> 8) & 255, d.length & 255), d]);
  return new Layout(file).copy(0, start + 4).add(join(head)).copy(o, file.size);
}

// ---------- ID3v2 ----------
const V22 = { TT2: 'TIT2', TT1: 'TIT1', TT3: 'TIT3', TP1: 'TPE1', TP2: 'TPE2', TP3: 'TPE3', TP4: 'TPE4', TAL: 'TALB', TRK: 'TRCK', TPA: 'TPOS', TYE: 'TYER', TDA: 'TDAT', TCO: 'TCON', TCM: 'TCOM', TPB: 'TPUB', TCR: 'TCOP', TBP: 'TBPM', TRC: 'TSRC', TEN: 'TENC', TSS: 'TSSE', TLE: 'TLEN', TXX: 'TXXX', COM: 'COMM', ULT: 'USLT', PIC: 'APIC', TCP: 'TCMP', TS2: 'TSO2', TSA: 'TSOA', TSP: 'TSOP', TST: 'TSOT', TSC: 'TSOC', TXT: 'TEXT', TLA: 'TLAN', TKE: 'TKEY', CNT: 'PCNT', POP: 'POPM' };
const unsync = b => { const out = new Uint8Array(b.length); let n = 0; for (let i = 0; i < b.length; i++) { out[n++] = b[i]; if (b[i] === 255 && b[i + 1] === 0) i++; } return out.slice(0, n); };
const isFrameId = (b, o) => { for (let i = 0; i < 4; i++) { const c = b[o + i]; if (!((c >= 65 && c <= 90) || (c >= 48 && c <= 57))) return false; } return true; };
// Every frame of a tag: { id, flags, data }, as version 2.3 or 2.4 frames
function parseId3(tag) {
  const ver = tag[3], flags = tag[5];
  if (ver < 2 || ver > 4) refuse('unknown ID3 version');
  let b = tag.subarray(10, 10 + syncsafe(tag, 6)), o = 0;
  if (flags & 0x80 && ver < 4) b = unsync(b);
  if (ver === 2 && flags & 0x40) refuse('compressed ID3 tag');
  if (flags & 0x40 && ver > 2) o = ver === 4 ? syncsafe(b, 0) : u32be(b, 0) + 4;
  const frames = [];
  if (ver === 2) {
    while (o + 6 <= b.length && b[o]) {
      const id = latin1.decode(b.subarray(o, o + 3)), len = u24be(b, o + 3);
      let d = b.slice(o + 6, o + 6 + len);
      o += 6 + len;
      if (!V22[id] || !d.length) continue;
      if (id === 'PIC') d = join([d.subarray(0, 1), ascii(latin1.decode(d.subarray(1, 4)).toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'), Uint8Array.of(0), d.subarray(4)]);
      frames.push({ id: V22[id], flags: [0, 0], data: d });
    }
    return { ver: 3, frames };
  }
  while (o + 10 <= b.length && b[o]) {
    if (!isFrameId(b, o)) break;
    let len = ver === 4 ? syncsafe(b, o + 4) : u32be(b, o + 4);
    // some taggers wrote plain sizes into 2.4 tags: take the reading after which another frame (or the end) follows
    if (ver === 4) {
      const plain = u32be(b, o + 4), ends = n => { const e = o + 10 + n; return e === b.length || (e < b.length && (b[e] === 0 || (e + 4 <= b.length && isFrameId(b, e)))); };
      if (plain !== len && !ends(len) && ends(plain)) len = plain;
    }
    if (o + 10 + len > b.length) refuse('broken ID3 tag');
    frames.push({ id: latin1.decode(b.subarray(o, o + 4)), flags: [b[o + 8], b[o + 9]], data: b.slice(o + 10, o + 10 + len) });
    o += 10 + len;
  }
  return { ver, frames };
}
const plainText = s => /^[\x00-\xff]*$/.test(s);
const utf16 = s => { const out = new Uint8Array(2 + s.length * 2); out[0] = 255; out[1] = 254; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[2 + i * 2] = c & 255; out[3 + i * 2] = c >> 8; } return out; };
function text(ver, s) {   // [encoding byte, bytes, terminator]
  if (ver === 4) return [3, enc8.encode(s), Uint8Array.of(0)];
  return plainText(s) ? [0, ascii(s), Uint8Array.of(0)] : [1, utf16(s), Uint8Array.of(0, 0)];
}
const textFrame = (ver, id, s) => { const [e, b] = text(ver, s); return { id, flags: [0, 0], data: join([Uint8Array.of(e), b]) }; };
const frameText = f => { if (!f) return ''; const e = f.data[0], b = f.data.subarray(1); return (e === 1 ? new TextDecoder(b[0] === 254 ? 'utf-16be' : 'utf-16le').decode(b) : e === 2 ? new TextDecoder('utf-16be').decode(b) : e === 3 ? utf8.decode(b) : latin1.decode(b)).replace(/\ufeff/g, '').split('\u0000')[0]; };
const TXXX_LYRICS = /^(unsynced ?lyrics|synced ?lyrics|lyrics)$/i;
function editId3({ ver, frames }, fields, cover) {
  const find = id => frames.find(f => f.id === id);
  const drop = new Set(), add = [];
  const put = (k, id, extra = []) => { if (!has(fields, k)) return; [id, ...extra].forEach(x => drop.add(x)); if (fields[k]) add.push(textFrame(ver, id, String(fields[k]))); };
  put('title', 'TIT2'); put('artist', 'TPE1'); put('album', 'TALB'); put('albumArtist', 'TPE2');
  put('year', ver === 4 ? 'TDRC' : 'TYER', ['TDRC', 'TYER', 'TDAT', 'TIME', 'TDRL']);
  for (const [k, id] of [['track', 'TRCK'], ['disc', 'TPOS']]) {
    if (!has(fields, k)) continue;
    drop.add(id);
    if (fields[k]) add.push(textFrame(ver, id, withTotal(fields[k], frameText(find(id)))));
  }
  if (has(fields, 'lyrics')) {
    drop.add('USLT'); drop.add('SYLT');
    if (fields.lyrics) {
      const [e, b, z] = text(ver, fields.lyrics);
      add.push({ id: 'USLT', flags: [0, 0], data: join([Uint8Array.of(e), ascii('XXX'), ...(e === 1 ? [Uint8Array.of(255, 254)] : []), z, b]) });
    }
  }
  const isFront = f => { let p = 1; while (p < f.data.length && f.data[p]) p++; const t = f.data[p + 1]; return t === 3 || t === 0; };
  if (cover) add.push({ id: 'APIC', flags: [0, 0], data: join([Uint8Array.of(0), ascii(cover.mime), Uint8Array.of(0, 3, 0), cover.data]) });
  const out = frames.filter(f => !drop.has(f.id)
    && !(cover && f.id === 'APIC' && isFront(f))
    && !(has(fields, 'lyrics') && f.id === 'TXXX' && TXXX_LYRICS.test(frameText(f)))).concat(add);
  return join(out.flatMap(f => [ascii(f.id), ver === 4 ? safe32(f.data.length) : be32(f.data.length), Uint8Array.from(f.flags), f.data]));
}
const id3Header = (ver, size) => join([ascii('ID3'), Uint8Array.of(ver, 0, 0), safe32(size)]);
async function planId3(file, fields, cover) {
  const h = await read(file, 0, 10);
  let old = { ver: 3, frames: [] }, end = 0, room = 0;
  if (latin1.decode(h.subarray(0, 3)) === 'ID3') {
    const size = syncsafe(h, 6);
    end = 10 + size + (h[5] & 0x10 ? 10 : 0);
    if (end > file.size) refuse('broken ID3 tag');
    old = parseId3(await read(file, 0, 10 + size));
    room = end - 10;
  }
  const body = editId3(old, fields, cover);
  const size = body.length <= room ? room : body.length + PAD;
  if (size > 0xfffffff) refuse('too large for ID3');
  const lay = new Layout(file).add(join([id3Header(old.ver, size), body, new Uint8Array(size - body.length)]));
  // the old 128-byte tag at the very end, kept in step with the new one
  const tail = file.size - 128 >= end ? await read(file, file.size - 128, file.size) : null;
  if (tail && latin1.decode(tail.subarray(0, 3)) === 'TAG' && ['title', 'artist', 'album', 'year', 'track'].some(k => has(fields, k))) {
    for (const [k, a, n] of [['title', 3, 30], ['artist', 33, 30], ['album', 63, 30], ['year', 93, 4]]) if (has(fields, k)) {
      tail.fill(0, a, a + n);
      const s = String(fields[k] || '');
      if (plainText(s)) tail.set(ascii(s.slice(0, n)), a);
    }
    if (has(fields, 'track') && tail[125] === 0) tail[126] = fields.track < 256 ? fields.track : 0;
    return lay.copy(end, file.size - 128).add(tail);
  }
  return lay.copy(end, file.size);
}

// ---------- MP4 ----------
const box = (type, ...body) => { const d = join(body); return join([be32(d.length + 8), ascii(type), d]); };
function kids(b, a, z) {
  const out = [];
  while (a + 8 <= z) {
    let size = u32be(b, a), hdr = 8;
    if (size === 1) { size = u32be(b, a + 8) * 2 ** 32 + u32be(b, a + 12); hdr = 16; } else if (size === 0) size = z - a;
    if (size < hdr || a + size > z) refuse('broken M4A file');
    out.push({ type: latin1.decode(b.subarray(a + 4, a + 8)), a, body: a + hdr, z: a + size });
    a += size;
  }
  return out;
}
const dataBox = (kind, d) => box('data', be32(kind), be32(0), d);
const pair = (n, t, tail) => join([Uint8Array.of(0, 0, n >> 8, n & 255, t >> 8, t & 255), new Uint8Array(tail)]);
const MP4 = { title: '\u00a9nam', artist: '\u00a9ART', album: '\u00a9alb', albumArtist: 'aART', year: '\u00a9day', lyrics: '\u00a9lyr' };
function editIlst(b, items, fields, cover) {
  const drop = new Set(), add = [];
  for (const k in MP4) if (has(fields, k)) { drop.add(MP4[k]); if (fields[k]) add.push(box(MP4[k], dataBox(1, enc8.encode(String(fields[k]))))); }
  for (const [k, id, tail] of [['track', 'trkn', 2], ['disc', 'disk', 0]]) {
    if (!has(fields, k)) continue;
    const it = items.find(x => x.type === id), d = it && kids(b, it.body, it.z).find(x => x.type === 'data');
    const total = d && d.z - d.body >= 14 ? (b[d.body + 12] << 8) | b[d.body + 13] : 0;
    drop.add(id);
    if (fields[k] || total) add.push(box(id, dataBox(0, pair(fields[k] || 0, total, tail))));
  }
  if (cover) { drop.add('covr'); add.push(box('covr', dataBox(cover.mime === 'image/png' ? 14 : 13, cover.data))); }
  return box('ilst', ...items.filter(x => !drop.has(x.type)).map(x => b.slice(x.a, x.z)), ...add);
}
async function planMp4(file, fields, cover) {
  const top = [];
  for (let pos = 0; pos + 8 <= file.size;) {
    const h = await read(file, pos, pos + 16);
    let size = u32be(h, 0), hdr = 8;
    if (size === 1) { size = u32be(h, 8) * 2 ** 32 + u32be(h, 12); hdr = 16; } else if (size === 0) size = file.size - pos;
    if (size < hdr || pos + size > file.size) refuse('broken M4A file');
    top.push({ type: latin1.decode(h.subarray(4, 8)), a: pos, hdr, z: pos + size });
    pos += size;
  }
  const mi = top.findIndex(x => x.type === 'moov'), moov = top[mi];
  if (!moov || moov.z - moov.a > 64 * 1024 * 1024) refuse('no tags area in this M4A file');
  const fragmented = top.some(x => x.type === 'moof');
  const b = await read(file, moov.a + moov.hdr, moov.z);
  const parts = kids(b, 0, b.length), raw = x => b.slice(x.a, x.z);
  const udta = parts.find(x => x.type === 'udta');
  const inUdta = udta ? kids(b, udta.body, udta.z - (udta.z - udta.body >= 4 && u32be(b, udta.z - 4) === 0 && (udta.z - udta.body) % 4 === 0 && !tidy(b, udta) ? 4 : 0)) : [];
  const meta = inUdta.find(x => x.type === 'meta');
  let ilst, metaBox;
  if (meta) {
    if (latin1.decode(b.subarray(meta.body + 4, meta.body + 8)) === 'hdlr') refuse('this M4A file keeps its tags in a way Folio does not write');
    const inMeta = kids(b, meta.body + 4, meta.z), old = inMeta.find(x => x.type === 'ilst');
    ilst = editIlst(b, old ? kids(b, old.body, old.z) : [], fields, cover);
    metaBox = box('meta', b.slice(meta.body, meta.body + 4), ...inMeta.filter(x => x.type !== 'ilst' && x.type !== 'free').map(raw), ilst);
  } else {
    ilst = editIlst(b, [], fields, cover);
    metaBox = box('meta', be32(0), box('hdlr', be32(0), be32(0), ascii('mdirappl'), new Uint8Array(9)), ilst);
  }
  const udtaBox = box('udta', ...inUdta.filter(x => x.type !== 'meta').map(raw), metaBox);
  const fresh = box('moov', ...parts.filter(x => x.type !== 'udta').map(raw), udtaBox);

  // free space right after moov takes up the difference when it can, so the sound stays where it is
  let next = mi + 1;
  while (top[next]?.type === 'free' || top[next]?.type === 'skip') next++;
  const end = next > mi + 1 ? top[next - 1].z : moov.z, room = end - moov.a;
  const last = next >= top.length;
  let pad = room - fresh.length;
  if (pad !== 0 && pad < 8) pad = last ? 0 : 4096;
  if (last) pad = 0;
  const delta = fresh.length + pad - room;
  if (delta && !last) {
    if (fragmented) refuse('this M4A file is in fragments; Folio cannot move them');
    // chunk positions that point past moov move with it
    const shift = (a, z, path) => {
      for (const x of kids(fresh, a, z)) {
        if (path.includes(x.type)) shift(x.body, x.z, path);
        else if (x.type === 'stco') for (let i = 0, n = u32be(fresh, x.body + 4); i < n; i++) {
          const o = x.body + 8 + i * 4, v = u32be(fresh, o);
          if (v >= end) { if (v + delta > 0xffffffff) refuse('this M4A file is too large to change'); fresh.set(be32(v + delta), o); }
        } else if (x.type === 'co64') for (let i = 0, n = u32be(fresh, x.body + 4); i < n; i++) {
          const o = x.body + 8 + i * 8, v = u32be(fresh, o) * 2 ** 32 + u32be(fresh, o + 4);
          if (v >= end) { const w = v + delta; fresh.set(be32(Math.floor(w / 2 ** 32)), o); fresh.set(be32(w % 2 ** 32), o + 4); }
        }
      }
    };
    shift(8, fresh.length, ['trak', 'mdia', 'minf', 'stbl']);
  }
  return new Layout(file).copy(0, moov.a).add(pad >= 8 ? join([fresh, box('free', new Uint8Array(pad - 8))]) : fresh).copy(end, file.size);
}
// does udta end exactly on its last child? (QuickTime may end it with four zero bytes instead)
function tidy(b, u) { let o = u.body; while (o + 8 <= u.z) { const n = u32be(b, o); if (n < 8) return false; o += n; } return o === u.z; }

// ---------- Ogg ----------
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; t[i] = r >>> 0; } return t; })();
function sealPage(p) { p.fill(0, 22, 26); let c = 0; for (let i = 0; i < p.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ p[i]) & 255]) >>> 0; p.set(le32(c), 22); return p; }
async function planOgg(file, fields, cover) {
  if (file.size > 256 * 1024 * 1024) refuse('this Ogg file is too large to change');
  const b = await read(file, 0, file.size);
  const page = o => {
    if (o + 27 > b.length || latin1.decode(b.subarray(o, o + 4)) !== 'OggS') return null;
    const n = b[o + 26], lac = b.subarray(o + 27, o + 27 + n), len = lac.reduce((s, x) => s + x, 0);
    return { o, serial: u32le(b, o + 14), seq: u32le(b, o + 18), lac, body: o + 27 + n, end: o + 27 + n + len };
  };
  const first = page(0);
  if (!first) refuse('broken Ogg file');
  const id = latin1.decode(b.subarray(first.body, first.body + 8));
  const opus = id === 'OpusHead';
  if (!opus && id.slice(1, 7) !== 'vorbis') refuse('only Opus and Vorbis can be changed in Ogg files');
  // the header packets: tags second, and for Vorbis the setup third. The sound starts on a page of its own.
  const want = opus ? 1 : 2, packets = [];
  let cur = [], p = page(first.end), at = first.end, pages = 0;
  while (packets.length < want) {
    if (!p || p.end > b.length) refuse('broken Ogg file');
    if (p.serial !== first.serial) refuse('this Ogg file holds more than one stream');
    let o = p.body;
    for (const n of p.lac) { cur.push(b.subarray(o, o + n)); o += n; if (n < 255) { packets.push(join(cur)); cur = []; } }
    pages++; at = p.end; p = page(at);
  }
  if (packets.length !== want || cur.length) refuse('this Ogg file is laid out in a way Folio does not write');
  const lead = opus ? 8 : 7;
  if (latin1.decode(packets[0].subarray(0, lead)) !== (opus ? 'OpusTags' : '\u0003vorbis')) refuse('broken Ogg tags');
  const old = parseComments(packets[0], lead);
  const extra = opus ? (packets[0].length > old.end && packets[0][old.end] & 1 ? packets[0].slice(old.end) : new Uint8Array(0)) : Uint8Array.of(1);
  packets[0] = join([packets[0].slice(0, lead), editComments(old, fields, cover && pictureBlock(cover)), extra]);
  // lace the packets into pages again
  const segs = packets.flatMap(k => { const s = []; let o = 0; while (k.length - o >= 255) { s.push(k.subarray(o, o + 255)); o += 255; } s.push(k.subarray(o)); return s; });
  const fresh = [];
  for (let i = 0; i < segs.length; i += 255) {
    const s = segs.slice(i, i + 255), h = new Uint8Array(27 + s.length);
    h.set(ascii('OggS')); h[5] = i && segs[i - 1].length === 255 ? 1 : 0;
    if (!s.some(x => x.length < 255)) h.fill(255, 6, 14);           // no packet ends on this page
    h.set(le32(first.serial), 14); h.set(le32(first.seq + 1 + fresh.length), 18);
    h[26] = s.length; s.forEach((x, k) => { h[27 + k] = x.length; });
    fresh.push(sealPage(join([h, ...s])));
  }
  const lay = new Layout(file).copy(0, first.end).add(join(fresh)), move = fresh.length - pages;
  if (!move) return lay.copy(at, file.size);
  // a different number of pages: every page after them gets its new number and checksum
  const rest = b.slice(at);
  for (; p; p = page(p.end)) {
    if (p.end > b.length) refuse('broken Ogg file');
    if (p.serial === first.serial) { const q = rest.subarray(p.o - at, p.end - at); q.set(le32(p.seq + move), 18); sealPage(q); }
  }
  return lay.add(rest);
}

// ---------- WAV ----------
const INFO = { title: 'INAM', artist: 'IART', album: 'IPRD', year: 'ICRD', track: 'ITRK' };
async function planWav(file, fields, cover) {
  const h = await read(file, 0, 12);
  if (latin1.decode(h.subarray(0, 4)) !== 'RIFF' || latin1.decode(h.subarray(8, 12)) !== 'WAVE') refuse('this kind of WAV cannot be changed');
  const chunks = [];
  for (let at = 12; at + 8 <= file.size;) {
    const c = await read(file, at, at + 8), id = latin1.decode(c.subarray(0, 4)), size = u32le(c, 4);
    if (id === 'data' && (size === 0 || size === 0xffffffff)) refuse('this WAV does not say how long it is');
    if (at + 8 + size > file.size) refuse('this WAV is cut short');
    chunks.push({ id, at, size, end: Math.min(file.size, at + 8 + size + (size & 1)) });
    at += 8 + size + (size & 1);
  }
  let info = [], id3 = { ver: 3, frames: [] };
  const lay = new Layout(file).add(new Uint8Array(12));
  for (const c of chunks) {
    if (c.id === 'LIST' && c.size < 1 << 20) {
      const d = await read(file, c.at + 8, c.at + 8 + c.size);
      if (latin1.decode(d.subarray(0, 4)) === 'INFO') {
        for (let o = 4; o + 8 <= d.length;) { const n = u32le(d, o + 4); info.push([latin1.decode(d.subarray(o, o + 4)), d.slice(o + 8, o + 8 + n)]); o += 8 + n + (n & 1); }
        continue;
      }
    }
    if (c.id === 'id3 ' || c.id === 'ID3 ') { const d = await read(file, c.at + 8, c.at + 8 + c.size); if (latin1.decode(d.subarray(0, 3)) === 'ID3') { id3 = parseId3(d); continue; } }
    lay.copy(c.at, c.end);
    if (c.size & 1 && c.end - c.at === 8 + c.size) lay.add(new Uint8Array(1));
  }
  const put = (id, d) => lay.add(join([ascii(id), le32(d.length), d, new Uint8Array(d.length & 1)]));
  for (const k in INFO) if (has(fields, k)) {
    info = info.filter(([id]) => id !== INFO[k] && !(k === 'track' && id === 'IPRT'));
    if (fields[k]) info.push([INFO[k], join([enc8.encode(String(fields[k])), Uint8Array.of(0)])]);
  }
  if (info.length) put('LIST', join([ascii('INFO'), ...info.flatMap(([id, d]) => [ascii(id), le32(d.length), d, new Uint8Array(d.length & 1)])]));
  const body = editId3(id3, fields, cover);
  if (body.length) put('id3 ', join([id3Header(id3.ver, body.length), body]));
  if (lay.size - 8 > 0xffffffff) refuse('this WAV is too large to change');
  lay.parts[0].bytes.set(join([ascii('RIFF'), le32(lay.size - 8), ascii('WAVE')]));
  return lay;
}

// ---------- entry ----------
const PLANS = { flac: planFlac, mp3: planId3, aac: planId3, m4a: planMp4, mp4: planMp4, alac: planMp4, ogg: planOgg, oga: planOgg, opus: planOgg, wav: planWav, wave: planWav };
export const canHoldTags = name => ext(name) in PLANS;
const same = (a, b) => String(a ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim() === String(b ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim();

export async function planTags(file, fields, cover = null) {
  const plan = PLANS[ext(file.name)];
  if (!plan) refuse('this format has no place for tags');
  const lay = await plan(file, fields, cover);
  await checkPlan(file, lay, fields, cover);
  return lay;
}
// Reads the planned file back and compares: the tags are what was asked for, the sound is what it was
export async function checkPlan(file, lay, fields, cover) {
  const [was, now] = await Promise.all([readMeta(file), readMeta(lay)]);
  for (const k in fields) {
    if (!has(fields, k)) continue;
    if (k === 'track' || k === 'disc' ? (now[k] || 0) !== (fields[k] || 0) : fields[k] ? !same(now[k], fields[k]) : k === 'lyrics' && now.lyrics) refuse(`could not write the ${k} safely`);
  }
  for (const k of ['sampleRate', 'channels', 'bitDepth', 'md5']) if ((was[k] || 0) !== (now[k] || 0)) refuse('the sound would have changed');
  if (Math.abs((was.duration || 0) - (now.duration || 0)) > 0.05) refuse('the length would have changed');
  if (cover && now.picture?.data?.length !== cover.data.length) refuse('could not write the cover safely');
}

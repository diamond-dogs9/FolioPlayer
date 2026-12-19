// Folio Engine · FolioTranscript — lyric translation, rebuilt in v2.2.6.
//
// Everything happens on this device. The words go to the browser's own translator (the Translator
// API in Chrome 138+ and Edge 148+ on computers); nothing is sent to a server. The browser downloads
// a language model once, then works offline. Your lyrics never leave the device.
//
// The parts, in order:
//   1. Which language the song is in: the script decides it for Japanese, Korean, Russian and the
//      rest (romaji.js); for songs in Latin letters, Indonesian and English are told apart by their
//      words, here, at once and without a model; only if that is not clear is the browser's language
//      detector asked, and only if it is already on the device.
//   2. Whether the browser can translate it: asked once per pair, kept.
//   3. Downloads: only from a press (the browser allows nothing else), from Translate or from
//      Settings › Dictionaries.
//   4. Translating: one request at a time for the whole app, the song in groups of lines whose line
//      breaks must come back intact, single lines otherwise. Pairs the browser cannot make directly go
//      through English.
//   5. Checking: a result that comes back the same as the song is not a translation (the song was
//      already in that language). It is reported as such, never kept.
//   6. Keeping: good results are kept on this device, so a song is translated once.
import { db } from './db.js';
import { detectLang } from './translit.js';

export const TARGETS = { en: 'English', id: 'Indonesian' };
export const supported = () => typeof self !== 'undefined' && 'Translator' in self;
const VERSION = 'v3';                                   // results kept by older versions are not reused

const ALIAS = { in: 'id', iw: 'he', ji: 'yi', jw: 'jv', ind: 'id', eng: 'en' };
export const base = l => { const b = String(l || '').toLowerCase().split('-')[0]; return ALIAS[b] || b; };

export class TranslateError extends Error {
  // code: 'unsupported' (no translator, or not for this language) | 'download' (a press is needed)
  //       | 'same' (the song is already in that language) | 'unknown' (language not recognised) | 'failed'
  constructor(code, message) { super(message || code); this.code = code; }
}

// ---------- 1. the song's language ----------
const ID_WORDS = new Set(('yang dan di ke dari aku kau kamu engkau dia kita kami mereka ini itu tak tidak bukan akan ada dengan untuk dalam '
  + 'pada sudah telah belum masih juga hanya saja lagi bila jika kalau karena tapi namun atau seperti cinta hati rindu mimpi selalu takkan '
  + 'hingga sampai bersama semua tanpa begitu nanti sini sana mau ingin bisa dapat harus pun lah kah ku mu nya sayang sendiri malam '
  + 'hari jiwa diri walau meski kini dulu slalu tlah tuk untukmu padamu milikku kasih').split(' '));
const EN_WORDS = new Set(("the and you i to of a in is it my me that your for on be with all we are this but so no not love what was just "
  + "do can when like will know baby yeah never one time don't i'm it's you're can't won't i'll got get go up down there they she he her his "
  + 'from out now want need feel say tell night heart').split(' '));
// Indonesian or English from the words; null when the words do not say clearly
export function wordsSay(text) {
  const words = String(text).toLowerCase().match(/[a-z']+/g) || [];
  let id = 0, en = 0;
  for (const w of words) {
    if (ID_WORDS.has(w) || /^(ber|meng|mem|men|ter)[a-z]{3,}|[a-z]{3,}(nya|kan|lah|kah)$/.test(w)) id++;
    else if (EN_WORDS.has(w) || /[a-z]{3,}(ing|ed|ly)$/.test(w)) en++;
  }
  if (id + en < 4) return null;
  if (id >= en * 1.5) return 'id';
  if (en >= id * 1.5) return 'en';
  return null;
}
// At once, with no waiting: the script's language, else what the words say. A press can only start a
// download before anything is awaited, so this answer must not wait.
export const quickSource = (text, scriptLang) => (scriptLang ? base(scriptLang) : wordsSay(text));
// The detector is asked only when the quick answer is empty, and only if its model is already here
export async function sourceOf(text, scriptLang) {
  const quick = quickSource(text, scriptLang);
  if (quick) return quick;
  if (!('LanguageDetector' in self)) return null;
  try {
    if ((await self.LanguageDetector.availability()) !== 'available') return null;
    const d = await self.LanguageDetector.create();
    const [best] = await d.detect(text.slice(0, 2000));
    d.destroy?.();
    return best && best.confidence > 0.6 && best.detectedLanguage !== 'und' ? base(best.detectedLanguage) : null;
  } catch { return null; }
}

// Songs that change language line by line (Japanese verses, an English chorus): every line is sent to
// the model of its own language. One model for the whole song left the other language untouched.
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
function lineSource(text) {
  const own = OTHER_SCRIPT.test(text) ? detectLang(text) || (/[\u3040-\u30ff]/.test(text) ? 'ja' : null) : null;
  return own ? base(own) : null;
}
// The language of every piece: its own script, else the language the Latin lines are in
function sourcesFor(texts, songSource) {
  const s = base(songSource);
  const own = texts.map(x => lineSource(x));
  const latinLines = texts.filter((x, i) => !own[i] && /\p{L}/u.test(x));
  const latin = s && !detectLangLike(s) ? s : wordsSay(latinLines.join('\n')) || 'en';
  // a single kanji line of a Japanese song is still Japanese, not Chinese
  return own.map(l => (l === 'zh' && s === 'ja' ? 'ja' : l || latin));
}
// languages written in their own script (their Latin-letter lines are a different language)
const detectLangLike = l => ['ja', 'zh', 'ko', 'ru', 'uk', 'be', 'bg', 'sr', 'mk', 'el', 'ar', 'fa', 'ur', 'he', 'hi', 'bn', 'pa', 'gu', 'or', 'ta', 'te', 'kn', 'ml', 'th', 'hy', 'ka'].includes(l);
// The languages a song's lines are in, most lines first
export function songLanguages(songLines, songSource) {
  const texts = songLines.filter(x => /\p{L}/u.test(x));
  const n = new Map();
  for (const l of sourcesFor(texts, songSource)) n.set(l, (n.get(l) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
}
// For the whole song: the least ready of its languages ('same' only when every line is in the target)
export async function songState(songLines, songSource, target) {
  const langs = songLanguages(songLines, songSource).filter(l => l !== base(target));
  if (!langs.length) return 'same';
  const states = await Promise.all(langs.map(l => pairState(l, target)));
  if (states.every(x => x === 'unsupported')) return 'unsupported';
  return states.includes('download') ? 'download' : 'ready';
}
export function prepareSong(songLines, songSource, target, progress) {
  for (const l of songLanguages(songLines, songSource)) prepare(l, target, progress);
}

// ---------- 2. what the browser can do ----------
const avail = new Map();
async function availability(s, t) {
  const k = s + '>' + t;
  if (!avail.has(k)) avail.set(k, self.Translator.availability({ sourceLanguage: s, targetLanguage: t }).catch(() => 'unavailable'));
  const v = await avail.get(k);
  if (v !== 'available') avail.delete(k);       // ask again next time: it may have downloaded since
  return v;
}
// The steps from source to target: straight, or through English
export async function route(source, target) {
  const s = base(source), t = base(target);
  if (s === t) return { steps: [], state: 'same' };
  const direct = await availability(s, t);
  if (direct !== 'unavailable' || s === 'en' || t === 'en') return { steps: [[s, t]], state: direct };
  const [a, b] = await Promise.all([availability(s, 'en'), availability('en', t)]);
  if (a === 'unavailable' || b === 'unavailable') return { steps: [], state: 'unavailable' };
  const both = [a, b];
  return { steps: [[s, 'en'], ['en', t]], state: both.every(x => x === 'available') ? 'available' : both.includes('downloading') ? 'downloading' : 'downloadable' };
}
// 'ready' | 'download' | 'unsupported' | 'same'
export async function pairState(source, target) {
  if (!supported()) return 'unsupported';
  const r = await route(source, target);
  return r.state === 'available' ? 'ready' : r.state === 'unavailable' ? 'unsupported' : r.state === 'same' ? 'same' : 'download';
}

// ---------- 3. downloads, from a press ----------
const translators = new Map();
let onProgress = null;
function translator(a, b) {
  const k = a + '>' + b;
  if (!translators.has(k)) {
    const p = self.Translator.create({ sourceLanguage: a, targetLanguage: b, monitor(m) { m.addEventListener('downloadprogress', e => onProgress?.(e.loaded, k)); } });
    p.catch(() => translators.delete(k));      // a refused start can be tried again from the next press
    translators.set(k, p);
  }
  return translators.get(k);
}
// Must be called inside the press itself, before anything is awaited
export function prepare(source, target, progress) {
  if (!supported()) return;
  onProgress = progress || onProgress;
  const s = base(source), t = base(target);
  if (!s || !t || s === t) return;
  const pairs = s === 'en' || t === 'en' ? [[s, t]] : [[s, t], [s, 'en'], ['en', t]];
  for (const [a, b] of pairs) translator(a, b).catch(() => {});
}

// ---------- 4. translating, one request at a time ----------
let queue = Promise.resolve();
const serial = job => { const run = queue.then(job, job); queue = run.catch(() => {}); return run; };
async function lines(tr, texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 8) {
    const part = texts.slice(i, i + 8);
    let got = null;
    try { got = (await tr.translate(part.join('\n'))).split('\n'); } catch { /* one by one below */ }
    if (!got || got.length !== part.length) { got = []; for (const x of part) got.push(x.trim() ? await tr.translate(x) : ''); }
    out.push(...got);
  }
  return out;
}

// ---------- 5. checking ----------
const plain = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const sameShare = (a, b) => { let n = 0, s = 0; a.forEach((x, i) => { if (/\p{L}/u.test(x)) { n++; if (plain(x) === plain(b[i])) s++; } }); return n ? s / n : 0; };

// ---------- 6. keeping ----------
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; }
const keyOf = (text, source, target) => `tr:${VERSION}:${base(source)}>${base(target)}:${hash(text)}`;

// The song's lines in, the translated lines out (same count). Throws TranslateError.
export async function translate(songLines, source, target) {
  if (!supported()) throw new TranslateError('unsupported', 'This browser has no translator');
  const s = base(source), t = base(target);
  if (!s) throw new TranslateError('unknown', 'The song\'s language was not recognised');
  if (s === t) throw new TranslateError('same');
  const key = keyOf(songLines.join('\n'), s, t);
  const kept = await db.get('kv', key).catch(() => null);
  if (kept?.length === songLines.length) return kept;
  // each distinct piece of text once; brackets ("(oh, oh)") translated on their own, as some models drop them
  const PARTS = /([(（\[［【「『][^)）\]］】」』]*[)）\]］】」』])/;
  const OPEN = '(（[［【「『';
  const plan = songLines.map(l => l.trim().split(PARTS).filter(p => p !== '').map(p => (OPEN.includes(p[0]) ? [p[0], p.slice(1, -1), p.slice(-1)] : ['', p, ''])));
  const texts = [], at = new Map();
  for (const parts of plan) for (const [, x] of parts) { const k = x.trim(); if (k && /\p{L}/u.test(k) && !at.has(k)) { at.set(k, texts.length); texts.push(k); } }
  // the pieces of each language go to that language's model; pieces already in the target stay as they are
  const langOf = sourcesFor(texts, s);
  const groups = new Map();
  langOf.forEach((l, i) => { if (l !== t) { if (!groups.has(l)) groups.set(l, []); groups.get(l).push(i); } });
  if (!groups.size) throw new TranslateError('same');
  const done = texts.slice();
  let translated = 0, needsDownload = false;
  for (const [l, idx] of groups) {
    const r = await route(l, t);
    if (r.state === 'unavailable') continue;
    try {
      const got = await serial(async () => {
        let cur = idx.map(i => texts[i]);
        for (const [a, b] of r.steps) cur = await lines(await translator(a, b), cur);
        return cur;
      });
      idx.forEach((i, j) => { done[i] = got[j]; });
      translated += idx.length;
    } catch (err) {
      const n = err?.name;
      if (n === 'NotAllowedError' || n === 'InvalidStateError' || r.state !== 'available') { needsDownload = true; continue; }
      throw new TranslateError('failed', `${n || 'Error'}${err?.message ? ': ' + String(err.message).slice(0, 100) : ''}`);
    }
  }
  if (needsDownload) throw new TranslateError('download', 'The language has to be downloaded first');
  if (!translated) throw new TranslateError('unsupported', `${[...groups.keys()].join(', ')} to ${t} is not available in this browser`);
  const out = plan.map(parts => parts.map(([o, x, c]) => {
    const k = x.trim();
    const tt = at.has(k) ? (done[at.get(k)] || k).trim() : x;
    return o + (o || c ? tt : x.replace(k, tt)) + c;
  }).join('').replace(/\s+/g, ' ').trim());
  // only the lines that were sent for translating count: lines already in the target stay the same on purpose
  const sent = new Set([...groups.values()].flat().map(i => texts[i]));
  const sentLines = songLines.map((l, i) => [l, out[i]]).filter(([l]) => [...sent].some(k => l.includes(k)));
  if (sameShare(sentLines.map(x => x[0]), sentLines.map(x => x[1])) >= 0.6) throw new TranslateError('same');
  db.set('kv', key, out).catch(() => {});
  return out;
}

// From Settings › Dictionaries: download a pair now (from the press), resolved when it is ready
export function download(source, target, progress) {
  prepare(source, target, progress);
  const s = base(source), t = base(target);
  const pairs = s === 'en' || t === 'en' ? [[s, t]] : [[s, 'en'], ['en', t]];
  return Promise.all(pairs.map(([a, b]) => translator(a, b))).then(() => { avail.clear(); });
}

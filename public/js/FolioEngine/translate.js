// Folio Engine, lyric translation with the browser's own on-device translator
// (Chrome 138+ and Edge 148+ on computers). Nothing is sent to a server: the language pack is
// downloaded once by the browser, then translation works offline. Not available on phones.
import { db } from './db.js';

export const TARGETS = { en: 'English', id: 'Indonesian' };
export const translatorSupported = () => typeof self !== 'undefined' && 'Translator' in self;

const base = l => norm(l || 'en');

// Old and new codes for the same language, as detectors return them
const ALIAS = { in: 'id', iw: 'he', ji: 'yi', jw: 'jv', zsm: 'ms', ind: 'id', eng: 'en' };
const norm = l => { const b = String(l || '').toLowerCase().split('-')[0]; return ALIAS[b] || b; };

// Indonesian or English, from the words themselves. The browser's detector is not always there
// (its model downloads on first use and may wait for a click), and without it an Indonesian song
// was taken for English: "translating" it into Indonesian gave the same words back.
const ID_WORDS = new Set(('yang dan di ke dari aku kau kamu engkau dia kita kami mereka ini itu tak tidak bukan akan ada dengan untuk dalam '
  + 'pada sudah telah belum masih juga hanya saja lagi bila jika kalau karena tapi namun atau seperti cinta hati rindu mimpi selalu takkan '
  + 'hingga sampai bersama semua tanpa begitu nanti sini sana mau ingin bisa dapat harus pun lah kah ku mu nya oh sayang sendiri malam '
  + 'hari jiwa diri walau meski kini dulu slalu tlah tuk dan untukmu padamu milikku kasih').split(' '));
const EN_WORDS = new Set(("the and you i to of a in is it my me that your for on be with all we are this but so no not love what was just "
  + "do can when like will know baby yeah never one time don't i'm it's you're can't won't i'll got get go up down there they she he her his "
  + 'from out now want need feel say tell night heart').split(' '));
export function guessLatin(text) {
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
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

// Folio's own language codes are already BCP 47 for every script it knows; Latin-script lyrics are
// asked of the browser's language detector when it answers, and checked against the words above.
async function sourceOf(text, hint) {
  if (hint) return hint;
  const guess = guessLatin(text);
  if ('LanguageDetector' in self) {
    try {
      const d = await within(self.LanguageDetector.create(), 2500);
      const [best] = await within(d.detect(text.slice(0, 2000)), 2500);
      d.destroy?.();
      const lang = norm(best?.detectedLanguage);
      if (best && best.confidence > 0.5 && lang !== 'und') {
        // Malay and Indonesian are near twins; a song that reads as Indonesian is Indonesian
        if (guess && guess !== lang && (lang === 'ms' || lang === 'en' || lang === 'id')) return guess;
        return lang;
      }
    } catch { /* fall through */ }
  }
  return guess || 'en';
}

async function avail(s, t) {
  try { return await self.Translator.availability({ sourceLanguage: s, targetLanguage: t }); } catch { return 'unavailable'; }
}

// The steps a translation takes. Not every browser has every pair (Japanese to Indonesian, say),
// but every one has both sides to and from English, so English is the bridge.
async function route(source, target) {
  const s = base(source), t = base(target);
  const direct = await avail(s, t);
  if (direct !== 'unavailable' || s === 'en' || t === 'en') return { steps: [[s, t]], state: direct };
  const [a, b] = await Promise.all([avail(s, 'en'), avail('en', t)]);
  if (a === 'unavailable' || b === 'unavailable') return { steps: [[s, t]], state: 'unavailable' };
  return { steps: [[s, 'en'], ['en', t]], state: a === 'available' && b === 'available' ? 'available' : 'downloadable' };
}

// 'ready' | 'download' | 'same' | 'unsupported', plus where the text comes from
export async function translationState(text, hint, target) {
  if (!translatorSupported()) return { state: 'unsupported' };
  const source = await sourceOf(text, hint);
  if (base(source) === base(target)) return { state: 'same', source };
  if (await db.get('kv', cacheKey(text, target))) return { state: 'ready', source, cached: true };
  const r = await route(source, target);
  return { state: r.state === 'available' ? 'ready' : r.state === 'unavailable' ? 'unsupported' : 'download', source, steps: r.steps };
}

// One translator per language pair, kept for the session. warm() must be called inside the click
// itself, before anything is awaited: the browser only lets a click start a language download.
const translators = new Map();
let progress = null;
export function warm(source, target, onProgress) {
  progress = onProgress || progress;
  const s = base(source), t = base(target);
  const pairs = s === t ? [] : s === 'en' || t === 'en' ? [[s, t]] : [[s, t], [s, 'en'], ['en', t]];
  for (const [a, b] of pairs) translator(a, b).catch(() => {});
}
function translator(a, b) {
  const key = a + '>' + b;
  if (!translators.has(key)) {
    const p = self.Translator.create({
      sourceLanguage: a, targetLanguage: b,
      monitor(m) { m.addEventListener('downloadprogress', e => progress?.(e.loaded, key)); },
    });
    p.catch(() => translators.delete(key)); // a failed start (no click, or cancelled) can be tried again
    translators.set(key, p);
  }
  return translators.get(key);
}

// A line is cut into its parts in brackets and the rest, and each part is translated alone:
// "(I said) na na na" given whole comes back as just "(I said)" from some translation models.
const PARTS = /([(（\[［【「『][^)）\]］】」』]*[)）\]］】」』])/;
const split = line => line.split(PARTS).filter(p => p !== '');
const OPEN = '(（[［【「『';
const inner = p => OPEN.includes(p[0]) ? [p[0], p.slice(1, -1), p.slice(-1)] : ['', p, ''];

// The browser translates one request at a time and can refuse many at once (each line of a song in
// parallel was refused on some songs). Whole song first; if its line breaks do not survive, small
// groups of lines; then single lines, always one after another.
async function batch(tr, texts) {
  const whole = texts.join('\n');
  try { const got = (await tr.translate(whole)).split('\n'); if (got.length === texts.length) return got; } catch { /* smaller below */ }
  const out = [];
  for (let i = 0; i < texts.length; i += 6) {
    const part = texts.slice(i, i + 6);
    let got = null;
    try { got = (await tr.translate(part.join('\n'))).split('\n'); } catch { /* lines below */ }
    if (!got || got.length !== part.length) { got = []; for (const x of part) got.push(x.trim() ? await tr.translate(x) : ''); }
    out.push(...got);
  }
  return out;
}
async function run(steps, texts) {
  let out = texts;
  for (const [a, b] of steps) out = await batch(await translator(a, b), out);
  return out;
}
// How much came back unchanged. A song "translated" into its own language comes back the same; that
// means the song's language was misread, and the caller tries the other way.
const plain = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function sameShare(lines, out) {
  let n = 0, same = 0;
  lines.forEach((l, i) => { if (/\p{L}/u.test(l)) { n++; if (plain(l) === plain(out?.[i])) same++; } });
  return n ? same / n : 0;
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; }
const cacheKey = (text, target) => `tr:${base(target)}:${hash(text)}`;

// Translations are kept on this device: a song is translated once, then opens at once.
export async function translateLines(lines, source, target, steps) {
  const key = cacheKey(lines.join('\n'), target);
  const kept = await db.get('kv', key).catch(() => null);
  if (kept?.length === lines.length && sameShare(lines, kept) < 0.6) return kept;   // an unchanged copy kept by an older version is not trusted
  steps ||= (await route(source, target)).steps;
  // every piece of text that needs translating, once
  const plan = lines.map(l => split(l.trim()).map(inner));
  const texts = [];
  const at = new Map();
  for (const parts of plan) for (const [, t] of parts) {
    const k = t.trim();
    if (k && /\p{L}/u.test(k) && !at.has(k)) { at.set(k, texts.length); texts.push(k); }
  }
  let done;
  try { done = texts.length ? await run(steps, texts) : []; } catch (err) {
    // a pair the browser lists but cannot make (some non-English pairs) goes through English instead
    const [s, t] = steps.length === 1 ? steps[0] : [];
    if (!s || s === 'en' || t === 'en') throw err;
    done = await run([[s, 'en'], ['en', t]], texts);
  }
  const out = plan.map(parts => parts.map(([o, t, c]) => {
    const k = t.trim();
    const tt = at.has(k) ? (done[at.get(k)] || k).trim() : t;
    return o + (o || c ? tt : t.replace(k, tt)) + c;
  }).join('').replace(/\s+/g, ' ').trim());
  if (sameShare(lines, out) < 0.6) db.set('kv', key, out).catch(() => {});
  return out;
}

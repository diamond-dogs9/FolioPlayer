// Folio Engine, lyric translation with the browser's own on-device translator
// (Chrome 138+ and Edge 148+ on computers). Nothing is sent to a server: the language pack is
// downloaded once by the browser, then translation works offline. Not available on phones.
import { db } from './db.js';

export const TARGETS = { en: 'English', id: 'Indonesian' };
export const translatorSupported = () => typeof self !== 'undefined' && 'Translator' in self;

const base = l => String(l || 'en').split('-')[0];

// Folio's own language codes are already BCP 47 for every script it knows; Latin-script lyrics are
// asked of the browser's language detector, if it has one.
async function sourceOf(text, hint) {
  if (hint) return hint;
  if ('LanguageDetector' in self) {
    try {
      const d = await self.LanguageDetector.create();
      const [best] = await d.detect(text.slice(0, 2000));
      d.destroy?.();
      if (best && best.confidence > 0.5 && best.detectedLanguage !== 'und') return best.detectedLanguage;
    } catch { /* fall through */ }
  }
  return 'en';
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

async function run(steps, texts) {
  let out = texts;
  for (const [a, b] of steps) {
    const tr = await translator(a, b);
    // one call for the whole song when the line breaks survive, which is many times faster
    const whole = out.join('\n');
    let got = null;
    try { got = (await tr.translate(whole)).split('\n'); } catch { /* per line below */ }
    if (!got || got.length !== out.length) got = await Promise.all(out.map(x => x.trim() ? tr.translate(x) : ''));
    out = got;
  }
  return out;
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + s.length; }
const cacheKey = (text, target) => `tr:${base(target)}:${hash(text)}`;

// Translations are kept on this device: a song is translated once, then opens at once.
export async function translateLines(lines, source, target, steps) {
  const key = cacheKey(lines.join('\n'), target);
  const kept = await db.get('kv', key).catch(() => null);
  if (kept?.length === lines.length) return kept;
  steps ||= (await route(source, target)).steps;
  // every piece of text that needs translating, once
  const plan = lines.map(l => split(l.trim()).map(inner));
  const texts = [];
  const at = new Map();
  for (const parts of plan) for (const [, t] of parts) {
    const k = t.trim();
    if (k && /\p{L}/u.test(k) && !at.has(k)) { at.set(k, texts.length); texts.push(k); }
  }
  const done = texts.length ? await run(steps, texts) : [];
  const out = plan.map(parts => parts.map(([o, t, c]) => {
    const k = t.trim();
    const tt = at.has(k) ? (done[at.get(k)] || k).trim() : t;
    return o + (o || c ? tt : t.replace(k, tt)) + c;
  }).join('').replace(/\s+/g, ' ').trim());
  db.set('kv', key, out).catch(() => {});
  return out;
}

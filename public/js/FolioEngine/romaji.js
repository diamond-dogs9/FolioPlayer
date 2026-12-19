// Folio Engine, romanisation: lyrics in other scripts, also written in Latin letters.
// Japanese -> romaji (Hepburn), Korean -> Revised Romanization, Chinese -> Hanyu Pinyin,
// and by rule (translit.js) Cyrillic, Greek, Arabic, Hebrew, Indic scripts, Thai, Armenian, Georgian.
// Kana and Hangul use small tables. Kanji need a reading dictionary: kuromoji and its dictionary
// install with the app (about 18 MB). Chinese uses pinyin-pro (0.3 MB), downloaded on request.
// Both are kept in their own cache, so they work offline once on the device.
import { detectLang, transliterate, RULE_LANGS } from './translit.js';
import { NATIVE } from '../FolioEngineM/music.js';
const KUROMOJI = '/vendor/kuromoji';
export const DICT_FILES = ['base', 'cc', 'check', 'tid', 'tid_map', 'tid_pos', 'unk', 'unk_char', 'unk_compat', 'unk_invoke', 'unk_map', 'unk_pos']
  .map(n => `${KUROMOJI}/dict/${n}.dat.gz`);
export const DICT_CACHE = 'folio-dict-v1';

export const lyricLang = detectLang;

// Every language Folio can write in Latin letters: what it is called, which system, the button's word
export const LANGS = {
  ja: { name: 'Japanese', system: 'Hepburn romaji', label: 'Romaji', pack: 'ja' },
  zh: { name: 'Chinese', system: 'Hanyu Pinyin, with tones', label: 'Pinyin', pack: 'zh' },
  ko: { name: 'Korean', system: 'Revised Romanization', label: 'Romaja', pack: 'core' },
  ru: { name: 'Russian', system: 'BGN/PCGN', group: 'cyrillic' }, uk: { name: 'Ukrainian', system: 'national 2010', group: 'cyrillic' },
  be: { name: 'Belarusian', system: 'BGN/PCGN', group: 'cyrillic' }, bg: { name: 'Bulgarian', system: 'official 2009', group: 'cyrillic' },
  sr: { name: 'Serbian', system: 'Serbian Latin alphabet', group: 'cyrillic' }, mk: { name: 'Macedonian', system: 'official', group: 'cyrillic' },
  el: { name: 'Greek', system: 'ELOT 743 / ISO 843', group: 'greek' },
  ar: { name: 'Arabic', system: 'UN, short vowels guessed', group: 'arabic' }, fa: { name: 'Persian', system: 'UN, short vowels guessed', group: 'arabic' }, ur: { name: 'Urdu', system: 'UN, short vowels guessed', group: 'arabic' },
  he: { name: 'Hebrew', system: 'ISO 259-2, vowels guessed', group: 'hebrew' },
  hi: { name: 'Hindi, Marathi, Nepali', system: 'Hunterian', group: 'indic' }, bn: { name: 'Bengali', system: 'Hunterian', group: 'indic' },
  pa: { name: 'Punjabi', system: 'Hunterian', group: 'indic' }, gu: { name: 'Gujarati', system: 'Hunterian', group: 'indic' }, or: { name: 'Odia', system: 'Hunterian', group: 'indic' },
  ta: { name: 'Tamil', system: 'Hunterian', group: 'indic' }, te: { name: 'Telugu', system: 'Hunterian', group: 'indic' }, kn: { name: 'Kannada', system: 'Hunterian', group: 'indic' }, ml: { name: 'Malayalam', system: 'Hunterian', group: 'indic' },
  th: { name: 'Thai', system: 'Royal Thai General System', group: 'thai' },
  hy: { name: 'Armenian', system: 'BGN/PCGN', group: 'caucasus' }, ka: { name: 'Georgian', system: 'national 2002', group: 'caucasus' },
};
export const langLabel = lang => LANGS[lang]?.label || 'Latin';

// What can be on the device. "auto" comes with the app; the others are downloaded when asked for.
export const PACKS = [
  { id: 'ja', title: 'Japanese', detail: 'Reading dictionary for kanji · Hepburn romaji', size: '18 MB', auto: true, langs: ['ja'] },
  { id: 'core', title: 'Korean', detail: 'Revised Romanization', size: 'built in', auto: true, langs: ['ko'] },
  { id: 'cyrillic', title: 'Cyrillic', detail: 'Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian', size: 'built in', auto: true },
  { id: 'greek', title: 'Greek', detail: 'ELOT 743 / ISO 843', size: 'built in', auto: true },
  { id: 'arabic', title: 'Arabic script', detail: 'Arabic, Persian, Urdu · short vowels are not written, so they are guessed', size: 'built in', auto: true },
  { id: 'hebrew', title: 'Hebrew', detail: 'ISO 259-2 · vowels guessed when not marked', size: 'built in', auto: true },
  { id: 'indic', title: 'Indian scripts', detail: 'Hindi, Marathi, Nepali, Bengali, Punjabi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam · Hunterian', size: 'built in', auto: true },
  { id: 'thai', title: 'Thai', detail: 'Royal Thai General System', size: 'built in', auto: true },
  { id: 'caucasus', title: 'Armenian and Georgian', detail: 'BGN/PCGN · Georgian national 2002', size: 'built in', auto: true },
  { id: 'zh', title: 'Chinese', detail: 'pinyin-pro dictionary · Hanyu Pinyin with tones', size: '0.3 MB', auto: false, langs: ['zh'] },
];
for (const p of PACKS) if (!p.langs) p.langs = Object.keys(LANGS).filter(k => LANGS[k].group === p.id);
void RULE_LANGS;

// ---------- Chinese (pinyin-pro), downloaded on request ----------
const PINYIN = '/vendor/pinyin-pro/pinyin-pro.js';
let pinyinLib = null, pinyinLoad = null;
export async function packOnDevice(id) {
  if (id === 'ja') return NATIVE || dictionaryCached(); // the Android app carries the dictionary inside the APK
  if (id !== 'zh') return true;
  if (!('caches' in window)) return false;
  return !!(await (await caches.open(DICT_CACHE)).match(PINYIN));
}
export async function downloadPack(id) {
  if (id === 'ja') { await loadTokenizer(); return; }
  if (id !== 'zh') return;
  const c = await caches.open(DICT_CACHE);
  const r = await fetch(PINYIN, { cache: 'reload' });
  if (!r.ok) throw new Error('download failed');
  await c.put(PINYIN, r);
  await loadPinyin();
}
export async function removePack(id) {
  if (id !== 'zh') return;
  await (await caches.open(DICT_CACHE)).delete(PINYIN);
  pinyinLib = null; pinyinLoad = null;
}
export const pinyinLoaded = () => !!pinyinLib;
function loadPinyin() {
  if (pinyinLib) return Promise.resolve(pinyinLib);
  if (pinyinLoad) return pinyinLoad;
  pinyinLoad = new Promise((resolve, reject) => {
    if (globalThis.pinyinPro) { pinyinLib = globalThis.pinyinPro; return resolve(pinyinLib); }
    const s = document.createElement('script');
    s.src = PINYIN;
    s.onload = () => { pinyinLib = globalThis.pinyinPro; pinyinLib ? resolve(pinyinLib) : reject(new Error('pinyin unavailable')); };
    s.onerror = () => reject(new Error('pinyin unavailable'));
    document.head.appendChild(s);
  }).catch(err => { pinyinLoad = null; throw err; });
  return pinyinLoad;
}
// loads the Chinese dictionary only when it is already on this device
export async function openPinyinIfPresent() { if (await packOnDevice('zh')) await loadPinyin().catch(() => {}); }
const chineseLine = (p, line, tones = true) => p.pinyin(line, { nonZh: 'consecutive', toneType: tones ? 'symbol' : 'none' }).replace(/\s+([,.!?，。！？、])/g, '$1').replace(/\s{2,}/g, ' ').trim();

export class NeedsPack extends Error { constructor(pack) { super('needs ' + pack); this.pack = pack; } }

// ---------- Japanese kana ----------
const KANA = {};
const rows = {
  あいうえお: 'a i u e o', かきくけこ: 'ka ki ku ke ko', がぎぐげご: 'ga gi gu ge go',
  さしすせそ: 'sa shi su se so', ざじずぜぞ: 'za ji zu ze zo', たちつてと: 'ta chi tsu te to',
  だぢづでど: 'da ji zu de do', なにぬねの: 'na ni nu ne no', はひふへほ: 'ha hi fu he ho',
  ばびぶべぼ: 'ba bi bu be bo', ぱぴぷぺぽ: 'pa pi pu pe po', まみむめも: 'ma mi mu me mo',
  やゆよ: 'ya yu yo', らりるれろ: 'ra ri ru re ro', わゐゑを: 'wa i e o', んゔ: 'n vu',
};
for (const [chars, roma] of Object.entries(rows)) {
  const r = roma.split(' ');
  [...chars].forEach((c, i) => { KANA[c] = r[i]; });
}
const SMALL_Y = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const SMALL_V = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゎ: 'a' };

const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function kanaToRomaji(input) {
  const s = toHira(input);
  let out = '';
  let double = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === 'っ') { double = true; continue; }
    if (c === 'ー') { const v = out.match(/[aeiou]$/); if (v) out += v[0]; continue; }
    let r = KANA[c];
    if (r === undefined) {
      if (SMALL_Y[c] || SMALL_V[c]) { // a small kana that came without a partner
        out += SMALL_Y[c] ? 'y' + SMALL_Y[c] : SMALL_V[c];
      } else out += c;
      double = false;
      continue;
    }
    const n = s[i + 1];
    if (SMALL_Y[n]) { // きゃ kya, しゃ sha, ちゃ cha, じゃ ja
      r = /(sh|ch|j)i$/.test(r) ? r.slice(0, -1) + SMALL_Y[n] : r.slice(0, -1) + 'y' + SMALL_Y[n];
      i++;
    } else if (SMALL_V[n]) { // ファ fa, ティ ti, ウィ wi
      r = (r === 'u' ? 'w' : r.replace(/(tsu|fu|shi|chi|ji|[aiueo])$/, m => ({ tsu: 'ts', fu: 'f', shi: 'sh', chi: 'ch', ji: 'j' }[m] ?? ''))) + SMALL_V[n];
      i++;
    }
    if (double) { out += r.startsWith('ch') ? 't' : r[0]; double = false; }
    out += r;
  }
  return out;
}

// ---------- Japanese with kanji (kuromoji) ----------
let tokenizer = null;
let ready = null; // the tokenizer itself once built, for synchronous use (search)
export const dictionaryLoaded = () => !!ready || threadOpen;

// true when every dictionary file is already on this device
export async function dictionaryCached() {
  if (!('caches' in window)) return false;
  const c = await caches.open(DICT_CACHE);
  const hits = await Promise.all(DICT_FILES.map(u => c.match(u)));
  return hits.every(Boolean);
}

export function loadTokenizer() {
  if (tokenizer) return tokenizer;
  tokenizer = new Promise((resolve, reject) => {
    const go = () => window.kuromoji.builder({ dicPath: KUROMOJI + '/dict/' }).build((err, t) => { if (err) return reject(err); ready = t; resolve(t); });
    if (window.kuromoji) return go();
    const s = document.createElement('script');
    s.src = KUROMOJI + '/kuromoji.js';
    s.onload = go;
    s.onerror = () => reject(new Error('dictionary unavailable'));
    document.head.appendChild(s);
  }).catch(err => { tokenizer = null; throw err; });
  return tokenizer;
}

// The dictionary in its own thread, so opening it never freezes the page (Lyrics opened only after it was
// ready). If the thread cannot start, the page opens the dictionary itself, as before.
let worker = null, workerReady = null, wid = 0;
const waiting = new Map();
// The page reads the dictionary files (the app's own requests always reach them) and hands them to the
// thread, so the thread never asks for them itself and the heavy part never runs on the page.
async function dictionaryParts() {
  // a missing file can come back as the app's page (a server or the offline copy answering with index.html)
  const good = r => r?.ok && !/text\/html/i.test(r.headers.get('content-type') || '');
  const read = async u => {
    let r = await fetch(NATIVE ? u.replace(/\.gz$/, '') : u).catch(() => null);
    if (!good(r)) r = await fetch(NATIVE ? u : u.replace(/\.gz$/, '')).catch(() => null);
    if (!good(r)) throw new Error('dictionary file missing');
    return [u.split('/').pop().replace(/\.gz$/, ''), await r.arrayBuffer()];
  };
  return Object.fromEntries(await Promise.all(DICT_FILES.map(read)));
}
function dictionaryThread() {
  if (workerReady) return workerReady;
  workerReady = dictionaryParts().then(files => new Promise((resolve, reject) => {
    let w;
    try { w = new Worker('/js/FolioEngine/kuromoji-worker.js'); } catch (err) { reject(err); return; }
    const timer = setTimeout(() => { w.terminate(); reject(new Error('dictionary thread timed out')); }, 30000);
    w.onmessage = e => {
      const m = e.data || {};
      if (m.ready) { clearTimeout(timer); worker = w; threadOpen = true; resolve(w); return; }
      if (m.error) { clearTimeout(timer); w.terminate(); reject(new Error(m.error)); return; }
      const cb = waiting.get(m.id);
      if (cb) { waiting.delete(m.id); cb(m.tokens); }
    };
    w.onerror = err => { clearTimeout(timer); w.terminate(); reject(err); };
    w.postMessage({ init: true, base: location.origin + KUROMOJI, files }, Object.values(files));
  })).catch(err => { workerReady = null; worker = null; throw err; });
  return workerReady;
}
let threadOpen = false;
async function tokensOf(lines) {
  try {
    const w = await dictionaryThread();
    return await new Promise(resolve => { const id = ++wid; waiting.set(id, resolve); w.postMessage({ id, lines }); });
  } catch (err) {
    // phones: never build the dictionary on the page (it froze the app for seconds); the lines stay without romaji
    if (NATIVE || matchMedia('(pointer: coarse)').matches) throw err;
    const t = await loadTokenizer();   // computers: the page opens it after all
    return lines.map(l => t.tokenize(l).map(x => [x.surface_form, x.pos, x.reading]));
  }
}

const PARTICLE = { は: 'wa', へ: 'e', を: 'o' };
const japaneseLine = (t, line) => japaneseFrom(t.tokenize(line).map(x => [x.surface_form, x.pos, x.reading]));
function japaneseFrom(tokens) {
  const parts = [];
  for (const [surf, pos, rd] of tokens) {
    const tk = { pos, reading: rd };
    if (tk.pos === '記号' || !/[぀-ヿ一-鿿]/.test(surf)) { parts.push(surf); continue; }
    if (tk.pos === '助詞' && PARTICLE[surf]) { parts.push(PARTICLE[surf]); continue; }
    const reading = kanaToRomaji(tk.reading && tk.reading !== '*' ? tk.reading : surf);
    // verb endings stay on their verb: 呼んで -> yonde, 冷めた -> sameta, いたい -> itai
    const glue = parts.length && (tk.pos === '助動詞' || (tk.pos === '助詞' && /^[てで]$/.test(surf)));
    if (glue) parts[parts.length - 1] += reading; else parts.push(reading);
  }
  return parts.join(' ').replace(/\s+([,.!?、。！？」』)])/g, '$1').replace(/([「『(])\s+/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

// ---------- Korean ----------
const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
// final consonant when the next syllable starts with a vowel: [what stays, what moves over]
const CARRY = [['', ''], ['', 'g'], ['', 'kk'], ['k', 's'], ['', 'n'], ['n', 'j'], ['', 'n'], ['', 'd'], ['', 'r'], ['l', 'g'], ['l', 'm'], ['l', 'b'], ['l', 's'], ['l', 't'], ['l', 'p'], ['', 'r'], ['', 'm'], ['', 'b'], ['p', 's'], ['', 's'], ['', 'ss'], ['ng', ''], ['', 'j'], ['', 'ch'], ['', 'k'], ['', 't'], ['', 'p'], ['', '']];
const K_FINAL = new Set([1, 2, 3, 9, 24]), T_FINAL = new Set([7, 19, 20, 22, 23, 25, 27]), P_FINAL = new Set([14, 17, 18, 26]);

export function hangulToRoman(text) {
  const syl = c => { const x = c.charCodeAt(0) - 0xac00; return x >= 0 && x < 11172 ? [Math.floor(x / 588), Math.floor((x % 588) / 28), x % 28] : null; };
  let out = '';
  let carried = null;
  for (let i = 0; i < text.length; i++) {
    const s = syl(text[i]);
    if (!s) { out += text[i]; carried = null; continue; }
    const [cho, jung, jong] = s;
    const next = syl(text[i + 1] || '');
    let initial = carried ?? CHO[cho];
    carried = null;
    let final = JONG[jong];
    if (next && jong) {
      const ni = next[0];
      if (ni === 11 && next[1] === 20 && (jong === 25 || jong === 7)) { final = ''; carried = jong === 25 ? 'ch' : 'j'; } // 같이 -> gachi
      else if (ni === 11) { const [stay, move] = CARRY[jong]; final = stay; carried = move; }     // liaison: 있어 -> isseo
      else if (ni === 5 && (jong === 8 || jong === 4)) { final = 'l'; carried = 'l'; }             // ㄹㄹ / ㄴㄹ -> ll
      else if (ni === 2 || ni === 6) {                                                              // nasalisation
        if (K_FINAL.has(jong)) final = 'ng'; else if (T_FINAL.has(jong)) final = 'n'; else if (P_FINAL.has(jong)) final = 'm';
      }
    }
    out += initial + JUNG[jung] + final;
  }
  return out;
}

// ---------- search: one string, synchronous, best effort ----------
// Kanji are read only when the dictionary is already loaded; kana and Hangul always.
export function romanizeText(text) {
  if (!text) return '';
  if (/[\uac00-\ud7a3]/.test(text)) return hangulToRoman(text);
  if (/[\u3040-\u30ff]/.test(text)) return ready ? japaneseLine(ready, text) : kanaToRomaji(text);
  if (/[\u4e00-\u9fff]/.test(text)) return ready ? japaneseLine(ready, text) : pinyinLib ? chineseLine(pinyinLib, text, false) : '';
  const lang = detectLang(text + text); // short titles: count every letter twice so one word is enough
  return lang && lang !== 'ja' && lang !== 'zh' && lang !== 'ko' ? transliterate(text, lang) : '';
}

// ---------- entry ----------
// Returns one romanised string per lyric line. Throws only if a needed dictionary cannot load.
// Throws NeedsPack when a dictionary that is downloaded on request is not on this device.
export async function romanize(lines, lang) {
  if (lang === 'ko') return lines.map(hangulToRoman);
  if (lang === 'ja') {
    if (!lines.some(l => /[一-鿿]/.test(l))) return lines.map(kanaToRomaji);
    return (await tokensOf(lines)).map(japaneseFrom);
  }
  if (lang === 'zh') {
    if (!pinyinLib && !(await packOnDevice('zh'))) throw new NeedsPack('zh');
    const p = await loadPinyin();
    return lines.map(l => chineseLine(p, l));
  }
  if (LANGS[lang]) return lines.map(l => transliterate(l, lang));
  return lines.map(() => '');
}

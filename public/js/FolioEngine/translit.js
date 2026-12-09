// Folio Engine, transliteration by rule: scripts that need no dictionary.
// Each follows a published system, simplified to plain letters so lyrics read easily:
//   Cyrillic  Russian BGN/PCGN · Ukrainian national 2010 · Belarusian · Bulgarian official 2009 ·
//             Serbian (its own Latin alphabet) · Macedonian official
//   Greek     ELOT 743 / ISO 843
//   Arabic    Arabic, Persian and Urdu, UN/BGN letters; short vowels are not written in the script,
//             so they come from vowel marks when present and are otherwise guessed as "a"
//   Hebrew    ISO 259-2 letters, same vowel rule as Arabic
//   Indic     Hunterian (India's national system): Devanagari, Bengali, Gurmukhi, Gujarati, Odia,
//             Tamil, Telugu, Kannada, Malayalam; the silent final "a" of Hindi-like languages is dropped
//   Thai      Royal Thai General System, with the browser's own Thai word splitter
//   Armenian  BGN/PCGN · Georgian national 2002

// ---------- which script and language ----------
const SCRIPTS = [
  ['ko', /[가-힣]/g], ['kana', /[぀-ヿ]/g], ['han', /[一-鿿㐀-䶿]/g],
  ['cyrl', /[Ѐ-ӿ]/g], ['el', /[Ͱ-Ͽἀ-῿]/g], ['arab', /[؀-ۿ]/g], ['he', /[֐-׿]/g],
  ['hi', /[ऀ-ॿ]/g], ['bn', /[ঀ-৿]/g], ['pa', /[਀-੿]/g], ['gu', /[઀-૿]/g], ['or', /[଀-୿]/g],
  ['ta', /[஀-௿]/g], ['te', /[ఀ-౿]/g], ['kn', /[ಀ-೿]/g], ['ml', /[ഀ-ൿ]/g],
  ['th', /[฀-๿]/g], ['hy', /[԰-֏]/g], ['ka', /[Ⴀ-ჿ]/g],
];
// The language of a whole lyric, or null when it is already in Latin letters
export function detectLang(text) {
  if (!text) return null;
  let best = null, n = 0;
  for (const [id, re] of SCRIPTS) { const c = (text.match(re) || []).length; if (c > n) { n = c; best = id; } }
  if (!best || n < 2) return null;
  if (best === 'kana' || (best === 'han' && /[぀-ヿ]/.test(text))) return 'ja';
  if (best === 'han') return 'zh';
  if (best === 'cyrl') {
    if (/[ўЎ]/.test(text)) return 'be';
    if (/[іїєґІЇЄҐ]/.test(text)) return 'uk';
    if (/[ђћџјљњЂЋЏЈЉЊ]/.test(text) && !/[ѓќѕЃЌЅ]/.test(text)) return 'sr';
    if (/[ѓќѕЃЌЅ]/.test(text)) return 'mk';
    if (!/[ыэёЫЭЁ]/.test(text) && /[ъщЪЩ]/.test(text)) return 'bg';
    return 'ru';
  }
  if (best === 'arab') { if (/[ٹڈڑںےھ]/.test(text)) return 'ur'; if (/[پچژگکی]/.test(text)) return 'fa'; return 'ar'; }
  return best;
}

const cap = (out, src) => (src !== src.toLowerCase() && out ? out[0].toUpperCase() + out.slice(1) : out);
const isLetter = c => /\p{L}/u.test(c || '');

// ---------- Cyrillic ----------
const CYR = {
  ru: { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' },
  uk: { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'yu', я: 'ya', '’': '', "'": '' },
  be: { а: 'a', б: 'b', в: 'v', г: 'h', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', і: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ў: 'w', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', '’': '', "'": '' },
  bg: { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' },
  sr: { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'č', џ: 'dž', ш: 'š' },
  mk: { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'gj', е: 'e', ж: 'zh', з: 'z', ѕ: 'dz', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'kj', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', џ: 'dzh', ш: 'sh' },
};
const CYR_VOWEL = /[аеёиоуыэюяіїєaeiouy]/i;
function cyrillic(text, lang) {
  const t = CYR[lang] || CYR.ru;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i], lo = c.toLowerCase();
    let r = t[lo];
    if (r === undefined) { out += c; continue; }
    const prev = text[i - 1]?.toLowerCase() || '';
    // Russian е is "ye" at the start of a word and after a vowel or a hard or soft sign
    if ((lang === 'ru' || lang === 'be') && lo === 'е' && (!isLetter(prev) || CYR_VOWEL.test(prev) || prev === 'ъ' || prev === 'ь')) r = 'ye';
    // Ukrainian: є ї й ю я take the y only at the start of a word
    if (lang === 'uk' && isLetter(prev)) r = { є: 'ie', ї: 'i', й: 'i', ю: 'iu', я: 'ia' }[lo] ?? r;
    out += cap(r, c);
  }
  return out;
}

// ---------- Greek ----------
const GR = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o' };
function greek(text) {
  const s = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], lo = c.toLowerCase(), n = s[i + 1]?.toLowerCase() || '';
    const start = !isLetter(s[i - 1]);
    let r, skip = 0;
    if (lo === 'ο' && n === 'υ') { r = 'ou'; skip = 1; }
    else if ((lo === 'α' || lo === 'ε') && n === 'υ') { r = (lo === 'α' ? 'a' : 'e') + 'v'; skip = 1; }
    else if (lo === 'γ' && /[γκξχ]/.test(n)) r = 'n';
    else if (lo === 'μ' && n === 'π') { r = start ? 'b' : 'mp'; skip = 1; }
    else if (lo === 'ν' && n === 'τ') { r = start ? 'd' : 'nt'; skip = 1; }
    else r = GR[lo];
    if (r === undefined) { out += c; continue; }
    out += cap(r, c);
    i += skip;
  }
  return out;
}

// ---------- Arabic script (Arabic, Persian, Urdu) ----------
const AR = { ا: 'a', أ: 'a', إ: 'i', آ: 'aa', ٱ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: "'", غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', ة: 'a', و: 'w', ي: 'y', ى: 'a', ء: "'", ؤ: "'", ئ: "'",
  پ: 'p', چ: 'ch', ژ: 'zh', گ: 'g', ک: 'k', ی: 'y', ٹ: 't', ڈ: 'd', ڑ: 'r', ں: 'n', ے: 'e', ھ: 'h', ہ: 'h', ۃ: 't', ۂ: 'h' };
const AR_MARK = { 'َ': 'a', 'ِ': 'i', 'ُ': 'u', 'ً': 'an', 'ٍ': 'in', 'ٌ': 'un', 'ْ': '', 'ٰ': 'a' };
// Abjads (Arabic, Hebrew): written consonants, with vowels from marks, long-vowel letters, or a guessed "a"
function abjad(text, letters, marks, opts) {
  return text.replace(/[\p{L}\p{M}'’]+/gu, word => {
    if (!/[֐-ۿ]/.test(word)) return word;
    const units = []; // { c: consonant or vowel letters, v: vowel after it (null = unknown) }
    let w = word;
    if (opts.article && /^ال/.test(w) && w.length > 3) { units.push({ raw: 'al-', v: '' }); w = w.slice(2); }
    for (const ch of w) {
      if (ch in marks) { if (units.length) units[units.length - 1].v = marks[ch]; continue; }
      if (ch === opts.shadda) { const u = units[units.length - 1]; if (u) u.raw += u.raw.slice(-1); continue; }
      if (/\p{M}/u.test(ch)) continue;
      const r = (!units.length && opts.first?.(ch)) || letters[ch];
      if (r === undefined) { units.push({ raw: ch, v: '' }); continue; }
      units.push({ raw: r, v: null, ch });
    }
    // long vowel letters between consonants are vowels, not consonants
    units.forEach((u, i) => {
      if (opts.vowelLetter[u.ch] && i > 0) { u.raw = opts.vowelLetter[u.ch]; u.v = ''; u.isV = true; }
      if (/^[aiue]+$/.test(u.raw) && u.v === null) { u.v = ''; u.isV = true; }
    });
    let out = '';
    units.forEach((u, i) => {
      out += u.raw;
      const n = units[i + 1];
      if (u.v) out += u.v;
      else if (u.v === null && n && !n.isV && n.v !== undefined && !/^[^a-z']/.test(n.raw) && !u.raw.endsWith('-')) out += 'a';
    });
    return out;
  });
}
const arabic = text => abjad(text, AR, AR_MARK, { article: true, shadda: 'ّ', vowelLetter: { و: 'u', ي: 'i', ی: 'i', ے: 'e' } });

// ---------- Hebrew ----------
const HE = { א: '', ב: 'v', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'ch', ט: 't', י: 'y', כ: 'kh', ך: 'kh', ל: 'l', מ: 'm', ם: 'm', נ: 'n', ן: 'n', ס: 's', ע: '', פ: 'f', ף: 'f', צ: 'ts', ץ: 'ts', ק: 'k', ר: 'r', ש: 'sh', ת: 't' };
const HE_MARK = { 'ַ': 'a', 'ָ': 'a', 'ֶ': 'e', 'ֵ': 'e', 'ִ': 'i', 'ֹ': 'o', 'ֻ': 'u', 'ְ': '', 'ֲ': 'a', 'ֱ': 'e', 'ֳ': 'o' };
const HE_HARD = { ב: 'b', כ: 'k', פ: 'p' }; // hard at the start of a word
const hebrew = text => abjad(text, HE, HE_MARK, { shadda: '\u05bc', vowelLetter: { ו: 'o', י: 'i' }, first: ch => HE_HARD[ch] })
  .replace(/([a-z])h\b/g, '$1a'); // a final ה is a vowel

// ---------- Indic scripts (one table, by position in each Unicode block) ----------
const INDIC_BASE = { hi: 0x900, bn: 0x980, pa: 0xa00, gu: 0xa80, or: 0xb00, ta: 0xb80, te: 0xc00, kn: 0xc80, ml: 0xd00 };
const IV = { 0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ri', 0x0c: 'li', 0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au', 0x60: 'ri', 0x61: 'li' };
const IC = ['k', 'kh', 'g', 'gh', 'ng', 'ch', 'chh', 'j', 'jh', 'ny', 't', 'th', 'd', 'dh', 'n', 't', 'th', 'd', 'dh', 'n', 'n', 'p', 'ph', 'b', 'bh', 'm', 'y', 'r', 'r', 'l', 'l', 'l', 'v', 'sh', 'sh', 's', 'h']; // 0x15..0x39
const IM = { 0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x44: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au', 0x57: 'au', 0x62: 'li', 0x63: 'li' };
const NUKTA = { k: 'q', kh: 'kh', g: 'gh', j: 'z', d: 'r', dh: 'rh', ph: 'f', y: 'y' };
const PRE = { 0x58: 'q', 0x59: 'kh', 0x5a: 'gh', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y' };
const SCHWA_DROP = new Set(['hi', 'pa', 'gu', 'bn']);
function indic(text, lang) {
  const base = INDIC_BASE[lang];
  return text.replace(/[\p{L}\p{M}]+/gu, word => {
    const syl = []; // { c: consonant, v: vowel or null (inherent), dead }
    let addak = false;
    for (const ch of word) {
      const o = ch.codePointAt(0) - base;
      if (o < 0 || o > 0x7f) { syl.push({ c: ch, v: '', raw: true }); continue; }
      if (lang === 'pa' && o === 0x71) { addak = true; continue; }                         // ੱ doubles the next consonant
      if (o >= 0x15 && o <= 0x39 || PRE[o] || (lang === 'bn' && (o === 0x5c || o === 0x5d || o === 0x5f)) || (lang === 'ml' && o >= 0x7a && o <= 0x7f)) {
        let c = PRE[o] || IC[o - 0x15] || '';
        if (lang === 'bn' && o === 0x5f) c = 'y';
        if (lang === 'ml' && o >= 0x7a) { syl.push({ c: ['n', 'n', 'r', 'l', 'l', 'k'][o - 0x7a], v: '', dead: true }); continue; }
        if (addak) { c = c[0] + c; addak = false; }
        syl.push({ c, v: null });
        continue;
      }
      const last = syl[syl.length - 1];
      if (o === 0x3c && last) { last.c = NUKTA[last.c] ?? last.c; continue; }              // nukta
      if (IM[o] && last && last.v === null) { last.v = IM[o]; continue; }
      if (o === 0x4d && last) { last.v = ''; last.dead = true; continue; }                  // virama
      if (IV[o]) { syl.push({ c: '', v: IV[o] }); continue; }
      if (o === 0x01 || o === 0x02 || (lang === 'pa' && o === 0x70)) { if (last) last.nasal = true; continue; } // anusvara, candrabindu, tippi
      if (o === 0x03) { if (last) last.tail = 'h'; continue; }                               // visarga
      if (lang === 'bn' && o === 0x4e) { syl.push({ c: 't', v: '', dead: true }); continue; } // ৎ
      if (o >= 0x66 && o <= 0x6f) { syl.push({ c: String(o - 0x66), v: '', raw: true }); continue; }
      if (o === 0x64 || o === 0x65) { syl.push({ c: '.', v: '', raw: true }); continue; }
    }
    // Hindi-like languages do not say the inherent "a" at the end of a word, nor in the middle of V C a C V
    if (SCHWA_DROP.has(lang)) {
      const inh = i => syl[i] && syl[i].v === null && syl[i].c;
      const last = syl.length - 1;
      if (last > 0 && inh(last)) syl[last].v = '';
      for (let i = 1; i < last; i++) if (inh(i) && syl[i - 1].v !== '' && syl[i + 1]?.c && syl[i + 1].v !== null && syl[i + 1].v !== '') syl[i].v = '';
    }
    let out = '';
    for (const x of syl) {
      out += x.c + (x.v === null ? 'a' : x.v);
      if (x.nasal) out += 'n';
      if (x.tail) out += x.tail;
    }
    return out;
  });
}

// ---------- Thai (RTGS) ----------
const TH_I = { ก: 'k', ข: 'kh', ฃ: 'kh', ค: 'kh', ฅ: 'kh', ฆ: 'kh', ง: 'ng', จ: 'ch', ฉ: 'ch', ช: 'ch', ซ: 's', ฌ: 'ch', ญ: 'y', ฎ: 'd', ฏ: 't', ฐ: 'th', ฑ: 'th', ฒ: 'th', ณ: 'n', ด: 'd', ต: 't', ถ: 'th', ท: 'th', ธ: 'th', น: 'n', บ: 'b', ป: 'p', ผ: 'ph', ฝ: 'f', พ: 'ph', ฟ: 'f', ภ: 'ph', ม: 'm', ย: 'y', ร: 'r', ล: 'l', ว: 'w', ศ: 's', ษ: 's', ส: 's', ห: 'h', ฬ: 'l', อ: '', ฮ: 'h' };
const TH_F = { ก: 'k', ข: 'k', ค: 'k', ฆ: 'k', ง: 'ng', จ: 't', ช: 't', ซ: 't', ฌ: 't', ญ: 'n', ฎ: 't', ฏ: 't', ฐ: 't', ฑ: 't', ฒ: 't', ณ: 'n', ด: 't', ต: 't', ถ: 't', ท: 't', ธ: 't', น: 'n', บ: 'p', ป: 'p', พ: 'p', ฟ: 'p', ภ: 'p', ม: 'm', ย: 'i', ร: 'n', ล: 'n', ว: 'o', ศ: 't', ษ: 't', ส: 't', ฬ: 'n' };
const TH_CONS = /[ก-ฮ]/;
const TH_LEAD = /[เแโใไ]/;
function thaiWord(w) {
  w = w.replace(/[่-๋็]/g, '').replace(/[ก-ฮ][ิุ]?์/g, '');            // tone marks, mai taikhu; letters silenced by ์
  let out = '';
  let i = 0;
  while (i < w.length) {
    const c = w[i];
    if (!/[฀-๿]/.test(c)) { out += c; i++; continue; }
    if (c === 'ฤ') { out += 'rue'; i++; continue; }
    let lead = '';
    if (TH_LEAD.test(c)) { lead = c; i++; }
    // initial consonant, with a silent ห or อ in front of a sonorant, or a cluster with ร ล ว
    let ini = '';
    if (TH_CONS.test(w[i])) {
      if ((w[i] === 'ห' && /[งญนมยรลว]/.test(w[i + 1] || '')) || (w[i] === 'อ' && w[i + 1] === 'ย')) i++;
      ini = TH_I[w[i]] ?? '';
      const nx = w[i + 1];
      i++;
      if (nx && /[รลว]/.test(nx) && /[กขคปผพตท]/.test(w[i - 1]) && !/[ะ-ฺเ-ไ็]/.test(nx)) {
        const after = w[i + 1];
        if (after && !TH_CONS.test(after) || !after || TH_CONS.test(after)) { ini += TH_I[nx]; i++; }
      }
    }
    // vowel signs after the consonant
    let v = '';
    const take = re => { const m = w.slice(i).match(re); if (m) { i += m[0].length; return m[0]; } return ''; };
    const post = take(/^(ั|ะ|า|ำ|ิ|ี|ึ|ื|ุ|ู|อ|ว|ย)*/);
    if (lead === 'เ') v = /ีย/.test(post) ? 'ia' : /ือ/.test(post) ? 'uea' : post.includes('า') ? 'ao' : post.includes('อ') ? 'oe' : post.includes('ิ') ? 'oe' : 'e';
    else if (lead === 'แ') v = 'ae';
    else if (lead === 'โ') v = 'o';
    else if (lead === 'ใ' || lead === 'ไ') v = 'ai';
    else if (/^ัว/.test(post) || post === 'ว' && !TH_CONS.test(w[i] || '')) v = 'ua';
    else if (post.includes('ำ')) v = 'am';
    else if (/[ึื]/.test(post)) v = 'ue';
    else if (/[ิี]/.test(post)) v = 'i';
    else if (/[ุู]/.test(post)) v = 'u';
    else if (/[ัะา]/.test(post)) v = 'a';
    else if (post.includes('อ')) v = 'o';
    const tailY = /ย$/.test(post) && v !== 'ia' && v !== 'ai', tailW = /ว$/.test(post) && v !== 'ua';
    // final consonant (not when it starts the next syllable with its own vowel)
    let fin = '';
    const f = w[i];
    if (f && TH_CONS.test(f) && TH_F[f] !== undefined) {
      const after = w[i + 1];
      const opens = after && (/[ะ-ู]/.test(after) || after === 'อ' && !TH_CONS.test(w[i + 2] || ''));
      if (!opens && !(lead && after && TH_LEAD.test(after) === false && /[ะ-ู]/.test(after))) { fin = TH_F[f]; i++; }
    }
    if (!v) v = fin ? 'o' : 'a';                                                                 // no written vowel: o between consonants, a when open
    if (tailY) v += 'i'; if (tailW) v += 'o';
    out += ini + v + fin;
  }
  return out;
}
function thai(text) {
  if (typeof Intl === 'undefined' || !Intl.Segmenter) return text.replace(/[฀-๿]+/g, thaiWord);
  const seg = new Intl.Segmenter('th', { granularity: 'word' });
  const parts = [];
  for (const s of seg.segment(text)) parts.push(/[฀-๿]/.test(s.segment) ? thaiWord(s.segment) : s.segment);
  // words the script runs together get a space between them
  return parts.reduce((a, p) => (a && /[a-z]$/.test(a) && /^[a-z]/.test(p) ? `${a} ${p}` : a + p), '');
}

// ---------- Armenian, Georgian ----------
const HY = { ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'y', թ: 't', ժ: 'zh', ի: 'i', լ: 'l', խ: 'kh', ծ: 'ts', կ: 'k', հ: 'h', ձ: 'dz', ղ: 'gh', ճ: 'ch', մ: 'm', յ: 'y', ն: 'n', շ: 'sh', ո: 'o', չ: 'ch', պ: 'p', ջ: 'j', ռ: 'r', ս: 's', վ: 'v', տ: 't', ր: 'r', ց: 'ts', ւ: 'v', փ: 'p', ք: 'k', և: 'ev', օ: 'o', ֆ: 'f' };
function armenian(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i], lo = c.toLowerCase(), start = !isLetter(text[i - 1]);
    if (lo === 'ո' && text[i + 1]?.toLowerCase() === 'ւ') { out += cap('u', c); i++; continue; }
    let r = HY[lo];
    if (r === undefined) { out += c; continue; }
    if (start && lo === 'ե') r = 'ye';
    if (start && lo === 'ո') r = 'vo';
    out += cap(r, c);
  }
  return out;
}
const KA = { ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h' };
const georgian = text => [...text].map(c => KA[c] ?? c).join('');

// ---------- entry ----------
// One line in, one line of Latin letters out. Unknown languages come back unchanged.
export function transliterate(line, lang) {
  if (!line) return '';
  if (CYR[lang]) return cyrillic(line, lang);
  if (lang === 'el') return greek(line);
  if (lang === 'ar' || lang === 'fa' || lang === 'ur') return arabic(line);
  if (lang === 'he') return hebrew(line);
  if (INDIC_BASE[lang]) return indic(line, lang);
  if (lang === 'th') return thai(line);
  if (lang === 'hy') return armenian(line);
  if (lang === 'ka') return georgian(line);
  return line;
}
export const RULE_LANGS = ['ru', 'uk', 'be', 'bg', 'sr', 'mk', 'el', 'ar', 'fa', 'ur', 'he', 'hi', 'bn', 'pa', 'gu', 'or', 'ta', 'te', 'kn', 'ml', 'th', 'hy', 'ka'];

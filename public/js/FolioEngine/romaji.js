// Folio Engine, romanisation. Japanese -> romaji (Hepburn), Korean -> Revised Romanization.
// Kana and Hangul are converted with small tables. Kanji need a reading dictionary:
// kuromoji and its dictionary ship with the app (about 18 MB), are read once and kept
// in their own cache, so romaji works offline from then on.
const KUROMOJI = '/vendor/kuromoji';
export const DICT_FILES = ['base', 'cc', 'check', 'tid', 'tid_map', 'tid_pos', 'unk', 'unk_char', 'unk_compat', 'unk_invoke', 'unk_map', 'unk_pos']
  .map(n => `${KUROMOJI}/dict/${n}.dat.gz`);
export const DICT_CACHE = 'folio-dict-v1';

export function lyricLang(text) {
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/[가-힣]/.test(text)) return 'ko';
  return null;
}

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
export const dictionaryLoaded = () => !!ready;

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

const PARTICLE = { は: 'wa', へ: 'e', を: 'o' };
function japaneseLine(t, line) {
  const parts = [];
  for (const tk of t.tokenize(line)) {
    const surf = tk.surface_form;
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
  if (/[\u4e00-\u9fff]/.test(text)) return ready ? japaneseLine(ready, text) : (/[\u3040-\u30ff]/.test(text) ? kanaToRomaji(text) : '');
  if (/[\u3040-\u30ff]/.test(text)) return kanaToRomaji(text);
  return '';
}

// ---------- entry ----------
// Returns one romanised string per lyric line. Throws only if a needed dictionary cannot load.
export async function romanize(lines, lang) {
  if (lang === 'ko') return lines.map(hangulToRoman);
  if (lang === 'ja') {
    if (!lines.some(l => /[一-鿿]/.test(l))) return lines.map(kanaToRomaji);
    const t = await loadTokenizer();
    return lines.map(l => japaneseLine(t, l));
  }
  return lines.map(() => '');
}

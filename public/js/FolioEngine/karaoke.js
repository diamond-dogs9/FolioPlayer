// Folio Engine, ImLyrics: when each word of a synced line is sung.
// Lyrics with word times (enhanced LRC, "<01:02.30>word") are followed exactly. Most lyrics only time
// whole lines, so the words are spread over the line by how long each takes to say: vowel groups for
// Latin letters, one beat per kana or Han character. The estimate is pinned to the start of each line,
// so an error never carries into the next one.

const SMALL_KANA = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶー]/g;
const LATIN = /\p{Script=Latin}/u;
const BEATS_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

function weight(w) {
  if (!/[\p{L}\p{N}]/u.test(w)) return 0;
  if (BEATS_CJK.test(w)) return Math.max(1, [...w.replace(SMALL_KANA, '')].filter(c => /[\p{L}\p{N}]/u.test(c)).length);
  if (LATIN.test(w)) return Math.max(1, (w.toLowerCase().match(/[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿæœ]+/g) || []).length);
  return Math.max(1, Math.round([...w].length / 3));
}

// A line as words, each with the spaces that follow it. Joined back, they are the line exactly.
// Marks belong to the word they touch, so they light with it: "(oh," lights with "oh", and "?" with the
// word before it. A mark after a space opens the next word, like "(" or "¿"; at the very end it closes the last one.
let seg = null, segLang = '';
function pieces(text, lang) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    if (!seg || segLang !== lang) { try { seg = new Intl.Segmenter(lang || undefined, { granularity: 'word' }); } catch { seg = new Intl.Segmenter(undefined, { granularity: 'word' }); } segLang = lang; }
    return [...seg.segment(text)].map(s => ({ s: s.segment, word: !!s.isWordLike }));
  }
  return [...text.matchAll(/[\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+/gu)].map(m => ({ s: m[0], word: /[\p{L}\p{N}]/u.test(m[0]) }));
}
export function tokenize(text, lang) {
  const out = [];
  let lead = '';
  for (const p of pieces(text, lang)) {
    if (p.word) { out.push({ text: lead + p.s, tail: '' }); lead = ''; continue; }
    for (const part of p.s.split(/(\s+)/).filter(Boolean)) {
      const last = out[out.length - 1];
      if (/^\s+$/.test(part)) { if (lead) lead += part; else if (last) last.tail += part; else lead += part; }
      else if (last && !last.tail && !lead) last.text += part; // touching the word before: it closes that word
      else lead += part; // after a space: it opens the next word
    }
  }
  if (lead) {
    const last = out[out.length - 1];
    if (last) { last.text += last.tail + lead.trimEnd(); last.tail = lead.slice(lead.trimEnd().length); }
    else out.push({ text: lead, tail: '' });
  }
  return out;
}

// For each line, its words with start and end times (seconds), or null for lines that are not sung
export function wordTimes(lines, lang) {
  return lines.map((l, i) => {
    if (!l.text || l.text === '· · ·') return null;
    const next = lines[i + 1]?.t ?? l.t + 6;
    const gap = Math.max(0.3, next - l.t);
    const toks = tokenize(l.text, lang);
    if (!toks.length) return null;
    // exact times from the file: match the timed words to the line's words in order
    if (l.words?.length) {
      const w = l.words;
      let k = 0;
      const times = toks.map(tk => {
        const s = w[Math.min(k, w.length - 1)].t;
        const own = w[Math.min(k, w.length - 1)].text.trim();
        if (own && (tk.text.includes(own) || own.includes(tk.text))) k++;
        return s;
      });
      return toks.map((tk, j) => ({ ...tk, s: times[j], e: j + 1 < toks.length ? Math.max(times[j] + 0.08, times[j + 1]) : Math.min(next, times[j] + 1.2) }));
    }
    const ws = toks.map(t => weight(t.text));
    const total = ws.reduce((a, b) => a + b, 0) || 1;
    // a line is usually sung over most of the time until the next one; after a long gap, about a third
    // of a second a beat, so the last words do not crawl through an instrumental break
    const sung = gap <= 7 ? gap * 0.88 : Math.min(gap * 0.88, total * 0.32 + 1.2);
    const per = sung / total;
    let at = l.t;
    return toks.map((tk, j) => { const s = at; at += ws[j] * per; return { ...tk, s, e: Math.max(s + 0.05, at) }; });
  });
}

const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// How lit (b) and how raised (l) a word is at a time, both 0..1 and continuous: a word brightens as it
// is sung and rises with it, then settles back while staying bright. Nothing switches from one frame to the next.
export function wordState(w, time) {
  const rise = Math.max(0.22, Math.min(0.6, w.e - w.s));
  const b = smooth((time - (w.s - 0.08)) / rise);
  const l = b * (1 - smooth((time - w.e) / 0.55));
  return [b, l];
}

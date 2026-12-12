// Folio Engine, lyric translation with the browser's own on-device translator
// (Chrome 138+ and Edge 148+ on computers). Nothing is sent to a server: the language pack is
// downloaded once by the browser, then translation works offline. Not available on phones.
export const TARGETS = { en: 'English', id: 'Indonesian' };
export const translatorSupported = () => typeof self !== 'undefined' && 'Translator' in self;

// Folio's own language codes are already BCP 47 for every script it knows; Latin-script lyrics are
// asked of the browser's language detector, if it has one.
async function sourceOf(text, hint) {
  if (hint) return hint === 'fa' ? 'fa' : hint;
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

// 'ready' | 'download' | 'same' | 'unsupported'
export async function translationState(text, hint, target) {
  if (!translatorSupported()) return { state: 'unsupported' };
  const source = await sourceOf(text, hint);
  if (source.split('-')[0] === target) return { state: 'same', source };
  try {
    const a = await self.Translator.availability({ sourceLanguage: source, targetLanguage: target });
    return { state: a === 'available' ? 'ready' : a === 'unavailable' ? 'unsupported' : 'download', source };
  } catch { return { state: 'unsupported', source }; }
}

const cache = new Map(); // `${source}>${target}\n${line}` -> translation
const translators = new Map();
// Call from a click: the first use of a language pair downloads it, which the browser allows only after a gesture.
export async function translateLines(lines, source, target, onProgress) {
  const key = `${source}>${target}`;
  let tr = translators.get(key);
  if (!tr) {
    tr = await self.Translator.create({
      sourceLanguage: source, targetLanguage: target,
      monitor(m) { m.addEventListener('downloadprogress', e => onProgress?.(e.loaded)); },
    });
    translators.set(key, tr);
  }
  const out = [];
  for (const l of lines) {
    const t = l.trim();
    if (!t) { out.push(''); continue; }
    const ck = key + '\n' + t;
    if (!cache.has(ck)) cache.set(ck, await tr.translate(t));
    out.push(cache.get(ck));
  }
  return out;
}

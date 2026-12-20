// Folio Engine M (Android): lyric translation with Google ML Kit, on the phone.
// The phone's WebView has no Translator or LanguageDetector of its own, so these two are provided here,
// shaped like the browser's (the same calls translate.js makes on a computer), and answered by the
// FolioTranslate plugin. The words never leave the phone; a language model is downloaded once.
import { NATIVE } from './music.js';

const plugin = () => window.Capacitor?.Plugins?.FolioTranslate;

export function installTranslator() {
  // on the phone the plugin always answers, even if a future WebView brings a Translator of its own
  if (!NATIVE || !plugin()) return;
  const P = plugin();
  const put = (name, value) => Object.defineProperty(self, name, { value, configurable: true, writable: true });
  put('Translator', {
    async availability({ sourceLanguage, targetLanguage }) {
      try { return (await P.availability({ source: sourceLanguage, target: targetLanguage })).state; } catch { return 'unavailable'; }
    },
    async create({ sourceLanguage, targetLanguage, monitor } = {}) {
      // the model has no progress to report: the start and the end of a real download are told, as the
      // browser's would; a language already on the phone reports nothing
      const target = new EventTarget();
      try { monitor?.(target); } catch { /* the page's own listener */ }
      let need = true;
      try { need = (await P.availability({ source: sourceLanguage, target: targetLanguage })).state !== 'available'; } catch { /* assume it downloads */ }
      if (need) target.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0 }));
      await P.prepare({ source: sourceLanguage, target: targetLanguage });
      if (need) target.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 1 }));
      return {
        async translate(text) { return (await P.translate({ source: sourceLanguage, target: targetLanguage, text: String(text) })).text; },
        destroy() {},
      };
    },
  });
  put('LanguageDetector', {
    async availability() { return 'available'; },   // the identifier comes with the app
    async create() {
      return {
        async detect(text) {
          const { languages } = await P.identify({ text: String(text) });
          return languages.map(l => ({ detectedLanguage: l.lang, confidence: l.confidence }));
        },
        destroy() {},
      };
    },
  });
}

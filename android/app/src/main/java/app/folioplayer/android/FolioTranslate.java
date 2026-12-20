package app.folioplayer.android;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.nl.languageid.IdentifiedLanguage;
import com.google.mlkit.nl.languageid.LanguageIdentification;
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions;
import com.google.mlkit.nl.languageid.LanguageIdentifier;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Lyric translation on the phone, with Google ML Kit. Everything runs on this device: the words never
 * leave it. A language model (about 30 MB) is downloaded once from Google, then works offline.
 * The page sees it as the browser's Translator and LanguageDetector (see FolioEngineM/translate.js),
 * so the same translation code serves computers and phones.
 */
@CapacitorPlugin(name = "FolioTranslate")
public class FolioTranslate extends Plugin {
    private final Map<String, Translator> open = new HashMap<>();   // one translator per pair, kept while in use
    private final Set<String> busy = new HashSet<>();               // pairs downloading now
    private final RemoteModelManager models = RemoteModelManager.getInstance();
    private LanguageIdentifier identifier;

    private static String code(String l) {
        if (l == null) return null;
        String b = l.toLowerCase().split("-")[0];
        if (b.equals("in")) b = "id";
        String c = TranslateLanguage.fromLanguageTag(b);
        return c;
    }
    private SharedPreferences prefs() { return getContext().getSharedPreferences("folio.translate", Context.MODE_PRIVATE); }

    /** 'available' | 'downloadable' | 'downloading' | 'unavailable', as the browser's Translator answers */
    @PluginMethod
    public void availability(PluginCall call) {
        String s = code(call.getString("source")), t = code(call.getString("target"));
        JSObject r = new JSObject();
        if (s == null || t == null || s.equals(t)) { r.put("state", "unavailable"); call.resolve(r); return; }
        String pair = s + ">" + t;
        if (busy.contains(pair)) { r.put("state", "downloading"); call.resolve(r); return; }
        models.getDownloadedModels(TranslateRemoteModel.class).addOnSuccessListener(got -> {
            Set<String> have = new HashSet<>();
            for (TranslateRemoteModel m : got) have.add(m.getLanguage());
            boolean ready = (s.equals(TranslateLanguage.ENGLISH) || have.contains(s)) && (t.equals(TranslateLanguage.ENGLISH) || have.contains(t))
                && (have.contains(TranslateLanguage.ENGLISH) || prefs().getBoolean(pair, false));
            r.put("state", ready ? "available" : "downloadable");
            call.resolve(r);
        }).addOnFailureListener(e -> { r.put("state", "downloadable"); call.resolve(r); });
    }

    private Translator translator(String s, String t) {
        String pair = s + ">" + t;
        Translator tr = open.get(pair);
        if (tr == null) {
            tr = Translation.getClient(new TranslatorOptions.Builder().setSourceLanguage(s).setTargetLanguage(t).build());
            open.put(pair, tr);
        }
        return tr;
    }

    /** Gets the pair ready, downloading its models if they are not on the phone yet (any network) */
    @PluginMethod
    public void prepare(PluginCall call) {
        String s = code(call.getString("source")), t = code(call.getString("target"));
        if (s == null || t == null || s.equals(t)) { call.reject("This pair cannot be translated"); return; }
        String pair = s + ">" + t;
        busy.add(pair);
        translator(s, t).downloadModelIfNeeded(new DownloadConditions.Builder().build())
            .addOnSuccessListener(v -> { busy.remove(pair); prefs().edit().putBoolean(pair, true).apply(); call.resolve(); })
            .addOnFailureListener(e -> { busy.remove(pair); call.reject("The language model could not be downloaded", e); });
    }

    @PluginMethod
    public void translate(PluginCall call) {
        String s = code(call.getString("source")), t = code(call.getString("target"));
        String text = call.getString("text", "");
        if (s == null || t == null) { call.reject("This pair cannot be translated"); return; }
        translator(s, t).translate(text)
            .addOnSuccessListener(out -> { JSObject r = new JSObject(); r.put("text", out); call.resolve(r); })
            .addOnFailureListener(e -> call.reject("Translation failed", e));
    }

    /** The song's possible languages, most likely first, from the on-phone language identifier */
    @PluginMethod
    public void identify(PluginCall call) {
        if (identifier == null) identifier = LanguageIdentification.getClient(new LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.3f).build());
        identifier.identifyPossibleLanguages(call.getString("text", "")).addOnSuccessListener((List<IdentifiedLanguage> got) -> {
            JSArray list = new JSArray();
            for (IdentifiedLanguage l : got) { JSObject o = new JSObject(); o.put("lang", l.getLanguageTag()); o.put("confidence", l.getConfidence()); list.put(o); }
            JSObject r = new JSObject(); r.put("languages", list); call.resolve(r);
        }).addOnFailureListener(e -> call.reject("Language not identified", e));
    }

    /** Frees the translators (their models stay on the phone) */
    @PluginMethod
    public void release(PluginCall call) {
        for (Translator tr : open.values()) tr.close();
        open.clear();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (Translator tr : open.values()) tr.close();
        open.clear();
        if (identifier != null) identifier.close();
    }

    // How much the translator's model folder (and the cache, where downloads may wait) holds now, so the
    // page can show a download growing. ML Kit itself reports no progress.
    @PluginMethod
    public void downloadedBytes(PluginCall call) {
        java.io.File models = new java.io.File(getContext().getNoBackupFilesDir(), "com.google.mlkit.translate.models");
        JSObject out = new JSObject();
        out.put("bytes", size(models) + size(getContext().getCacheDir()));
        call.resolve(out);
    }

    private static long size(java.io.File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long s = 0;
        java.io.File[] kids = f.listFiles();
        if (kids != null) for (java.io.File k : kids) s += size(k);
        return s;
    }
}

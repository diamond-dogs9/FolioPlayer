package app.folioplayer.android;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Settings › Folio Engine › Storage: what FolioPlayer keeps in its own folder on the phone, folder by
 * folder, so a growing size can be traced to its source. It only reads sizes; it changes nothing.
 */
@CapacitorPlugin(name = "FolioStorage")
public class FolioStorage extends Plugin {

    @PluginMethod
    public void usage(PluginCall call) {
        getBridge().execute(() -> {
            File root = getContext().getDataDir();
            List<Object[]> rows = new ArrayList<>();
            long total = walk(root, root, 0, rows);
            rows.sort((a, b) -> Long.compare((long) b[1], (long) a[1]));
            JSArray list = new JSArray();
            for (Object[] r : rows) {
                if ((long) r[1] < 512 * 1024 || list.length() >= 40) continue;
                JSObject o = new JSObject();
                o.put("path", r[0]);
                o.put("bytes", r[1]);
                list.put(o);
            }
            JSObject out = new JSObject();
            out.put("total", total);
            out.put("cache", size(getContext().getCacheDir()));
            out.put("folders", list);
            call.resolve(out);
        });
    }

    // the size of every folder down to four levels, each counted with everything inside it
    private long walk(File root, File dir, int depth, List<Object[]> rows) {
        long sum = 0;
        File[] kids = dir.listFiles();
        if (kids == null) return 0;
        for (File k : kids) {
            if (k.isDirectory()) sum += depth < 4 ? walk(root, k, depth + 1, rows) : size(k);
            else sum += k.length();
        }
        if (depth > 0) rows.add(new Object[] { root.toURI().relativize(dir.toURI()).getPath(), sum });
        return sum;
    }

    private long size(File f) {
        if (f == null) return 0;
        if (f.isFile()) return f.length();
        long s = 0;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) s += size(k);
        return s;
    }
}

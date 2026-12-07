package app.folioplayer.android;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Lists the music on the phone through MediaStore. Read-only: the app never writes,
 * moves or deletes anything. File bytes are served by FolioWebViewClient.
 */
@CapacitorPlugin(
    name = "FolioMusic",
    permissions = {
        @Permission(alias = FolioMusicPlugin.AUDIO, strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = FolioMusicPlugin.STORAGE, strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class FolioMusicPlugin extends Plugin {

    static final String AUDIO = "audio";
    static final String STORAGE = "storage";

    private String alias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? AUDIO : STORAGE;
    }

    private String state() {
        PermissionState s = getPermissionState(alias());
        return s == PermissionState.GRANTED ? "granted" : s == PermissionState.DENIED ? "denied" : "prompt";
    }

    @PluginMethod
    public void access(PluginCall call) {
        JSObject r = new JSObject();
        r.put("state", state());
        call.resolve(r);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if ("granted".equals(state())) {
            access(call);
            return;
        }
        requestPermissionForAlias(alias(), call, "accessResult");
    }

    @PermissionCallback
    private void accessResult(PluginCall call) {
        access(call);
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (!"granted".equals(state())) {
            call.reject("No permission to read music", "DENIED");
            return;
        }
        getBridge().execute(() -> {
            try {
                call.resolve(query());
            } catch (Exception e) {
                call.reject("Could not read the music library", "FAILED", e);
            }
        });
    }

    private JSObject query() {
        ContentResolver cr = getContext().getContentResolver();
        Uri uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        String folderColumn = modern ? MediaStore.Audio.Media.RELATIVE_PATH : MediaStore.Audio.Media.DATA;
        String[] cols = {
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.DATE_MODIFIED,
            MediaStore.Audio.Media.MIME_TYPE,
            folderColumn
        };
        // Music only: leaves out ringtones, alarms, notifications and voice recordings
        String where = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.Audio.Media.SIZE + " > 0";
        JSArray items = new JSArray();
        try (Cursor c = cr.query(uri, cols, where, null, null)) {
            if (c != null) {
                while (c.moveToNext()) {
                    String folder = c.getString(5);
                    if (folder == null) folder = "";
                    if (!modern) {
                        // DATA is the full path on old Android: keep the part under the storage root
                        int slash = folder.lastIndexOf('/');
                        folder = slash > 0 ? folder.substring(0, slash + 1) : "";
                        folder = folder.replaceFirst("^/storage/emulated/\\d+/", "").replaceFirst("^/storage/[^/]+/", "");
                    }
                    JSObject o = new JSObject();
                    o.put("id", c.getLong(0));
                    o.put("name", c.getString(1));
                    o.put("size", c.getLong(2));
                    o.put("mtime", c.getLong(3) * 1000L);
                    o.put("mime", c.getString(4));
                    o.put("folder", folder);
                    items.put(o);
                }
            }
        }
        JSObject r = new JSObject();
        r.put("items", items);
        return r;
    }
}

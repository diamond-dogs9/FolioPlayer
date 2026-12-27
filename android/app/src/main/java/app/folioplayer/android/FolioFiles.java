package app.folioplayer.android;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.provider.MediaStore;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.util.Base64;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.CRC32;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Writes tags, covers and lyrics into songs, and deletes songs, only ever the ones the person allowed.
 * On Android 11 and later that is Android's own dialog, asked for exactly these songs; before that it is
 * the storage permission, asked for the first time something is saved.
 *
 * A change is prepared in Folio's own folder first (the journal): what goes where, and the bytes. Only when
 * all of it is safely on disk is the song touched. If the phone stops halfway, the journal still holds
 * everything and the change is finished the next time. The result is read back and compared before the
 * journal is thrown away.
 */
@CapacitorPlugin(
    name = "FolioFiles",
    permissions = { @Permission(alias = FolioFiles.WRITE, strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class FolioFiles extends Plugin {

    static final String WRITE = "write";
    private static final long MAX = 4L * 1024 * 1024 * 1024;
    private static final int BUFFER = 256 * 1024;

    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> new Thread(r, "folio-files"));
    private ActivityResultLauncher<IntentSenderRequest> dialog;
    private PluginCall asking;      // the call waiting for Android's dialog
    private boolean deleting;

    // the change being prepared; used on the worker thread only
    private long id = -1, size;
    private RandomAccessFile stage;
    private ParcelFileDescriptor source;
    private JSONArray ranges;

    @Override
    public void load() {
        dialog = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = asking;
            asking = null;
            if (call == null) return;
            JSObject r = new JSObject();
            r.put(deleting ? "removed" : "granted", result.getResultCode() == Activity.RESULT_OK);
            call.resolve(r);
        });
    }

    private static Uri uri(long id) {
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
    }

    private static List<Uri> uris(PluginCall call) {
        JSArray a = call.getArray("ids", new JSArray());
        List<Uri> out = new ArrayList<>();
        for (int i = 0; i < a.length() && out.size() < 2000; i++) {
            String s = a.optString(i, "");
            if (FolioPlaybackService.isMediaId(s)) out.add(uri(Long.parseLong(s)));
        }
        return out;
    }

    private boolean may(Uri u) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return getPermissionState(WRITE) == PermissionState.GRANTED;
        return getContext().checkUriPermission(u, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED;
    }

    private static void answer(PluginCall call, String key, boolean yes) {
        JSObject r = new JSObject();
        r.put(key, yes);
        call.resolve(r);
    }

    @PluginMethod
    public void access(PluginCall call) {
        List<Uri> list = uris(call);
        boolean ok = !list.isEmpty();
        for (Uri u : list) ok &= may(u);
        answer(call, "granted", ok);
    }

    @PluginMethod
    public void request(PluginCall call) {
        List<Uri> need = new ArrayList<>();
        for (Uri u : uris(call)) if (!may(u)) need.add(u);
        if (need.isEmpty()) { answer(call, "granted", true); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) { requestPermissionForAlias(WRITE, call, "writeResult"); return; }
        ask(call, MediaStore.createWriteRequest(getContext().getContentResolver(), need), false);
    }

    @PermissionCallback
    private void writeResult(PluginCall call) {
        boolean ok = getPermissionState(WRITE) == PermissionState.GRANTED;
        if (call.getMethodName().equals("remove")) { if (ok) removeNow(call); else answer(call, "removed", false); }
        else answer(call, "granted", ok);
    }

    private void ask(PluginCall call, PendingIntent intent, boolean delete) {
        getActivity().runOnUiThread(() -> {
            if (asking != null) { call.reject("Another question is open", "BUSY"); return; }
            asking = call;
            deleting = delete;
            try {
                dialog.launch(new IntentSenderRequest.Builder(intent.getIntentSender()).build());
            } catch (Exception e) {
                asking = null;
                call.reject("Android could not ask", "FAILED", e);
            }
        });
    }

    // ---------- deleting ----------
    @PluginMethod
    public void remove(PluginCall call) {
        long n = songId(call);
        if (n < 0) { call.reject("No song", "BAD"); return; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ask(call, MediaStore.createDeleteRequest(getContext().getContentResolver(), List.of(uri(n))), true);
        } else if (getPermissionState(WRITE) == PermissionState.GRANTED) removeNow(call);
        else requestPermissionForAlias(WRITE, call, "writeResult");
    }

    private void removeNow(PluginCall call) {
        worker.execute(() -> {
            Uri u = uri(songId(call));
            try {
                String path = path(u);
                boolean gone = path != null && new File(path).delete();
                int rows = getContext().getContentResolver().delete(u, null, null);
                answer(call, "removed", gone || (rows > 0 && (path == null || !new File(path).exists())));
            } catch (Exception e) {
                call.reject("Could not delete the song", "FAILED", e);
            }
        });
    }

    private static long songId(PluginCall call) {
        String s = String.valueOf(call.getData().opt("id"));
        return FolioPlaybackService.isMediaId(s) ? Long.parseLong(s) : -1;
    }

    // ---------- preparing a change ----------
    private File dir() { return new File(getContext().getFilesDir(), "pending"); }
    private File data(long n) { return new File(dir(), n + ".new"); }
    private File note(long n) { return new File(dir(), n + ".json"); }

    private interface Job { void run() throws Exception; }
    private static final class Changed extends IOException { Changed() { super("The song changed in the meantime"); } }
    private static final class NoSpace extends IOException { NoSpace() { super("Not enough free space"); } }

    private void work(PluginCall call, Job job) {
        worker.execute(() -> {
            try {
                job.run();
            } catch (NoSpace e) {
                drop();
                call.reject(e.getMessage(), "NO_SPACE", e);
            } catch (Exception e) {
                drop();
                call.reject("The song could not be changed", reason(e), e);
            }
        });
    }

    // A short name for what went wrong, shown in the note: EACCES, EROFS, SecurityException...
    private static String reason(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof Changed) return "CHANGED";
            if (t instanceof ErrnoException) return OsConstants.errnoName(((ErrnoException) t).errno);
        }
        return e.getClass() == IOException.class ? "FAILED" : e.getClass().getSimpleName();
    }

    private void drop() {
        try { if (stage != null) stage.close(); } catch (IOException ignored) { }
        try { if (source != null) source.close(); } catch (IOException ignored) { }
        stage = null;
        source = null;
        // a change whose journal is complete is kept: it is finished later
        if (id >= 0 && !note(id).exists()) data(id).delete();
        id = -1;
    }

    @PluginMethod
    public void begin(PluginCall call) {
        long n = songId(call), s = Args.num(call, "size", -1), from = Args.num(call, "from", -1);
        work(call, () -> {
            drop();
            if (n < 0 || s <= 0 || s > MAX) throw new IOException("bad song");
            dir().mkdirs();
            if (note(n).exists()) throw new IOException("an earlier change is unfinished");   // finish() comes first
            source = getContext().getContentResolver().openFileDescriptor(uri(n), "r");
            if (source == null) throw new IOException("no file");
            // the change was worked out for a file of exactly this size; for any other it would cut or garble the song
            if (source.getStatSize() != from) { source.close(); source = null; throw new Changed(); }
            stage = new RandomAccessFile(data(n), "rw");
            stage.setLength(0);
            ranges = new JSONArray();
            id = n;
            size = s;
            call.resolve();
        });
    }

    private void range(long at, long len) throws Exception {
        if (id < 0 || at < 0 || len <= 0 || at + len > size) throw new IOException("bad range");
        if (dir().getUsableSpace() < len + 32L * 1024 * 1024) throw new NoSpace();
        ranges.put(new JSONObject().put("at", at).put("len", len));
    }

    @PluginMethod
    public void bytes(PluginCall call) {
        long at = Args.num(call, "at", -1);
        String b64 = call.getString("data", "");
        work(call, () -> {
            byte[] b = Base64.decode(b64, Base64.NO_WRAP);
            range(at, b.length);
            stage.write(b);
            call.resolve();
        });
    }

    @PluginMethod
    public void copy(PluginCall call) {
        long at = Args.num(call, "at", -1), from = Args.num(call, "from", -1), len = Args.num(call, "len", -1);
        work(call, () -> {
            range(at, len);
            if (from < 0 || from + len > source.getStatSize()) throw new IOException("bad range");
            byte[] buf = new byte[BUFFER];
            for (long o = 0; o < len;) {
                int n = Os.pread(source.getFileDescriptor(), buf, 0, (int) Math.min(buf.length, len - o), from + o);
                if (n <= 0) throw new IOException("short read");
                stage.write(buf, 0, n);
                o += n;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void commit(PluginCall call) {
        work(call, () -> {
            if (id < 0 || ranges.length() == 0) throw new IOException("nothing to write");
            long n = id;
            stage.getFD().sync();
            stage.close();
            stage = null;
            source.close();
            source = null;
            // from here on the journal is complete
            File tmp = new File(dir(), n + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(new JSONObject().put("id", n).put("size", size).put("ranges", ranges).toString().getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            if (!tmp.renameTo(note(n))) throw new IOException("no journal");
            JSObject r = apply(n, true);
            id = -1;
            call.resolve(r);
        });
    }

    // ---------- writing the song from its journal ----------
    private JSObject apply(long n, boolean fresh) throws Exception {
        byte[] j = new byte[(int) note(n).length()];
        try (RandomAccessFile f = new RandomAccessFile(note(n), "r")) { f.readFully(j); }
        JSONObject o = new JSONObject(new String(j, StandardCharsets.UTF_8));
        long total = o.getLong("size");
        JSONArray rs = o.getJSONArray("ranges");
        Uri u = uri(n);
        try (ParcelFileDescriptor pfd = openToWrite(u, n, fresh);
             FileInputStream in = new FileInputStream(data(n))) {
            if (pfd == null) throw new IOException("no file");
            FileDescriptor fd = pfd.getFileDescriptor();
            long old = Os.fstat(fd).st_size;
            if (total > old) {
                // room first: a full phone must be noticed before the song is touched
                try {
                    Os.posix_fallocate(fd, old, total - old);
                } catch (ErrnoException e) {
                    if (e.errno == OsConstants.ENOSPC) {
                        Os.ftruncate(fd, old);
                        note(n).delete();
                        data(n).delete();
                        throw new NoSpace();
                    } // some storage cannot reserve room; writing still works there
                }
            }
            CRC32 want = new CRC32(), got = new CRC32();
            byte[] buf = new byte[BUFFER];
            for (int i = 0; i < rs.length(); i++) {
                long at = rs.getJSONObject(i).getLong("at"), len = rs.getJSONObject(i).getLong("len");
                for (long k = 0; k < len;) {
                    int m = in.read(buf, 0, (int) Math.min(buf.length, len - k));
                    if (m <= 0) throw new IOException("short journal");
                    want.update(buf, 0, m);
                    for (int w = 0; w < m;) w += Os.pwrite(fd, buf, w, m - w, at + k + w);
                    k += m;
                }
            }
            Os.ftruncate(fd, total);
            Os.fsync(fd);
            for (int i = 0; i < rs.length(); i++) {
                long at = rs.getJSONObject(i).getLong("at"), len = rs.getJSONObject(i).getLong("len");
                for (long k = 0; k < len;) {
                    int m = Os.pread(fd, buf, 0, (int) Math.min(buf.length, len - k), at + k);
                    if (m <= 0) throw new IOException("short song");
                    got.update(buf, 0, m);
                    k += m;
                }
            }
            if (want.getValue() != got.getValue() || Os.fstat(fd).st_size != total) throw new IOException("the song did not read back as written");
        }
        note(n).delete();
        data(n).delete();
        return look(u, total);
    }

    // A new change that cannot even open the song has touched nothing, so its journal goes: kept, it would
    // block every later change to this song. One from an earlier, cut-off write always stays.
    private ParcelFileDescriptor openToWrite(Uri u, long n, boolean fresh) throws Exception {
        try {
            ParcelFileDescriptor p = getContext().getContentResolver().openFileDescriptor(u, "rw");
            if (p == null) throw new IOException("no file");
            return p;
        } catch (Exception e) {
            if (fresh) { note(n).delete(); data(n).delete(); }
            throw e;
        }
    }

    // Android reads the tags again, so other apps see the change too; Folio learns the new size and date
    private JSObject look(Uri u, long total) {
        String path = path(u);
        if (path != null) {
            CountDownLatch done = new CountDownLatch(1);
            MediaScannerConnection.scanFile(getContext(), new String[] { path }, null, (p, x) -> done.countDown());
            try { done.await(8, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
        }
        JSObject r = new JSObject();
        r.put("size", total);
        try (Cursor c = getContext().getContentResolver().query(u, new String[] { MediaStore.Audio.Media.DATE_MODIFIED }, null, null, null)) {
            if (c != null && c.moveToFirst()) r.put("mtime", c.getLong(0) * 1000L);
        } catch (Exception ignored) { /* the next scan finds out */ }
        return r;
    }

    private String path(Uri u) {
        ContentResolver cr = getContext().getContentResolver();
        try (Cursor c = cr.query(u, new String[] { MediaStore.Audio.Media.DATA }, null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(0) : null;
        } catch (Exception e) {
            return null;
        }
    }

    // ---------- after a cut-off ----------
    private List<Long> left() {
        List<Long> out = new ArrayList<>();
        File[] all = dir().listFiles();
        if (all == null) return out;
        for (File f : all) {
            String s = f.getName();
            String n = s.replaceAll("\\..*$", "");
            if (!FolioPlaybackService.isMediaId(n)) continue;
            long k = Long.parseLong(n);
            if (s.endsWith(".json") && data(k).exists()) out.add(k);
            else if (k != id && !note(k).exists()) f.delete();      // never got as far as a complete journal
        }
        return out;
    }

    @PluginMethod
    public void unfinished(PluginCall call) {
        work(call, () -> {
            JSArray a = new JSArray();
            for (long n : left()) a.put(String.valueOf(n));
            JSObject r = new JSObject();
            r.put("ids", a);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void finish(PluginCall call) {
        work(call, () -> {
            Exception bad = null;
            for (long n : left()) {
                try { apply(n, false); } catch (Exception e) { bad = e; }    // one that fails does not hold up the others
            }
            if (bad != null) throw bad;
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}

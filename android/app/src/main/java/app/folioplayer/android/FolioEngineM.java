package app.folioplayer.android;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.content.Context;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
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
 * Folio Engine M: the Android side of Folio Engine. Lists the music on the phone through MediaStore. Read-only: the app never writes,
 * moves or deletes anything. File bytes are served by FolioEngineMServer.
 */
@CapacitorPlugin(
    name = "FolioEngineM",
    permissions = {
        @Permission(alias = FolioEngineM.AUDIO, strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = FolioEngineM.STORAGE, strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class FolioEngineM extends Plugin {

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
            folderColumn,
            // The phone's own reading of the tags: enough to show the library at once.
            // Folio reads the files itself afterwards for lyrics, levels and the finer details.
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.YEAR,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? MediaStore.Audio.Media.ALBUM_ARTIST : MediaStore.Audio.Media.ARTIST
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
                    o.put("title", tag(c, 6));
                    o.put("artist", tag(c, 7));
                    o.put("album", tag(c, 8));
                    o.put("track", c.isNull(9) ? 0 : c.getInt(9));
                    o.put("duration", c.isNull(10) ? 0 : c.getLong(10));
                    o.put("year", c.isNull(11) ? 0 : c.getInt(11));
                    o.put("albumArtist", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? tag(c, 12) : "");
                    items.put(o);
                }
            }
        }
        JSObject r = new JSObject();
        r.put("items", items);
        return r;
    }

    // MediaStore writes "<unknown>" when a file has no tag: Folio treats that as empty
    private static String tag(Cursor c, int i) {
        String v = c.isNull(i) ? "" : c.getString(i);
        return v == null || "<unknown>".equals(v) ? "" : v.trim();
    }

    /**
     * A short vibration. performHapticFeedback stayed silent on phones whose "Touch feedback" is off,
     * which is the default on many, so Folio uses the vibrator itself (VIBRATE, a normal permission).
     * Folio's own Settings switch turns it off.
     */
    @PluginMethod
    public void haptic(PluginCall call) {
        String kind = call.getString("kind", "tap");
        try {
            Vibrator vib = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? ((VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator()
                : (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            if (vib != null && vib.hasVibrator()) {
                VibrationEffect e;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int id = "long".equals(kind) ? VibrationEffect.EFFECT_HEAVY_CLICK
                        : "reject".equals(kind) ? VibrationEffect.EFFECT_DOUBLE_CLICK
                        : VibrationEffect.EFFECT_CLICK;
                    e = VibrationEffect.createPredefined(id);
                } else {
                    e = VibrationEffect.createOneShot("long".equals(kind) ? 35 : "tap".equals(kind) ? 12 : 20, VibrationEffect.DEFAULT_AMPLITUDE);
                }
                vib.vibrate(e);
            }
        } catch (Exception ignored) {
            // no vibrator, or the phone refuses: nothing to feel
        }
        call.resolve();
    }

    /**
     * Loudness outline of one song for the waveform and volume levelling: the song is decoded
     * piece by piece with the phone's own decoder, so even long hi-res files use little memory.
     * Returns `count` RMS values between 0 and 1.
     */
    @PluginMethod
    public void peaks(PluginCall call) {
        long id = Args.num(call, "id", -1L);
        int count = Math.max(16, Math.min(1024, Args.whole(call, "count", 160)));
        if (id < 0 || !"granted".equals(state())) {
            call.reject("No song", "DENIED");
            return;
        }
        getBridge().execute(() -> {
            try {
                call.resolve(decodePeaks(id, count));
            } catch (Exception e) {
                call.reject("Could not read the song", "FAILED", e);
            }
        });
    }

    private JSObject decodePeaks(long id, int count) throws Exception {
        Uri uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
        MediaExtractor ex = new MediaExtractor();
        MediaCodec codec = null;
        try {
            ex.setDataSource(getContext(), uri, null);
            int track = -1;
            MediaFormat fmt = null;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("audio/")) { track = i; fmt = f; break; }
            }
            if (track < 0) throw new IllegalStateException("no audio track");
            long durUs = fmt.containsKey(MediaFormat.KEY_DURATION) ? fmt.getLong(MediaFormat.KEY_DURATION) : 0;
            if (durUs <= 0) throw new IllegalStateException("unknown length");
            ex.selectTrack(track);
            int sr = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            int ch = Math.max(1, fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
            boolean floatPcm = false;

            codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
            codec.configure(fmt, null, null, 0);
            codec.start();

            double[] sum = new double[count];
            long[] n = new long[count];
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inDone = false, outDone = false;
            long deadline = System.currentTimeMillis() + 90_000;
            final int STEP = 4; // every 4th sample is plenty for an outline

            while (!outDone) {
                if (System.currentTimeMillis() > deadline) throw new IllegalStateException("took too long");
                if (!inDone) {
                    int ii = codec.dequeueInputBuffer(10_000);
                    if (ii >= 0) {
                        ByteBuffer b = codec.getInputBuffer(ii);
                        int size = b == null ? -1 : ex.readSampleData(b, 0);
                        if (size < 0) {
                            codec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inDone = true;
                        } else {
                            codec.queueInputBuffer(ii, 0, size, ex.getSampleTime(), 0);
                            ex.advance();
                        }
                    }
                }
                int oi = codec.dequeueOutputBuffer(info, 10_000);
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    ch = Math.max(1, of.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                    sr = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    floatPcm = of.containsKey(MediaFormat.KEY_PCM_ENCODING) && of.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                } else if (oi >= 0) {
                    ByteBuffer ob = codec.getOutputBuffer(oi);
                    if (ob != null && info.size > 0) {
                        ob.position(info.offset);
                        ob.limit(info.offset + info.size);
                        ByteBuffer le = ob.slice().order(ByteOrder.LITTLE_ENDIAN);
                        int bytesPerSample = floatPcm ? 4 : 2;
                        int frames = info.size / (bytesPerSample * ch);
                        double usPerFrame = 1_000_000.0 / sr;
                        for (int f = 0; f < frames; f += STEP) {
                            int at = f * ch * bytesPerSample;
                            float v = floatPcm ? le.getFloat(at) : le.getShort(at) / 32768f;
                            long t = info.presentationTimeUs + (long) (f * usPerFrame);
                            int slice = (int) Math.min(count - 1, Math.max(0, t * count / durUs));
                            sum[slice] += (double) v * v;
                            n[slice]++;
                        }
                    }
                    codec.releaseOutputBuffer(oi, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                }
            }
            JSArray rms = new JSArray();
            for (int i = 0; i < count; i++) rms.put(n[i] > 0 ? Math.sqrt(sum[i] / n[i]) : 0);
            JSObject r = new JSObject();
            r.put("rms", rms);
            return r;
        } finally {
            if (codec != null) { try { codec.stop(); } catch (Exception ignored) {} codec.release(); }
            ex.release();
        }
    }
}

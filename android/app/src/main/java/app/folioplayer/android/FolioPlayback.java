package app.folioplayer.android;

import android.content.ComponentName;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * The bridge between Folio's screens and FolioPlaybackService. Folio decides the order of the
 * queue (shuffle, Up next); this plugin hands that order to the native player and reports back
 * what it is doing: playing or not, which song, and where in it.
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "FolioPlayback")
public class FolioPlayback extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private ListenableFuture<MediaController> future;
    private MediaController ctl;

    @Override
    public void load() {
        main.post(this::connect);
    }

    private void connect() {
        if (future != null) return;
        SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), FolioPlaybackService.class));
        future = new MediaController.Builder(getContext(), token).setApplicationLooper(Looper.getMainLooper()).buildAsync();
        future.addListener(() -> {
            try {
                ctl = future.get();
                ctl.addListener(listener);
                sendState();
            } catch (Exception e) {
                future = null; // tried again on the next call
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    // Runs on the main thread once the player is connected
    private void withPlayer(PluginCall call, Consumer<MediaController> job) {
        main.post(() -> {
            if (ctl != null && ctl.isConnected()) {
                run(call, job);
                return;
            }
            ctl = null;
            future = null;
            connect();
            future.addListener(() -> {
                if (ctl != null) run(call, job);
                else call.reject("Player not ready", "UNAVAILABLE");
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private void run(PluginCall call, Consumer<MediaController> job) {
        try {
            job.accept(ctl);
            call.resolve(snapshot(ctl));
        } catch (Exception e) {
            call.reject("Player failed", "FAILED", e);
        }
    }

    private static MediaItem item(JSONObject o) {
        String id = o.optString("id", "");
        Bundle extras = new Bundle();
        extras.putFloat(FolioPlaybackService.GAIN, (float) o.optDouble("gain", 1.0));
        MediaMetadata md = new MediaMetadata.Builder()
            .setTitle(o.optString("title", ""))
            .setArtist(o.optString("artist", ""))
            .setAlbumTitle(o.optString("album", ""))
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .setExtras(extras)
            .build();
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(md).build();
    }

    private static List<MediaItem> items(JSArray arr) throws Exception {
        List<MediaItem> out = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            if (FolioPlaybackService.isMediaId(o.optString("id", ""))) out.add(item(o));
        }
        return out;
    }

    /**
     * The queue, in Folio's order. With keep=true and the song at `index` already playing, only the
     * songs around it change, so playback never stops for a shuffle or an Up next edit.
     */
    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray arr = call.getArray("items");
        int index = Args.whole(call, "index", 0);
        long at = Math.max(0, Args.num(call, "positionMs", 0L));
        boolean play = call.getBoolean("play", false);
        boolean keep = call.getBoolean("keep", false);
        if (arr == null) { call.reject("No songs", "EMPTY"); return; }
        final List<MediaItem> list;
        try { list = items(arr); } catch (Exception e) { call.reject("Bad songs", "BAD", e); return; }
        if (list.isEmpty()) { call.reject("No songs", "EMPTY"); return; }
        final int idx = Math.max(0, Math.min(index, list.size() - 1));
        withPlayer(call, p -> {
            MediaItem now = p.getCurrentMediaItem();
            if (keep && now != null && now.mediaId.equals(list.get(idx).mediaId) && p.getMediaItemCount() > 0) {
                int c = p.getCurrentMediaItemIndex();
                int n = p.getMediaItemCount();
                if (c + 1 < n) p.removeMediaItems(c + 1, n);
                if (idx + 1 < list.size()) p.addMediaItems(list.subList(idx + 1, list.size()));
                if (c > 0) p.removeMediaItems(0, c);
                if (idx > 0) p.addMediaItems(0, list.subList(0, idx));
                return;
            }
            p.setMediaItems(list, idx, at);
            p.prepare();
            p.setPlayWhenReady(play);
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        withPlayer(call, p -> {
            if (p.getPlaybackState() == Player.STATE_IDLE) p.prepare();
            if (p.getPlaybackState() == Player.STATE_ENDED) p.seekTo(p.getCurrentMediaItemIndex(), 0);
            p.play();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withPlayer(call, Player::pause);
    }

    @PluginMethod
    public void seek(PluginCall call) {
        long ms = Math.max(0, Args.num(call, "ms", 0L));
        withPlayer(call, p -> p.seekTo(ms));
    }

    @PluginMethod
    public void skipTo(PluginCall call) {
        int index = Args.whole(call, "index", 0);
        long ms = Math.max(0, Args.num(call, "ms", 0L));
        boolean play = call.getBoolean("play", true);
        withPlayer(call, p -> {
            if (index < 0 || index >= p.getMediaItemCount()) return;
            p.seekTo(index, ms);
            if (p.getPlaybackState() == Player.STATE_IDLE) p.prepare();
            p.setPlayWhenReady(play);
        });
    }

    @PluginMethod
    public void setRepeat(PluginCall call) {
        String mode = call.getString("mode", "off");
        int m = "one".equals(mode) ? Player.REPEAT_MODE_ONE : "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF;
        withPlayer(call, p -> p.setRepeatMode(m));
    }

    // Level for the song playing now (ReplayGain or Folio's own measurement), 0..1
    @PluginMethod
    public void setGain(PluginCall call) {
        float g = (float) Math.max(0.0, Math.min(1.0, Args.dec(call, "gain", 1.0)));
        withPlayer(call, p -> p.setVolume(g));
    }

    // The level of one song further down the queue, measured after the queue was sent; only that song changes
    @PluginMethod
    public void setGainAt(PluginCall call) {
        int index = Args.whole(call, "index", -1);
        String id = call.getString("id", "");
        float g = (float) Math.max(0.0, Math.min(1.0, Args.dec(call, "gain", 1.0)));
        withPlayer(call, p -> {
            if (index < 0 || index >= p.getMediaItemCount() || index == p.getCurrentMediaItemIndex()) return;
            MediaItem it = p.getMediaItemAt(index);
            if (!it.mediaId.equals(id)) return;
            Bundle extras = it.mediaMetadata.extras == null ? new Bundle() : new Bundle(it.mediaMetadata.extras);
            extras.putFloat(FolioPlaybackService.GAIN, g);
            p.replaceMediaItem(index, it.buildUpon().setMediaMetadata(it.mediaMetadata.buildUpon().setExtras(extras).build()).build());
        });
    }

    // New tags for a song in the queue: the notification and lock screen show them, the music carries on
    @PluginMethod
    public void setInfo(PluginCall call) {
        int index = Args.whole(call, "index", -1);
        String id = call.getString("id", "");
        withPlayer(call, p -> {
            if (index < 0 || index >= p.getMediaItemCount()) return;
            MediaItem it = p.getMediaItemAt(index);
            if (!it.mediaId.equals(id)) return;
            p.replaceMediaItem(index, it.buildUpon().setMediaMetadata(it.mediaMetadata.buildUpon()
                .setTitle(call.getString("title", ""))
                .setArtist(call.getString("artist", ""))
                .setAlbumTitle(call.getString("album", ""))
                .build()).build());
        });
    }

    // The equaliser: { on, pre (linear), filters: [{ type, f, g, q }] }, worked out by the app exactly as for
    // the browser. Only Folio itself calls this; the values are checked and bounded before use.
    @PluginMethod
    public void setEq(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        double pre = Math.max(0.01, Math.min(4.0, Args.dec(call, "pre", 1.0)));
        com.getcapacitor.JSArray list = call.getArray("filters", new com.getcapacitor.JSArray());
        java.util.ArrayList<FolioEq.Band> bands = new java.util.ArrayList<>();
        for (int i = 0; i < Math.min(list.length(), 32); i++) {
            org.json.JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            String type = o.optString("type", "peaking");
            if (!java.util.Arrays.asList("peaking", "lowshelf", "highshelf", "lowpass", "highpass").contains(type)) continue;
            double f = Math.max(10, Math.min(24000, o.optDouble("f", 1000)));
            double g = Math.max(-30, Math.min(30, o.optDouble("g", 0)));
            double q = o.optDouble("q", 1);
            if (!Double.isFinite(f) || !Double.isFinite(g) || !Double.isFinite(q)) continue;
            q = type.equals("lowpass") || type.equals("highpass") ? Math.max(-40, Math.min(40, q)) : Math.max(0.01, Math.min(40, q));
            bands.add(new FolioEq.Band(type, f, g, q));
        }
        // ImConcert: one of the five venues by name, or none (anything else is ignored)
        String concert = call.getString("concert", null);
        FolioEq.set(new FolioEq.Settings(on, pre, bands.toArray(new FolioEq.Band[0]), concert));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withPlayer(call, p -> { p.stop(); p.clearMediaItems(); });
    }

    @PluginMethod
    public void state(PluginCall call) {
        withPlayer(call, p -> {});
    }

    private static JSObject snapshot(Player p) {
        JSObject o = new JSObject();
        int st = p.getPlaybackState();
        o.put("state", st == Player.STATE_BUFFERING ? "buffering" : st == Player.STATE_READY ? "ready" : st == Player.STATE_ENDED ? "ended" : "idle");
        o.put("playing", p.isPlaying());
        o.put("playWhenReady", p.getPlayWhenReady());
        o.put("index", p.getCurrentMediaItemIndex());
        MediaItem it = p.getCurrentMediaItem();
        o.put("mediaId", it == null ? "" : it.mediaId);
        o.put("count", p.getMediaItemCount());
        o.put("position", Math.max(0, p.getCurrentPosition()));
        long d = p.getDuration();
        o.put("duration", d == androidx.media3.common.C.TIME_UNSET ? 0 : d);
        return o;
    }

    private void sendState() {
        if (ctl != null) notifyListeners("state", snapshot(ctl));
    }

    private final Player.Listener listener = new Player.Listener() {
        @Override
        public void onEvents(@NonNull Player p, @NonNull Player.Events e) {
            if (e.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED,
                Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_POSITION_DISCONTINUITY,
                Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_TIMELINE_CHANGED)) sendState();
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            JSObject o = new JSObject();
            MediaItem it = ctl == null ? null : ctl.getCurrentMediaItem();
            o.put("mediaId", it == null ? "" : it.mediaId);
            o.put("code", error.getErrorCodeName());
            notifyListeners("error", o);
        }
    };

    @Override
    protected void handleOnDestroy() {
        if (ctl != null) ctl.removeListener(listener);
        if (future != null) MediaController.releaseFuture(future);
        ctl = null;
        future = null;
    }
}

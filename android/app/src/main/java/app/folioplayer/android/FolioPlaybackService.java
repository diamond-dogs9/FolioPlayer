package app.folioplayer.android;

import android.app.PendingIntent;
import android.content.ContentUris;
import android.content.Intent;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Size;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.BitmapLoader;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSourceBitmapLoader;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.ListeningExecutorService;
import com.google.common.util.concurrent.MoreExecutors;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;

/**
 * Folio's player on Android: ExoPlayer inside a media session service. This is what makes Android
 * see Folio as a music app: it keeps playing with the screen off, shows the media notification and
 * the lock screen controls, answers headset and Bluetooth buttons, pauses when headphones come out
 * and gives way to calls (audio focus). Songs play straight from MediaStore (read-only).
 *
 * Security: only Folio itself can choose what plays. Other apps that connect to the session
 * (the system media controls, a watch, a car) can play, pause, skip and seek, but cannot load
 * songs, and a song is only ever a numeric MediaStore id that this service turns into its own URI.
 */
@OptIn(markerClass = UnstableApi.class)
public class FolioPlaybackService extends MediaSessionService {

    static final String ART_SCHEME = "folioart";
    static final String GAIN = "folio.gain";

    private MediaSession session;
    private ExoPlayer player;

    @Override
    public void onCreate() {
        super.onCreate();
        // MP3: seek with the file's own table (Xing/VBRI) or by constant bitrate. Index seeking was tried
        // in nightly 1 and could not jump past the part already read, so jumps snapped back.
        DefaultExtractorsFactory extractors = new DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true);
        // Folio's equaliser sits in the player's own audio path, so it works with the screen off too
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this) {
            @Override
            protected AudioSink buildAudioSink(@NonNull android.content.Context ctx, boolean floatOut, boolean params) {
                return new DefaultAudioSink.Builder(ctx)
                    .setAudioProcessors(new AudioProcessor[] { new FolioEq() })
                    .setEnableFloatOutput(floatOut)
                    .setEnableAudioTrackPlaybackParams(params)
                    .build();
            }
        };
        player = new ExoPlayer.Builder(this, renderers)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(this, extractors))
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), /* handleAudioFocus= */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build();
        player.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
                applyGain(item);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                skipBroken();
            }
        });

        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent activity = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        session = new MediaSession.Builder(this, player)
            .setSessionActivity(activity)
            .setBitmapLoader(new ArtLoader())
            .setCallback(new Callback())
            .build();
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controller) {
        return session;
    }

    // Swiping Folio away from recent apps stops the music only when it is paused
    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0) stopSelf();
    }

    @Override
    public void onDestroy() {
        if (session != null) { session.release(); session = null; }
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }

    // ReplayGain or Folio's own level, sent with each song; ExoPlayer can only turn down (0..1)
    private void applyGain(@Nullable MediaItem item) {
        if (player == null) return;
        float g = 1f;
        Bundle x = item == null ? null : item.mediaMetadata.extras;
        if (x != null && x.containsKey(GAIN)) g = Math.max(0f, Math.min(1f, x.getFloat(GAIN, 1f)));
        player.setVolume(g);
    }

    // A song that cannot be read is skipped; Folio hears about it through the error and says so
    private int skips = 0;
    private void skipBroken() {
        if (player == null) return;
        if (++skips > 3 || !player.hasNextMediaItem()) { skips = 0; return; }
        player.seekToNextMediaItem();
        player.prepare();
        player.play();
        new android.os.Handler(player.getApplicationLooper()).postDelayed(() -> skips = 0, 4000);
    }

    static boolean isMediaId(@Nullable String id) {
        if (id == null || id.isEmpty() || id.length() > 19) return false;
        for (int i = 0; i < id.length(); i++) if (!Character.isDigit(id.charAt(i))) return false;
        return true;
    }

    static Uri audioUri(String id) {
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, Long.parseLong(id));
    }

    private class Callback implements MediaSession.Callback {
        private boolean own(MediaSession.ControllerInfo c) {
            return getPackageName().equals(c.getPackageName());
        }

        @NonNull
        @Override
        public MediaSession.ConnectionResult onConnect(@NonNull MediaSession s, @NonNull MediaSession.ControllerInfo c) {
            if (own(c)) return new MediaSession.ConnectionResult.AcceptedResultBuilder(s).build();
            // Others may control playback but never choose what plays
            Player.Commands cmds = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                .remove(Player.COMMAND_SET_MEDIA_ITEM)
                .remove(Player.COMMAND_CHANGE_MEDIA_ITEMS)
                .remove(Player.COMMAND_SET_PLAYLIST_METADATA)
                .remove(Player.COMMAND_SET_VOLUME)
                .build();
            return new MediaSession.ConnectionResult.AcceptedResultBuilder(s).setAvailablePlayerCommands(cmds).build();
        }

        @NonNull
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(@NonNull MediaSession s, @NonNull MediaSession.ControllerInfo c, @NonNull List<MediaItem> items) {
            if (!own(c)) return Futures.immediateFailedFuture(new SecurityException("not allowed"));
            List<MediaItem> out = new ArrayList<>(items.size());
            for (MediaItem it : items) {
                if (!isMediaId(it.mediaId)) continue;
                MediaMetadata md = it.mediaMetadata.buildUpon()
                    .setArtworkUri(Uri.parse(ART_SCHEME + "://" + it.mediaId))
                    .build();
                out.add(it.buildUpon().setUri(audioUri(it.mediaId)).setMediaMetadata(md).build());
            }
            return Futures.immediateFuture(out);
        }
    }

    /** Album art for the notification and lock screen: the phone's own thumbnail of the song. */
    private class ArtLoader implements BitmapLoader {
        private final ListeningExecutorService pool = MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor());
        private final DataSourceBitmapLoader fallback = new DataSourceBitmapLoader(FolioPlaybackService.this);

        @Override
        public boolean supportsMimeType(@NonNull String mimeType) { return fallback.supportsMimeType(mimeType); }

        @NonNull
        @Override
        public ListenableFuture<Bitmap> decodeBitmap(@NonNull byte[] data) { return fallback.decodeBitmap(data); }

        @NonNull
        @Override
        public ListenableFuture<Bitmap> loadBitmap(@NonNull Uri uri) {
            if (!ART_SCHEME.equals(uri.getScheme()) || !isMediaId(uri.getHost()))
                return Futures.immediateFailedFuture(new IllegalArgumentException("unknown art"));
            String id = uri.getHost();
            return pool.submit(() -> {
                Uri audio = audioUri(id);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try { return getContentResolver().loadThumbnail(audio, new Size(512, 512), null); }
                    catch (Exception ignored) { /* fall back to the picture inside the file */ }
                }
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    r.setDataSource(FolioPlaybackService.this, audio);
                    byte[] pic = r.getEmbeddedPicture();
                    if (pic == null) throw new IllegalStateException("no art");
                    return android.graphics.BitmapFactory.decodeByteArray(pic, 0, pic.length);
                } finally {
                    try { r.release(); } catch (Exception ignored) { }
                }
            });
        }
    }
}

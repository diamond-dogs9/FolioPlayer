package app.folioplayer.android;

import android.content.ContentUris;
import android.content.res.AssetFileDescriptor;
import android.os.ParcelFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.util.Size;
import java.io.ByteArrayOutputStream;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Serves music files to the web view at /_folio_media_/<MediaStore id>, with real byte ranges,
 * so the player can seek and the tag reader can read only the parts it needs.
 * Only numeric MediaStore audio ids are accepted, only for the app's own origin,
 * and never as a page.
 */
public class FolioEngineMServer extends BridgeWebViewClient {

    static final String PREFIX = "/_folio_media_/";
    static final String ART_PREFIX = "/_folio_art_/";
    private static final Pattern ID = Pattern.compile("^/_folio_media_/(\\d{1,19})$");
    private static final Pattern ART_ID = Pattern.compile("^/_folio_art_/(\\d{1,19})$");
    private static final Pattern RANGE = Pattern.compile("^bytes=(\\d*)-(\\d*)$");

    private final Bridge bridge;

    public FolioEngineMServer(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path == null || !(path.startsWith(PREFIX) || path.startsWith(ART_PREFIX))) return super.shouldInterceptRequest(view, request);
        if (request.isForMainFrame() || !isAppOrigin(url)) return deny(403, "Forbidden");
        if (path.startsWith(ART_PREFIX)) {
            Matcher a = ART_ID.matcher(path);
            if (!a.matches()) return deny(404, "Not Found");
            try {
                return art(Long.parseLong(a.group(1)));
            } catch (Exception e) {
                return deny(404, "Not Found");
            }
        }
        Matcher m = ID.matcher(path);
        if (!m.matches()) return deny(404, "Not Found");
        try {
            return serve(Long.parseLong(m.group(1)), header(request, "Range"));
        } catch (Exception e) {
            return deny(404, "Not Found");
        }
    }

    private boolean isAppOrigin(Uri url) {
        Uri app = Uri.parse(bridge.getAppUrl());
        return app.getScheme() != null && app.getScheme().equals(url.getScheme())
            && app.getHost() != null && app.getHost().equals(url.getHost());
    }

    private static String header(WebResourceRequest r, String name) {
        for (Map.Entry<String, String> e : r.getRequestHeaders().entrySet()) {
            if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
        }
        return null;
    }

    private WebResourceResponse serve(long id, String range) throws IOException {
        Uri media = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
        // A plain stream on the file descriptor. The stream an AssetFileDescriptor makes keeps its own read
        // position on newer Android (14 and up), so moving the channel did nothing there and every range came
        // back from the start of the file: tags and pictures after the first read were garbage.
        ParcelFileDescriptor afd = bridge.getContext().getContentResolver().openFileDescriptor(media, "r");
        if (afd == null) return deny(404, "Not Found");
        FileInputStream in = new FileInputStream(afd.getFileDescriptor());
        long total = afd.getStatSize();
        if (total < 0) total = in.getChannel().size();
        String mime = bridge.getContext().getContentResolver().getType(media);
        if (mime == null) mime = "application/octet-stream";

        Map<String, String> h = baseHeaders();
        h.put("Accept-Ranges", "bytes");
        Matcher m = range == null ? null : RANGE.matcher(range.trim());
        if (m == null || !m.matches() || (m.group(1).isEmpty() && m.group(2).isEmpty())) {
            h.put("Content-Length", String.valueOf(total));
            return new WebResourceResponse(mime, null, 200, "OK", h, new Bounded(in, total, afd));
        }
        long start, end;
        if (m.group(1).isEmpty()) { // suffix range: last N bytes
            long n = Long.parseLong(m.group(2));
            start = Math.max(0, total - n);
            end = total - 1;
        } else {
            start = Long.parseLong(m.group(1));
            end = m.group(2).isEmpty() ? total - 1 : Math.min(Long.parseLong(m.group(2)), total - 1);
        }
        if (start >= total || start > end) {
            in.close();
            afd.close();
            h.put("Content-Range", "bytes */" + total);
            return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0]));
        }
        in.getChannel().position(start);
        if (in.getChannel().position() != start) { in.close(); afd.close(); return deny(500, "Seek failed"); }
        long length = end - start + 1;
        h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
        h.put("Content-Length", String.valueOf(length));
        return new WebResourceResponse(mime, null, 206, "Partial Content", h, new Bounded(in, length, afd));
    }

    /**
     * The album picture Android shows for this song: the art inside the file, or a cover.jpg / folder.jpg
     * next to it (Android reads that image itself, so the app needs no photo permission).
     */
    private WebResourceResponse art(long id) throws IOException {
        Uri media = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
        Bitmap bmp = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try { bmp = bridge.getContext().getContentResolver().loadThumbnail(media, new Size(640, 640), null); }
            catch (Exception ignored) { /* some phones make no thumbnail for some files: read the picture in the file */ }
        }
        if (bmp == null) bmp = embedded(media);
        if (bmp == null) return deny(404, "Not Found");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
        bmp.recycle();
        Map<String, String> h = baseHeaders();
        h.put("Content-Length", String.valueOf(out.size()));
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(out.toByteArray()));
    }

    // The picture inside the file, read by Android's own tag reader and scaled down to at most 640 px
    private Bitmap embedded(Uri media) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(bridge.getContext(), media);
            byte[] pic = r.getEmbeddedPicture();
            if (pic == null) return null;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(pic, 0, pic.length, o);
            int sample = 1;
            while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= 640) sample *= 2;
            o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            return BitmapFactory.decodeByteArray(pic, 0, pic.length, o);
        } catch (Exception e) {
            return null;
        } finally {
            try { r.release(); } catch (Exception ignored) { }
        }
    }

    private static Map<String, String> baseHeaders() {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Content-Security-Policy", "sandbox; frame-ancestors 'none'");
        return h;
    }

    private static WebResourceResponse deny(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, baseHeaders(), new ByteArrayInputStream(new byte[0]));
    }

    /** Stops after the requested length and closes the file descriptor with the stream. */
    private static final class Bounded extends FilterInputStream {
        private long left;
        private final java.io.Closeable afd;

        Bounded(InputStream in, long length, java.io.Closeable afd) {
            super(in);
            this.left = length;
            this.afd = afd;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), left);
        }

        @Override
        public void close() throws IOException {
            try { super.close(); } finally { afd.close(); }
        }
    }
}

package app.folioplayer.android;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Folio's equaliser on Android, the same sound as on computers. The app works out the filters exactly as
 * it does for the browser (graphic or parametric, presets, AutoEQ and Squiglink files, the automatic
 * preamp) and sends them here; this runs them on the music with the browser's own filter formulas
 * (the Web Audio BiquadFilterNode), followed by the same safety limiter: a fast compressor near -3 dBFS
 * and a hard ceiling at -1 dBFS.
 *
 * With the equaliser off, the music passes through untouched, limiter included. A change of settings
 * crossfades from the old filters to the new over 20 ms, as the browser glides between them, so moving
 * a slider never clicks.
 */
@OptIn(markerClass = UnstableApi.class)
public final class FolioEq extends BaseAudioProcessor {

    /** One filter as the app sends it: type, frequency, gain in dB, Q as the browser's node takes it. */
    public static final class Band {
        final String type; final double f, g, q;
        public Band(String type, double f, double g, double q) { this.type = type; this.f = f; this.g = g; this.q = q; }
    }

    /** What the equaliser does right now. Immutable: the app swaps in a new one. */
    public static final class Settings {
        final boolean on; final double pre; final Band[] bands;
        public Settings(boolean on, double pre, Band[] bands) { this.on = on; this.pre = pre; this.bands = bands; }
        static final Settings OFF = new Settings(false, 1, new Band[0]);
    }

    private static volatile Settings wanted = Settings.OFF;
    public static void set(Settings s) { wanted = s == null ? Settings.OFF : s; }

    // ---------- the running state (audio thread only) ----------
    private int rate, channels;
    private boolean floatIn;
    private Settings live = null;          // what the current bank was built from
    private Chain cur, old;                // the filters now, and the ones being faded out
    private int fadeLeft;                  // frames of crossfade still to go
    private int fadeLen;
    private float[] work = new float[0];
    // limiter
    private double env = 0;                // the gain reduction, in dB (<= 0)
    private double atk, rel;

    @Override
    protected AudioFormat onConfigure(AudioFormat in) {
        // anything else (a format the phone hands over as is) passes by untouched rather than failing to play
        if (in.encoding != C.ENCODING_PCM_16BIT && in.encoding != C.ENCODING_PCM_FLOAT) return AudioFormat.NOT_SET;
        return in;   // same format out: the music is changed, not converted
    }

    @Override
    protected void onFlush() {
        AudioFormat f = inputAudioFormat;
        rate = f.sampleRate; channels = f.channelCount; floatIn = f.encoding == C.ENCODING_PCM_FLOAT;
        fadeLen = Math.max(1, rate / 50);
        atk = Math.exp(-1.0 / (0.002 * rate));
        rel = Math.exp(-1.0 / (0.12 * rate));
        live = null; cur = null; old = null; fadeLeft = 0; env = 0;
    }

    @Override
    protected void onReset() { live = null; cur = null; old = null; }

    @Override
    public void queueInput(ByteBuffer input) {
        int bytes = input.remaining();
        if (bytes == 0) return;
        ByteBuffer out = replaceOutputBuffer(bytes);
        Settings s = wanted;
        if (s != live) {
            // new settings: fade from what was playing to the new filters (or to no filters)
            Chain next = s.on ? new Chain(s, rate, channels) : null;
            if (cur != null || next != null) { old = cur; fadeLeft = fadeLen; }
            cur = next; live = s;
        }
        if (cur == null && old == null) {          // off and settled: the music as it is
            out.put(input);
            out.flip();
            return;
        }
        int bps = floatIn ? 4 : 2, frames = bytes / (bps * channels), n = frames * channels;
        if (work.length < n) work = new float[n];
        ByteBuffer in = input.order(ByteOrder.nativeOrder());
        for (int i = 0; i < n; i++) work[i] = floatIn ? in.getFloat() : in.getShort() / 32768f;
        input.position(input.limit());
        process(work, frames);
        for (int i = 0; i < n; i++) {
            float v = work[i];
            if (floatIn) out.putFloat(v);
            else out.putShort((short) Math.max(-32768, Math.min(32767, Math.round(v * 32768f))));
        }
        out.flip();
    }

    private void process(float[] buf, int frames) {
        final double ceiling = 0.891250938;     // -1 dBFS
        for (int i = 0; i < frames; i++) {
            int o = i * channels;
            // equaliser: the new filters, and while fading, the old ones mixed in
            double k = 1;
            if (fadeLeft > 0) { k = 1 - (double) fadeLeft / fadeLen; fadeLeft--; if (fadeLeft == 0) old = null; }
            double peak = 0;
            for (int ch = 0; ch < channels; ch++) {
                double x = buf[o + ch];
                double a = cur != null ? cur.run(ch, x) : x;
                double y = k < 1 ? a * k + (old != null ? old.run(ch, x) : x) * (1 - k) : a;
                buf[o + ch] = (float) y;
                peak = Math.max(peak, Math.abs(y));
            }
            // safety limiter (only while the equaliser is on or fading): threshold -3 dB, knee 2 dB,
            // ratio 20, attack 2 ms, release 120 ms, then nothing past -1 dBFS
            boolean limit = (cur != null) || (old != null);
            if (!limit) continue;
            double lvl = 20 * Math.log10(peak + 1e-12);
            double over = lvl - (-3.0), red;
            if (over <= -1) red = 0;
            else if (over < 1) { double z = over + 1; red = -(1 - 1.0 / 20) * z * z / 4; }
            else red = -(1 - 1.0 / 20) * over;
            env = red < env ? atk * env + (1 - atk) * red : rel * env + (1 - rel) * red;
            double gl = Math.pow(10, env / 20);
            for (int ch = 0; ch < channels; ch++) {
                double y = buf[o + ch] * gl;
                buf[o + ch] = (float) (y > ceiling ? ceiling : y < -ceiling ? -ceiling : y);
            }
        }
    }

    /** The filters of one setting, run per channel (transposed direct form II, in double precision). */
    private static final class Chain {
        final double pre;
        final double[][] c;      // per filter: b0 b1 b2 a1 a2
        final double[][] z;      // per filter * channel: z1 z2
        Chain(Settings s, int sr, int ch) {
            pre = s.pre;
            int n = 0;
            for (Band b : s.bands) if (!silent(b)) n++;
            c = new double[n][]; z = new double[n * ch][2];
            int i = 0;
            for (Band b : s.bands) if (!silent(b)) c[i++] = coeffs(b, sr);
            chs = ch;
        }
        final int chs;
        // a peak or shelf at 0 dB changes nothing, so it is skipped
        static boolean silent(Band b) {
            return (b.type.equals("peaking") || b.type.equals("lowshelf") || b.type.equals("highshelf")) && Math.abs(b.g) < 1e-6;
        }
        double run(int ch, double x) {
            double y = x * pre;
            for (int i = 0; i < c.length; i++) {
                double[] k = c[i], s = z[i * chs + ch];
                double o = k[0] * y + s[0];
                s[0] = k[1] * y - k[3] * o + s[1];
                s[1] = k[2] * y - k[4] * o;
                y = o;
            }
            return y;
        }
    }

    // The Web Audio BiquadFilterNode formulas (the same ones the app draws its curve with)
    static double[] coeffs(Band bd, int sr) {
        double f = Math.max(1, Math.min(sr / 2.0 - 1, bd.f));
        double w = 2 * Math.PI * f / sr, cw = Math.cos(w), sw = Math.sin(w);
        double A = Math.pow(10, bd.g / 40);
        double b0, b1, b2, a0, a1, a2;
        switch (bd.type) {
            case "peaking": {
                double al = sw / (2 * bd.q);
                b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
                break;
            }
            case "lowshelf":
            case "highshelf": {
                double al = sw / 2 * Math.sqrt(2), sq = 2 * Math.sqrt(A) * al, s = bd.type.equals("lowshelf") ? 1 : -1;
                b0 = A * ((A + 1) - s * (A - 1) * cw + sq); b1 = 2 * s * A * ((A - 1) - s * (A + 1) * cw); b2 = A * ((A + 1) - s * (A - 1) * cw - sq);
                a0 = (A + 1) + s * (A - 1) * cw + sq; a1 = -2 * s * ((A - 1) + s * (A + 1) * cw); a2 = (A + 1) + s * (A - 1) * cw - sq;
                break;
            }
            default: {
                double al = sw / (2 * Math.pow(10, bd.q / 20));
                if (bd.type.equals("lowpass")) { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
                else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
                a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
            }
        }
        return new double[] { b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0 };
    }
}

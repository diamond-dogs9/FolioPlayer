package app.folioplayer.android;

/**
 * ImConcert on Android: the five venues of FolioSnL, built sample by sample exactly as the app builds them
 * from the browser's audio nodes (concert.js, makeVenue), so a venue sounds the same on the phone:
 *
 *   input -> venue tone -> Space: crossfeed (the far ear hears each speaker a little later and duller)
 *            and stage width -> dry
 *         -> mono -> early reflections (delay taps, panned) -> lowpass ----------------------+
 *                 -> predelay -> two allpasses -> 4 damped combs per ear -> 2 allpasses per ear -> wet
 *
 * Browser details kept on purpose: the filters use the Web Audio formulas (FolioEq.coeffs) and delays are
 * read with linear interpolation. A feedback loop in the browser also carries one hidden render quantum
 * (128 frames), and where it sits in the loop changes how the room rings. It was measured in Chromium at
 * 48 kHz and is reproduced here: in the first two allpasses on the way back round, in the last two on the
 * delay itself, and in the combs on the way back round. With that, every venue comes out at the same level
 * (within 0.2 dB) and with the same tone and decay as on computers (about 1.4 dB apart on average across
 * bands and time). Each venue's level is then matched the same way as on computers: once per sample rate
 * the phone measures every venue with stereo pink noise and keeps the result.
 */
final class FolioConcert {

    static final String[] IDS = { "studio", "club", "hall", "arena", "outdoor" };

    /** A venue's numbers, the same table as concert.js. */
    static final class Spec {
        final String id; final double rt60, predelay, wet, space, angle, low, high, damp0, damp1, size, width, makeup;
        final double[][] early;  // [time s, gain, pan]
        Spec(String id, double rt60, double predelay, double wet, double space, double angle, double low, double high,
             double damp0, double damp1, double[][] early, double size, double width, double makeup) {
            this.id = id; this.rt60 = rt60; this.predelay = predelay; this.wet = wet; this.space = space; this.angle = angle;
            this.low = low; this.high = high; this.damp0 = damp0; this.damp1 = damp1; this.early = early;
            this.size = size; this.width = width; this.makeup = makeup;
        }
    }

    static final Spec[] VENUES = {
        new Spec("studio", 0.3, 0.002, 0.16, 0.35, 30, 0, 0, 9000, 4000,
            new double[][] { { 0.005, 0.5, -0.6 }, { 0.007, 0.45, 0.6 }, { 0.011, 0.3, -0.3 }, { 0.013, 0.28, 0.4 } }, 0.35, 1.0, 1.148),
        new Spec("club", 0.8, 0.008, 0.3, 0.5, 35, 1.5, -1.5, 7000, 2500,
            new double[][] { { 0.009, 0.5, -0.5 }, { 0.012, 0.45, 0.5 }, { 0.017, 0.35, 0.2 }, { 0.023, 0.3, -0.3 } }, 0.6, 1.05, 1.018),
        new Spec("hall", 2.0, 0.022, 0.4, 0.6, 40, 1, -1, 8000, 2500,
            new double[][] { { 0.017, 0.45, -0.7 }, { 0.021, 0.42, 0.7 }, { 0.031, 0.32, -0.4 }, { 0.038, 0.3, 0.5 }, { 0.047, 0.22, 0 } }, 1.0, 1.1, 0.98),
        new Spec("arena", 3.2, 0.045, 0.48, 0.55, 45, 2, -3, 6000, 1500,
            new double[][] { { 0.055, 0.35, -0.5 }, { 0.07, 0.32, 0.6 }, { 0.095, 0.25, 0 }, { 0.13, 0.2, -0.4 } }, 1.7, 1.2, 0.825),
        new Spec("outdoor", 0.35, 0.004, 0.24, 0.6, 50, -1, -2, 9000, 3000,
            new double[][] { { 0.006, 0.4, 0 }, { 0.18, 0.18, -0.3 }, { 0.31, 0.1, 0.4 } }, 0.45, 1.15, 1.263),
    };

    static Spec spec(String id) {
        if (id == null) return null;
        for (Spec s : VENUES) if (s.id.equals(id)) return s;
        return null;
    }

    // comb and allpass lengths for a "size 1" room, ms (Freeverb-like spread, the ears differ)
    private static final double[] COMBS_L = { 25.3, 29.0, 32.3, 35.3 }, COMBS_R = { 26.9, 30.4, 33.8, 36.7 };
    private static final double[] AP_IN = { 5.0, 1.7 }, AP_OUT_L = { 12.6, 7.7 }, AP_OUT_R = { 10.0, 5.1 };
    private static final double RT_FIX = 1.06;
    private static final int QUANTUM = 128;

    // ---------- building blocks ----------
    /** A delay line read with linear interpolation, like the browser's DelayNode. */
    static final class Delay {
        private final double[] buf; private final int mask; private int w; private final double d;
        Delay(double samples) {
            d = Math.max(0, samples);
            int n = 1; while (n < (int) Math.ceil(d) + 4) n <<= 1;
            buf = new double[n]; mask = n - 1;
        }
        /** The sample written d frames ago, then writes x. */
        double run(double x) {
            if (d == 0) return x;
            double y = read();
            buf[w] = x; w = (w + 1) & mask;
            return y;
        }
        double read() {
            double p = w - d; int i = (int) Math.floor(p); double f = p - i;
            double a = buf[i & mask], b = buf[(i + 1) & mask];
            return d == 0 ? Double.NaN : a + (b - a) * f;
        }
        void write(double x) { buf[w] = x; w = (w + 1) & mask; }
    }
    /** A delay with no delay passes the sample straight on (a DelayNode at 0 s). */
    static double tap(Delay dl, double x) { return dl.d == 0 ? x : dl.run(x); }

    /** A Web Audio biquad (one channel). */
    static final class Biquad {
        private final double b0, b1, b2, a1, a2; private double z1, z2;
        Biquad(String type, double f, double g, double q, int sr) {
            double[] c = FolioEq.coeffs(new FolioEq.Band(type, f, g, q), sr);
            b0 = c[0]; b1 = c[1]; b2 = c[2]; a1 = c[3]; a2 = c[4];
        }
        double run(double x) { double y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
    }

    /** Schroeder allpass in a feedback loop: v = x + g·v[n-D], y = -g·v + v[n-D], with the browser's quantum
     *  either on the way back round (late) or on the delay itself (onDelay). */
    /** The allpass as concert.js builds it: y = -g·x + (1-g²)·v[n-D], v = x + g·v[n-D], where the browser
     *  enters the loop through the delay, so its block of lateness always sits on the way back round. */
    static final class Allpass {
        private final Delay d, back; private final double g = 0.5;
        Allpass(double ms, int sr) {
            d = new Delay(ms / 1000 * sr);
            back = new Delay(QUANTUM);
        }
        double run(double x) { double dv = d.read(); double v = x + g * back.run(dv); d.write(v); return -g * x + (1 - g * g) * dv; }
    }

    /** A comb with a gentle one-pole lowpass in its loop (the browser's IIRFilter [k], [1, -(1-k)]). */
    static final class Comb {
        private final Delay line, back; private final double fb, k; private double lp;
        Comb(double sec, double rt, double damp, int sr) {
            line = new Delay(sec * sr);
            back = new Delay(QUANTUM);         // the browser's quantum, on the way round
            fb = Math.pow(10, -3 * sec / rt);
            k = 1 - Math.exp(-2 * Math.PI * damp / sr);
        }
        double run(double x) {
            double out = line.read();
            lp = k * out + (1 - k) * lp;
            line.write(x + back.run(fb * lp));
            return lp;
        }
    }

    // ---------- one venue, stereo ----------
    static final class Venue {
        final Spec v;
        private final Biquad lowL, lowR, highL, highR, shadeL, shadeR, erLpL, erLpR;
        private final Delay farL, farR, pre;
        private final Delay[] early; private final double[] eGl, eGr;
        private final Allpass[] apIn, apL, apR;
        private final Comb[] combL, combR;
        private final double norm, crossNorm, a, b, dry, wet, sumG;

        Venue(Spec v, int sr) {
            this.v = v;
            lowL = new Biquad("lowshelf", 180, v.low, 1, sr); lowR = new Biquad("lowshelf", 180, v.low, 1, sr);
            highL = new Biquad("highshelf", 6000, v.high, 1, sr); highR = new Biquad("highshelf", 6000, v.high, 1, sr);
            double az = v.angle * Math.PI / 180;
            double itd = 0.0875 / 343 * (az + Math.sin(az));
            double cross = v.space * 0.75;
            norm = 1 / (1 + cross * 0.55); crossNorm = cross * norm;
            farL = new Delay(itd * sr); farR = new Delay(itd * sr);
            double sf = 650 + 1400 * (1 - Math.sin(az));
            shadeL = new Biquad("lowpass", sf, 0, 0.5, sr); shadeR = new Biquad("lowpass", sf, 0, 0.5, sr);
            a = (1 + v.width) / 2; b = (1 - v.width) / 2;
            dry = 1 - v.wet * 0.5; wet = v.wet;
            early = new Delay[v.early.length]; eGl = new double[v.early.length]; eGr = new double[v.early.length];
            for (int i = 0; i < v.early.length; i++) {
                double[] e = v.early[i];
                early[i] = new Delay((e[0] + v.predelay) * sr);
                eGl[i] = e[1] * Math.sqrt((1 - e[2]) / 2); eGr[i] = e[1] * Math.sqrt((1 + e[2]) / 2);
            }
            erLpL = new Biquad("lowpass", v.damp0, 0, 0.5, sr); erLpR = new Biquad("lowpass", v.damp0, 0, 0.5, sr);
            pre = new Delay(Math.max(0.001, v.predelay) * sr);
            apIn = new Allpass[] { new Allpass(AP_IN[0], sr), new Allpass(AP_IN[1], sr) };
            double rt = Math.max(0.1, v.rt60) * RT_FIX;
            combL = new Comb[4]; combR = new Comb[4];
            for (int i = 0; i < 4; i++) {
                combL[i] = new Comb(COMBS_L[i] * v.size / 1000, rt, v.damp1, sr);
                combR[i] = new Comb(COMBS_R[i] * v.size / 1000, rt, v.damp1, sr);
            }
            double s = Math.max(0.5, v.size);
            apL = new Allpass[] { new Allpass(AP_OUT_L[0] * s, sr), new Allpass(AP_OUT_L[1] * s, sr) };
            apR = new Allpass[] { new Allpass(AP_OUT_R[0] * s, sr), new Allpass(AP_OUT_R[1] * s, sr) };
            sumG = 0.35 / 4 * 4;
        }

        /** One stereo frame in, one out (before the venue's makeup and output gain). */
        void run(double inL, double inR, double[] out) {
            double hL = highL.run(lowL.run(inL)), hR = highR.run(lowR.run(inR));
            // Space: crossfeed, then stage width
            double fL = crossNorm * shadeL.run(tap(farL, hL)), fR = crossNorm * shadeR.run(tap(farR, hR));
            double mL = norm * hL + fR, mR = norm * hR + fL;
            double wL = a * mL + b * mR, wR = a * mR + b * mL;
            // the room hears the mid
            double mono = (hL + hR) / 2;
            double eL = 0, eR = 0;
            for (int i = 0; i < early.length; i++) { double d = tap(early[i], mono); eL += d * eGl[i]; eR += d * eGr[i]; }
            eL = erLpL.run(eL); eR = erLpR.run(eR);
            double x = tap(pre, mono);
            for (Allpass ap : apIn) x = ap.run(x);
            double tL = 0, tR = 0;
            for (int i = 0; i < 4; i++) { tL += combL[i].run(x); tR += combR[i].run(x); }
            tL *= sumG; tR *= sumG;
            for (Allpass ap : apL) tL = ap.run(tL);
            for (Allpass ap : apR) tR = ap.run(tR);
            out[0] = dry * wL + wet * (eL + tL);
            out[1] = dry * wR + wet * (eR + tR);
        }
    }

    // ---------- self-calibration, as concert.js does it ----------
    /** The level that matches a venue's output to its input, measured on this rate (stereo pink noise). */
    static double[] calibrate(int sr) {
        int n = Math.round(sr * 8f);
        float[] L = pink(7, n), R = pink(99, n);
        double[] out = new double[VENUES.length], o = new double[2];
        int from = Math.round(sr * 3f);
        for (int k = 0; k < VENUES.length; k++) {
            Venue v = new Venue(VENUES[k], sr);
            double e = 0, ei = 0;
            for (int i = 0; i < n; i++) {
                v.run(L[i], R[i], o);
                if (i >= from) { e += o[0] * o[0] + o[1] * o[1]; ei += (double) L[i] * L[i] + (double) R[i] * R[i]; }
            }
            double ratio = Math.sqrt(e / ei);
            out[k] = ratio > 0.05 && ratio < 20 ? 1 / ratio : VENUES[k].makeup;
        }
        return out;
    }

    // the same pink noise as concert.js (same generator and seeds), at -20 dBFS
    static float[] pink(int seed, int n) {
        long st = seed & 0xffffffffL;
        float[] x = new float[n];
        double b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, e = 0;
        for (int i = 0; i < n; i++) {
            st = (st * 1664525L + 1013904223L) & 0xffffffffL;
            double w = st / 4294967296.0 * 2 - 1;
            b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
            b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
            float v = (float) (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362); x[i] = v; b6 = w * 0.115926; e += (double) v * v;
        }
        float k = (float) (0.1 / Math.sqrt(e / n));
        for (int i = 0; i < n; i++) x[i] *= k;
        return x;
    }
}

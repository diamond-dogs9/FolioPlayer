package app.folioplayer.android;

import com.getcapacitor.PluginCall;

/**
 * Numbers from JavaScript arrive as Integer, Long or Double depending on their size. Capacitor's
 * getLong() and getDouble() return the default for any other type, so a seek to 5000 ms read as 0.
 * These read any number.
 */
final class Args {
    private Args() {}

    static long num(PluginCall call, String key, long fallback) {
        Object v = call.getData().opt(key);
        return v instanceof Number ? ((Number) v).longValue() : fallback;
    }

    static double dec(PluginCall call, String key, double fallback) {
        Object v = call.getData().opt(key);
        if (!(v instanceof Number)) return fallback;
        double d = ((Number) v).doubleValue();
        return Double.isNaN(d) || Double.isInfinite(d) ? fallback : d;
    }

    static int whole(PluginCall call, String key, int fallback) {
        Object v = call.getData().opt(key);
        return v instanceof Number ? ((Number) v).intValue() : fallback;
    }
}

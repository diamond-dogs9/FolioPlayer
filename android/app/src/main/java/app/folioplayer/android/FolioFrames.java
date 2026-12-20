package app.folioplayer.android;

import android.app.Activity;
import android.os.Handler;
import android.os.HandlerThread;
import android.view.FrameMetrics;
import android.view.Window;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The frame meter (Settings › Other › Frame meter): measures the frames the app actually puts on the
 * screen while an animation runs, as Android reports them. It is off unless turned on, and nothing it
 * records leaves the phone; the page shows the numbers so they can be copied by hand.
 */
@CapacitorPlugin(name = "FolioFrames")
public class FolioFrames extends Plugin {
    private HandlerThread thread;
    private Window.OnFrameMetricsAvailableListener listener;
    private final List<long[]> frames = Collections.synchronizedList(new ArrayList<>());   // [intended vsync, total duration] in ns

    @PluginMethod
    public void start(PluginCall call) {
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            stopListening(a);
            frames.clear();
            if (thread == null) { thread = new HandlerThread("folio-frames"); thread.start(); }
            listener = (window, metrics, dropped) -> frames.add(new long[] {
                metrics.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP),
                metrics.getMetric(FrameMetrics.TOTAL_DURATION)
            });
            a.getWindow().addOnFrameMetricsAvailableListener(listener, new Handler(thread.getLooper()));
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            stopListening(a);
            float hz = a.getWindowManager().getDefaultDisplay().getRefreshRate();
            List<long[]> f;
            synchronized (frames) { f = new ArrayList<>(frames); frames.clear(); }
            JSObject out = new JSObject();
            out.put("hz", Math.round(hz));
            // WebView can report more than one frame for one refresh: keep one per refresh, its slowest
            List<long[]> u = new ArrayList<>();
            for (long[] x : f) {
                if (!u.isEmpty() && u.get(u.size() - 1)[0] == x[0]) { long[] last = u.get(u.size() - 1); last[1] = Math.max(last[1], x[1]); }
                else u.add(new long[] { x[0], x[1] });
            }
            out.put("frames", u.size());
            if (u.size() > 2) {
                double period = 1e9 / hz;
                // the first gap is the wait before the motion starts (the page being built), reported on its own
                long first = u.get(1)[0], last = u.get(u.size() - 1)[0];
                long missed = 0, slow = 0, worstGap = 0, worstWork = 0;
                for (int i = 1; i < u.size(); i++) {
                    if (i > 1) {
                        long gap = u.get(i)[0] - u.get(i - 1)[0];
                        worstGap = Math.max(worstGap, gap);
                        missed += Math.max(0, Math.round(gap / period) - 1);
                    }
                    worstWork = Math.max(worstWork, u.get(i)[1]);
                    if (u.get(i)[1] > period * 2) slow++;
                }
                double span = (last - first) / 1e6;
                out.put("start", Math.round((u.get(1)[0] - u.get(0)[0]) / 1e5) / 10.0);   // ms before the motion's first frame
                out.put("ms", Math.round(span));
                out.put("fps", span > 0 ? Math.round((u.size() - 2) / (span / 1000.0)) : 0);
                out.put("missed", missed);              // screen refreshes with no new frame, during the motion
                out.put("slow", slow);                  // frames that took more than two refreshes to make
                out.put("worstGap", Math.round(worstGap / 1e5) / 10.0);    // ms between two frames, at most
                out.put("worstWork", Math.round(worstWork / 1e5) / 10.0);  // ms to make one frame, at most
            }
            call.resolve(out);
        });
    }

    private void stopListening(Activity a) {
        if (listener != null) {
            try { a.getWindow().removeOnFrameMetricsAvailableListener(listener); } catch (Exception ignored) { }
            listener = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (thread != null) thread.quitSafely();
    }
}

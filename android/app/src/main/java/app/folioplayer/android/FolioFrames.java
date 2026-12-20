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
            out.put("frames", f.size());
            if (f.size() > 1) {
                double period = 1e9 / hz;
                long first = f.get(0)[0], last = f.get(f.size() - 1)[0];
                long missed = 0, slow = 0, worstGap = 0, worstWork = 0;
                for (int i = 0; i < f.size(); i++) {
                    if (i > 0) {
                        long gap = f.get(i)[0] - f.get(i - 1)[0];
                        worstGap = Math.max(worstGap, gap);
                        missed += Math.max(0, Math.round(gap / period) - 1);
                    }
                    worstWork = Math.max(worstWork, f.get(i)[1]);
                    if (f.get(i)[1] > period) slow++;
                }
                double span = (last - first) / 1e6;
                out.put("ms", Math.round(span));
                out.put("fps", Math.round((f.size() - 1) / (span / 1000.0)));
                out.put("missed", missed);              // screen refreshes with no new frame
                out.put("slow", slow);                  // frames that took longer than one refresh to make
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

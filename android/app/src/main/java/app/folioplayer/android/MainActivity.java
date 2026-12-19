package app.folioplayer.android;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FolioEngineM.class);
        registerPlugin(FolioPlayback.class);
        super.onCreate(savedInstanceState);
        // Adds /_folio_media_/ on top of Capacitor's own request handling
        bridge.setWebViewClient(new FolioEngineMServer(bridge));
        EdgeToEdge.enable(this);
        preferFastestScreen();
        // Follow the phone's font size (Small to Large) but keep it within what the layout is built for
        float scale = getResources().getConfiguration().fontScale;
        bridge.getWebView().getSettings().setTextZoom(Math.round(Math.max(0.85f, Math.min(1.3f, scale)) * 100));
    }

    // Ask for the screen's fastest refresh rate (90 or 120 Hz) at its current resolution. Some phones hold apps
    // at 60 Hz unless they ask; the system still slows the screen down when nothing moves.
    private void preferFastestScreen() {
        try {
            android.view.Display d = getWindowManager().getDefaultDisplay();
            android.view.Display.Mode cur = d.getMode(), best = cur;
            for (android.view.Display.Mode m : d.getSupportedModes()) {
                if (m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight()
                    && m.getRefreshRate() > best.getRefreshRate()) best = m;
            }
            android.view.WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.preferredDisplayModeId = best.getModeId();
            getWindow().setAttributes(lp);
        } catch (Exception ignored) {
            // the phone decides
        }
    }
}

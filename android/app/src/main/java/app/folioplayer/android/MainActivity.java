package app.folioplayer.android;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FolioEngineM.class);
        registerPlugin(FolioPlayback.class);
        registerPlugin(FolioTranslate.class);
        registerPlugin(FolioFrames.class);
        registerPlugin(FolioStorage.class);
        registerPlugin(FolioFiles.class);
        super.onCreate(savedInstanceState);
        // Phones stay upright; tablets (600 dp and wider) turn with the screen, where both layouts fit
        // (newer Android ignores an upright-only app on large screens anyway and letterboxes it)
        setRequestedOrientation(getResources().getConfiguration().smallestScreenWidthDp >= 600
            ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER
            : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        // Adds /_folio_media_/ on top of Capacitor's own request handling
        bridge.setWebViewClient(new FolioEngineMServer(bridge));
        EdgeToEdge.enable(this);
        // the theme's ground from last time, painted before the page draws: no grey or white flash
        paintGround(this, bridge.getWebView(), getSharedPreferences("folio", MODE_PRIVATE).getInt("ground", 0xFF141415));
        preferFastestScreen();
        // no stretch past the top or bottom of a list: the page decides how it scrolls
        bridge.getWebView().setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
        // Follow the phone's font size (Small to Large) but keep it within what the layout is built for
        float scale = getResources().getConfiguration().fontScale;
        bridge.getWebView().getSettings().setTextZoom(Math.round(Math.max(0.85f, Math.min(1.3f, scale)) * 100));
    }

    static void paintGround(android.app.Activity a, android.webkit.WebView w, int color) {
        a.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(color));
        if (w != null) w.setBackgroundColor(color);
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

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
        // Follow the phone's font size (Small to Large) but keep it within what the layout is built for
        float scale = getResources().getConfiguration().fontScale;
        bridge.getWebView().getSettings().setTextZoom(Math.round(Math.max(0.85f, Math.min(1.3f, scale)) * 100));
    }
}

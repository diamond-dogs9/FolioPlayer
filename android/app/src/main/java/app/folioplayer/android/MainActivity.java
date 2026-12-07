package app.folioplayer.android;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FolioMusicPlugin.class);
        super.onCreate(savedInstanceState);
        // Adds /_folio_media_/ on top of Capacitor's own request handling
        bridge.setWebViewClient(new FolioWebViewClient(bridge));
        EdgeToEdge.enable(this);
    }
}

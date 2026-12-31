package com.cmstudiosug.retailos;

import android.os.Bundle;
import android.view.KeyEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN &&
            (event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP || event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            String button = event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP ? "volume_up" : "volume_down";
            if (getBridge() != null && getBridge().getWebView() != null) {
                String script = "window.dispatchEvent(new CustomEvent('cm-retailos-volume-button',{detail:{button:'" + button + "'}}));";
                getBridge().getWebView().evaluateJavascript(script, null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}

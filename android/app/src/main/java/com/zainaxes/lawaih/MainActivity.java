package com.zainaxes.lawaih;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LawaihNativePlugins.LawaihSharePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihVoicePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihUpdaterPlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihMediaBridgePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihExportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

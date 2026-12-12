package com.zainaxes.lawaih;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    public static final String ACTION_VOICE_SEARCH = "com.zainaxes.lawaih.ACTION_VOICE_SEARCH";

    private PermissionRequest pendingWebAudioRequest;
    private ActivityResultLauncher<String> micPermissionLauncher;
    private ActivityResultLauncher<Intent> voiceSearchLauncher;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LawaihNativePlugins.LawaihSharePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihVoicePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihUpdaterPlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihMediaBridgePlugin.class);
        registerPlugin(LawaihNativePlugins.LawaihExportPlugin.class);
        registerPlugin(LawaihSilentPlugin.class);
        super.onCreate(savedInstanceState);

        micPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                PermissionRequest req = pendingWebAudioRequest;
                pendingWebAudioRequest = null;
                if (req == null) return;
                if (granted) {
                    req.grant(req.getResources());
                } else {
                    req.deny();
                }
            }
        );

        voiceSearchLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    ArrayList<String> matches = result.getData()
                        .getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                    String spoken = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                    if (spoken != null && !spoken.trim().isEmpty()) {
                        try {
                            String encoded = URLEncoder.encode(spoken.trim(), StandardCharsets.UTF_8.name());
                            LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink("/search?q=" + encoded);
                            return;
                        } catch (Exception ignored) {
                        }
                    }
                }
                LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink("/search?focus=1");
            }
        );

        installAudioCaptureWebChromeClient();
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void installAudioCaptureWebChromeClient() {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;

        webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (request == null) return;
                boolean needsAudio = false;
                for (String res : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        needsAudio = true;
                        break;
                    }
                }
                if (!needsAudio) {
                    super.onPermissionRequest(request);
                    return;
                }
                runOnUiThread(() -> {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebAudioRequest = request;
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                    }
                });
            }
        });
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();

        if (ACTION_VOICE_SEARCH.equals(action)) {
            launchNativeVoiceSearch();
            return;
        }

        // Direct explicit route extra from widgets
        String explicitRoute = intent.getStringExtra("lawaih_route");
        if (explicitRoute != null && explicitRoute.startsWith("/")) {
            LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink(explicitRoute);
            return;
        }

        Uri data = intent.getData();
        if (data == null) return;
        String scheme = data.getScheme();
        if ("taffarus".equalsIgnoreCase(scheme) || "lawaih".equalsIgnoreCase(scheme)) {
            if ("voice-search".equalsIgnoreCase(data.getHost())) {
                launchNativeVoiceSearch();
                return;
            }
            String host = data.getHost() != null ? "/" + data.getHost() : "";
            String path = data.getPath() != null ? data.getPath() : "";
            String query = data.getEncodedQuery() != null ? "?" + data.getEncodedQuery() : "";
            String target = (host + path + query);
            if (target.isEmpty()) target = "/";
            LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink(target);
        } else if ("https".equalsIgnoreCase(scheme) && ("taffarus.com".equalsIgnoreCase(data.getHost()) || "www.taffarus.com".equalsIgnoreCase(data.getHost()))) {
            String path = data.getPath() != null && !data.getPath().isEmpty() ? data.getPath() : "/";
            String query = data.getEncodedQuery() != null ? "?" + data.getEncodedQuery() : "";
            LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink(path + query);
        }
    }

    private void launchNativeVoiceSearch() {
        Intent speechIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
        speechIntent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak Surah, Naat, or Scholar name");
        try {
            voiceSearchLauncher.launch(speechIntent);
        } catch (Exception e) {
            // Device lacks Google Speech Recognizer — fall back to in-app WebView voice recorder
            LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchDeepLink("/search?voice=1");
        }
    }
}

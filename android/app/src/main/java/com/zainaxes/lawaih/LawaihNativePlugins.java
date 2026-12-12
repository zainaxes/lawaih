package com.zainaxes.lawaih;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.speech.RecognizerIntent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Locale;
import org.json.JSONObject;

public class LawaihNativePlugins {

    @CapacitorPlugin(name = "LawaihShare")
    public static class LawaihSharePlugin extends Plugin {
        @PluginMethod
        public void shareClip(PluginCall call) {
            String base64 = call.getString("base64", "");
            String filename = call.getString("filename", "taffarus-clip.mp4");
            String target = call.getString("target", "system");
            if (base64 == null || base64.isEmpty()) {
                call.reject("Missing clip data");
                return;
            }
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File outFile = new File(getContext().getCacheDir(), filename);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                Uri contentUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    outFile
                );
                Intent shareIntent;
                if ("instagram".equalsIgnoreCase(target)) {
                    shareIntent = new Intent("com.instagram.share.ADD_TO_STORY");
                    shareIntent.setDataAndType(contentUri, "video/mp4");
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    getActivity().grantUriPermission("com.instagram.android", contentUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } else {
                    shareIntent = new Intent(Intent.ACTION_SEND);
                    shareIntent.setType("video/mp4");
                    shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if ("whatsapp".equalsIgnoreCase(target)) {
                        shareIntent.setPackage("com.whatsapp");
                    }
                    shareIntent = Intent.createChooser(shareIntent, "Share Taffarus Clip");
                }
                getActivity().startActivity(shareIntent);
                call.resolve(new JSObject().put("ok", true));
            } catch (Exception e) {
                call.reject("Share failed: " + e.getMessage());
            }
        }
    }

    @CapacitorPlugin(name = "LawaihVoice")
    public static class LawaihVoicePlugin extends Plugin {
        @PluginMethod
        public void startListening(PluginCall call) {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak Surah, Naat, or Scholar name");
            try {
                startActivityForResult(call, intent, "onSpeechResult");
            } catch (Exception e) {
                call.reject("SpeechRecognizer unavailable");
            }
        }

        @ActivityCallback
        private void onSpeechResult(PluginCall call, ActivityResult result) {
            if (call == null) return;
            if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                call.resolve(new JSObject().put("transcript", text));
            } else {
                call.reject("Cancelled");
            }
        }
    }

    @CapacitorPlugin(name = "LawaihUpdater")
    public static class LawaihUpdaterPlugin extends Plugin {
        @PluginMethod
        public void getAppBuildInfo(PluginCall call) {
            call.resolve(
                new JSObject()
                    .put("versionCode", BuildConfig.VERSION_CODE)
                    .put("versionName", BuildConfig.VERSION_NAME)
                    .put("allowInAppApkUpdate", BuildConfig.ALLOW_IN_APP_APK_UPDATE)
            );
        }

        private HttpURLConnection openHttpsWithRedirects(String initialUrl, int timeoutMs) throws Exception {
            String currentUrl = initialUrl;
            for (int hop = 0; hop < 6; hop++) {
                URL parsed = new URL(currentUrl);
                if (!"https".equalsIgnoreCase(parsed.getProtocol())) {
                    throw new SecurityException("Only HTTPS update URLs are allowed");
                }
                HttpURLConnection conn = (HttpURLConnection) parsed.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs * 2);
                conn.setRequestProperty("User-Agent", "TaffarusAndroidUpdater/1.0");
                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (location == null || location.isEmpty()) {
                        throw new IllegalStateException("Empty redirect location");
                    }
                    currentUrl = new URL(parsed, location).toString();
                    continue;
                }
                return conn;
            }
            throw new IllegalStateException("Too many redirects");
        }

        @PluginMethod
        public void checkAndInstallApk(PluginCall call) {
            if (!BuildConfig.ALLOW_IN_APP_APK_UPDATE) {
                call.resolve(new JSObject().put("available", false).put("playstore", true));
                return;
            }
            boolean force = Boolean.TRUE.equals(call.getBoolean("force", false));
            new Thread(() -> {
                try {
                    HttpURLConnection conn = openHttpsWithRedirects(
                        "https://taffarus.com/releases/latest.json?t=" + System.currentTimeMillis(),
                        8000
                    );
                    if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) {
                        conn.disconnect();
                        call.resolve(new JSObject().put("available", false));
                        return;
                    }
                    StringBuilder sb = new StringBuilder();
                    try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = is.read(buf)) > 0) {
                            sb.append(new String(buf, 0, n));
                        }
                    } finally {
                        conn.disconnect();
                    }
                    JSONObject json = new JSONObject(sb.toString());
                    JSONObject androidObj = json.optJSONObject("android");
                    if (androidObj == null) {
                        call.resolve(new JSObject().put("available", false));
                        return;
                    }
                    int remoteCode = androidObj.optInt("version_code", 0);
                    String remoteName = json.optString("version", "");
                    String apkUrl = androidObj.optString("apk_url", "");
                    if ((!force && remoteCode <= BuildConfig.VERSION_CODE) || apkUrl.isEmpty()) {
                        call.resolve(new JSObject().put("available", false));
                        return;
                    }
                    File apkFile = new File(getContext().getCacheDir(), "taffarus-update.apk");
                    HttpURLConnection dl = openHttpsWithRedirects(apkUrl, 15000);
                    if (dl.getResponseCode() != HttpURLConnection.HTTP_OK) {
                        dl.disconnect();
                        call.reject("APK download returned HTTP " + dl.getResponseCode());
                        return;
                    }
                    try (InputStream in = new BufferedInputStream(dl.getInputStream());
                         FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    } finally {
                        dl.disconnect();
                    }
                    Uri apkUri = FileProvider.getUriForFile(
                        getContext(), getContext().getPackageName() + ".fileprovider", apkFile
                    );
                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(install);
                    call.resolve(
                        new JSObject()
                            .put("available", true)
                            .put("versionCode", remoteCode)
                            .put("versionName", remoteName)
                    );
                } catch (Exception e) {
                    call.reject("Update check failed: " + e.getMessage());
                }
            }).start();
        }
    }

    @CapacitorPlugin(name = "LawaihMediaBridge")
    public static class LawaihMediaBridgePlugin extends Plugin {
        private static volatile LawaihMediaBridgePlugin activeInstance;
        private static volatile String pendingDeepLink = null;

        @Override
        public void load() {
            super.load();
            activeInstance = this;
        }

        @Override
        protected void handleOnDestroy() {
            if (activeInstance == this) {
                activeInstance = null;
            }
            super.handleOnDestroy();
        }

        public static void dispatchDeepLink(String path) {
            if (path == null || path.isEmpty()) return;
            pendingDeepLink = path;
            LawaihMediaBridgePlugin inst = activeInstance;
            if (inst != null) {
                JSObject payload = new JSObject();
                payload.put("path", path);
                inst.notifyListeners("deepLink", payload, true);
            }
        }

        public static boolean dispatchNativeMediaCommand(String command) {
            if (command == null || command.isEmpty()) return false;
            LawaihMediaBridgePlugin inst = activeInstance;
            if (inst != null) {
                JSObject payload = new JSObject();
                payload.put("command", command);
                inst.notifyListeners("mediaCommand", payload, false);
                return true;
            }
            return false;
        }

        @PluginMethod
        public void getPendingDeepLink(PluginCall call) {
            String path = pendingDeepLink;
            pendingDeepLink = null;
            JSObject out = new JSObject();
            out.put("path", path != null ? path : "");
            call.resolve(out);
        }

        @PluginMethod
        public void updateState(PluginCall call) {
            String title = call.getString("title", "Taffarus Audio");
            String creator = call.getString("creator", "Taffarus");
            String coverUrl = call.getString("coverUrl", "");
            boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));

            // Always update widget immediately (even if app is backgrounded on Android 12+)
            LawaihNowPlayingWidgetProvider.updateAllWidgets(
                getContext(), title, creator, coverUrl, isPlaying
            );

            try {
                Intent svc = new Intent(getContext(), LawaihMediaService.class);
                svc.setAction(LawaihMediaService.ACTION_UPDATE);
                svc.putExtra("title", title);
                svc.putExtra("creator", creator);
                svc.putExtra("cover_url", coverUrl);
                svc.putExtra("is_playing", isPlaying);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(getContext(), svc);
                } else {
                    getContext().startService(svc);
                }
            } catch (Exception ignored) {
                // Background FGS restriction on Android 12+; widget is already updated above
            }
            call.resolve();
        }
    }

    @CapacitorPlugin(name = "LawaihExport")
    public static class LawaihExportPlugin extends Plugin {
        @PluginMethod
        public void startForeground(PluginCall call) {
            Intent svc = new Intent(getContext(), LawaihExportService.class);
            svc.setAction(LawaihExportService.ACTION_START);
            svc.putExtra("title", call.getString("title", "Taffarus Clip"));
            svc.putExtra("progress", call.getInt("progress", 0));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(getContext(), svc);
            } else {
                getContext().startService(svc);
            }
            call.resolve();
        }

        @PluginMethod
        public void updateProgress(PluginCall call) {
            Intent svc = new Intent(getContext(), LawaihExportService.class);
            svc.setAction(LawaihExportService.ACTION_PROGRESS);
            svc.putExtra("title", call.getString("title", "Taffarus Clip"));
            svc.putExtra("progress", call.getInt("progress", 0));
            getContext().startService(svc);
            call.resolve();
        }

        @PluginMethod
        public void stopForeground(PluginCall call) {
            Intent svc = new Intent(getContext(), LawaihExportService.class);
            svc.setAction(LawaihExportService.ACTION_STOP);
            getContext().startService(svc);
            call.resolve();
        }

        @PluginMethod
        public void saveToMovies(PluginCall call) {
            String base64 = call.getString("base64", "");
            String filename = call.getString("filename", "taffarus-clip.mp4");
            String title = call.getString("title", "Taffarus Clip");
            if (base64 == null || base64.isEmpty()) {
                call.reject("Missing MP4 payload");
                return;
            }
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String savedUri = "Movies/Taffarus/" + filename;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Video.Media.DISPLAY_NAME, filename);
                    values.put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                    values.put(
                        android.provider.MediaStore.Video.Media.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_MOVIES + "/Taffarus"
                    );
                    Uri itemUri = getContext().getContentResolver().insert(
                        android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values
                    );
                    if (itemUri != null) {
                        try (java.io.OutputStream os = getContext().getContentResolver().openOutputStream(itemUri)) {
                            if (os != null) os.write(bytes);
                        }
                        savedUri = itemUri.toString();
                    }
                } else {
                    File outDir = new File(getContext().getExternalFilesDir(android.os.Environment.DIRECTORY_MOVIES), "Taffarus");
                    if (!outDir.exists()) outDir.mkdirs();
                    File outFile = new File(outDir, filename);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    savedUri = outFile.getAbsolutePath();
                }

                Intent done = new Intent(getContext(), LawaihExportService.class);
                done.setAction(LawaihExportService.ACTION_DONE);
                done.putExtra("title", title);
                getContext().startService(done);

                call.resolve(new JSObject().put("uri", savedUri));
            } catch (Exception e) {
                call.reject("Save to Movies failed: " + e.getMessage());
            }
        }

        @PluginMethod
        public void shareVideo(PluginCall call) {
            String rawUri = call.getString("uri", "");
            String title = call.getString("title", "Taffarus Clip");
            String text = call.getString("text", "");
            if (rawUri == null || rawUri.isEmpty()) {
                call.reject("Missing video URI");
                return;
            }
            try {
                Uri shareUri;
                if (rawUri.startsWith("content://")) {
                    shareUri = Uri.parse(rawUri);
                } else {
                    String path = rawUri.startsWith("file://") ? Uri.parse(rawUri).getPath() : rawUri;
                    File f = new File(path);
                    if (!f.exists()) {
                        call.reject("Saved video file not found");
                        return;
                    }
                    shareUri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        f
                    );
                }
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("video/mp4");
                intent.putExtra(Intent.EXTRA_STREAM, shareUri);
                if (title != null && !title.isEmpty()) {
                    intent.putExtra(Intent.EXTRA_SUBJECT, title);
                }
                if (text != null && !text.isEmpty()) {
                    intent.putExtra(Intent.EXTRA_TEXT, text);
                }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(intent, "Share Clip");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> getActivity().startActivity(chooser));
                call.resolve();
            } catch (Exception e) {
                call.reject("Native share failed: " + e.getMessage());
            }
        }
    }
}

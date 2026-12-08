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
            String filename = call.getString("filename", "lawaih-clip.mp4");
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
                    shareIntent = Intent.createChooser(shareIntent, "Share Lawaih Clip");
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
        public void checkAndInstallApk(PluginCall call) {
            if (!BuildConfig.ALLOW_IN_APP_APK_UPDATE) {
                call.resolve(new JSObject().put("available", false).put("playstore", true));
                return;
            }
            new Thread(() -> {
                try {
                    URL manifestUrl = new URL("https://lawaih.zainaxes.com/releases/latest.json");
                    HttpURLConnection conn = (HttpURLConnection) manifestUrl.openConnection();
                    conn.setConnectTimeout(6000);
                    conn.setReadTimeout(8000);
                    StringBuilder sb = new StringBuilder();
                    try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = is.read(buf)) > 0) {
                            sb.append(new String(buf, 0, n));
                        }
                    }
                    JSONObject json = new JSONObject(sb.toString());
                    JSONObject androidObj = json.optJSONObject("android");
                    if (androidObj == null) {
                        call.resolve(new JSObject().put("available", false));
                        return;
                    }
                    int remoteCode = androidObj.optInt("version_code", 0);
                    String apkUrl = androidObj.optString("apk_url", "");
                    if (remoteCode <= BuildConfig.VERSION_CODE || apkUrl.isEmpty()) {
                        call.resolve(new JSObject().put("available", false));
                        return;
                    }
                    File apkFile = new File(getContext().getCacheDir(), "lawaih-update.apk");
                    HttpURLConnection dl = (HttpURLConnection) new URL(apkUrl).openConnection();
                    try (InputStream in = dl.getInputStream(); FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    }
                    Uri apkUri = FileProvider.getUriForFile(
                        getContext(), getContext().getPackageName() + ".fileprovider", apkFile
                    );
                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(install);
                    call.resolve(new JSObject().put("available", true).put("versionCode", remoteCode));
                } catch (Exception e) {
                    call.reject("Update check failed: " + e.getMessage());
                }
            }).start();
        }
    }

    @CapacitorPlugin(name = "LawaihMediaBridge")
    public static class LawaihMediaBridgePlugin extends Plugin {
        @PluginMethod
        public void updateState(PluginCall call) {
            Intent svc = new Intent(getContext(), LawaihMediaService.class);
            svc.setAction(LawaihMediaService.ACTION_UPDATE);
            svc.putExtra("title", call.getString("title", "Lawaih Audio"));
            svc.putExtra("creator", call.getString("creator", "Lawaih"));
            svc.putExtra("is_playing", Boolean.TRUE.equals(call.getBoolean("isPlaying", false)));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(getContext(), svc);
            } else {
                getContext().startService(svc);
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
            svc.putExtra("title", call.getString("title", "Lawaih Clip"));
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
            svc.putExtra("title", call.getString("title", "Lawaih Clip"));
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
            String filename = call.getString("filename", "lawaih-clip.mp4");
            String title = call.getString("title", "Lawaih Clip");
            if (base64 == null || base64.isEmpty()) {
                call.reject("Missing MP4 payload");
                return;
            }
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String savedUri = "Movies/Lawaih/" + filename;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Video.Media.DISPLAY_NAME, filename);
                    values.put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                    values.put(
                        android.provider.MediaStore.Video.Media.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_MOVIES + "/Lawaih"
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
                    File outDir = new File(getContext().getExternalFilesDir(android.os.Environment.DIRECTORY_MOVIES), "Lawaih");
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
            String title = call.getString("title", "Lawaih Clip");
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

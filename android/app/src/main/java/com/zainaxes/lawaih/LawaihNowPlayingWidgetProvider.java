package com.zainaxes.lawaih;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.net.Uri;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LawaihNowPlayingWidgetProvider extends AppWidgetProvider {
    private static final ExecutorService ARTWORK_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final int MAX_COVER_PX = 256;
    private static volatile String cachedCoverUrl = "";
    private static volatile Bitmap cachedCoverBitmap = null;

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null || appWidgetIds.length == 0) return;
        updateWidgetsInternal(context.getApplicationContext(), appWidgetManager, appWidgetIds);
    }

    public static void updateAllWidgets(
        Context context,
        String title,
        String creator,
        String coverUrl,
        boolean isPlaying
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        if (title != null && !title.isEmpty()) editor.putString("title", title);
        if (creator != null && !creator.isEmpty()) editor.putString("creator", creator);
        if (coverUrl != null) editor.putString("cover_url", coverUrl);
        editor.putBoolean("is_playing", isPlaying);
        editor.apply();
        refreshAllWidgets(context);
    }

    public static void refreshAllWidgets(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        AppWidgetManager mgr = AppWidgetManager.getInstance(appCtx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(appCtx, LawaihNowPlayingWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        updateWidgetsInternal(appCtx, mgr, ids);
    }

    private static void updateWidgetsInternal(Context context, AppWidgetManager mgr, int[] ids) {
        SharedPreferences prefs = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        String coverUrl = prefs.getString("cover_url", "");
        Bitmap immediateBitmap = (coverUrl != null && !coverUrl.isEmpty() && coverUrl.equals(cachedCoverUrl))
            ? cachedCoverBitmap
            : null;

        for (int id : ids) {
            mgr.updateAppWidget(id, buildViews(context, immediateBitmap));
        }

        if (coverUrl != null && !coverUrl.isEmpty() && immediateBitmap == null) {
            final String targetUrl = coverUrl;
            ARTWORK_EXECUTOR.execute(() -> {
                Bitmap fetched = loadDownscaledCover(targetUrl);
                if (fetched != null) {
                    cachedCoverUrl = targetUrl;
                    cachedCoverBitmap = fetched;
                    // Re-verify coverUrl hasn't changed while downloading
                    String latestUrl = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE)
                        .getString("cover_url", "");
                    if (targetUrl.equals(latestUrl)) {
                        for (int id : ids) {
                            mgr.updateAppWidget(id, buildViews(context, fetched));
                        }
                    }
                }
            });
        }
    }

    private static RemoteViews buildViews(Context context, Bitmap coverBitmap) {
        SharedPreferences prefs = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        String title = prefs.getString("title", "Lawaih Audio");
        String creator = prefs.getString("creator", "Tap to listen");
        boolean isPlaying = prefs.getBoolean("is_playing", false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_now_playing);
        views.setTextViewText(R.id.widget_np_title, title);
        views.setTextViewText(R.id.widget_np_creator, creator);

        if (coverBitmap != null && !coverBitmap.isRecycled()) {
            views.setImageViewBitmap(R.id.widget_np_cover, coverBitmap);
        } else {
            views.setImageViewResource(R.id.widget_np_cover, R.drawable.ic_widget_lawaih);
        }

        views.setImageViewResource(
            R.id.widget_np_play_pause,
            isPlaying ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play
        );

        Intent openApp = new Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://lawaih.zainaxes.com/"),
            context,
            MainActivity.class
        );
        openApp.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
            context, 200, openApp, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_np_root, openPi);

        // Use PendingIntent.getBroadcast() so controls work reliably in background on Android 12+
        views.setOnClickPendingIntent(R.id.widget_np_prev, broadcastPi(context, LawaihMediaService.ACTION_PREV, 201));
        views.setOnClickPendingIntent(R.id.widget_np_play_pause, broadcastPi(context, LawaihMediaService.ACTION_PLAY_PAUSE, 202));
        views.setOnClickPendingIntent(R.id.widget_np_next, broadcastPi(context, LawaihMediaService.ACTION_NEXT, 203));
        return views;
    }

    private static PendingIntent broadcastPi(Context ctx, String action, int reqCode) {
        Intent i = new Intent(ctx, LawaihMediaActionReceiver.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(
            ctx, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static Bitmap loadDownscaledCover(String urlStr) {
        if (urlStr == null || urlStr.isEmpty()) return null;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return null;
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("User-Agent", "LawaihWidget/1.0");
            if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) return null;

            byte[] data;
            try (InputStream is = conn.getInputStream();
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > 2 * 1024 * 1024) return null; // 2MB cap
                    baos.write(buf, 0, n);
                }
                data = baos.toByteArray();
            }

            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            int inSampleSize = 1;
            while ((bounds.outWidth / inSampleSize) > MAX_COVER_PX * 2
                || (bounds.outHeight / inSampleSize) > MAX_COVER_PX * 2) {
                inSampleSize *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = inSampleSize;
            Bitmap decoded = BitmapFactory.decodeByteArray(data, 0, data.length, decodeOpts);
            if (decoded == null) return null;

            Bitmap square = centerCropSquare(decoded, MAX_COVER_PX);
            if (square != decoded) decoded.recycle();
            Bitmap rounded = roundCorners(square, 28f);
            if (rounded != square) square.recycle();
            return rounded;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static Bitmap centerCropSquare(Bitmap src, int targetSize) {
        int size = Math.min(src.getWidth(), src.getHeight());
        int x = (src.getWidth() - size) / 2;
        int y = (src.getHeight() - size) / 2;
        Bitmap cropped = Bitmap.createBitmap(src, x, y, size, size);
        if (size <= targetSize) return cropped;
        Bitmap scaled = Bitmap.createScaledBitmap(cropped, targetSize, targetSize, true);
        if (scaled != cropped) cropped.recycle();
        return scaled;
    }

    private static Bitmap roundCorners(Bitmap src, float radiusPx) {
        Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Rect rect = new Rect(0, 0, src.getWidth(), src.getHeight());
        RectF rectF = new RectF(rect);
        canvas.drawRoundRect(rectF, radiusPx, radiusPx, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(src, rect, rect, paint);
        return out;
    }
}

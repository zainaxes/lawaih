package com.zainaxes.lawaih;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

public class LawaihNowPlayingWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            appWidgetManager.updateAppWidget(widgetId, buildViews(context));
        }
    }

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(context, LawaihNowPlayingWidgetProvider.class));
        for (int id : ids) {
            mgr.updateAppWidget(id, buildViews(context));
        }
    }

    private static RemoteViews buildViews(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        String title = prefs.getString("title", "Lawaih Audio");
        String creator = prefs.getString("creator", "Tap to listen");
        boolean isPlaying = prefs.getBoolean("is_playing", false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_now_playing);
        views.setTextViewText(R.id.widget_np_title, title);
        views.setTextViewText(R.id.widget_np_creator, creator);
        views.setImageViewResource(
            R.id.widget_np_play_pause,
            isPlaying ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play
        );

        Intent openApp = new Intent(context, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
            context, 201, openApp, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_np_root, openPi);

        views.setOnClickPendingIntent(R.id.widget_np_prev, servicePi(context, LawaihMediaService.ACTION_PREV, 202));
        views.setOnClickPendingIntent(R.id.widget_np_play_pause, servicePi(context, LawaihMediaService.ACTION_PLAY_PAUSE, 203));
        views.setOnClickPendingIntent(R.id.widget_np_next, servicePi(context, LawaihMediaService.ACTION_NEXT, 204));
        return views;
    }

    private static PendingIntent servicePi(Context ctx, String action, int reqCode) {
        Intent i = new Intent(ctx, LawaihMediaService.class);
        i.setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(
                ctx, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
        }
        return PendingIntent.getService(
            ctx, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}

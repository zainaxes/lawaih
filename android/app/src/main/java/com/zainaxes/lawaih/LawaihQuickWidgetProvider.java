package com.zainaxes.lawaih;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

public class LawaihQuickWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_search);
            views.setOnClickPendingIntent(R.id.widget_search_pill, routePi(context, "/search?focus=1", 101));
            views.setOnClickPendingIntent(R.id.widget_voice_btn, voicePi(context, 102));
            views.setOnClickPendingIntent(R.id.widget_tile_quran, routePi(context, "/quran", 103));
            views.setOnClickPendingIntent(R.id.widget_tile_clips, routePi(context, "/clips", 104));
            views.setOnClickPendingIntent(R.id.widget_tile_naats, routePi(context, "/naats", 105));
            views.setOnClickPendingIntent(R.id.widget_tile_liked, routePi(context, "/liked", 106));
            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }

    private PendingIntent routePi(Context ctx, String path, int reqCode) {
        Intent intent = new Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://lawaih.zainaxes.com" + path),
            ctx,
            MainActivity.class
        );
        intent.putExtra("lawaih_route", path);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            ctx, reqCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private PendingIntent voicePi(Context ctx, int reqCode) {
        Intent intent = new Intent(MainActivity.ACTION_VOICE_SEARCH, null, ctx, MainActivity.class);
        intent.setData(Uri.parse("lawaih://voice-search"));
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            ctx, reqCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}

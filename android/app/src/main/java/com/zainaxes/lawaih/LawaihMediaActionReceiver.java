package com.zainaxes.lawaih;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.SystemClock;
import android.view.KeyEvent;

/**
 * Handles widget & notification media playback button actions safely via
 * PendingIntent.getBroadcast() without triggering Android 12+ background
 * ForegroundServiceStartNotAllowedException.
 */
public class LawaihMediaActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        SharedPreferences prefs = context.getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        String command;
        int mediaKeyCode;

        if (LawaihMediaService.ACTION_PLAY_PAUSE.equals(action)) {
            boolean wasPlaying = prefs.getBoolean("is_playing", false);
            boolean nextPlaying = !wasPlaying;
            prefs.edit().putBoolean("is_playing", nextPlaying).apply();
            command = "toggle";
            mediaKeyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
            LawaihNowPlayingWidgetProvider.refreshAllWidgets(context);
        } else if (LawaihMediaService.ACTION_NEXT.equals(action)) {
            command = "next";
            mediaKeyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
        } else if (LawaihMediaService.ACTION_PREV.equals(action)) {
            command = "previous";
            mediaKeyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        } else {
            return;
        }

        // 1. Primary path: dispatch directly into active Capacitor JS bridge listener
        boolean deliveredToBridge = LawaihNativePlugins.LawaihMediaBridgePlugin.dispatchNativeMediaCommand(command);

        // 2. Notify running MediaService (if active) without throwing on Android 12+ background FGS limits
        try {
            Intent svc = new Intent(context, LawaihMediaService.class);
            svc.setAction(action);
            svc.putExtra("from_receiver", true);
            context.startService(svc);
        } catch (IllegalStateException ignored) {
            // App is backgrounded on Android 12+; handled via bridge/AudioManager below
        } catch (Exception ignored) {
        }

        // 3. Fallback when WebView bridge isn't currently attached: dispatch system media key event
        if (!deliveredToBridge) {
            try {
                AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    long now = SystemClock.uptimeMillis();
                    am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, mediaKeyCode, 0));
                    am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, mediaKeyCode, 0));
                }
            } catch (Exception ignored) {
            }
        }
    }
}

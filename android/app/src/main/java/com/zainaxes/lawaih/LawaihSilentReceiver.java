package com.zainaxes.lawaih;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;

/**
 * Native Android BroadcastReceiver for Taffarus Masjid Auto-Silent & 5-Min-Early Prayer Reminders.
 *
 * Executes reliably even when the app is closed or screen is locked:
 * - ACTION_SILENT_START: saves prior interruptionFilter + ringerMode, switches to INTERRUPTION_FILTER_NONE
 * - ACTION_SILENT_END: restores the exact saved interruptionFilter + ringerMode
 * - ACTION_PRAYER_REMINDER: posts local 5-minute-early Salah notification
 * - BOOT_COMPLETED / TIMEZONE_CHANGED / TIME_SET: re-schedules all future windows & reminders from SharedPreferences
 */
public class LawaihSilentReceiver extends BroadcastReceiver {
    public static final String ACTION_SILENT_START = "com.zainaxes.lawaih.ACTION_SILENT_START";
    public static final String ACTION_SILENT_END = "com.zainaxes.lawaih.ACTION_SILENT_END";
    public static final String ACTION_PRAYER_REMINDER = "com.zainaxes.lawaih.ACTION_PRAYER_REMINDER";

    public static final String PREFS_NAME = "lawaih_salah_silent_prefs";
    public static final String KEY_SAVED_FILTER = "saved_interruption_filter";
    public static final String KEY_SAVED_RINGER = "saved_ringer_mode";
    public static final String KEY_IS_SILENT_ACTIVE = "is_silent_active";
    public static final String KEY_WINDOWS_JSON = "scheduled_silent_windows_json";
    public static final String KEY_REMINDERS_JSON = "scheduled_prayer_reminders_json";
    public static final String KEY_WINDOW_COUNT = "scheduled_silent_window_count";
    public static final String KEY_REMINDER_COUNT = "scheduled_prayer_reminder_count";

    private static final String REMINDER_CHANNEL_ID = "lawaih_salah_reminders";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        if (ACTION_SILENT_START.equals(action)) {
            activateSilentMode(context);
        } else if (ACTION_SILENT_END.equals(action)) {
            restorePreviousAudioMode(context);
        } else if (ACTION_PRAYER_REMINDER.equals(action)) {
            String title = intent.getStringExtra("title");
            String body = intent.getStringExtra("body");
            int notifId = intent.getIntExtra("notif_id", 4100);
            showPrayerReminderNotification(context, notifId, title, body);
        } else if (
            Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
        ) {
            LawaihSilentPlugin.rescheduleAllFromPrefs(context);
        }
    }

    public static void activateSilentMode(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !nm.isNotificationPolicyAccessGranted()) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);

        // Only capture prior state on initial entry so overlapping/chained starts never overwrite it
        if (!prefs.getBoolean(KEY_IS_SILENT_ACTIVE, false)) {
            int priorFilter = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? nm.getCurrentInterruptionFilter()
                : NotificationManager.INTERRUPTION_FILTER_ALL;
            int priorRinger = am != null ? am.getRingerMode() : AudioManager.RINGER_MODE_NORMAL;
            prefs.edit()
                .putInt(KEY_SAVED_FILTER, priorFilter)
                .putInt(KEY_SAVED_RINGER, priorRinger)
                .putBoolean(KEY_IS_SILENT_ACTIVE, true)
                .apply();
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_NONE);
            }
            if (am != null) {
                am.setRingerMode(AudioManager.RINGER_MODE_SILENT);
            }
        } catch (SecurityException ignored) {
            // Policy access revoked by user
        }
    }

    public static void restorePreviousAudioMode(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_IS_SILENT_ACTIVE, false)) {
            return;
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);

        int savedFilter = prefs.getInt(KEY_SAVED_FILTER, NotificationManager.INTERRUPTION_FILTER_ALL);
        int savedRinger = prefs.getInt(KEY_SAVED_RINGER, AudioManager.RINGER_MODE_NORMAL);

        prefs.edit().putBoolean(KEY_IS_SILENT_ACTIVE, false).apply();

        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !nm.isNotificationPolicyAccessGranted()) {
            return;
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                nm.setInterruptionFilter(savedFilter);
            }
            if (am != null) {
                am.setRingerMode(savedRinger);
            }
        } catch (SecurityException ignored) {
            // Policy access revoked by user
        }
    }

    private void showPrayerReminderNotification(Context context, int notifId, String title, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel existing = nm.getNotificationChannel(REMINDER_CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    REMINDER_CHANNEL_ID,
                    "Salah Reminders",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("5-minute-early Salah and Nawafil alerts");
                nm.createNotificationChannel(channel);
            }
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.putExtra("lawaih_route", "/tools/salah");
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPending = PendingIntent.getActivity(context, notifId, launchIntent, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, REMINDER_CHANNEL_ID)
            .setSmallIcon(context.getApplicationInfo().icon)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Salah Reminder")
            .setContentText(body != null ? body : "Prayer time in 5 minutes")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(contentPending);

        try {
            nm.notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS permission not granted on Android 13+
        }
    }
}

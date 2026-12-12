package com.zainaxes.lawaih;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Capacitor Plugin for Taffarus Masjid Auto-Silent (Do Not Disturb) & Exact Prayer Alarms.
 *
 * Exposes:
 * - checkPermission()
 * - requestPermission() -> opens Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS
 * - scheduleSilentWindows({ windows })
 * - cancelAllSilentWindows()
 * - schedulePrayerReminders({ reminders })
 * - cancelAllPrayerReminders()
 */
@CapacitorPlugin(name = "LawaihSilent")
public class LawaihSilentPlugin extends Plugin {
    private static final int SILENT_START_BASE_REQ = 71000;
    private static final int SILENT_END_BASE_REQ = 72000;
    private static final int REMINDER_BASE_REQ = 74000;

    @PluginMethod
    public void checkPermission(PluginCall call) {
        Context ctx = getContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean dndGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || (nm != null && nm.isNotificationPolicyAccessGranted());

        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        boolean exactAlarms = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
            || (am != null && am.canScheduleExactAlarms());

        boolean notificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;

        JSObject out = new JSObject();
        out.put("granted", dndGranted);
        out.put("canScheduleExactAlarms", exactAlarms);
        out.put("notificationsGranted", notificationsGranted);
        call.resolve(out);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
                return;
            }
            call.resolve(new JSObject().put("opened", false));
        } catch (Exception e) {
            call.reject("Unable to open Do Not Disturb settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void scheduleSilentWindows(PluginCall call) {
        JSArray windows = call.getArray("windows");
        if (windows == null) {
            cancelSilentAlarms(getContext(), true);
            call.resolve(new JSObject().put("scheduled", 0));
            return;
        }
        int scheduled = persistAndScheduleSilentWindows(getContext(), windows.toString());
        call.resolve(new JSObject().put("scheduled", scheduled));
    }

    @PluginMethod
    public void cancelAllSilentWindows(PluginCall call) {
        cancelSilentAlarms(getContext(), true);
        call.resolve(new JSObject().put("cancelled", true));
    }

    @PluginMethod
    public void schedulePrayerReminders(PluginCall call) {
        JSArray reminders = call.getArray("reminders");
        if (reminders == null) {
            cancelReminderAlarms(getContext());
            call.resolve(new JSObject().put("scheduled", 0));
            return;
        }
        int scheduled = persistAndScheduleReminders(getContext(), reminders.toString());
        call.resolve(new JSObject().put("scheduled", scheduled));
    }

    @PluginMethod
    public void cancelAllPrayerReminders(PluginCall call) {
        cancelReminderAlarms(getContext());
        call.resolve(new JSObject().put("cancelled", true));
    }

    /** Re-schedules both silent windows and prayer reminders from SharedPreferences (after reboot / timezone change). */
    public static void rescheduleAllFromPrefs(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(LawaihSilentReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        String windowsJson = prefs.getString(LawaihSilentReceiver.KEY_WINDOWS_JSON, "");
        if (windowsJson != null && !windowsJson.isEmpty()) {
            persistAndScheduleSilentWindows(context, windowsJson);
        }
        String remindersJson = prefs.getString(LawaihSilentReceiver.KEY_REMINDERS_JSON, "");
        if (remindersJson != null && !remindersJson.isEmpty()) {
            persistAndScheduleReminders(context, remindersJson);
        }
    }

    private static int persistAndScheduleSilentWindows(Context context, String jsonStr) {
        cancelSilentAlarms(context, false);
        SharedPreferences prefs = context.getSharedPreferences(LawaihSilentReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0;

        long nowMs = System.currentTimeMillis();
        int scheduled = 0;
        boolean insideAnyWindow = false;

        try {
            JSONArray arr = new JSONArray(jsonStr);
            int limit = Math.min(arr.length(), 120);
            for (int i = 0; i < limit; i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                long startMs = item.optLong("startMs", 0L);
                long endMs = item.optLong("endMs", 0L);
                if (endMs <= nowMs || endMs <= startMs) continue;

                if (startMs <= nowMs) {
                    insideAnyWindow = true;
                    LawaihSilentReceiver.activateSilentMode(context);
                } else {
                    PendingIntent startPi = buildSilentPendingIntent(
                        context,
                        SILENT_START_BASE_REQ + scheduled,
                        LawaihSilentReceiver.ACTION_SILENT_START
                    );
                    scheduleExactOrFallback(am, startMs, startPi);
                }

                PendingIntent endPi = buildSilentPendingIntent(
                    context,
                    SILENT_END_BASE_REQ + scheduled,
                    LawaihSilentReceiver.ACTION_SILENT_END
                );
                scheduleExactOrFallback(am, endMs, endPi);
                scheduled++;
            }

            prefs.edit()
                .putString(LawaihSilentReceiver.KEY_WINDOWS_JSON, jsonStr)
                .putInt(LawaihSilentReceiver.KEY_WINDOW_COUNT, scheduled)
                .apply();

            if (!insideAnyWindow && prefs.getBoolean(LawaihSilentReceiver.KEY_IS_SILENT_ACTIVE, false)) {
                LawaihSilentReceiver.restorePreviousAudioMode(context);
            }
        } catch (Exception ignored) {
            return 0;
        }
        return scheduled;
    }

    private static void cancelSilentAlarms(Context context, boolean clearPrefsAndRestore) {
        SharedPreferences prefs = context.getSharedPreferences(LawaihSilentReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        int prevCount = prefs.getInt(LawaihSilentReceiver.KEY_WINDOW_COUNT, 0);
        if (am != null) {
            for (int i = 0; i < prevCount; i++) {
                am.cancel(buildSilentPendingIntent(context, SILENT_START_BASE_REQ + i, LawaihSilentReceiver.ACTION_SILENT_START));
                am.cancel(buildSilentPendingIntent(context, SILENT_END_BASE_REQ + i, LawaihSilentReceiver.ACTION_SILENT_END));
            }
        }
        if (clearPrefsAndRestore) {
            prefs.edit()
                .remove(LawaihSilentReceiver.KEY_WINDOWS_JSON)
                .putInt(LawaihSilentReceiver.KEY_WINDOW_COUNT, 0)
                .apply();
            LawaihSilentReceiver.restorePreviousAudioMode(context);
        }
    }

    private static int persistAndScheduleReminders(Context context, String jsonStr) {
        cancelReminderAlarms(context);
        SharedPreferences prefs = context.getSharedPreferences(LawaihSilentReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0;

        long nowMs = System.currentTimeMillis();
        int scheduled = 0;

        try {
            JSONArray arr = new JSONArray(jsonStr);
            int limit = Math.min(arr.length(), 120);
            for (int i = 0; i < limit; i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                long fireAtMs = item.optLong("fireAtMs", 0L);
                if (fireAtMs <= nowMs) continue;

                String title = item.optString("title", "Salah Reminder");
                String body = item.optString("body", "Prayer time in 5 minutes");
                int reqCode = REMINDER_BASE_REQ + scheduled;

                PendingIntent pi = buildReminderPendingIntent(context, reqCode, title, body);
                scheduleExactOrFallback(am, fireAtMs, pi);
                scheduled++;
            }

            prefs.edit()
                .putString(LawaihSilentReceiver.KEY_REMINDERS_JSON, jsonStr)
                .putInt(LawaihSilentReceiver.KEY_REMINDER_COUNT, scheduled)
                .apply();
        } catch (Exception ignored) {
            return 0;
        }
        return scheduled;
    }

    private static void cancelReminderAlarms(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(LawaihSilentReceiver.PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        int prevCount = prefs.getInt(LawaihSilentReceiver.KEY_REMINDER_COUNT, 0);
        if (am != null) {
            for (int i = 0; i < prevCount; i++) {
                am.cancel(buildReminderPendingIntent(context, REMINDER_BASE_REQ + i, "", ""));
            }
        }
        prefs.edit()
            .remove(LawaihSilentReceiver.KEY_REMINDERS_JSON)
            .putInt(LawaihSilentReceiver.KEY_REMINDER_COUNT, 0)
            .apply();
    }

    private static PendingIntent buildSilentPendingIntent(Context context, int requestCode, String action) {
        Intent intent = new Intent(context, LawaihSilentReceiver.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static PendingIntent buildReminderPendingIntent(
        Context context,
        int requestCode,
        String title,
        String body
    ) {
        Intent intent = new Intent(context, LawaihSilentReceiver.class);
        intent.setAction(LawaihSilentReceiver.ACTION_PRAYER_REMINDER);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("notif_id", requestCode);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static void scheduleExactOrFallback(AlarmManager am, long triggerAtMs, PendingIntent pi) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException ignored) {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }
    }
}

package com.zainaxes.lawaih;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

public class LawaihExportService extends Service {
    public static final String CHANNEL_ID = "lawaih_export_channel";
    public static final int NOTIFICATION_ID = 1002;
    public static final String ACTION_START = "com.zainaxes.lawaih.EXPORT_START";
    public static final String ACTION_PROGRESS = "com.zainaxes.lawaih.EXPORT_PROGRESS";
    public static final String ACTION_DONE = "com.zainaxes.lawaih.EXPORT_DONE";
    public static final String ACTION_STOP = "com.zainaxes.lawaih.EXPORT_STOP";

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "Taffarus Clip Exports", NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        String title = intent.getStringExtra("title");
        if (title == null || title.isEmpty()) title = "Taffarus Clip";
        int progress = intent.getIntExtra("progress", 0);

        if (ACTION_STOP.equals(action)) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_DONE.equals(action)) {
            Notification doneNotif = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Saved to Movies/Taffarus")
                .setContentText(title + " — Ready to Share")
                .setSmallIcon(R.drawable.ic_widget_lawaih)
                .setAutoCancel(true)
                .build();
            stopForeground(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIFICATION_ID, doneNotif);
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Preparing Taffarus Clip… " + progress + "%")
            .setContentText(title)
            .setSmallIcon(R.drawable.ic_widget_lawaih)
            .setProgress(100, Math.max(0, Math.min(100, progress)), false)
            .setOngoing(true)
            .build();

        startForeground(NOTIFICATION_ID, notif);
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

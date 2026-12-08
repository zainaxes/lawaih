package com.zainaxes.lawaih;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.media.session.MediaButtonReceiver;

public class LawaihMediaService extends Service {
    public static final String CHANNEL_ID = "lawaih_media_channel";
    public static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_UPDATE = "com.zainaxes.lawaih.MEDIA_UPDATE";
    public static final String ACTION_PLAY_PAUSE = "com.zainaxes.lawaih.MEDIA_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.zainaxes.lawaih.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.zainaxes.lawaih.MEDIA_PREV";

    private MediaSessionCompat mediaSession;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        mediaSession = new MediaSessionCompat(this, "LawaihMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                dispatchMediaCommand("play");
            }

            @Override
            public void onPause() {
                dispatchMediaCommand("pause");
            }

            @Override
            public void onSkipToNext() {
                dispatchMediaCommand("next");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchMediaCommand("previous");
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            MediaButtonReceiver.handleIntent(mediaSession, intent);
            String action = intent.getAction();
            if (ACTION_PLAY_PAUSE.equals(action)) {
                SharedPreferences prefs = getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
                boolean playing = prefs.getBoolean("is_playing", false);
                prefs.edit().putBoolean("is_playing", !playing).apply();
                dispatchMediaCommand(!playing ? "play" : "pause");
                updateNotificationAndWidget();
            } else if (ACTION_NEXT.equals(action)) {
                dispatchMediaCommand("next");
            } else if (ACTION_PREV.equals(action)) {
                dispatchMediaCommand("previous");
            } else if (ACTION_UPDATE.equals(action)) {
                SharedPreferences prefs = getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
                prefs.edit()
                    .putString("title", intent.getStringExtra("title"))
                    .putString("creator", intent.getStringExtra("creator"))
                    .putBoolean("is_playing", intent.getBooleanExtra("is_playing", false))
                    .apply();
                updateNotificationAndWidget();
            }
        }
        return START_STICKY;
    }

    private void dispatchMediaCommand(String cmd) {
        Intent b = new Intent("com.zainaxes.lawaih.JS_MEDIA_CMD");
        b.setPackage(getPackageName());
        b.putExtra("command", cmd);
        sendBroadcast(b);
    }

    private void updateNotificationAndWidget() {
        SharedPreferences prefs = getSharedPreferences("lawaih_np", Context.MODE_PRIVATE);
        String title = prefs.getString("title", "Lawaih Audio");
        String creator = prefs.getString("creator", "Lawaih");
        boolean isPlaying = prefs.getBoolean("is_playing", false);

        if (mediaSession != null) {
            mediaSession.setMetadata(
                new MediaMetadataCompat.Builder()
                    .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, creator)
                    .build()
            );
            int state = isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
            mediaSession.setPlaybackState(
                new PlaybackStateCompat.Builder()
                    .setActions(
                        PlaybackStateCompat.ACTION_PLAY |
                        PlaybackStateCompat.ACTION_PAUSE |
                        PlaybackStateCompat.ACTION_PLAY_PAUSE |
                        PlaybackStateCompat.ACTION_SKIP_TO_NEXT |
                        PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                    )
                    .setState(state, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1.0f)
                    .build()
            );
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent contentPi = PendingIntent.getActivity(
            this, 0, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(creator)
            .setSmallIcon(R.drawable.ic_widget_lawaih)
            .setContentIntent(contentPi)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(isPlaying)
            .addAction(R.drawable.ic_widget_prev, "Previous", serviceActionPi(ACTION_PREV, 1))
            .addAction(
                isPlaying ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play,
                isPlaying ? "Pause" : "Play",
                serviceActionPi(ACTION_PLAY_PAUSE, 2)
            )
            .addAction(R.drawable.ic_widget_next, "Next", serviceActionPi(ACTION_NEXT, 3))
            .setStyle(
                new androidx.media.app.NotificationCompat.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build();

        startForeground(NOTIFICATION_ID, notification);
        LawaihNowPlayingWidgetProvider.refreshAllWidgets(this);
    }

    private PendingIntent serviceActionPi(String action, int reqCode) {
        Intent i = new Intent(this, LawaihMediaService.class);
        i.setAction(action);
        return PendingIntent.getService(
            this, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "Lawaih Playback", NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) mediaSession.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

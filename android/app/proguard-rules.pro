# Keep Capacitor core & plugins
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Capgo Updater & MediaSession
-keep class ee.forgr.** { *; }
-keep class app.capgo.** { *; }

# Keep AndroidX Media & Notifications
-keep class androidx.media.** { *; }
-keep class androidx.media2.** { *; }
-keep class androidx.media3.** { *; }

-dontwarn java.awt.**
-dontwarn javax.naming.**

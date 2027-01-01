# ProGuard / R8 Release Build Rules for NEXUS CHAT PRO (NEXUS CHAT PRO)
# Append to: android/app/proguard-rules.pro

# Preserve source file names and line numbers for crash stack traces
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Keep Android WebView JavaScript interfaces (including NexusNativeNearby bridge)
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class * implements android.webkit.JavascriptInterface { *; }

# Keep Capacitor / Cordova WebView plugins & bridges if installed
-keep public class * extends com.getcapacitor.Plugin
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep class com.getcapacitor.** { *; }

# Keep Firebase Auth, Firestore, Cloud Messaging, and Google Play Services models
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.android.gms.**

# Keep Google Play Services FIDO2 / Passkey & AndroidX Browser Custom Tabs for OAuth & WebAuthn
-keep class com.google.android.gms.fido.** { *; }
-dontwarn com.google.android.gms.fido.**
-keep class androidx.browser.** { *; }
-dontwarn androidx.browser.**

# Keep Gson / OkHttp / Retrofit serialization & TLS networking classes
-keepattributes Signature,InnerClasses,EnclosingMethod
-keepattributes *Annotation*
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class okhttp3.** { *; }

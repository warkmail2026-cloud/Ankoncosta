#!/usr/bin/env bash
set -euo pipefail

# Build & Sign Release APK for NEXUS CHAT PRO
# Required env vars for release signing:
#   ANDROID_KEYSTORE_PATH (path to .jks / .keystore)
#   ANDROID_KEYSTORE_PASS
#   ANDROID_KEY_ALIAS
#   ANDROID_KEY_PASS (defaults to ANDROID_KEYSTORE_PASS)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> 1. Building production web bundle (Vite)"
npm ci --no-audit --no-fund
npm run build

if [ ! -d "android" ]; then
  echo "==> Initializing Capacitor Android platform"
  npx cap add android
fi

echo "==> 2. Syncing web assets, native Nearby Kotlin bridge, & config to Capacitor Android"
npx cap sync android

ANDROID_PKG_DIR="android/app/src/main/java/com/nexus/chatwithfriend"
mkdir -p "$ANDROID_PKG_DIR" "android/app/src/main/res/xml"
if [ -f "android-config/native/NexusNearbyBridge.kt" ]; then
  cp "android-config/native/NexusNearbyBridge.kt" "$ANDROID_PKG_DIR/NexusNearbyBridge.kt"
fi
if [ -f "android-config/native/NexusNameDropBridge.kt" ]; then
  cp "android-config/native/NexusNameDropBridge.kt" "$ANDROID_PKG_DIR/NexusNameDropBridge.kt"
fi
if [ -f "android-config/native/MainActivity.kt" ]; then
  cp "android-config/native/MainActivity.kt" "$ANDROID_PKG_DIR/MainActivity.kt"
fi
if [ -f "android-config/network_security_config.xml" ]; then
  cp "android-config/network_security_config.xml" "android/app/src/main/res/xml/network_security_config.xml"
fi
if [ -f "android-config/proguard-rules.pro" ]; then
  cp "android-config/proguard-rules.pro" "android/app/proguard-rules.pro"
fi

MANIFEST_FILE="android/app/src/main/AndroidManifest.xml"
if [ -f "$MANIFEST_FILE" ] && command -v node >/dev/null 2>&1; then
  node -e '
    const fs = require("fs");
    const path = process.argv[1];
    let xml = fs.readFileSync(path, "utf8");
    const perms = [
      "<uses-permission android:name=\"android.permission.INTERNET\" />",
      "<uses-permission android:name=\"android.permission.ACCESS_NETWORK_STATE\" />",
      "<uses-permission android:name=\"android.permission.CAMERA\" />",
      "<uses-permission android:name=\"android.permission.RECORD_AUDIO\" />",
      "<uses-permission android:name=\"android.permission.MODIFY_AUDIO_SETTINGS\" />",
      "<uses-permission android:name=\"android.permission.POST_NOTIFICATIONS\" />",
      "<uses-permission android:name=\"android.permission.WAKE_LOCK\" />",
      "<uses-permission android:name=\"android.permission.VIBRATE\" />",
      "<uses-permission android:name=\"android.permission.BLUETOOTH\" android:maxSdkVersion=\"30\" />",
      "<uses-permission android:name=\"android.permission.BLUETOOTH_ADMIN\" android:maxSdkVersion=\"30\" />",
      "<uses-permission android:name=\"android.permission.BLUETOOTH_SCAN\" android:usesPermissionFlags=\"neverForLocation\" />",
      "<uses-permission android:name=\"android.permission.BLUETOOTH_CONNECT\" />",
      "<uses-permission android:name=\"android.permission.BLUETOOTH_ADVERTISE\" />",
      "<uses-permission android:name=\"android.permission.NEARBY_WIFI_DEVICES\" android:usesPermissionFlags=\"neverForLocation\" />",
      "<uses-permission android:name=\"android.permission.ACCESS_FINE_LOCATION\" android:maxSdkVersion=\"32\" />",
      "<uses-permission android:name=\"android.permission.ACCESS_WIFI_STATE\" />",
      "<uses-permission android:name=\"android.permission.CHANGE_WIFI_STATE\" />",
      "<uses-permission android:name=\"android.permission.FOREGROUND_SERVICE\" />",
      "<uses-permission android:name=\"android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE\" />",
      "<uses-permission android:name=\"android.permission.USE_BIOMETRIC\" />",
      "<uses-permission android:name=\"android.permission.USE_FINGERPRINT\" />",
      "<uses-permission android:name=\"android.permission.NFC\" />"
    ];
    for (const tag of perms) {
      const nameMatch = tag.match(/android:name=\"([^\"]+)\"/);
      if (nameMatch && !xml.includes(nameMatch[1])) {
        xml = xml.replace("<application", "    " + tag + "\n    <application");
      }
    }
    if (!xml.includes("android:networkSecurityConfig")) {
      xml = xml.replace("<application", "<application\n        android:networkSecurityConfig=\"@xml/network_security_config\"");
    }
    if (!xml.includes("android:usesCleartextTraffic")) {
      xml = xml.replace("<application", "<application\n        android:usesCleartextTraffic=\"false\"");
    }
    fs.writeFileSync(path, xml);
  ' "$MANIFEST_FILE"
fi

if command -v convert >/dev/null 2>&1 && [ -f "public/pwa-512x512.png" ]; then
  RES_DIR="android/app/src/main/res"
  mkdir -p "$RES_DIR/values" "$RES_DIR/drawable"
  for spec in "mipmap-mdpi:48:108" "mipmap-hdpi:72:162" "mipmap-xhdpi:96:216" "mipmap-xxhdpi:144:324" "mipmap-xxxhdpi:192:432"; do
    IFS=':' read -r dir icon_px fg_px <<< "$spec"
    mkdir -p "$RES_DIR/$dir"
    convert public/pwa-maskable-512x512.png -resize "${icon_px}x${icon_px}" -strip "$RES_DIR/$dir/ic_launcher.png"
    convert public/pwa-512x512.png -resize "${icon_px}x${icon_px}" -strip "$RES_DIR/$dir/ic_launcher_round.png"
    fg_logo=$(( fg_px * 68 / 100 ))
    convert public/pwa-512x512.png -resize "${fg_logo}x${fg_logo}" -background none -gravity center -extent "${fg_px}x${fg_px}" -strip "$RES_DIR/$dir/ic_launcher_foreground.png"
  done
  convert public/pwa-512x512.png -resize 512x512 -background '#0B141A' -gravity center -extent 1080x1920 -strip "$RES_DIR/drawable/splash.png"
  cat > "$RES_DIR/values/ic_launcher_background.xml" << 'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0B141A</color>
</resources>
EOF
  echo "    Synced official NEXUS CHAT PRO launcher & splash drawables."
fi

if [ -z "${ANDROID_KEYSTORE_PATH:-}" ] || [ -z "${ANDROID_KEYSTORE_PASS:-}" ] || [ -z "${ANDROID_KEY_ALIAS:-}" ]; then
  echo "ERROR: ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASS, and ANDROID_KEY_ALIAS are required to sign a release APK."
  exit 1
fi

KEY_PASS="${ANDROID_KEY_PASS:-$ANDROID_KEYSTORE_PASS}"

echo "==> 3. Compiling & signing release APK via Gradle"
cd android
chmod +x ./gradlew
./gradlew assembleRelease \
  -Pandroid.injected.signing.store.file="$ANDROID_KEYSTORE_PATH" \
  -Pandroid.injected.signing.store.password="$ANDROID_KEYSTORE_PASS" \
  -Pandroid.injected.signing.key.alias="$ANDROID_KEY_ALIAS" \
  -Pandroid.injected.signing.key.password="$KEY_PASS"

UNSIGNED_OR_SIGNED_APK="$(find app/build/outputs/apk/release -name '*.apk' | head -n 1)"
if [ -z "$UNSIGNED_OR_SIGNED_APK" ] || [ ! -f "$UNSIGNED_OR_SIGNED_APK" ]; then
  echo "ERROR: Release APK not found in app/build/outputs/apk/release"
  exit 1
fi

mkdir -p "$ROOT_DIR/public/downloads"
OUT_APK="$ROOT_DIR/public/downloads/chat-with-friend-latest.apk"
cp "$UNSIGNED_OR_SIGNED_APK" "$OUT_APK"

if command -v apksigner >/dev/null 2>&1; then
  echo "==> 4. Verifying v2/v3 APK signature"
  apksigner verify --verbose "$OUT_APK"
elif command -v jarsigner >/dev/null 2>&1; then
  echo "==> 4. Verifying JAR signature"
  jarsigner -verify -certs "$OUT_APK"
fi

SHA256="$(sha256sum "$OUT_APK" | awk '{print $1}')"
echo "==> Done! Signed APK ready at: public/downloads/chat-with-friend-latest.apk"
echo "    SHA-256: $SHA256"

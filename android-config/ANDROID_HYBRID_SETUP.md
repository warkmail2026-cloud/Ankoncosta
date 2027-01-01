# NEXUS CHAT PRO — Hybrid Messaging & Native Android Nearby Setup

## Architecture Summary
NEXUS CHAT PRO runs a real **Hybrid Free Messaging System** across Web/PWA and the Capacitor Android APK:

1. **Online Free Messaging (Firebase + Cost-Optimized Payload)**
   - Uses `free_chat_threads/{threadId}/messages` when mobile data or Wi-Fi internet is present.
   - Unlimited messages by default (`enforceLimits: false`, `maxMessagesPerUser: 0`), with no subscription fee.
   - Reduces Firebase reads/writes via capped snapshots (30 threads / 35–60 messages), local encrypted thread caching, and deterministic `clientMsgId` deduplication.
   - Telecom & SMS rates are billed separately by mobile carriers unless an active commercial zero-rating agreement exists.

2. **Offline Nearby Messaging (Bluetooth + Wi-Fi Direct + Web P2P)**
   - **Android APK Native Bridge (`NexusNativeNearby`)**:
     - `android-config/native/NexusNearbyBridge.kt` uses Android's `BluetoothAdapter` RFCOMM (`NEXUS_RFCOMM_UUID = 8f7e6d5c-4b3a-2910-8f7e-6d5c4b3a2910`) and `WifiP2pManager` (Wi-Fi Direct) + Group-Owner TCP port `8988`.
     - Explicit user-consent handshake (`connect_request` / `connect_response`) must be accepted on the receiving phone before packet transfer begins.
     - Per-peer session **ECDH P-256 + AES-256-GCM** transport encryption + 6-digit safety fingerprint verification.
     - Encrypted local storage (`IndexedDB` non-extractable `CryptoKey` wrapping `localStorage` queues/caches) retains undelivered packets across app restarts, delivers on peer reconnect, and syncs to Firebase when internet returns without duplicates (`clientMsgId === packetId`).
   - **Web Browser Runtime**:
     - Uses Offline Local WebRTC DataChannel (`iceServers: []`, works on same LAN/hotspot without internet), Web Bluetooth GATT scan (Chromium HTTPS), and BroadcastChannel multi-window test bus.

---

## Android APK Setup & Build Steps

The `scripts/build-signed-apk.sh` script automatically copies:
- `android-config/native/NexusNearbyBridge.kt` → `android/app/src/main/java/com/nexus/chatwithfriend/NexusNearbyBridge.kt`
- `android-config/native/MainActivity.kt` → `android/app/src/main/java/com/nexus/chatwithfriend/MainActivity.kt`
- `android-config/network_security_config.xml` → `android/app/src/main/res/xml/network_security_config.xml`
- `android-config/proguard-rules.pro` → `android/app/proguard-rules.pro`
- And injects Bluetooth (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, `BLUETOOTH_ADVERTISE`), Wi-Fi Direct (`NEARBY_WIFI_DEVICES`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `ACCESS_FINE_LOCATION`), and Biometric permissions into `android/app/src/main/AndroidManifest.xml`.

### Build Signed APK Locally or in GitHub Actions
```bash
export ANDROID_KEYSTORE_PATH="/path/to/release.keystore"
export ANDROID_KEYSTORE_PASS="your_keystore_pass"
export ANDROID_KEY_ALIAS="nexus_key"
bash scripts/build-signed-apk.sh
```
Output APK: `public/downloads/chat-with-friend-latest.apk`.

---

## Verifying Offline Nearby Chat on Two Android Devices
1. Install the signed APK on two Android phones (`Phone A` and `Phone B`) and sign in.
2. Open **Settings -> NEXUS FREE CHAT** on both phones and switch to **Nearby Offline**.
3. Turn off mobile data and Wi-Fi internet (or enable Airplane Mode + turn Bluetooth/Wi-Fi back on).
4. Grant the requested **Bluetooth & Nearby Wi-Fi Devices** permissions on both phones.
5. On **Phone A**, tap **Scan Nearby**. Select **Phone B** and tap **Connect** to send a consent request.
6. On **Phone B**, inspect the 6-digit Safety Fingerprint and tap **Accept**.
7. Send messages back and forth without internet, disconnect/reconnect to verify undelivered queue flush, and finally turn mobile data/Wi-Fi back on to verify automatic Firebase deduplicated synchronization.

---

## Known Platform & Hardware Limitations
- **Same-Device Web Browsers Cannot Access Wi-Fi Direct or Raw RFCOMM**: Standard Chrome/Safari/Firefox browsers cannot open Wi-Fi Direct (`WifiP2pManager`) or custom Bluetooth RFCOMM servers; those hardware radios only run inside the Android APK (`NexusNativeNearby`).
- **No Nationwide Internet-Free Messaging**: Bluetooth (~10–50m) and Wi-Fi Direct (~30–100m) are strictly short-range local links.
- **Physical Radio Testing**: Multi-device Bluetooth RFCOMM & Wi-Fi Direct radio tests cannot run in a headless Linux server container and must be executed on two physical Android devices after building the APK.

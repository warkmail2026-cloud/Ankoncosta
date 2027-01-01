package com.nexus.chatwithfriend

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.BluetoothLeAdvertiser
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.Ndef
import android.os.Build
import android.os.ParcelUuid
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * NEXUS NAME DROP PRO — Native Android Bridge
 * Exposes `window.NexusNativeNameDrop` to Capacitor WebView:
 * - Real NFC foreground NDEF reader & tag writer (`NfcAdapter`)
 * - Real BLE low-energy nearby service beacon & scanner broadcasting ONLY opaque 6-char short codes (zero PII)
 * - Explicit runtime permission & hardware checks, battery-safe lifecycle cleanup
 */
class NexusNameDropBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        private val NAMEDROP_BLE_UUID: ParcelUuid =
            ParcelUuid(UUID.fromString("8f7e6d5d-4b3a-2910-8f7e-6d5c4b3a2910"))
    }

    private val nfcAdapter: NfcAdapter? = NfcAdapter.getDefaultAdapter(activity)
    private val btManager: BluetoothManager? =
        activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    private val btAdapter: BluetoothAdapter? = btManager?.adapter

    private var advertiser: BluetoothLeAdvertiser? = null
    private var scanner: BluetoothLeScanner? = null
    private var advertiseCallback: AdvertiseCallback? = null
    private var scanCallback: ScanCallback? = null

    @Volatile
    private var nfcForegroundActive: Boolean = false

    @Volatile
    private var outgoingNfcPayloadUrl: String = ""

    @Volatile
    private var bleActive: Boolean = false

    private val seenBlePeers = ConcurrentHashMap<String, Long>()

    private fun hasBleScanPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.BLUETOOTH_SCAN
            ) == PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(
                    activity,
                    Manifest.permission.BLUETOOTH_ADVERTISE
                ) == PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(
                    activity,
                    Manifest.permission.BLUETOOTH_CONNECT
                ) == PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        }
    }

    @JavascriptInterface
    fun getCapabilitiesJson(): String {
        val obj = JSONObject()
        obj.put("platform", "android_apk")
        obj.put("nfcHardware", nfcAdapter != null)
        obj.put("nfcEnabled", nfcAdapter?.isEnabled == true)
        obj.put("bluetoothHardware", btAdapter != null)
        obj.put("bluetoothEnabled", btAdapter?.isEnabled == true)
        obj.put("bleAdvertisingSupported", btAdapter?.isMultipleAdvertisementSupported == true)
        obj.put("blePermissionsGranted", hasBleScanPermission())
        obj.put("wifiDirectSupported", activity.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI_DIRECT))
        return obj.toString()
    }

    @JavascriptInterface
    fun openNfcSettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_NFC_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun startNfcSession(pairingUrl: String?): Boolean {
        val adapter = nfcAdapter ?: return false
        if (!adapter.isEnabled) return false
        outgoingNfcPayloadUrl = pairingUrl?.trim().orEmpty()
        nfcForegroundActive = true
        activity.runOnUiThread {
            enableNfcForegroundDispatch()
        }
        return true
    }

    @JavascriptInterface
    fun stopNfcSession() {
        nfcForegroundActive = false
        outgoingNfcPayloadUrl = ""
        activity.runOnUiThread {
            disableNfcForegroundDispatch()
        }
    }

    @SuppressLint("MissingPermission")
    @JavascriptInterface
    fun startBleDiscovery(shortCode: String?): Boolean {
        val cleanCode = shortCode?.trim()?.uppercase()?.replace(Regex("[^A-Z0-9]"), "").orEmpty()
        val adapter = btAdapter ?: return false
        if (!adapter.isEnabled || !hasBleScanPermission()) return false

        stopBleDiscovery()
        seenBlePeers.clear()

        return try {
            val bleAdv = adapter.bluetoothLeAdvertiser
            val bleScan = adapter.bluetoothLeScanner
            advertiser = bleAdv
            scanner = bleScan

            if (bleAdv != null && cleanCode.length >= 4 && adapter.isMultipleAdvertisementSupported) {
                val advSettings = AdvertiseSettings.Builder()
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
                    .setTxPowerLevel(AdvertiseSettings.TX_POWER_MEDIUM)
                    .setConnectable(false)
                    .build()
                val advData = AdvertiseData.Builder()
                    .setIncludeDeviceName(false)
                    .addServiceUuid(NAMEDROP_BLE_UUID)
                    .addServiceData(
                        NAMEDROP_BLE_UUID,
                        cleanCode.toByteArray(StandardCharsets.UTF_8)
                    )
                    .build()
                val cb = object : AdvertiseCallback() {}
                advertiseCallback = cb
                bleAdv.startAdvertising(advSettings, advData, cb)
            }

            if (bleScan != null) {
                val filter = ScanFilter.Builder()
                    .setServiceUuid(NAMEDROP_BLE_UUID)
                    .build()
                val settings = ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                    .build()
                val cb = object : ScanCallback() {
                    override fun onScanResult(callbackType: Int, result: ScanResult) {
                        val bytes = result.scanRecord?.getServiceData(NAMEDROP_BLE_UUID) ?: return
                        val peerCode = String(bytes, StandardCharsets.UTF_8)
                            .trim()
                            .uppercase()
                            .replace(Regex("[^A-Z0-9]"), "")
                        if (peerCode.length < 4 || peerCode == cleanCode) return
                        val now = System.currentTimeMillis()
                        val prev = seenBlePeers[peerCode] ?: 0L
                        if (now - prev < 3000L) return
                        seenBlePeers[peerCode] = now

                        val payload = JSONObject().apply {
                            put("shortCode", peerCode)
                            put("rssi", result.rssi)
                            put("transport", "nearby_ble")
                        }
                        emitWebEvent("nexus-namedrop-ble-peer", payload)
                    }
                }
                scanCallback = cb
                bleScan.startScan(listOf(filter), settings, cb)
            }

            bleActive = true
            true
        } catch (_: Throwable) {
            stopBleDiscovery()
            false
        }
    }

    @SuppressLint("MissingPermission")
    @JavascriptInterface
    fun stopBleDiscovery() {
        bleActive = false
        try {
            advertiseCallback?.let { advertiser?.stopAdvertising(it) }
        } catch (_: Throwable) {
        }
        try {
            scanCallback?.let { scanner?.stopScan(it) }
        } catch (_: Throwable) {
        }
        advertiseCallback = null
        scanCallback = null
    }

    @JavascriptInterface
    fun stopAll() {
        stopNfcSession()
        stopBleDiscovery()
    }

    fun onActivityResume() {
        if (nfcForegroundActive) {
            enableNfcForegroundDispatch()
        }
    }

    fun onActivityPause() {
        disableNfcForegroundDispatch()
        stopBleDiscovery()
    }

    fun onActivityDestroy() {
        stopAll()
    }

    fun handleNewIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action ?: return
        if (
            action != NfcAdapter.ACTION_NDEF_DISCOVERED &&
            action != NfcAdapter.ACTION_TAG_DISCOVERED &&
            action != NfcAdapter.ACTION_TECH_DISCOVERED
        ) {
            return
        }

        // Write pairing URL if an empty/writable NFC tag was tapped while sharing
        if (outgoingNfcPayloadUrl.isNotBlank()) {
            val tag: Tag? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(NfcAdapter.EXTRA_TAG, Tag::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(NfcAdapter.EXTRA_TAG)
            }
            if (tag != null) {
                tryWriteNdefTag(tag, outgoingNfcPayloadUrl)
            }
        }

        val rawMsgs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES, NdefMessage::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES)
        } ?: return

        for (raw in rawMsgs) {
            val msg = raw as? NdefMessage ?: continue
            for (record in msg.records) {
                val decoded = decodeNdefRecord(record) ?: continue
                if (decoded.contains("nxnd=") || decoded.startsWith("nd1.") || decoded.startsWith("nexus-namedrop://")) {
                    val payload = JSONObject().apply {
                        put("raw", decoded)
                        put("transport", "nfc")
                    }
                    emitWebEvent("nexus-namedrop-nfc-token", payload)
                    return
                }
            }
        }
    }

    private fun tryWriteNdefTag(tag: Tag, url: String) {
        try {
            val ndef = Ndef.get(tag) ?: return
            ndef.connect()
            if (ndef.isWritable) {
                val msg = NdefMessage(arrayOf(NdefRecord.createUri(url)))
                if (ndef.maxSize >= msg.byteArrayLength) {
                    ndef.writeNdefMessage(msg)
                }
            }
            ndef.close()
        } catch (_: Throwable) {
        }
    }

    private fun decodeNdefRecord(record: NdefRecord): String? {
        return try {
            if (record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_URI)) {
                record.toUri()?.toString()
            } else if (record.tnf == NdefRecord.TNF_ABSOLUTE_URI) {
                String(record.payload, StandardCharsets.UTF_8)
            } else if (record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_TEXT)) {
                val payload = record.payload
                if (payload.isEmpty()) return null
                val langLen = payload[0].toInt() and 0x3F
                if (1 + langLen >= payload.size) return null
                String(payload, 1 + langLen, payload.size - 1 - langLen, StandardCharsets.UTF_8)
            } else {
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun enableNfcForegroundDispatch() {
        val adapter = nfcAdapter ?: return
        if (!adapter.isEnabled) return
        try {
            val intent = Intent(activity, activity.javaClass).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingIntent = PendingIntent.getActivity(activity, 0, intent, flags)
            val filters = arrayOf(
                IntentFilter(NfcAdapter.ACTION_NDEF_DISCOVERED).apply {
                    addDataScheme("https")
                    addDataScheme("nexus-namedrop")
                },
                IntentFilter(NfcAdapter.ACTION_TAG_DISCOVERED)
            )
            adapter.enableForegroundDispatch(activity, pendingIntent, filters, null)
        } catch (_: Throwable) {
        }
    }

    private fun disableNfcForegroundDispatch() {
        val adapter = nfcAdapter ?: return
        try {
            adapter.disableForegroundDispatch(activity)
        } catch (_: Throwable) {
        }
    }

    private fun emitWebEvent(eventName: String, detail: JSONObject) {
        val escapedJson = JSONObject.quote(detail.toString())
        val escapedName = JSONObject.quote(eventName)
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent($escapedName, { detail: JSON.parse($escapedJson) }));",
                null
            )
        }
    }
}

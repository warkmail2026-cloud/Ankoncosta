package com.nexus.chatwithfriend

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothServerSocket
import android.bluetooth.BluetoothSocket
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pDevice
import android.net.wifi.p2p.WifiP2pDeviceList
import android.net.wifi.p2p.WifiP2pInfo
import android.net.wifi.p2p.WifiP2pManager
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * NEXUS CHAT PRO — Native Android Nearby Hybrid Transport Bridge
 * Exposes `window.NexusNativeNearby` to WebView with real Bluetooth RFCOMM and Wi-Fi Direct
 * (WifiP2pManager + local TCP sockets), runtime permission checks, battery-optimization status,
 * explicit user consent handshake, automatic socket cleanup, and reconnect support.
 */
class NexusNearbyBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        private const val SERVICE_NAME = "NexusFreeNearby"
        private val NEXUS_RFCOMM_UUID: UUID = UUID.fromString("8f7e6d5c-4b3a-2910-8f7e-6d5c4b3a2910")
        private const val WIFI_DIRECT_TCP_PORT = 8988
        private const val PERMISSION_REQ_CODE = 4409
    }

    private val executor: ExecutorService = Executors.newCachedThreadPool()
    private val btManager: BluetoothManager? =
        activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    private val btAdapter: BluetoothAdapter? = btManager?.adapter
    private val wifiP2pManager: WifiP2pManager? =
        activity.getSystemService(Context.WIFI_P2P_SERVICE) as? WifiP2pManager
    private var wifiChannel: WifiP2pManager.Channel? =
        wifiP2pManager?.initialize(activity, Looper.getMainLooper(), null)

    @Volatile
    private var selfUid: String = ""

    @Volatile
    private var selfName: String = "Nexus User"

    @Volatile
    private var discovering: Boolean = false

    @Volatile
    private var btServerSocket: BluetoothServerSocket? = null

    @Volatile
    private var wifiServerSocket: ServerSocket? = null

    @Volatile
    private var receiversRegistered: Boolean = false

    private data class PeerSession(
        val peerId: String,
        val transport: String,
        var btSocket: BluetoothSocket? = null,
        var tcpSocket: Socket? = null,
        var writer: BufferedWriter? = null,
        @Volatile var consentAccepted: Boolean = false
    )

    private val activeSessions = ConcurrentHashMap<String, PeerSession>()
    private val discoveredPeers = ConcurrentHashMap<String, JSONObject>()
    private val pendingConsentMeta = ConcurrentHashMap<String, JSONObject>()

    private fun requiredRuntimePermissions(): Array<String> {
        val list = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            list.add(Manifest.permission.BLUETOOTH_SCAN)
            list.add(Manifest.permission.BLUETOOTH_CONNECT)
            list.add(Manifest.permission.BLUETOOTH_ADVERTISE)
        } else {
            list.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            list.add(Manifest.permission.NEARBY_WIFI_DEVICES)
        } else if (!list.contains(Manifest.permission.ACCESS_FINE_LOCATION)) {
            list.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        return list.toTypedArray()
    }

    @JavascriptInterface
    fun isSupported(): Boolean = btAdapter != null || wifiP2pManager != null

    @JavascriptInterface
    fun hasPermissions(): Boolean {
        return requiredRuntimePermissions().all { perm ->
            ContextCompat.checkSelfPermission(activity, perm) == PackageManager.PERMISSION_GRANTED
        }
    }

    @JavascriptInterface
    fun requestPermissions(): String {
        val missing = requiredRuntimePermissions().filter { perm ->
            ContextCompat.checkSelfPermission(activity, perm) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            return JSONObject().apply {
                put("granted", true)
                put("permissions", JSONArray(requiredRuntimePermissions().toList()))
                put("platform", "native-android")
                put("message", "All Bluetooth & Wi-Fi Direct permissions are granted.")
            }.toString()
        }

        activity.runOnUiThread {
            ActivityCompat.requestPermissions(activity, missing.toTypedArray(), PERMISSION_REQ_CODE)
        }

        return JSONObject().apply {
            put("granted", false)
            put("permissions", JSONArray(missing))
            put("platform", "native-android")
            put("message", "Requested Android runtime Nearby/Bluetooth permissions. Approve the system prompt and tap Scan again.")
        }.toString()
    }

    @JavascriptInterface
    fun getTransportState(): String {
        val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val ignoringBattery = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
            pm.isIgnoringBatteryOptimizations(activity.packageName)
        } else {
            true
        }
        return JSONObject().apply {
            put("bluetoothAvailable", btAdapter != null)
            put("bluetoothEnabled", btAdapter?.isEnabled == true)
            put("wifiDirectAvailable", wifiP2pManager != null)
            put("permissionsGranted", hasPermissions())
            put("discoveryActive", discovering)
            put("connectedPeersCount", activeSessions.values.count { it.consentAccepted })
            put("batteryOptimizationIgnored", ignoringBattery)
        }.toString()
    }

    @JavascriptInterface
    @SuppressLint("BatteryLife")
    fun requestIgnoreBatteryOptimizations(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        return try {
            val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
            if (pm?.isIgnoringBatteryOptimizations(activity.packageName) == true) {
                true
            } else {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
                activity.startActivity(intent)
                true
            }
        } catch (err: Exception) {
            emitError("nearby_bridge", "BATTERY_OPT_INTENT", err.message ?: "Unable to open battery settings.")
            false
        }
    }

    @JavascriptInterface
    @SuppressLint("MissingPermission")
    fun startDiscovery(uid: String, name: String) {
        selfUid = uid
        selfName = name.ifBlank { "Nexus User" }
        if (!hasPermissions()) {
            emitError("nearby_bridge", "MISSING_PERMISSIONS", "Bluetooth / Wi-Fi Direct runtime permissions are required.")
            return
        }

        discovering = true
        registerReceiversIfNeeded()
        startBluetoothRfcommServer()
        startWifiDirectTcpServer()

        executor.execute {
            try {
                if (btAdapter?.isEnabled == true) {
                    if (btAdapter.isDiscovering) {
                        btAdapter.cancelDiscovery()
                    }
                    btAdapter.startDiscovery()
                    btAdapter.bondedDevices?.forEach { device ->
                        emitBluetoothPeer(device, paired = true)
                    }
                }
            } catch (e: Exception) {
                emitError("bluetooth", "BT_DISCOVERY_ERR", e.message ?: "Bluetooth discovery failed.")
            }

            try {
                val manager = wifiP2pManager
                val channel = wifiChannel
                if (manager != null && channel != null) {
                    manager.discoverPeers(channel, object : WifiP2pManager.ActionListener {
                        override fun onSuccess() {
                            // Peer list broadcast handles discovery callbacks
                        }

                        override fun onFailure(reason: Int) {
                            emitError("wifi_direct", "WFD_DISCOVER_$reason", "Wi-Fi Direct peer discovery failed (code $reason).")
                        }
                    })
                }
            } catch (e: Exception) {
                emitError("wifi_direct", "WFD_ERR", e.message ?: "Wi-Fi Direct unavailable.")
            }
        }
    }

    @JavascriptInterface
    @SuppressLint("MissingPermission")
    fun stopDiscovery() {
        discovering = false
        try {
            if (hasPermissions() && btAdapter?.isDiscovering == true) {
                btAdapter.cancelDiscovery()
            }
        } catch (_: Exception) {}
        try {
            val manager = wifiP2pManager
            val channel = wifiChannel
            if (manager != null && channel != null) {
                manager.stopPeerDiscovery(channel, null)
            }
        } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun getDiscoveredPeers(): String {
        val arr = JSONArray()
        discoveredPeers.values.forEach { arr.put(it) }
        return arr.toString()
    }

    @JavascriptInterface
    @SuppressLint("MissingPermission")
    fun connectToPeer(peerId: String, transport: String, handshakeJson: String): Boolean {
        if (!hasPermissions()) {
            emitError("nearby_bridge", "MISSING_PERMISSIONS", "Grant Bluetooth/Wi-Fi Direct permissions first.")
            return false
        }
        executor.execute {
            try {
                if (peerId.startsWith("bt_")) {
                    val mac = peerId.removePrefix("bt_")
                    val device = btAdapter?.getRemoteDevice(mac)
                    if (device == null) {
                        emitError("bluetooth", "BT_DEVICE_MISSING", "Bluetooth device $mac not found.")
                        return@execute
                    }
                    if (btAdapter?.isDiscovering == true) {
                        btAdapter.cancelDiscovery()
                    }
                    val socket = device.createRfcommSocketToServiceRecord(NEXUS_RFCOMM_UUID)
                    socket.connect()
                    val writer = BufferedWriter(OutputStreamWriter(socket.outputStream, Charsets.UTF_8))
                    val session = PeerSession(
                        peerId = peerId,
                        transport = "native_bluetooth",
                        btSocket = socket,
                        writer = writer,
                        consentAccepted = false
                    )
                    activeSessions[peerId] = session
                    emitConnectionState(peerId, "connecting", "pending_out")
                    writeLine(writer, handshakeJson)
                    listenSocketLines(session, BufferedReader(InputStreamReader(socket.inputStream, Charsets.UTF_8)))
                } else if (peerId.startsWith("wfd_")) {
                    val mac = peerId.removePrefix("wfd_")
                    pendingConsentMeta[peerId] = JSONObject(handshakeJson)
                    val manager = wifiP2pManager
                    val channel = wifiChannel
                    if (manager == null || channel == null) {
                        emitError("wifi_direct", "WFD_UNAVAILABLE", "Wi-Fi Direct unavailable on this device.")
                        return@execute
                    }
                    val config = WifiP2pConfig().apply { deviceAddress = mac }
                    emitConnectionState(peerId, "connecting", "pending_out")
                    manager.connect(channel, config, object : WifiP2pManager.ActionListener {
                        override fun onSuccess() {
                            // ConnectionInfo broadcast establishes TCP socket and exchanges handshake
                        }

                        override fun onFailure(reason: Int) {
                            emitConnectionState(peerId, "disconnected", "declined")
                            emitError("wifi_direct", "WFD_CONNECT_$reason", "Wi-Fi Direct connect failed (code $reason).")
                        }
                    })
                }
            } catch (e: Exception) {
                emitConnectionState(peerId, "disconnected", "declined")
                emitError("nearby_bridge", "PEER_CONNECT_FAILED", e.message ?: "Failed to connect to peer.")
            }
        }
        return true
    }

    @JavascriptInterface
    fun respondConnectionRequest(peerId: String, accepted: Boolean, handshakeJson: String): Boolean {
        val session = activeSessions[peerId] ?: return false
        executor.execute {
            try {
                if (accepted) {
                    session.consentAccepted = true
                    session.writer?.let { writeLine(it, handshakeJson) }
                    emitConnectionState(peerId, "connected", "accepted")
                } else {
                    session.consentAccepted = false
                    session.writer?.let { writeLine(it, handshakeJson) }
                    disconnectPeer(peerId)
                }
            } catch (e: Exception) {
                emitError("nearby_bridge", "CONSENT_RESPONSE_ERR", e.message ?: "Failed consent response.")
            }
        }
        return true
    }

    @JavascriptInterface
    fun disconnectPeer(peerId: String) {
        val removed = activeSessions.remove(peerId)
        try {
            removed?.writer?.close()
        } catch (_: Exception) {}
        try {
            removed?.btSocket?.close()
        } catch (_: Exception) {}
        try {
            removed?.tcpSocket?.close()
        } catch (_: Exception) {}
        emitConnectionState(peerId, "disconnected", "declined")
    }

    @JavascriptInterface
    fun sendPacket(packetJson: String): Boolean {
        val parsed = try {
            JSONObject(packetJson)
        } catch (_: Exception) {
            return false
        }
        val targetPeerId = parsed.optString("peerId", "")
        val session = if (targetPeerId.isNotBlank()) {
            activeSessions[targetPeerId]
        } else {
            activeSessions.values.firstOrNull { it.consentAccepted }
        }
        if (session == null || !session.consentAccepted || session.writer == null) {
            return false
        }
        return writeLine(session.writer!!, packetJson)
    }

    fun onActivityResume() {
        if (discovering && hasPermissions()) {
            registerReceiversIfNeeded()
        }
    }

    fun onActivityDestroy() {
        stopDiscovery()
        if (receiversRegistered) {
            try {
                activity.unregisterReceiver(nearbyReceiver)
            } catch (_: Exception) {}
            receiversRegistered = false
        }
        try {
            btServerSocket?.close()
        } catch (_: Exception) {}
        try {
            wifiServerSocket?.close()
        } catch (_: Exception) {}
        activeSessions.keys.toList().forEach { disconnectPeer(it) }
        executor.shutdownNow()
    }

    @Synchronized
    private fun writeLine(writer: BufferedWriter, line: String): Boolean {
        return try {
            writer.write(line.replace("\n", " "))
            writer.newLine()
            writer.flush()
            true
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    private fun startBluetoothRfcommServer() {
        if (btServerSocket != null || btAdapter?.isEnabled != true || !hasPermissions()) return
        executor.execute {
            try {
                val server = btAdapter.listenUsingRfcommWithServiceRecord(SERVICE_NAME, NEXUS_RFCOMM_UUID)
                btServerSocket = server
                while (discovering) {
                    val client = server.accept() ?: break
                    val mac = client.remoteDevice?.address ?: continue
                    val peerId = "bt_$mac"
                    val writer = BufferedWriter(OutputStreamWriter(client.outputStream, Charsets.UTF_8))
                    val session = PeerSession(
                        peerId = peerId,
                        transport = "native_bluetooth",
                        btSocket = client,
                        writer = writer,
                        consentAccepted = false
                    )
                    activeSessions[peerId] = session
                    client.remoteDevice?.let { emitBluetoothPeer(it, paired = true) }
                    listenSocketLines(session, BufferedReader(InputStreamReader(client.inputStream, Charsets.UTF_8)))
                }
            } catch (_: Exception) {
                // Socket closed on shutdown
            } finally {
                btServerSocket = null
            }
        }
    }

    private fun startWifiDirectTcpServer() {
        if (wifiServerSocket != null) return
        executor.execute {
            try {
                val server = ServerSocket(WIFI_DIRECT_TCP_PORT)
                wifiServerSocket = server
                while (discovering) {
                    val client = server.accept()
                    val remoteHost = client.inetAddress?.hostAddress ?: "peer"
                    val peerId = "wfd_ip_$remoteHost"
                    val writer = BufferedWriter(OutputStreamWriter(client.getOutputStream(), Charsets.UTF_8))
                    val session = PeerSession(
                        peerId = peerId,
                        transport = "native_wifi_direct",
                        tcpSocket = client,
                        writer = writer,
                        consentAccepted = false
                    )
                    activeSessions[peerId] = session
                    listenSocketLines(session, BufferedReader(InputStreamReader(client.getInputStream(), Charsets.UTF_8)))
                }
            } catch (_: Exception) {
                // Socket closed on shutdown
            } finally {
                wifiServerSocket = null
            }
        }
    }

    private fun openWifiDirectClientSocket(groupOwnerIp: String) {
        executor.execute {
            try {
                val socket = Socket()
                socket.connect(InetSocketAddress(groupOwnerIp, WIFI_DIRECT_TCP_PORT), 6000)
                val peerId = pendingConsentMeta.keys.firstOrNull { it.startsWith("wfd_") } ?: "wfd_ip_$groupOwnerIp"
                val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream(), Charsets.UTF_8))
                val session = PeerSession(
                    peerId = peerId,
                    transport = "native_wifi_direct",
                    tcpSocket = socket,
                    writer = writer,
                    consentAccepted = false
                )
                activeSessions[peerId] = session
                val pendingHandshake = pendingConsentMeta.remove(peerId)
                if (pendingHandshake != null) {
                    writeLine(writer, pendingHandshake.toString())
                }
                listenSocketLines(session, BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8)))
            } catch (e: Exception) {
                emitError("wifi_direct", "WFD_TCP_ERR", e.message ?: "Wi-Fi Direct socket failed.")
            }
        }
    }

    private fun listenSocketLines(session: PeerSession, reader: BufferedReader) {
        executor.execute {
            try {
                var line: String?
                while (reader.readLine().also { line = it } != null) {
                    val raw = line?.trim() ?: continue
                    if (raw.isEmpty()) continue
                    val json = JSONObject(raw)
                    when (json.optString("kind")) {
                        "connect_request" -> {
                            json.put("peerId", session.peerId)
                            json.put("transport", session.transport)
                            evalJs("window.__nexusOnNativeConnectionRequest && window.__nexusOnNativeConnectionRequest(${JSONObject.quote(json.toString())});")
                        }
                        "connect_response" -> {
                            val accepted = json.optBoolean("accepted", false)
                            session.consentAccepted = accepted
                            json.put("peerId", session.peerId)
                            emitConnectionState(session.peerId, if (accepted) "connected" else "disconnected", if (accepted) "accepted" else "declined", json.optJSONObject("ecdhPublicKeyJwk")?.toString())
                            if (!accepted) {
                                disconnectPeer(session.peerId)
                                break
                            }
                        }
                        else -> {
                            if (session.consentAccepted) {
                                evalJs("window.__nexusOnNativePacketReceived && window.__nexusOnNativePacketReceived(${JSONObject.quote(raw)});")
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Disconnected
            } finally {
                disconnectPeer(session.peerId)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun emitBluetoothPeer(device: BluetoothDevice, paired: Boolean) {
        val addr = device.address ?: return
        val peerId = "bt_$addr"
        val peerJson = JSONObject().apply {
            put("peerId", peerId)
            put("name", device.name ?: "Bluetooth Device ($addr)")
            put("transport", "native_bluetooth")
            put("connected", activeSessions[peerId]?.consentAccepted == true)
            put("connectionState", if (activeSessions[peerId]?.consentAccepted == true) "connected" else "discovered")
            put("lastSeenMs", System.currentTimeMillis())
            put("note", if (paired) "Paired Bluetooth RFCOMM peer" else "Nearby Bluetooth device")
        }
        discoveredPeers[peerId] = peerJson
        evalJs("window.__nexusOnNativePeerDiscovered && window.__nexusOnNativePeerDiscovered(${JSONObject.quote(peerJson.toString())});")
    }

    private fun emitWifiDirectPeer(device: WifiP2pDevice) {
        val peerId = "wfd_${device.deviceAddress}"
        val peerJson = JSONObject().apply {
            put("peerId", peerId)
            put("name", device.deviceName.ifBlank { "Wi-Fi Direct Peer" })
            put("transport", "native_wifi_direct")
            put("connected", activeSessions[peerId]?.consentAccepted == true)
            put("connectionState", if (activeSessions[peerId]?.consentAccepted == true) "connected" else "discovered")
            put("lastSeenMs", System.currentTimeMillis())
            put("note", "Wi-Fi Direct P2P peer (no internet needed)")
        }
        discoveredPeers[peerId] = peerJson
        evalJs("window.__nexusOnNativePeerDiscovered && window.__nexusOnNativePeerDiscovered(${JSONObject.quote(peerJson.toString())});")
    }

    private fun emitConnectionState(peerId: String, state: String, consentStatus: String, ecdhJwkJson: String? = null) {
        val obj = JSONObject().apply {
            put("peerId", peerId)
            put("connectionState", state)
            put("consentStatus", consentStatus)
            if (!ecdhJwkJson.isNullOrBlank()) {
                put("ecdhPublicKeyJwk", JSONObject(ecdhJwkJson))
            }
        }
        evalJs("window.__nexusOnNativeConnectionState && window.__nexusOnNativeConnectionState(${JSONObject.quote(obj.toString())});")
    }

    private fun emitError(source: String, code: String, message: String) {
        val obj = JSONObject().apply {
            put("source", source)
            put("code", code)
            put("message", message)
        }
        evalJs("window.__nexusOnNativeError && window.__nexusOnNativeError(${JSONObject.quote(obj.toString())});")
    }

    private fun evalJs(script: String) {
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun registerReceiversIfNeeded() {
        if (receiversRegistered) return
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION)
            addAction(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.registerReceiver(nearbyReceiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            activity.registerReceiver(nearbyReceiver, filter)
        }
        receiversRegistered = true
    }

    private val nearbyReceiver = object : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                BluetoothDevice.ACTION_FOUND -> {
                    val device: BluetoothDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
                    }
                    if (device != null && hasPermissions()) {
                        emitBluetoothPeer(device, paired = device.bondState == BluetoothDevice.BOND_BONDED)
                    }
                }
                WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION -> {
                    if (hasPermissions()) {
                        wifiChannel?.let { ch ->
                            wifiP2pManager?.requestPeers(ch) { peers: WifiP2pDeviceList ->
                                peers.deviceList.forEach { emitWifiDirectPeer(it) }
                            }
                        }
                    }
                }
                WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION -> {
                    wifiChannel?.let { ch ->
                        wifiP2pManager?.requestConnectionInfo(ch) { info: WifiP2pInfo ->
                            if (info.groupFormed && !info.isGroupOwner && info.groupOwnerAddress != null) {
                                openWifiDirectClientSocket(info.groupOwnerAddress.hostAddress ?: return@requestConnectionInfo)
                            }
                        }
                    }
                }
            }
        }
    }
}

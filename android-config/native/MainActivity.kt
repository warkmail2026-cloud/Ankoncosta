package com.nexus.chatwithfriend

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.BridgeActivity

/**
 * Capacitor MainActivity registering:
 * - window.NexusNativeNearby for native Bluetooth RFCOMM & Wi-Fi Direct offline chat
 * - window.NexusNativeApp for Android hardware Back, APK exit, and external intent launch
 * - WebChromeClient file chooser & runtime camera/microphone permission grants
 * - DownloadManager integration for http/https attachments & exported files
 */
class MainActivity : BridgeActivity() {
    private var nearbyBridge: NexusNearbyBridge? = null
    private var nameDropBridge: NexusNameDropBridge? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingMediaPermissionRequest: PermissionRequest? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = mutableListOf<Uri>()
        if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            val clipData = data?.clipData
            if (clipData != null && clipData.itemCount > 0) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                data?.data?.let { uris.add(it) }
            }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val req = pendingMediaPermissionRequest
        pendingMediaPermissionRequest = null
        if (req == null) return@registerForActivityResult

        val allGranted = grants.values.isNotEmpty() && grants.values.all { it }
        if (allGranted) {
            runOnUiThread {
                try {
                    req.grant(req.resources)
                } catch (_: Throwable) {
                }
            }
        } else {
            runOnUiThread {
                try {
                    req.deny()
                } catch (_: Throwable) {
                }
            }
        }
    }

    inner class NexusAppBridge {
        @JavascriptInterface
        fun isNativeApk(): Boolean = true

        @JavascriptInterface
        fun exitApp() {
            runOnUiThread {
                try {
                    finish()
                } catch (_: Throwable) {
                    moveTaskToBack(true)
                }
            }
        }

        @JavascriptInterface
        fun hasNotificationPermission(): Boolean {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                return ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
            }
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            return nm?.areNotificationsEnabled() ?: true
        }

        @JavascriptInterface
        fun requestNotificationPermission(): Boolean {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) {
                    runOnUiThread {
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1901)
                    }
                    return false
                }
                return true
            }
            return true
        }

        @JavascriptInterface
        fun getNativeFcmToken(): String {
            return try {
                getSharedPreferences(NexusFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(NexusFirebaseMessagingService.KEY_FCM_TOKEN, "") ?: ""
            } catch (_: Throwable) {
                ""
            }
        }

        @JavascriptInterface
        fun setSystemBarsTheme(bgHex: String?, isLightTheme: Boolean) {
            runOnUiThread {
                applySystemBarsTheme(bgHex ?: "#0B141A", isLightTheme)
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String?): Boolean {
            val clean = url?.trim().orEmpty()
            if (clean.isEmpty()) return false
            val uri = try {
                Uri.parse(clean)
            } catch (_: Throwable) {
                return false
            }
            val scheme = uri.scheme?.lowercase().orEmpty()
            if (scheme !in setOf("https", "http", "tel", "mailto", "sms")) {
                return false
            }
            return try {
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    private fun applyEdgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        applySystemBarsTheme("#0B141A", false)
    }

    private fun applySystemBarsTheme(bgHex: String, isLightTheme: Boolean) {
        val parsedColor = try {
            Color.parseColor(bgHex)
        } catch (_: Throwable) {
            if (isLightTheme) Color.parseColor("#F8FAFC") else Color.parseColor("#0B141A")
        }
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = parsedColor
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }
        window.decorView.setBackgroundColor(parsedColor)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = isLightTheme
            isAppearanceLightNavigationBars = isLightTheme
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyEdgeToEdge()
        NexusFirebaseMessagingService.ensureChannels(this)

        val wv = bridge?.webView ?: return
        wv.setBackgroundColor(Color.parseColor("#0B141A"))
        ViewCompat.setOnApplyWindowInsetsListener(wv) { view, windowInsets ->
            val systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            val cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val leftInset = maxOf(systemBars.left, cutout.left)
            val rightInset = maxOf(systemBars.right, cutout.right)
            val topInset = maxOf(systemBars.top, cutout.top)
            val bottomInset = maxOf(systemBars.bottom, ime.bottom)
            view.setPadding(leftInset, topInset, rightInset, bottomInset)
            WindowInsetsCompat.CONSUMED
        }
        wv.settings.apply {
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            mediaPlaybackRequiresUserGesture = false
        }

        val nearbyInstance = NexusNearbyBridge(this, wv)
        nearbyBridge = nearbyInstance
        val nameDropInstance = NexusNameDropBridge(this, wv)
        nameDropBridge = nameDropInstance
        wv.addJavascriptInterface(nearbyInstance, "NexusNativeNearby")
        wv.addJavascriptInterface(nameDropInstance, "NexusNativeNameDrop")
        wv.addJavascriptInterface(NexusAppBridge(), "NexusNativeApp")

        val prevChromeClient: WebChromeClient? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.webChromeClient
        } else {
            null
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallbackParam: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = filePathCallbackParam

                val acceptTypes = fileChooserParams?.acceptTypes
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    ?: emptyList()
                val allowMultiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE

                val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = if (acceptTypes.size == 1) acceptTypes[0] else "*/*"
                    if (acceptTypes.size > 1) {
                        putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                    }
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
                }

                val chooser = Intent.createChooser(contentIntent, "Select file")
                return try {
                    fileChooserLauncher.launch(chooser)
                    true
                } catch (_: Throwable) {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val originStr = request.origin?.toString()?.lowercase().orEmpty()
                val isTrustedOrigin =
                    originStr.startsWith("https://localhost") ||
                    originStr.startsWith("capacitor://localhost") ||
                    originStr.startsWith("https://appassets.androidplatform.net")
                if (!isTrustedOrigin) {
                    request.deny()
                    return
                }

                val neededPermissions = mutableListOf<String>()
                if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    neededPermissions.add(Manifest.permission.RECORD_AUDIO)
                }
                if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                    neededPermissions.add(Manifest.permission.CAMERA)
                }

                val missing = neededPermissions.filter { perm ->
                    ContextCompat.checkSelfPermission(this@MainActivity, perm) != PackageManager.PERMISSION_GRANTED
                }

                if (missing.isEmpty()) {
                    runOnUiThread {
                        try {
                            request.grant(request.resources)
                        } catch (_: Throwable) {
                        }
                    }
                } else {
                    pendingMediaPermissionRequest?.deny()
                    pendingMediaPermissionRequest = request
                    mediaPermissionLauncher.launch(missing.toTypedArray())
                }
            }

            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                return prevChromeClient?.onConsoleMessage(consoleMessage)
                    ?: super.onConsoleMessage(consoleMessage)
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                prevChromeClient?.onProgressChanged(view, newProgress)
                    ?: super.onProgressChanged(view, newProgress)
            }

            override fun onReceivedTitle(view: WebView?, title: String?) {
                prevChromeClient?.onReceivedTitle(view, title)
                    ?: super.onReceivedTitle(view, title)
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (prevChromeClient != null) {
                    prevChromeClient.onGeolocationPermissionsShowPrompt(origin, callback)
                } else {
                    super.onGeolocationPermissionsShowPrompt(origin, callback)
                }
            }

            override fun onJsAlert(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                return prevChromeClient?.onJsAlert(view, url, message, result)
                    ?: super.onJsAlert(view, url, message, result)
            }

            override fun onJsConfirm(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                return prevChromeClient?.onJsConfirm(view, url, message, result)
                    ?: super.onJsConfirm(view, url, message, result)
            }

            override fun onJsPrompt(
                view: WebView?,
                url: String?,
                message: String?,
                defaultValue: String?,
                result: JsPromptResult?
            ): Boolean {
                return prevChromeClient?.onJsPrompt(view, url, message, defaultValue, result)
                    ?: super.onJsPrompt(view, url, message, defaultValue, result)
            }
        }

        wv.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener
            if (url.startsWith("http://", ignoreCase = true) || url.startsWith("https://", ignoreCase = true)) {
                try {
                    val fileName = URLUtil.guessFileName(url, contentDisposition, mimetype)
                    val dlReq = DownloadManager.Request(Uri.parse(url)).apply {
                        setMimeType(mimetype)
                        if (!userAgent.isNullOrBlank()) {
                            addRequestHeader("User-Agent", userAgent)
                        }
                        setTitle(fileName)
                        setDescription("Downloading via NEXUS CHAT PRO")
                        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                    }
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
                    dm?.enqueue(dlReq)
                    Toast.makeText(this, "Downloading $fileName...", Toast.LENGTH_SHORT).show()
                } catch (_: Throwable) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: Throwable) {
                    }
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                wv.evaluateJavascript(
                    "(function(){try{return typeof window.__nexusHandleHardwareBack==='function'?Boolean(window.__nexusHandleHardwareBack()):false;}catch(e){return false;}})()"
                ) { raw ->
                    if (raw?.trim() == "true") return@evaluateJavascript
                    runOnUiThread {
                        if (wv.canGoBack()) {
                            wv.goBack()
                        } else {
                            finish()
                        }
                    }
                }
            }
        })
        handlePushIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handlePushIntent(intent)
        nameDropBridge?.handleNewIntent(intent)
    }

    private fun handlePushIntent(intent: Intent?) {
        val targetUrl = intent?.getStringExtra("nexus_target_url")?.trim().orEmpty()
        if (targetUrl.isEmpty() || !targetUrl.startsWith("/")) return
        val wv = bridge?.webView ?: return
        val escaped = targetUrl.replace("\\", "\\\\").replace("'", "\\'")
        wv.post {
            wv.evaluateJavascript("window.location.href = '$escaped';", null)
        }
    }

    override fun onResume() {
        super.onResume()
        nearbyBridge?.onActivityResume()
        nameDropBridge?.onActivityResume()
    }

    override fun onPause() {
        nameDropBridge?.onActivityPause()
        super.onPause()
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        pendingMediaPermissionRequest?.deny()
        pendingMediaPermissionRequest = null
        nearbyBridge?.onActivityDestroy()
        nearbyBridge = null
        nameDropBridge?.onActivityDestroy()
        nameDropBridge = null
        super.onDestroy()
    }
}

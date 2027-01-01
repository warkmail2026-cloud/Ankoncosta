package com.nexus.chatwithfriend

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Native Android FCM service for NEXUS CHAT PRO.
 * Receives real push notifications in foreground, background, and terminated app states,
 * routes them to WhatsApp-style Android notification channels, prevents duplicate tags,
 * and opens the exact chat or page when tapped.
 */
class NexusFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        try {
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_FCM_TOKEN, token)
                .putLong(KEY_FCM_TOKEN_AT, System.currentTimeMillis())
                .apply()
        } catch (_: Throwable) {
        }
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        ensureChannels(this)

        val data = remoteMessage.data
        val kind = data["kind"] ?: "message"
        val channelId = data["channelId"] ?: when {
            kind.contains("ai_friend") -> CHANNEL_AI_FRIEND
            kind.contains("call") -> CHANNEL_CALLS
            kind.contains("pay") || kind.contains("sub") -> CHANNEL_PAYMENTS
            kind.contains("sec") || kind.contains("alert") -> CHANNEL_ALERTS
            kind.contains("update") || kind.contains("announce") -> CHANNEL_UPDATES
            data["isGroup"] == "true" -> CHANNEL_GROUPS
            else -> CHANNEL_MESSAGES
        }

        val title = remoteMessage.notification?.title
            ?: data["title"]
            ?: data["senderName"]
            ?: data["appName"]
            ?: "NEXUS CHAT PRO"
        val body = remoteMessage.notification?.body
            ?: data["body"]
            ?: data["preview"]
            ?: "New notification received"
        val tag = data["tag"] ?: data["chatId"]?.let { "cwf_chat_$it" } ?: "cwf_${System.currentTimeMillis()}"
        val targetUrl = data["url"] ?: data["chatId"]?.let { "/?chatId=${Uri.encode(it)}" } ?: "/"
        val silent = data["silent"] == "true"

        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("nexus_target_url", targetUrl)
            data["chatId"]?.let { putExtra("nexus_chat_id", it) }
        }
        val requestCode = tag.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setColor(Color.parseColor("#25D366"))
            .setAutoCancel(true)
            .setSilent(silent)
            .setPriority(
                if (channelId == CHANNEL_MESSAGES || channelId == CHANNEL_CALLS || channelId == CHANNEL_ALERTS || channelId == CHANNEL_PAYMENTS) {
                    NotificationCompat.PRIORITY_HIGH
                } else {
                    NotificationCompat.PRIORITY_DEFAULT
                }
            )
            .setContentIntent(pendingIntent)

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.notify(tag, requestCode, builder.build())
    }

    companion object {
        const val PREFS_NAME = "nexus_push_prefs"
        const val KEY_FCM_TOKEN = "fcm_token"
        const val KEY_FCM_TOKEN_AT = "fcm_token_at_ms"

        const val CHANNEL_MESSAGES = "cwf_messages"
        const val CHANNEL_GROUPS = "cwf_groups"
        const val CHANNEL_CALLS = "cwf_calls"
        const val CHANNEL_PAYMENTS = "cwf_payments"
        const val CHANNEL_ALERTS = "cwf_alerts"
        const val CHANNEL_UPDATES = "cwf_updates"
        const val CHANNEL_AI_FRIEND = "nexus_ai_friend"

        fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val channels = listOf(
                NotificationChannel(CHANNEL_MESSAGES, "Direct Messages", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "WhatsApp-style alerts for new private messages"
                    enableLights(true)
                    lightColor = Color.parseColor("#25D366")
                    enableVibration(true)
                },
                NotificationChannel(CHANNEL_GROUPS, "Group Messages", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "Alerts for community and group chats"
                    enableVibration(true)
                },
                NotificationChannel(CHANNEL_CALLS, "Missed Calls", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Alerts for missed voice and video calls"
                    enableVibration(true)
                },
                NotificationChannel(CHANNEL_PAYMENTS, "Payments & Subscriptions", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Payment confirmations, failures, and subscription expiry reminders"
                },
                NotificationChannel(CHANNEL_ALERTS, "Security Alerts", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Account login warnings, 2FA, and moderation notices"
                },
                NotificationChannel(CHANNEL_UPDATES, "Announcements & Updates", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "Admin announcements and important app updates"
                },
                NotificationChannel(CHANNEL_AI_FRIEND, "AI Friend Check-ins", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "Friendly AI check-ins when you have been away"
                    enableLights(true)
                    lightColor = Color.parseColor("#25D366")
                    enableVibration(true)
                }
            )
            nm.createNotificationChannels(channels)
        }
    }
}

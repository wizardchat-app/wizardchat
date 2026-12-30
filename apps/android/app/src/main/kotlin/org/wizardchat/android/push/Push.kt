package org.wizardchat.android.push

import android.content.Context
import android.util.Log
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.wizardchat.android.BuildConfig
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.CallManager
import org.wizardchat.android.matrix.MatrixSession
import org.wizardchat.android.matrix.MessageNotifier
import org.wizardchat.android.matrix.SessionClients
import org.wizardchat.android.matrix.SessionStore
import org.wizardchat.android.matrix.StoredSession
import org.wizardchat.core.NotificationKind
import org.wizardchat.core.PushedEvent
import org.wizardchat.core.PusherConfig
import org.wizardchat.core.SyncState

sealed interface PushSetup {
    data object Ready : PushSetup
    data object NoDistributor : PushSetup
    data class OpenDistributor(val name: String) : PushSetup
}

object Push {
    private const val FETCH_TIMEOUT_MS = 15_000L
    private const val READ_CHECK_TIMEOUT_MS = 8_000L
    private const val REGISTER_TIMEOUT_MS = 30_000L
    private const val TAG = "Push"
    private const val RULES_VERSION = 3

    private val mutex = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val registered
        get() = WizardApplication.instance.getSharedPreferences("push", Context.MODE_PRIVATE)

    /** Points every signed-in account's pusher at this device's current token */
    suspend fun register(token: String? = null) {
        val pushkey = token ?: PushProvider.token() ?: return
        val gateway = PushProvider.gateway(pushkey)
        mutex.withLock {
            coroutineScope {
                SessionStore.all().forEach { stored ->
                    launch {
                        val userId = stored.session.userId
                        val done = withTimeoutOrNull(REGISTER_TIMEOUT_MS) { register(stored, pushkey, gateway) }
                        if (done == null) Log.w(TAG, "registering the pusher for $userId timed out")
                    }
                }
            }
        }
    }

    private suspend fun register(stored: StoredSession, pushkey: String, gateway: String) {
        val userId = stored.session.userId
        val current = "$pushkey|$gateway|$RULES_VERSION"
        val previous = registered.getString(userId, null)
        // The server can drop a pusher, so the open account's is renewed at every start
        if (previous == current && WizardApplication.instance.session.userId != userId) return
        try {
            val client = SessionClients.restore(stored)
            client.setPusher(
                PusherConfig(
                    appId = BuildConfig.APPLICATION_ID,
                    pushkey = pushkey,
                    gatewayUrl = gateway,
                    appName = "WizardChat",
                    deviceName = MatrixSession.DEVICE_NAME,
                    lang = Locale.getDefault().toLanguageTag(),
                ),
            )
            registered.edit().putString(userId, current).apply()
            val oldKey = previous?.substringBefore('|')
            if (oldKey != null && oldKey != pushkey) {
                runCatching { client.removePusher(BuildConfig.APPLICATION_ID, oldKey) }
            }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            Log.w(TAG, "couldn't register the pusher for $userId", error)
        }
    }

    fun forget(userId: String) {
        registered.edit().remove(userId).apply()
    }

    suspend fun handle(data: Map<String, String>) {
        val userId = data["user_id"] ?: SessionStore.active()?.session?.userId ?: return
        val stored = SessionStore.all().firstOrNull { it.session.userId == userId } ?: return
        val roomId = data["room_id"]
        val eventId = data["event_id"]
        val session = WizardApplication.instance.session
        val syncing = session.userId == userId && session.syncState == SyncState.running
        if (roomId == null || eventId == null) {
            if (data["unread"] == "0") {
                MessageNotifier.shared.removeDelivered(userId)
            } else if (!syncing) {
                clearRead(stored, except = null)
            }
            return
        }
        if (syncing) return
        try {
            val client = SessionClients.restore(stored)
            when (val event = withTimeout(FETCH_TIMEOUT_MS) { client.pushedEvent(roomId, eventId) }) {
                is PushedEvent.Message -> {
                    MessageNotifier.shared.show(event.notification, client)
                    if (event.notification.kind != NotificationKind.invite) preload(stored, roomId, eventId)
                }
                is PushedEvent.Call -> withContext(Dispatchers.Main) { CallManager.shared.ringPushed(userId, event.call) }
                null -> {}
            }
        } catch (_: Exception) {
            MessageNotifier.shared.showPlaceholder(userId, roomId, eventId)
            preload(stored, roomId, eventId)
        }
        clearRead(stored, except = roomId)
    }

    // Pushes are handled one at a time, so this mustn't hold up the next one
    private fun preload(stored: StoredSession, roomId: String, eventId: String) {
        scope.launch {
            try {
                SessionClients.restore(stored).preloadRoom(roomId, eventId)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                Log.w(TAG, "couldn't load the pushed message ahead", error)
            }
        }
    }

    private suspend fun clearRead(stored: StoredSession, except: String?) {
        val userId = stored.session.userId
        val rooms = MessageNotifier.shared.deliveredRooms(userId).filter { it != except }
        if (rooms.isEmpty()) return
        try {
            val client = SessionClients.restore(stored)
            val read = withTimeoutOrNull(READ_CHECK_TIMEOUT_MS) { client.readRooms(rooms) } ?: return
            read.forEach { MessageNotifier.shared.clear(userId, it) }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            Log.w(TAG, "couldn't check which rooms were read", error)
        }
    }
}

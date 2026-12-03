package org.wizardchat.android.matrix

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import org.wizardchat.core.Presence
import org.wizardchat.core.WizardClient
import kotlin.coroutines.coroutineContext

/** Others' presence for the avatars on screen, refreshed every minute while shown */
object PresenceStore {
    private const val REFRESH_MS = 60_000L

    val states = mutableStateMapOf<String, Presence>()

    /** `null` until the server has been asked */
    var supported by mutableStateOf<Boolean?>(null)
        private set

    val visible get() = supported == true

    private var client: WizardClient? = null
    private val fetchedAt = mutableMapOf<String, Long>()
    private val pending = mutableSetOf<String>()

    /** Shows the last known answer right away; the check itself sets you online, so send your status after it */
    suspend fun start(client: WizardClient?, userId: String?, prefs: AppPreferences) {
        this.client = client
        states.clear()
        fetchedAt.clear()
        supported = userId?.let(prefs::presenceSupported)
        if (client == null) return
        val supported = runCatching { client.presenceSupported() }.getOrDefault(false)
        if (this.client !== client) return
        this.supported = supported
        userId?.let { prefs.setPresenceSupported(it, supported) }
    }

    suspend fun track(userId: String) {
        while (coroutineContext.isActive) {
            refresh(userId)
            delay(REFRESH_MS)
        }
    }

    private suspend fun refresh(userId: String) {
        val client = client ?: return
        if (!visible || userId in pending) return
        fetchedAt[userId]?.let { if (System.currentTimeMillis() - it < REFRESH_MS - 1_000) return }
        pending += userId
        val info = runCatching { client.presence(userId) }.getOrNull()
        pending -= userId
        if (this.client !== client) return
        fetchedAt[userId] = System.currentTimeMillis()
        info?.state?.let { if (states[userId] != it) states[userId] = it }
    }
}

package org.wizardchat.android.matrix

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.wizardchat.core.Subscription
import org.wizardchat.core.WizardClient

/** Recently used emoji, synced in `m.recent_emoji`. They also fill the quick reactions, like the keyboard's recent emoji. */
class RecentEmoji private constructor() {
    var entries by mutableStateOf<List<org.wizardchat.core.RecentEmoji>>(emptyList())
        private set

    private val scope = MainScope()
    private var client: WizardClient? = null
    private var subscription: Subscription? = null

    val quickReactions: List<String>
        get() = (entries.filter { it.url == null }.map { it.emoji } + DEFAULT_REACTIONS).distinct().take(QUICK_COUNT)

    fun start(client: WizardClient) {
        this.client = client
        subscription = client.watchRecentEmoji { list -> scope.launch { entries = list } }
    }

    fun stop() {
        subscription?.cancel()
        subscription = null
        client = null
        entries = emptyList()
    }

    fun use(emoji: String, label: String, url: String? = null) {
        val client = client ?: return
        scope.launch { runCatching { client.recordEmojiUsed(emoji, label, url) } }
    }

    companion object {
        val shared = RecentEmoji()

        private const val QUICK_COUNT = 6
        private val DEFAULT_REACTIONS = listOf("👍", "❤️", "😂", "😮", "😢", "🎉")
    }
}

package org.wizardchat.android.matrix

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.wizardchat.core.GifFavourite
import org.wizardchat.core.Subscription
import org.wizardchat.core.WizardClient

class GifFavourites private constructor() {
    var gifs by mutableStateOf<List<GifFavourite>>(emptyList())
        private set

    private val scope = MainScope()
    private var client: WizardClient? = null
    private var subscription: Subscription? = null

    fun start(client: WizardClient) {
        this.client = client
        subscription = client.watchGifFavourites { list -> scope.launch { gifs = list } }
    }

    fun stop() {
        subscription?.cancel()
        subscription = null
        client = null
        gifs = emptyList()
    }

    operator fun contains(gif: GifFavourite) = gifs.any { it.url == gif.url }

    fun toggle(gif: GifFavourite) {
        val client = client ?: return
        val favourite = gif !in this
        scope.launch { runCatching { client.setGifFavourites(listOf(gif), favourite) } }
    }

    companion object {
        val shared = GifFavourites()
    }
}

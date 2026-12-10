package org.wizardchat.android.matrix

import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.L10n
import org.wizardchat.core.AttachmentOptions

/** A file shared into the app, copied to the cache until it's sent */
data class SharedFile(
    val file: File,
    val name: String,
    val mimetype: String,
    val width: Long? = null,
    val height: Long? = null,
)

/** Sends what another app shared into WizardChat; the share screen runs in the app's own process */
object ShareSender {
    private val scope = MainScope()

    fun send(roomIds: List<String>, text: String?, files: List<SharedFile>) {
        scope.launch {
            val session = WizardApplication.instance.session
            runCatching { session.restore() }
            repeat(40) {
                if (roomIds.all { session.roomList?.room(it) != null }) return@repeat
                delay(250)
            }
            val client = session.roomList?.client
            val sent = mutableListOf<String>()
            if (client != null) {
                val uploads = files.mapNotNull { shared ->
                    val bytes = withContext(Dispatchers.IO) { runCatching { shared.file.readBytes() }.getOrNull() } ?: return@mapNotNull null
                    val blurhash = if (shared.mimetype.startsWith("image/")) MediaMetadata.blurhash(bytes) else null
                    bytes to AttachmentOptions(
                        filename = shared.name,
                        mimetype = shared.mimetype,
                        width = shared.width,
                        height = shared.height,
                        blurhash = blurhash,
                    )
                }
                for (roomId in roomIds) {
                    val summary = session.roomList?.room(roomId) ?: continue
                    val timeline = runCatching { client.timeline(roomId) }.getOrNull() ?: continue
                    for ((bytes, options) in uploads) runCatching { timeline.sendFile(bytes, options) }
                    if (text != null) runCatching { timeline.sendText(text) }
                    sent += summary.displayName
                }
            }
            withContext(Dispatchers.IO) { files.forEach { it.file.delete() } }
            when (sent.size) {
                0 -> Unit
                1 -> CopyToast.show(L10n.format("share.sentTo", sent[0]))
                else -> CopyToast.show(L10n.plural("share.sentToRooms", sent.size, sent.size))
            }
        }
    }
}

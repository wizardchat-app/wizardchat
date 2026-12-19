package org.wizardchat.android.matrix

import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import java.net.URLDecoder
import java.time.Instant
import java.time.ZoneId
import kotlin.math.roundToLong
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.ui.L10n
import org.wizardchat.core.AttachmentOptions
import org.wizardchat.core.AttachmentThumbnail
import org.wizardchat.core.CallHistoryView
import org.wizardchat.core.EntryContent
import org.wizardchat.core.GalleryItem
import org.wizardchat.core.GalleryItemKind
import org.wizardchat.core.LinkPreviewChoice
import org.wizardchat.core.ListDiff
import org.wizardchat.core.MediaInfo
import org.wizardchat.core.MediaSource
import org.wizardchat.core.Member
import org.wizardchat.core.Mentions
import org.wizardchat.core.MessageKind
import org.wizardchat.core.ReadReceiptView
import org.wizardchat.core.ReplyPreview
import org.wizardchat.core.RichBlock
import org.wizardchat.core.RoomTimeline
import org.wizardchat.core.SendState
import org.wizardchat.core.Subscription
import org.wizardchat.core.ThreadSummaryView
import org.wizardchat.core.TimelineEntry
import org.wizardchat.core.TimelineKind
import org.wizardchat.core.UrlPreview
import org.wizardchat.core.WizardClient

data class MessageMention(val label: String, val userId: String, val isOwn: Boolean)

/** A row of the timeline. Immutable: changes make copies. */
@Immutable
data class ChatEntry(
    val id: String,
    val kind: Kind,
    val sender: String,
    val senderName: String,
    val senderAvatarUrl: String?,
    val isOwn: Boolean,
    val timestamp: Instant,
    val isSending: Boolean,
    val isEdited: Boolean,
    val itemKey: String? = null,
    val eventId: String? = null,
    val contentType: ContentType? = null,
    val reactions: List<ReactionGroup> = emptyList(),
    val readBy: List<String> = emptyList(),
    val readAt: Map<String, Instant> = emptyMap(),
    val sendFailed: Boolean = false,
    val replyTo: ReplyQuote? = null,
    val isForwarded: Boolean = false,
    val isEditable: Boolean = false,
    val isGrouped: Boolean = false,
    val spoilers: List<String> = emptyList(),
    val mentions: List<MessageMention> = emptyList(),
    /** The message's formatting (headings, lists, code...) to draw instead of the plain body */
    val rich: List<RichBlock>? = null,
    val mediaSpoiler: String? = null,
    val galleryItems: List<ChatEntry> = emptyList(),
    val thread: ThreadSummaryView? = null,
    val linkPreviews: List<UrlPreview>? = null,
) {
    data class SystemLink(val start: Int, val end: Int, val userId: String)

    sealed interface Kind {
        data class Message(val body: String, val isEmote: Boolean, val isNotice: Boolean) : Kind
        data class Image(val media: MediaContent) : Kind
        data class Sticker(val media: MediaContent) : Kind
        data class Video(val media: MediaContent) : Kind
        data class Audio(val media: MediaContent, val isVoice: Boolean, val waveform: List<Float>) : Kind
        data class File(val media: MediaContent) : Kind
        data class Location(val body: String, val geoUri: String, val description: String?) : Kind
        data class Poll(val poll: PollContent) : Kind
        data class Gallery(val caption: String?, val items: List<ChatEntry>) : Kind
        data object Redacted : Kind
        data class Undecryptable(val text: String) : Kind
        data class System(
            val text: String,
            val isProfileChange: Boolean = false,
            val isState: Boolean = false,
            val userId: String? = null,
            val name: String? = null,
            val avatarUrl: String? = null,
            val links: List<SystemLink> = emptyList(),
        ) : Kind
        data class Call(val call: CallHistoryView) : Kind
        data class DateDivider(val date: Instant) : Kind
    }

    enum class ContentType { text, notice, emote, image, video, audio, file, location }

    val isForwardable: Boolean
        get() = when (kind) {
            is Kind.Message, is Kind.Image, is Kind.Sticker, is Kind.Video, is Kind.Audio, is Kind.File, is Kind.Location, is Kind.Gallery -> true
            else -> false
        }

    val editableMedia: MediaContent?
        get() = when (val k = kind) {
            is Kind.Image -> k.media
            is Kind.Video -> k.media
            is Kind.Audio -> k.media.takeUnless { k.isVoice }
            is Kind.File -> k.media
            else -> null
        }

    val editableText: String?
        get() = (kind as? Kind.Message)?.body
            ?: editableMedia?.let { media -> media.caption?.takeIf { it.isNotBlank() && it != media.filename } ?: "" }

    val copyableText: String?
        get() = when (val kind = kind) {
            is Kind.Message -> summary.ifEmpty { null }
            is Kind.Gallery -> kind.caption
            else -> editableText?.ifEmpty { null }
        }

    val attachment: MediaContent?
        get() = when (val kind = kind) {
            is Kind.Image -> kind.media
            is Kind.Video -> kind.media
            is Kind.File -> kind.media
            is Kind.Audio -> kind.media
            else -> null
        }

    /** `duration` is in seconds */
    data class MediaContent(
        val source: MediaSource,
        val body: String,
        val caption: String?,
        val filename: String,
        val mimetype: String?,
        val width: Float?,
        val height: Float?,
        val size: Long?,
        val duration: Double?,
        val thumbnail: MediaSource?,
        val isAnimated: Boolean,
        val blurhash: String? = null,
    ) {
        constructor(media: MediaInfo, body: String? = null, caption: String? = null) : this(
            source = media.source,
            body = body ?: media.caption ?: media.filename,
            caption = caption ?: media.caption,
            filename = media.filename,
            mimetype = media.mimetype,
            width = media.width?.toFloat(),
            height = media.height?.toFloat(),
            size = media.size,
            duration = media.durationMs?.let { it / 1000.0 },
            thumbnail = media.thumbnailSource,
            isAnimated = media.isAnimated || media.mimetype == "image/gif",
            blurhash = media.blurhash,
        )
    }

    data class PollContent(
        val question: String,
        val answers: List<Answer>,
        val maxSelections: Int,
        val isDisclosed: Boolean,
        val hasEnded: Boolean,
        val totalVotes: Int,
    ) {
        data class Answer(val id: String, val text: String, val votes: Int, val votedByMe: Boolean)
    }

    data class ReactionGroup(val key: String, val count: Int, val reactedByMe: Boolean, val senders: List<String>) {
        val id: String get() = key
    }

    data class ReplyQuote(
        val eventId: String,
        val senderName: String,
        val text: String,
        val sender: String = "",
        val emotes: Map<String, String> = emptyMap(),
        val media: MediaContent? = null,
        val mediaKind: MediaKind? = null,
        val spoiler: Boolean = false,
        val undecryptable: Boolean = false,
    ) {
        enum class MediaKind { image, sticker, video, audio, voice, file }
    }

    val allowsActions: Boolean get() = kind !is Kind.Redacted && kind !is Kind.Undecryptable
    val canBeRepliedTo: Boolean get() = eventId != null && allowsActions

    val summary: String
        get() = when (val kind = kind) {
            is Kind.Message -> kind.body
            is Kind.Image -> kind.media.caption ?: L10n.format("timeline.summary.image")
            is Kind.Sticker -> kind.media.body
            is Kind.Video -> L10n.format("timeline.summary.video")
            is Kind.Audio -> if (kind.isVoice) L10n.format("composer.voice.record") else L10n.format("timeline.audioFile")
            is Kind.File -> kind.media.filename
            is Kind.Location -> L10n.format("timeline.locationShared")
            is Kind.Poll -> kind.poll.question
            is Kind.Gallery -> kind.caption ?: L10n.format("timeline.summary.image")
            else -> ""
        }

    val replySummary: String
        get() = when (val kind = kind) {
            is Kind.Image -> mediaLabel("image", kind.media.caption)
            is Kind.Video -> mediaLabel("video", kind.media.caption)
            is Kind.Audio -> if (kind.isVoice) mediaLabel("voice") else kind.media.caption ?: kind.media.filename
            is Kind.File -> kind.media.caption ?: kind.media.filename
            is Kind.Sticker -> mediaLabel("sticker")
            is Kind.Location -> mediaLabel("location")
            is Kind.Poll -> L10n.format("nav.preview.poll", kind.poll.question)
            is Kind.Gallery -> mediaLabel("image", kind.caption)
            else -> summary
        }

    val isContent: Boolean get() = kind !is Kind.System && kind !is Kind.DateDivider && kind !is Kind.Call

    /** With read receipts added (not your own), newest first */
    fun addReceipts(receipts: List<ReadReceiptView>, ownUserId: String): ChatEntry {
        val others = receipts.filter { it.userId != ownUserId }
        val dates = others.mapNotNull { r -> r.timestamp?.let { r.userId to Instant.ofEpochMilli(it) } }.toMap()
        return mergeReceipts(others.map { it.userId }, dates)
    }

    fun mergeReceipts(readBy: List<String>, readAt: Map<String, Instant>): ChatEntry {
        val merged = this.readAt.toMutableMap()
        for ((user, date) in readAt) merged[user] = merged[user]?.let { maxOf(it, date) } ?: date
        val users = (this.readBy + readBy).toSet().sortedByDescending { merged[it] ?: Instant.MIN }
        return copy(readBy = users, readAt = merged)
    }
}

/** A room's timeline. Call [close] when the screen goes away. */
class TimelineModel(
    val client: WizardClient,
    val roomId: String,
    threadRoot: String? = null,
    pinnedOnly: Boolean = false,
    private val onlyTypes: Set<ChatEntry.ContentType>? = null,
    opensAtUnread: Boolean = false,
) {
    var entries by mutableStateOf<List<ChatEntry>>(emptyList())
        private set
    var isPaginating by mutableStateOf(false)
        private set
    var reachedStart by mutableStateOf(false)
        private set
    var loadFailed by mutableStateOf(false)
    var typingNames by mutableStateOf<List<String>>(emptyList())
        private set
    var typingIds by mutableStateOf<List<String>>(emptyList())
        private set
    var sendError by mutableStateOf<String?>(null)
    var firstUnreadId by mutableStateOf<String?>(null)
        private set
    var pinnedIds by mutableStateOf<Set<String>>(emptySet())
        private set
    var isLive by mutableStateOf(true)
        private set
    var openAt by mutableStateOf<String?>(null)
        private set

    private val kind: TimelineKind = threadRoot?.let { TimelineKind.Thread(it) }
        ?: if (pinnedOnly) TimelineKind.Pinned else if (opensAtUnread) TimelineKind.Unread else TimelineKind.Main
    private val scope = MainScope()
    private var timeline: RoomTimeline? = null
    private val items = mutableListOf<TimelineEntry>()
    private val converted = mutableListOf<ChatEntry?>()
    private val subscriptions = mutableListOf<Subscription>()
    private val requestedReplies = mutableSetOf<String>()
    private var isTyping = false
    private var starting = false
    private val ownUserId: String get() = client.userId ?: ""

    fun close() {
        subscriptions.forEach { it.cancel() }
        subscriptions.clear()
        scope.cancel()
    }

    suspend fun start() {
        if (timeline != null || starting) return
        starting = true
        scope.launch { loadPinned() }
        try {
            val timeline = if (kind == TimelineKind.Main) client.timeline(roomId) else client.timelineOf(roomId, kind)
            this.timeline = timeline
            subscriptions += if (kind == TimelineKind.Unread) {
                timeline.watchShown { update ->
                    if (update.live != isLive) {
                        isLive = update.live
                        reachedStart = false
                    }
                    update.openAt?.let { openAt = it }
                    apply(update.diffs)
                }
            } else {
                timeline.watch { diffs -> apply(diffs) }
            }
            if (kind == TimelineKind.Main || kind == TimelineKind.Unread) {
                subscriptions += timeline.watchTyping { users ->
                    typingNames = users.map { it.displayName ?: localpart(it.userId) }
                    typingIds = users.map { it.userId }
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            sendError = readableError(e)
        } finally {
            starting = false
        }
    }

    suspend fun goLive() {
        runCatching { timeline?.goLive() }
    }

    suspend fun paginateForwards(): Boolean {
        val timeline = timeline ?: return true
        if (isLive) return true
        return try {
            timeline.paginateForward(30)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            false
        }
    }

    suspend fun loadPinned() {
        pinnedIds = runCatching { client.roomDetails(roomId) }.getOrNull()?.pinnedEventIds?.toSet() ?: emptySet()
    }

    suspend fun togglePin(entry: ChatEntry) {
        val timeline = timeline ?: return
        val eventId = entry.eventId ?: return
        if (eventId in pinnedIds) {
            report { timeline.unpin(eventId) }
            pinnedIds = pinnedIds - eventId
        } else {
            report { timeline.pin(eventId) }
            pinnedIds = pinnedIds + eventId
        }
    }

    suspend fun reportMessage(entry: ChatEntry, reason: String?): Boolean {
        val eventId = entry.eventId ?: return false
        return try {
            client.reportEvent(roomId, eventId, reason)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            sendError = readableError(e)
            false
        }
    }

    /** The event as JSON (decrypted when it was encrypted), pretty-printed with sorted keys */
    suspend fun source(entry: ChatEntry): String? {
        val eventId = entry.eventId ?: return null
        val source = runCatching { client.eventSource(roomId, eventId) }.getOrNull() ?: return null
        return prettyJson.encodeToString(JsonElement.serializer(), sorted(source.decrypted ?: source.original))
    }

    suspend fun retry(entry: ChatEntry) {
        val timeline = timeline ?: return
        val itemKey = entry.itemKey ?: return
        report { timeline.retrySend(itemKey) }
    }

    fun retrySending() {
        for (entry in entries.filter { it.sendFailed }) scope.launch { retry(entry) }
    }

    suspend fun loadUntil(eventId: String, maxPages: Int = 15): Boolean {
        repeat(maxPages) {
            if (entries.any { e -> e.eventId == eventId || e.galleryItems.any { it.eventId == eventId } }) return true
            if (reachedStart) return false
            paginateBackwards()
            delay(50)
        }
        return entries.any { it.eventId == eventId }
    }

    suspend fun paginateBackwards() {
        val timeline = timeline ?: return
        if (isPaginating || reachedStart) return
        isPaginating = true
        try {
            val atStart = withTimeoutOrNull(25_000) { timeline.paginateBack(30) }
            if (atStart == null) {
                loadFailed = true
            } else {
                reachedStart = atStart
                loadFailed = false
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loadFailed = true
        } finally {
            isPaginating = false
        }
    }

    suspend fun send(
        text: String,
        html: String? = null,
        emote: Boolean = false,
        replyTo: String? = null,
        mentions: Mentions? = null,
        linkPreview: LinkPreviewChoice? = null,
    ) {
        val trimmed = text.trim()
        val timeline = timeline ?: return
        if (trimmed.isEmpty()) return
        report {
            timeline.sendMessage(if (emote) MessageKind.emote else MessageKind.text, trimmed, html, replyTo, mentions, linkPreview)
        }
    }

    suspend fun sendNotice(text: String, replyTo: String? = null) {
        val timeline = timeline ?: return
        report { timeline.sendMessage(MessageKind.notice, text, replyTo = replyTo) }
    }

    suspend fun edit(entry: ChatEntry, newText: String, html: String? = null, mentions: Mentions? = null) {
        val timeline = timeline ?: return
        val itemKey = entry.itemKey ?: return
        report {
            if (entry.editableMedia != null) timeline.editCaption(itemKey, newText, html, mentions)
            else timeline.editText(itemKey, newText, html, mentions)
        }
    }

    suspend fun redact(entry: ChatEntry) {
        val timeline = timeline ?: return
        val itemKey = entry.itemKey ?: return
        report { timeline.redact(itemKey) }
    }

    suspend fun toggleReaction(key: String, entry: ChatEntry) {
        val timeline = timeline ?: return
        val own = entry.galleryItems.filter { item -> item.reactions.any { it.key == key && it.reactedByMe } }
        for (target in own.ifEmpty { listOf(entry) }) {
            val itemKey = target.itemKey ?: continue
            report { timeline.toggleReaction(itemKey, key) }
        }
    }

    /** Sends a picked file (`content://` or `file://`) */
    suspend fun sendFile(uri: Uri, caption: String? = null, replyTo: String? = null, spoiler: Boolean = false) =
        sendFiles(listOf(uri), caption, replyTo, spoiler)

    /** The caption and reply go with the first file */
    suspend fun sendFiles(
        uris: List<Uri>,
        caption: String? = null,
        replyTo: String? = null,
        spoiler: Boolean = false,
        captionHtml: String? = null,
        mentions: Mentions? = null,
    ) {
        uris.forEachIndexed { index, uri ->
            val first = index == 0
            send(uri, caption.takeIf { first }, replyTo.takeIf { first }, spoiler, captionHtml.takeIf { first }, mentions.takeIf { first })
        }
    }

    private suspend fun send(
        uri: Uri,
        caption: String?,
        replyTo: String?,
        spoiler: Boolean,
        captionHtml: String? = null,
        mentions: Mentions? = null,
    ) {
        val timeline = timeline ?: return
        val context = WizardApplication.instance
        val mimetype = mimeTypeOf(uri)
        var options = AttachmentOptions(
            filename = filenameOf(uri),
            mimetype = mimetype,
            caption = caption,
            captionHtml = captionHtml,
            mentions = mentions,
            spoiler = spoiler,
            isAnimated = mimetype == "image/gif",
            replyTo = replyTo,
        )
        when {
            mimetype.startsWith("image/") -> MediaMetadata.imageSize(uri)?.let { (w, h) ->
                options = options.copy(width = w.toLong(), height = h.toLong())
            }
            mimetype.startsWith("video/") -> {
                val video = MediaMetadata.video(uri)
                options = options.copy(
                    width = video.size?.first?.toLong(),
                    height = video.size?.second?.toLong(),
                    durationMs = video.duration?.let { (it * 1000).toLong() },
                )
                MediaMetadata.videoFrame(uri)?.let { frame ->
                    options = options.copy(thumbnail = frame.attachment(), blurhash = MediaMetadata.blurhash(frame.data))
                }
            }
            mimetype.startsWith("audio/") ->
                options = options.copy(durationMs = MediaMetadata.duration(uri)?.let { (it * 1000).toLong() })
        }
        report {
            var data = withContext(Dispatchers.IO) {
                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            } ?: throw IllegalStateException(L10n.format("common.somethingWentWrong"))
            if (mimetype.startsWith("image/") && mimetype != "image/svg+xml") {
                MediaMetadata.shareableImage(data)?.let { image ->
                    val filename = options.filename ?: "image"
                    data = image.data
                    options = options.copy(
                        mimetype = image.mimetype,
                        filename = filename.substringBeforeLast('.', filename) + "." + image.ext,
                        isAnimated = image.mimetype == "image/gif",
                        width = image.size?.first?.toLong() ?: options.width,
                        height = image.size?.second?.toLong() ?: options.height,
                    )
                }
                val thumbnail = MediaMetadata.imageThumbnail(data).takeIf { options.isAnimated != true }
                options = options.copy(
                    thumbnail = thumbnail?.attachment(),
                    blurhash = MediaMetadata.blurhash(thumbnail?.data ?: data),
                )
            }
            timeline.sendFile(data, options)
        }
    }

    private fun MediaMetadata.Frame.attachment() =
        AttachmentThumbnail(data, "image/jpeg", width.toLong(), height.toLong())

    private fun filenameOf(uri: Uri): String =
        displayName(uri) ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"

    private fun mimeTypeOf(uri: Uri): String =
        WizardApplication.instance.contentResolver.getType(uri)?.takeIf { it != "application/octet-stream" }
            ?: mimeType(filenameOf(uri))

    suspend fun sendFile(file: File, caption: String? = null, replyTo: String? = null, spoiler: Boolean = false) =
        sendFile(Uri.fromFile(file), caption, replyTo, spoiler)

    /** `duration` in seconds; `waveform` loudness samples from 0 to 1 */
    suspend fun sendVoiceMessage(file: File, duration: Double, waveform: List<Float>, replyTo: String?) {
        val timeline = timeline ?: return
        val options = AttachmentOptions(
            filename = file.name,
            mimetype = if (file.extension.lowercase() == "ogg") "audio/ogg" else "audio/mp4",
            voice = true,
            durationMs = (duration * 1000).toLong(),
            waveform = waveform.map { (it * 1024).roundToLong() },
            replyTo = replyTo,
        )
        report {
            val data = withContext(Dispatchers.IO) { file.readBytes() }
            timeline.sendFile(data, options)
        }
    }

    suspend fun sendSticker(url: String, body: String, info: JsonElement, replyTo: String?) {
        sendSticker(mapOf("url" to JsonPrimitive(url)), body, info, replyTo)
    }

    suspend fun sendGif(data: ByteArray, width: Int, height: Int, replyTo: String?): Boolean {
        val timeline = timeline ?: return false
        val options = AttachmentOptions(
            filename = "GIF.gif",
            mimetype = "image/gif",
            width = width.toLong(),
            height = height.toLong(),
            isAnimated = true,
            replyTo = replyTo,
            blurhash = MediaMetadata.blurhash(data),
        )
        return runCatching { timeline.sendFile(data, options) }.isSuccess
    }

    private suspend fun sendSticker(source: Map<String, JsonElement>, body: String, info: JsonElement, replyTo: String?) {
        val timeline = timeline ?: return
        val content = mutableMapOf<String, JsonElement>("body" to JsonPrimitive(body), "info" to info)
        content.putAll(source)
        if (replyTo != null) {
            content["m.relates_to"] = JsonObject(mapOf("m.in_reply_to" to JsonObject(mapOf("event_id" to JsonPrimitive(replyTo)))))
        }
        report { timeline.sendEvent("m.sticker", JsonObject(content)) }
    }

    suspend fun createPoll(question: String, answers: List<String>, disclosed: Boolean) {
        val timeline = timeline ?: return
        report { timeline.sendPoll(question, answers, 1, !disclosed) }
    }

    suspend fun vote(answerId: String, entry: ChatEntry) {
        val timeline = timeline ?: return
        val eventId = entry.eventId ?: return
        report { timeline.vote(eventId, listOf(answerId)) }
    }

    suspend fun endPoll(entry: ChatEntry) {
        val timeline = timeline ?: return
        val eventId = entry.eventId ?: return
        report { timeline.endPoll(eventId) }
    }

    suspend fun sendLocation(latitude: Double, longitude: Double, description: String?, replyTo: String?) {
        val timeline = timeline ?: return
        val geoUri = "geo:$latitude,$longitude"
        val body = description?.let { "$it ($geoUri)" } ?: geoUri
        report { timeline.sendLocation(body, geoUri, description) }
    }

    private suspend fun report(work: suspend () -> Unit) {
        try {
            work()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            sendError = readableError(e)
        }
    }

    /** Public receipts when "Send read receipts" is on, private ones otherwise */
    suspend fun markAsRead(sendReceipts: Boolean) {
        runCatching { timeline?.markAsRead(!sendReceipts) }
    }

    fun setTyping(typing: Boolean) {
        val timeline = timeline ?: return
        if (typing == isTyping) return
        isTyping = typing
        scope.launch { runCatching { timeline.setTyping(typing) } }
    }

    suspend fun members(): List<Member> =
        (runCatching { client.members(roomId) }.getOrNull() ?: emptyList()).filter { !it.isInvite }

    private fun loadMissingReplies() {
        val timeline = timeline ?: return
        for (item in items) {
            if (item !is TimelineEntry.Event || item.inReplyTo !is ReplyPreview.Unavailable) continue
            val id = item.eventId ?: continue
            if (requestedReplies.add(id)) scope.launch { runCatching { timeline.loadReplyDetails(id) } }
        }
    }

    private fun apply(diffs: List<ListDiff<TimelineEntry>>) {
        val own = ownUserId
        for (diff in diffs) {
            diff.applyTo(items)
            diff.mapTo(converted) { makeEntry(it, own) }
        }
        loadMissingReplies()
        // The read marker is a virtual item; the first message after it is the first unread
        val marker = items.indexOfFirst { it is TimelineEntry.ReadMarker }
        firstUnreadId = if (marker >= 0) {
            converted.drop(marker + 1).firstOrNull { it?.isContent == true }?.id
        } else {
            null
        }
        if (items.any { it is TimelineEntry.TimelineStart }) reachedStart = true
        rebuild()
    }

    private fun hidden(entry: ChatEntry): Boolean {
        val system = entry.kind as? ChatEntry.Kind.System ?: return false
        return when {
            system.isState -> !showStateEvents
            system.isProfileChange -> !showProfileChanges
            else -> !showJoinLeave
        }
    }

    private fun rebuild() {
        val own = ownUserId
        // Receipts on events that aren't shown move to the message above them
        var entries = mutableListOf<ChatEntry>()
        for ((item, entry) in items.zip(converted)) {
            if (entry != null && !hidden(entry)) {
                entries += entry
            } else if (item is TimelineEntry.Event && item.readBy.isNotEmpty()) {
                val last = entries.indexOfLast { it.isContent }
                if (last >= 0) entries[last] = entries[last].addReceipts(item.readBy, own)
            }
        }
        if (onlyTypes != null) {
            entries = entries.filter { entry ->
                entry.kind is ChatEntry.Kind.DateDivider || entry.contentType?.let { it in onlyTypes } == true ||
                    (entry.kind as? ChatEntry.Kind.Gallery)?.items?.any { it.contentType in onlyTypes } == true
            }.toMutableList()
        }
        val withDividers = entries
        entries = withDividers.filterIndexed { index, entry ->
            if (entry.kind !is ChatEntry.Kind.DateDivider) return@filterIndexed true
            if (index + 1 >= withDividers.size) return@filterIndexed false
            withDividers[index + 1].kind !is ChatEntry.Kind.DateDivider
        }.toMutableList()
        for (index in 1 until entries.size) {
            val previous = entries[index - 1]
            val current = entries[index]
            if (!current.isContent || !previous.isContent || current.replyTo != null) continue
            entries[index] = current.copy(
                isGrouped = previous.sender == current.sender &&
                    current.timestamp.toEpochMilli() - previous.timestamp.toEpochMilli() < GROUPING_INTERVAL_MS,
            )
        }
        ungrouped = entries
        regroup()
    }

    private var ungrouped: List<ChatEntry> = emptyList()

    var groupImages: Boolean = WizardApplication.instance.prefs.groupImages
        set(value) {
            if (field == value) return
            field = value
            regroup()
        }

    var showJoinLeave: Boolean = WizardApplication.instance.prefs.showJoinLeave
        set(value) {
            if (field == value) return
            field = value
            rebuild()
        }

    var showProfileChanges: Boolean = WizardApplication.instance.prefs.showProfileChanges
        set(value) {
            if (field == value) return
            field = value
            rebuild()
        }

    var showStateEvents: Boolean = WizardApplication.instance.prefs.developerMode
        set(value) {
            if (field == value) return
            field = value
            rebuild()
        }

    private fun regroup() {
        entries = if (groupImages && kind == TimelineKind.Main && onlyTypes == null) collapseGalleries(ungrouped) else ungrouped
    }

    private fun displayName(uri: Uri): String? = runCatching {
        WizardApplication.instance.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    }.getOrNull()

    companion object {
        private const val GROUPING_INTERVAL_MS = 5 * 60 * 1000L

        private val prettyJson = Json { prettyPrint = true }

        fun localpart(userId: String): String = userId.drop(1).takeWhile { it != ':' }

        fun mimeType(filename: String): String =
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(filename.substringAfterLast('.', "").lowercase())
                ?: "application/octet-stream"

        private fun sorted(json: JsonElement): JsonElement = when (json) {
            is JsonObject -> JsonObject(json.entries.sortedBy { it.key }.associate { it.key to sorted(it.value) })
            is JsonArray -> JsonArray(json.map { sorted(it) })
            else -> json
        }

        private fun makeEntry(item: TimelineEntry, ownUserId: String): ChatEntry? {
            val event = when (item) {
                is TimelineEntry.DateDivider -> {
                    val date = Instant.ofEpochMilli(item.timestamp)
                    return ChatEntry(item.id, ChatEntry.Kind.DateDivider(date), "", "", null, false, date, false, false)
                }
                is TimelineEntry.ReadMarker, is TimelineEntry.TimelineStart -> return null
                is TimelineEntry.Event -> item
            }
            var contentType: ChatEntry.ContentType? = null
            var spoilers = emptyList<String>()
            var mentions = emptyList<MessageMention>()
            var rich: List<RichBlock>? = null
            var mediaSpoiler: String? = null
            val kind: ChatEntry.Kind = when (val content = event.content) {
                is EntryContent.Text -> {
                    contentType = ChatEntry.ContentType.text
                    rich = content.rich
                    spoilers = spoilers(content.html)
                    val mentioned = mentionText(content.html, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Message(mentioned?.first ?: content.body, isEmote = false, isNotice = false)
                }
                is EntryContent.Notice -> {
                    contentType = ChatEntry.ContentType.notice
                    rich = content.rich
                    spoilers = spoilers(content.html)
                    val mentioned = mentionText(content.html, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Message(mentioned?.first ?: content.body, isEmote = false, isNotice = true)
                }
                is EntryContent.Emote -> {
                    contentType = ChatEntry.ContentType.emote
                    spoilers = spoilers(content.html)
                    val mentioned = mentionText(content.html, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Message(mentioned?.first ?: content.body, isEmote = true, isNotice = false)
                }
                is EntryContent.Image -> {
                    contentType = ChatEntry.ContentType.image
                    mediaSpoiler = if (content.media.spoiler) content.media.spoilerReason ?: "" else null
                    val mentioned = mentionText(content.media.captionHtml, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Image(ChatEntry.MediaContent(content.media, caption = mentioned?.first))
                }
                is EntryContent.Video -> {
                    contentType = ChatEntry.ContentType.video
                    mediaSpoiler = if (content.media.spoiler) content.media.spoilerReason ?: "" else null
                    val mentioned = mentionText(content.media.captionHtml, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Video(ChatEntry.MediaContent(content.media, caption = mentioned?.first))
                }
                is EntryContent.Audio -> {
                    contentType = ChatEntry.ContentType.audio
                    val waveform = (content.media.waveform ?: emptyList()).map { it / 1024f }
                    ChatEntry.Kind.Audio(ChatEntry.MediaContent(content.media), content.media.voice, waveform)
                }
                is EntryContent.File -> {
                    contentType = ChatEntry.ContentType.file
                    val mentioned = mentionText(content.media.captionHtml, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.File(ChatEntry.MediaContent(content.media, caption = mentioned?.first))
                }
                is EntryContent.Sticker -> ChatEntry.Kind.Sticker(ChatEntry.MediaContent(content.media, content.body))
                is EntryContent.Location -> {
                    contentType = ChatEntry.ContentType.location
                    ChatEntry.Kind.Location(content.body, content.geoUri, content.description)
                }
                is EntryContent.Poll -> {
                    val poll = content.poll
                    ChatEntry.Kind.Poll(
                        ChatEntry.PollContent(
                            question = poll.question,
                            answers = poll.answers.map {
                                ChatEntry.PollContent.Answer(it.id, it.text, it.votes.toInt(), it.id in poll.myVotes)
                            },
                            maxSelections = poll.maxSelections.toInt(),
                            isDisclosed = !poll.undisclosed,
                            hasEnded = poll.ended,
                            totalVotes = poll.totalVotes.toInt(),
                        ),
                    )
                }
                is EntryContent.Gallery -> {
                    rich = content.rich
                    spoilers = spoilers(content.html)
                    val mentioned = mentionText(content.html, ownUserId)
                    mentions = mentioned?.second ?: emptyList()
                    ChatEntry.Kind.Gallery((mentioned?.first ?: content.body).takeIf { it.isNotBlank() }, galleryItems(content.items, event))
                }
                is EntryContent.Redacted -> ChatEntry.Kind.Redacted
                is EntryContent.UnableToDecrypt -> ChatEntry.Kind.Undecryptable(decryptionMessage(content.reason))
                is EntryContent.Membership -> {
                    val (text, links) = describe(content, event.senderName ?: event.sender, event.sender) ?: return null
                    val avatar = content.avatarUrl ?: event.senderAvatar.takeIf { event.sender == content.userId }
                    ChatEntry.Kind.System(text, userId = content.userId, name = content.displayName ?: content.userId, avatarUrl = avatar, links = links)
                }
                is EntryContent.ProfileChange -> {
                    val name = content.displayName ?: event.senderName ?: content.userId
                    val (text, links) = describe(content, name) ?: return null
                    val avatar = content.avatarUrl ?: event.senderAvatar.takeIf { event.sender == content.userId && !content.avatarChanged }
                    ChatEntry.Kind.System(
                        text,
                        isProfileChange = true,
                        userId = content.userId,
                        name = name,
                        avatarUrl = avatar,
                        links = links,
                    )
                }
                is EntryContent.State -> {
                    val type = if (content.stateKey.isEmpty()) content.eventType else "${content.eventType} ${content.stateKey}"
                    val name = event.senderName ?: event.sender
                    val (text, links) = linked("timeline.stateEventChanged", mapOf("name" to event.sender), name, type)
                    ChatEntry.Kind.System(text, isState = true, userId = event.sender, name = name, avatarUrl = event.senderAvatar, links = links)
                }
                is EntryContent.Call -> ChatEntry.Kind.Call(content.call)
                EntryContent.CallPart -> return null
                else -> return null
            }
            return ChatEntry(
                id = event.id,
                kind = kind,
                sender = event.sender,
                senderName = event.senderName ?: event.sender,
                senderAvatarUrl = event.senderAvatar,
                isOwn = event.isOwn,
                timestamp = Instant.ofEpochMilli(event.timestamp),
                isSending = event.sendState == SendState.sending,
                isEdited = event.edited,
                itemKey = event.itemKey,
                eventId = event.eventId,
                contentType = contentType,
                sendFailed = event.sendState == SendState.failed,
                spoilers = spoilers,
                mentions = mentions,
                rich = rich,
                mediaSpoiler = mediaSpoiler,
                isEditable = event.isEditable,
                thread = event.thread,
                replyTo = event.inReplyTo?.let(::quote),
                isForwarded = event.forwarded,
                linkPreviews = event.linkPreviews,
                reactions = event.reactions.map {
                    ChatEntry.ReactionGroup(it.key, it.count.toInt(), it.mine, it.senders)
                },
            ).addReceipts(event.readBy, ownUserId)
        }

        private fun galleryItems(items: List<GalleryItem>, event: TimelineEntry.Event): List<ChatEntry> =
            items.mapIndexed { index, item ->
                val media = ChatEntry.MediaContent(item.media)
                val (kind, contentType) = when (item.kind) {
                    GalleryItemKind.image -> ChatEntry.Kind.Image(media) to ChatEntry.ContentType.image
                    GalleryItemKind.video -> ChatEntry.Kind.Video(media) to ChatEntry.ContentType.video
                    GalleryItemKind.audio -> ChatEntry.Kind.Audio(media, item.media.voice, (item.media.waveform ?: emptyList()).map { it / 1024f }) to ChatEntry.ContentType.audio
                    GalleryItemKind.file -> ChatEntry.Kind.File(media) to ChatEntry.ContentType.file
                }
                ChatEntry(
                    id = "${event.id}#$index",
                    kind = kind,
                    sender = event.sender,
                    senderName = event.senderName ?: event.sender,
                    senderAvatarUrl = event.senderAvatar,
                    isOwn = event.isOwn,
                    timestamp = Instant.ofEpochMilli(event.timestamp),
                    isSending = event.sendState == SendState.sending,
                    isEdited = event.edited,
                    itemKey = event.itemKey,
                    eventId = event.eventId,
                    contentType = contentType,
                    mediaSpoiler = if (item.media.spoiler) item.media.spoilerReason ?: "" else null,
                )
            }

        private val spoilerPattern = Regex(
            "<span[^>]*data-mx-spoiler[^>]*>(.*?)</span>",
            setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
        )

        private fun spoilers(html: String?): List<String> {
            if (html == null || !html.contains("data-mx-spoiler")) return emptyList()
            return spoilerPattern.findAll(html).mapNotNull { match ->
                val inner = match.groupValues[1].replace(Regex("<[^>]+>"), "")
                decodeEntities(inner).trim().ifEmpty { null }
            }.toList()
        }

        private val mentionLink = Regex(
            """<a\s[^>]*href=["']https://matrix\.to/#/((?:@|%40)[^"'?]+)[^"']*["'][^>]*>(.*?)</a>""",
            setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
        )

        /**
         * The body has only names, so mentions (matrix.to links in the HTML, as Element sends them)
         * are read from the HTML and shown as "@name" pills
         */
        fun mentionText(html: String?, ownUserId: String?): Pair<String, List<MessageMention>>? {
            if (html == null) return null
            val withoutReply = html.replace(Regex("(?is)<mx-reply>.*?</mx-reply>"), "")
            if (!mentionLink.containsMatchIn(withoutReply)) return null
            val mentions = mutableListOf<MessageMention>()
            val text = mentionLink.replace(withoutReply) { match ->
                val rawId = match.groupValues[1]
                val userId = runCatching { URLDecoder.decode(rawId.replace("+", "%2B"), "UTF-8") }.getOrDefault(rawId)
                val name = decodeEntities(match.groupValues[2].replace(Regex("<[^>]+>"), "")).trim()
                val bare = name.isEmpty() || name.startsWith("http") || name.startsWith("matrix:")
                val label = if (bare) userId else if (name.startsWith("@")) name else "@$name"
                mentions += MessageMention(label, userId, userId == ownUserId)
                label.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            }
                .replace(Regex("(?i)<br\\s*/?>"), "\n")
                .replace(Regex("(?i)</(p|div|li|h[1-6]|blockquote|pre|tr)>"), "\n")
                .replace(Regex("(?i)<li[^>]*>"), "• ")
                .replace(Regex("""(?i)<img[^>]*alt="([^"]*)"[^>]*>"""), "$1")
                .replace(Regex("<[^>]+>"), "")
                .replace("&nbsp;", " ")
                .replace(Regex("\n{3,}"), "\n\n")
            return decodeEntities(text).trim() to mentions
        }

        private fun decodeEntities(text: String): String =
            text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'")
                .replace("&amp;", "&")

        private fun collapseGalleries(entries: List<ChatEntry>): List<ChatEntry> {
            fun isCandidate(entry: ChatEntry): Boolean {
                val image = entry.kind as? ChatEntry.Kind.Image ?: return false
                return entry.replyTo == null && !entry.sendFailed && image.media.mimetype != "image/svg+xml" && image.media.caption == null
            }
            fun day(instant: Instant) = instant.atZone(ZoneId.systemDefault()).toLocalDate()
            val result = mutableListOf<ChatEntry>()
            var index = 0
            while (index < entries.size) {
                var entry = entries[index]
                if (!isCandidate(entry)) {
                    result += entry
                    index++
                    continue
                }
                val group = mutableListOf(entry)
                var next = index + 1
                while (next < entries.size && isCandidate(entries[next]) &&
                    entries[next].sender == entry.sender &&
                    entries[next].timestamp.toEpochMilli() - group.last().timestamp.toEpochMilli() < GROUPING_INTERVAL_MS &&
                    day(entries[next].timestamp) == day(entry.timestamp)
                ) {
                    group += entries[next]
                    next++
                }
                if (group.size >= 2) {
                    entry = entry.copy(galleryItems = group, readBy = emptyList(), readAt = emptyMap())
                    for (image in group) entry = entry.mergeReceipts(image.readBy, image.readAt)
                    entry = entry.copy(reactions = mergedReactions(group))
                }
                result += entry
                index = if (group.size >= 2) next else index + 1
            }
            return result
        }

        private fun mergedReactions(group: List<ChatEntry>): List<ChatEntry.ReactionGroup> {
            val senders = linkedMapOf<String, LinkedHashSet<String>>()
            val mine = mutableSetOf<String>()
            for (image in group) {
                for (reaction in image.reactions) {
                    senders.getOrPut(reaction.key) { linkedSetOf() } += reaction.senders
                    if (reaction.reactedByMe) mine += reaction.key
                }
            }
            return senders.filterValues { it.isNotEmpty() }
                .map { (key, users) -> ChatEntry.ReactionGroup(key, users.size, key in mine, users.toList()) }
        }

        private fun quote(reply: ReplyPreview): ChatEntry.ReplyQuote = when (reply) {
            is ReplyPreview.Ready -> {
                val rich = when (val content = reply.content) {
                    is EntryContent.Text -> content.rich
                    is EntryContent.Notice -> content.rich
                    is EntryContent.Emote -> content.rich
                    else -> null
                }
                val quote = ChatEntry.ReplyQuote(reply.eventId, reply.senderName ?: reply.sender, quoteText(reply.content) ?: reply.summary, reply.sender, rich?.emoticons().orEmpty())
                when (val content = reply.content) {
                    is EntryContent.Image -> quote.copy(media = ChatEntry.MediaContent(content.media), mediaKind = ChatEntry.ReplyQuote.MediaKind.image, spoiler = content.media.spoiler)
                    is EntryContent.Sticker -> quote.copy(media = ChatEntry.MediaContent(content.media, content.body), mediaKind = ChatEntry.ReplyQuote.MediaKind.sticker)
                    is EntryContent.Video -> quote.copy(media = ChatEntry.MediaContent(content.media), mediaKind = ChatEntry.ReplyQuote.MediaKind.video, spoiler = content.media.spoiler)
                    is EntryContent.Audio -> quote.copy(media = ChatEntry.MediaContent(content.media), mediaKind = if (content.media.voice) ChatEntry.ReplyQuote.MediaKind.voice else ChatEntry.ReplyQuote.MediaKind.audio)
                    is EntryContent.File -> quote.copy(media = ChatEntry.MediaContent(content.media), mediaKind = ChatEntry.ReplyQuote.MediaKind.file)
                    is EntryContent.UnableToDecrypt -> quote.copy(undecryptable = true)
                    else -> quote
                }
            }
            is ReplyPreview.Unavailable -> ChatEntry.ReplyQuote(reply.eventId, "", "")
            is ReplyPreview.Pending -> ChatEntry.ReplyQuote(reply.eventId, "", "")
        }

        private fun quoteText(content: EntryContent): String? = when (content) {
            is EntryContent.Image -> mediaLabel("image", content.media.caption)
            is EntryContent.Video -> mediaLabel("video", content.media.caption)
            is EntryContent.Audio -> if (content.media.voice) mediaLabel("voice") else null
            is EntryContent.Sticker -> mediaLabel("sticker")
            is EntryContent.Location -> mediaLabel("location")
            is EntryContent.Poll -> L10n.format("nav.preview.poll", content.poll.question)
            is EntryContent.Gallery -> mediaLabel("image", content.body.ifBlank { null })
            else -> null
        }

        private fun decryptionMessage(reason: String): String = when (reason) {
            "sentBeforeWeJoined" -> L10n.format("timeline.decryptBeforeJoined")
            "malformed" -> L10n.format("timeline.decryptMalformed")
            "verificationViolation" -> L10n.format("timeline.decryptSenderIdentityReset")
            "unsignedDevice", "unknownDevice" -> L10n.format("timeline.decryptUnverifiedSender")
            "withheldForUnverifiedOrInsecureDevice", "withheldBySender" -> L10n.format("timeline.decryptWithheld")
            "historicalMessageAndDeviceIsUnverified" -> L10n.format("timeline.decryptUnverifiedSession")
            else -> L10n.format("timeline.couldNotDecrypt")
        }

        private fun describe(membership: EntryContent.Membership, sender: String, senderId: String): Pair<String, List<ChatEntry.SystemLink>>? {
            val name = membership.displayName ?: membership.userId
            val subject = mapOf("name" to membership.userId)
            // The core passes the SDK's membership change names through
            return when (membership.change) {
                "Joined", "InvitationAccepted" -> linked("timeline.userJoined", subject, name)
                "Left" -> linked("timeline.userLeft", subject, name)
                "KickedAndBanned" -> linked("timeline.userBanned", subject, name)
                "Kicked" -> linked("timeline.userKicked", mapOf("user" to membership.userId, "kicker" to senderId), name, sender)
                else -> null
            }
        }

        private fun describe(change: EntryContent.ProfileChange, name: String): Pair<String, List<ChatEntry.SystemLink>>? {
            val oldName = change.oldName
            val newName = change.newName
            val subject = mapOf("name" to change.userId)
            return when {
                change.nameChanged && newName != null && oldName != null -> linked("timeline.userChangedName", subject, oldName, newName)
                change.nameChanged && newName != null -> linked("timeline.userSetName", subject, change.userId, newName)
                change.nameChanged -> linked("timeline.userRemovedName", subject, oldName ?: change.userId)
                change.avatarChanged -> linked("timeline.userChangedAvatar", subject, name)
                else -> null
            }
        }

        private fun linked(key: String, users: Map<String, String>, vararg args: Any): Pair<String, List<ChatEntry.SystemLink>> {
            val raw = L10n.format(key, *args)
            val text = StringBuilder()
            val links = mutableListOf<ChatEntry.SystemLink>()
            var last = 0
            for (match in Regex("<(name|user|kicker)>(.*?)</\\1>").findAll(raw)) {
                text.append(raw, last, match.range.first)
                val start = text.length
                text.append(match.groupValues[2])
                users[match.groupValues[1]]?.let { links += ChatEntry.SystemLink(start, text.length, it) }
                last = match.range.last + 1
            }
            text.append(raw, last, raw.length)
            return text.toString() to links
        }
    }
}

fun readableError(error: Throwable): String {
    val message = error.message.orEmpty()
    val network = message.contains("error sending request", ignoreCase = true) ||
        message.contains("timed out", ignoreCase = true) ||
        error is java.io.IOException
    return when {
        network -> L10n.format("common.connectionFailed")
        message.isNotBlank() -> message
        else -> L10n.format("common.somethingWentWrong")
    }
}

fun List<RichBlock>.emoticons(): Map<String, String> {
    val found = LinkedHashMap<String, String>()
    for (block in this) {
        when (block) {
            is RichBlock.Paragraph -> block.spans.forEach { span -> span.emoticon?.let { found.putIfAbsent(span.text, it) } }
            is RichBlock.Heading -> block.spans.forEach { span -> span.emoticon?.let { found.putIfAbsent(span.text, it) } }
            is RichBlock.Quote -> block.blocks.emoticons().forEach { (k, v) -> found.putIfAbsent(k, v) }
            is RichBlock.ItemList -> block.items.forEach { item -> item.emoticons().forEach { (k, v) -> found.putIfAbsent(k, v) } }
            else -> {}
        }
    }
    return found
}

fun mediaLabel(type: String, caption: String? = null): String = caption ?: L10n.format("nav.preview.$type")

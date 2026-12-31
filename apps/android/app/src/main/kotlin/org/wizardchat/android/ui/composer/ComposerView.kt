package org.wizardchat.android.ui.composer

import org.wizardchat.android.ui.home.LocalRoomHidden
import org.wizardchat.android.ui.people.RoomPacksSheet
import android.Manifest
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.MimeTypeMap
import org.wizardchat.android.ui.home.claimsHorizontalSwipe
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.magnifier
import androidx.compose.ui.input.pointer.PointerEventPass
import kotlin.math.abs
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.pointerInput
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.drop
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.Orientation
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.OutputTransformation
import androidx.compose.foundation.text.input.TextFieldBuffer
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.material3.Text
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.RoomMention
import org.wizardchat.android.matrix.RecentEmoji
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.Emoji
import org.wizardchat.android.matrix.MediaMetadata
import org.wizardchat.android.matrix.PacksStore
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.emoticons
import org.wizardchat.android.matrix.readableError
import org.wizardchat.android.matrix.text
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.room.AudioPlayback
import org.wizardchat.android.ui.room.EmojiText
import org.wizardchat.android.ui.room.LinkPreviewCard
import org.wizardchat.android.ui.room.LinkPreviewLoader
import org.wizardchat.android.ui.room.LinkPreviewPick
import org.wizardchat.android.ui.room.MentionColors
import org.wizardchat.android.ui.room.MessageText
import org.wizardchat.android.ui.room.RoomLinks
import org.wizardchat.android.ui.room.WaveformView
import org.wizardchat.android.ui.theme.SenderStyle
import org.wizardchat.android.ui.theme.appendSender
import org.wizardchat.android.ui.theme.roleInlineContent
import org.wizardchat.android.ui.theme.senderStyle
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.LinkPreviewChoice
import org.wizardchat.core.Member
import org.wizardchat.core.Mentions
import org.wizardchat.core.PackImage
import org.wizardchat.core.RichBlock
import org.wizardchat.core.RichSpan
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

/** A file waiting in the composer's tray until the message is sent */
data class PendingAttachment(val file: File, val thumbnail: Bitmap?, val isVideo: Boolean, val id: Long = nextId++) {
    val fitsGallery: Boolean get() = isVideo || thumbnail != null

    private companion object {
        var nextId = 0L
    }
}

internal sealed interface Suggestion {
    data class MemberItem(val member: Member) : Suggestion
    data class RoomMentionItem(val label: String) : Suggestion
    data class RoomItem(val id: String, val name: String, val avatarUrl: String?, val detail: String?, val link: String) : Suggestion
    data class EmojiItem(val emoji: Emoji) : Suggestion
    data class Custom(val image: PackImage) : Suggestion
    data class Command(val name: String, val description: String) : Suggestion
}

/**
 * The message bar under the timeline: draft (saved per room), mention, emoji and command
 * suggestions, reply/edit banners, attachments, formatting, voice messages, stickers and GIFs.
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun ComposerView(
    timeline: TimelineModel,
    room: RoomSummary,
    replyTo: ChatEntry?,
    onReplyToChange: (ChatEntry?) -> Unit,
    editing: ChatEntry?,
    onEditingChange: (ChatEntry?) -> Unit,
    onTyping: (Boolean) -> Unit,
    threadRoot: String? = null,
    overlay: ComposerOverlay? = null,
) {
    val session = LocalSession.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val focusManager = LocalFocusManager.current
    val focusRequester = remember { FocusRequester() }

    val draft = rememberTextFieldState()
    val attachments = remember { mutableStateListOf<PendingAttachment>() }
    val canBeGallery = attachments.count { it.fitsGallery } > 1
    val packStore = remember { PacksStore() }
    var showPacks by remember { mutableStateOf(false) }
    var showGalleryNote by remember { mutableStateOf(false) }
    val usedEmotes = remember { mutableStateMapOf<String, PackImage>() }
    val mentions = remember { HashMap<String, String>() }
    val roomLinks = remember { HashMap<String, String>() }
    var members by remember { mutableStateOf(listOf<Member>()) }
    var pickerTab by remember { mutableStateOf<MediaPickerTab?>(null) }
    var pickerSearching by remember { mutableStateOf(false) }
    var pickerExtra by remember { mutableStateOf(0.dp) }
    var pickerDrop by remember { mutableFloatStateOf(0f) }
    var attachOpen by remember { mutableStateOf(false) }
    var clipboardHasImages by remember { mutableStateOf(false) }
    var showPoll by remember { mutableStateOf(false) }
    var showLocation by remember { mutableStateOf(false) }
    var confirmingLeave by remember { mutableStateOf(false) }
    val recorder = remember { VoiceRecorder(context.applicationContext, scope) }
    DisposableEffect(recorder) { onDispose { recorder.cancel() } }
    var focused by remember { mutableStateOf(false) }
    // The formatting bar stays open, picked from the + menu (it also shows while text is selected)
    var formatting by remember { mutableStateOf(false) }
    var preparing by remember { mutableIntStateOf(0) }

    val text = draft.text.toString()
    val trimmed = text.trim()
    val canSend = (trimmed.isNotEmpty() || attachments.isNotEmpty() || editing?.editableMedia != null) && preparing == 0
    val nothingToSend = editing == null && trimmed.isEmpty() && attachments.isEmpty() && preparing == 0
    val isRecording = recorder.state == VoiceRecorder.State.recording || recorder.state == VoiceRecorder.State.recorded
    val hasSelection = !draft.selection.collapsed
    val draftKey = threadRoot?.let { "draft.${room.id}.$it" } ?: "draft.${room.id}"

    val prefs = LocalPrefs.current
    val attachesLinkPreviews = editing == null && LinkPreviewPick.attaches(prefs.linkPreviews, room.isEncrypted)
    val typedLink = if (attachesLinkPreviews && attachments.isEmpty()) MessageText.firstTypedLink(text) else null
    var shownLink by remember { mutableStateOf<String?>(null) }
    var removedLink by remember { mutableStateOf<String?>(null) }
    val linkPreviewLoader = remember(timeline) { LinkPreviewLoader(timeline.client) }
    LaunchedEffect(typedLink) {
        if (typedLink != null) delay(600)
        shownLink = typedLink
    }

    val currentEditing by rememberUpdatedState(editing)
    val currentOnTyping by rememberUpdatedState(onTyping)
    val currentReplyTo by rememberUpdatedState(replyTo)

    fun focus(on: Boolean) {
        if (on) runCatching { focusRequester.requestFocus() } else focusManager.clearFocus()
    }

    val keyboardController = LocalSoftwareKeyboardController.current
    val density = LocalDensity.current
    val imeBottom = WindowInsets.ime.getBottom(density)
    val navBottom = WindowInsets.navigationBars.getBottom(density)
    val imeTarget = WindowInsets.imeAnimationTarget.getBottom(density)
    val keyboardSettled by rememberUpdatedState(imeTarget > navBottom && imeBottom == imeTarget)
    val landscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    val keyboardHeightKey = if (landscape) "keyboardHeightLandscape" else "keyboardHeight"
    var keyboardHeight by remember(landscape) { mutableIntStateOf(composerDefaults.getInt(keyboardHeightKey, 0)) }
    LaunchedEffect(imeBottom, imeTarget, navBottom, landscape) {
        val height = imeBottom - navBottom
        if (keyboardSettled && height != keyboardHeight) {
            keyboardHeight = height
            composerDefaults.edit().putInt(keyboardHeightKey, height).apply()
        }
    }
    val keyboardUp by rememberUpdatedState(imeBottom > navBottom)
    val fieldFocused by rememberUpdatedState(focused)
    var coveredTab by remember { mutableStateOf<MediaPickerTab?>(null) }
    var attachCovered by remember { mutableStateOf(false) }
    LaunchedEffect(coveredTab != null || attachCovered) {
        if (coveredTab == null && !attachCovered) return@LaunchedEffect
        // Stays drawn under the keyboard until the keyboard has fully covered it, so nothing moves
        withTimeoutOrNull(600) { snapshotFlow { keyboardSettled }.first { it } }
        coveredTab = null
        attachCovered = false
    }
    val panelOpen = pickerTab != null || attachOpen
    val panelShown = panelOpen || coveredTab != null || attachCovered
    LaunchedEffect(panelOpen) {
        if (!panelOpen) return@LaunchedEffect
        snapshotFlow { keyboardUp && fieldFocused }.drop(1).first { it }
        pickerTab = null
        attachOpen = false
    }
    LaunchedEffect(pickerTab == null) {
        if (pickerTab == null) {
            pickerSearching = false
            pickerExtra = 0.dp
            pickerDrop = 0f
        }
    }

    val roomHidden = LocalRoomHidden.current
    LaunchedEffect(roomHidden) {
        if (!roomHidden) return@LaunchedEffect
        focusManager.clearFocus()
        pickerTab = null
        attachOpen = false
    }

    fun openPicker(tab: MediaPickerTab) {
        attachOpen = false
        pickerTab = tab
        keyboardController?.hide()
    }

    fun openAttach() {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboardHasImages = clipboard.primaryClipDescription?.hasMimeType("image/*") == true
        pickerTab = null
        attachOpen = true
        keyboardController?.hide()
    }

    fun showKeyboard() {
        coveredTab = pickerTab
        attachCovered = attachOpen
        pickerTab = null
        attachOpen = false
        runCatching { focusRequester.requestFocus() }
        keyboardController?.show()
    }

    fun setDraft(value: String) = draft.setTextAndPlaceCursorAtEnd(value)

    fun addUri(uri: Uri, keepName: Boolean) {
        preparing += 1
        scope.launch {
            try {
                val resolver = context.contentResolver
                val mime = resolver.getType(uri)
                val data = withContext(Dispatchers.IO) { runCatching { resolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull() }
                    ?: return@launch
                val isImage = mime?.startsWith("image/") == true
                val isVideo = mime?.startsWith("video/") == true
                val ext = mime?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
                    ?: if (isImage) "jpg" else "bin"
                val original = if (keepName) displayName(context, uri) else null
                val name = original ?: "${if (isVideo) "video" else if (isImage) "image" else "file"}-${System.currentTimeMillis()}.$ext"
                val file = MediaMetadata.temporaryCopy(data, name)
                attachments.add(PendingAttachment(file, if (isImage) thumbnail(data) else null, isVideo))
            } finally {
                preparing = maxOf(preparing - 1, 0)
            }
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10)) { uris ->
        uris.forEach { addUri(it, keepName = false) }
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        uris.forEach { addUri(it, keepName = true) }
    }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }
    val takePicture = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val uri = cameraUri
        if (saved && uri != null) addUri(uri, keepName = false)
    }
    fun launchCamera() {
        val file = File(context.cacheDir, "camera-${System.currentTimeMillis()}.jpg")
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        cameraUri = uri
        takePicture.launch(uri)
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera()
    }
    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) recorder.start() else recorder.state = VoiceRecorder.State.denied
    }

    fun startRecording() {
        pickerTab = null
        attachOpen = false
        recorder.state = VoiceRecorder.State.requesting
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            recorder.start()
        } else {
            micPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    fun pasteImages() {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = clipboard.primaryClip ?: return
        for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { addUri(it, keepName = false) }
    }

    fun tokenOf(value: String) = value.split(" ").lastOrNull()?.takeIf { it.isNotEmpty() && !it.contains("\n") }
        ?.let { if (it.startsWith("(@")) it.drop(1) else it }
    val currentToken = tokenOf(text)
    val suggestions: List<Suggestion> = when {
        text.startsWith("/") && !text.contains(" ") -> {
            val query = text.drop(1).lowercase()
            SlashCommand.all.filter { it.name.startsWith(query) }.map { Suggestion.Command(it.name, it.description) }
        }
        currentToken == null -> emptyList()
        currentToken.startsWith("@") -> {
            val query = currentToken.drop(1).lowercase()
            val roomMentions = if (room.isDirect || room.isInvite) emptyList() else RoomMention.options
                .filter { query.isEmpty() || it.drop(1).startsWith(query) }
                .take(if (query.isEmpty()) 1 else 3)
                .map { Suggestion.RoomMentionItem(it) }
            roomMentions + members.filter {
                (it.displayName ?: "").contains(query, ignoreCase = true) || it.userId.contains(query, ignoreCase = true)
            }.take(6).map { Suggestion.MemberItem(it) }
        }
        currentToken.startsWith("#") && !currentToken.drop(1).contains("#") -> {
            val query = currentToken.drop(1)
            val roomList = session.roomList
            val rooms = roomList?.joinedRooms.orEmpty()
                .filter { !it.isDirect && !it.isInvite && !it.isTombstoned }
                .map { Suggestion.RoomItem(it.id, it.displayName, it.avatarUrl, if (it.isSpace) tr("explore.typeSpace") else it.canonicalAlias, RoomLinks.link(it)) }
            val spaces = roomList?.allSpaces.orEmpty()
                .filter { space -> rooms.none { it.link.contains(space.id) } }
                .map { Suggestion.RoomItem(it.id, it.name, it.avatarUrl, tr("explore.typeSpace"), RoomLinks.link(it)) }
            (rooms + spaces)
                .filter { it.name.contains(query, ignoreCase = true) || it.detail?.contains(query, ignoreCase = true) == true }
                .sortedByDescending { it.name.startsWith(query, ignoreCase = true) }
                .take(6)
        }
        currentToken.startsWith(":") && currentToken.length >= 2 && !currentToken.drop(1).contains(":") -> {
            val query = currentToken.drop(1).lowercase()
            val uses = RecentEmoji.shared.entries.groupBy { it.url ?: it.emoji }.mapValues { (_, list) -> list.maxOf { it.total ?: 0L } }
            val custom = packStore.packs.flatMap { pack -> pack.images.filter { it.emoticon && shortcodeMatches(it.shortcode, query) } }
                .rankedFor(query, { it.shortcode }, { uses[it.url] ?: 0L })
                .take(4).map { Suggestion.Custom(it) }
            val emoji = Emoji.all.filter { it.hasKey(query) }
                .rankedFor(query, { it.s.firstOrNull() ?: it.label }, { uses[it.e] ?: 0L })
                .take(6).map { Suggestion.EmojiItem(it) }
            custom + emoji
        }
        else -> emptyList()
    }

    fun apply(suggestion: Suggestion) {
        if (suggestion is Suggestion.Command) {
            setDraft("/${suggestion.name} ")
            return
        }
        val current = draft.text.toString()
        val token = tokenOf(current) ?: return
        val base = current.dropLast(token.length)
        when (suggestion) {
            is Suggestion.MemberItem -> {
                val name = suggestion.member.displayName?.let { "@$it" } ?: suggestion.member.userId
                mentions[name] = suggestion.member.userId
                setDraft("$base$name ")
            }
            is Suggestion.RoomMentionItem -> setDraft("$base${suggestion.label} ")
            is Suggestion.RoomItem -> {
                val label = "#${suggestion.name}"
                roomLinks[label] = suggestion.link
                setDraft("$base$label ")
            }
            is Suggestion.EmojiItem -> {
                RecentEmoji.shared.use(suggestion.emoji.e, Emoji.labelOf(suggestion.emoji.e))
                setDraft("$base${suggestion.emoji.e} ")
            }
            is Suggestion.Custom -> {
                RecentEmoji.shared.use(":${suggestion.image.shortcode}:", suggestion.image.shortcode, suggestion.image.url)
                usedEmotes[suggestion.image.shortcode] = suggestion.image
                setDraft("$base${markedEmote(suggestion.image.shortcode)} ")
            }
            is Suggestion.Command -> Unit
        }
    }

    if (overlay != null) {
        SideEffect {
            overlay.suggestions = suggestions
            overlay.onPick = ::apply
        }
        DisposableEffect(overlay) { onDispose { overlay.suggestions = emptyList() } }
    }

    fun wrap(open: String, close: String, block: Boolean) {
        val selection = draft.selection
        val selected = text.substring(selection.min, selection.max)
        var before = text.substring(0, selection.min)
        if (block && before.isNotEmpty() && !before.endsWith("\n")) before += "\n"
        val after = text.substring(selection.max)
        val result = before + open + selected + close + after
        val cursor = before.length + open.length + selected.length + if (selected.isEmpty()) 0 else close.length
        draft.edit {
            replace(0, length, result)
            this.selection = TextRange(cursor)
        }
    }

    /** Prefixes each selected line, `prefix` getting its 1-based number */
    fun prefixLines(prefix: (Int) -> String) {
        val selection = draft.selection
        val lineStart = if (selection.min == 0) 0 else text.lastIndexOf('\n', selection.min - 1) + 1
        val lineEnd = text.indexOf('\n', selection.max).let { if (it < 0) text.length else it }
        val replaced = text.substring(lineStart, lineEnd).split("\n")
            .mapIndexed { index, line -> prefix(index + 1) + line }
            .joinToString("\n")
        draft.edit {
            replace(lineStart, lineEnd, replaced)
            this.selection = TextRange(lineStart + replaced.length)
        }
    }

    suspend fun send(message: String, reply: String?) {
        val links = roomLinks.filterKeys { message.contains(it) }.entries.sortedByDescending { it.key.length }
        val body = links.fold(message) { text, (label, link) -> text.replace(label, RoomLinks.target(link) ?: link) }
        val html = richHtml(body, usedEmotes, mentions, timeline.client, links.associate { (_, link) -> (RoomLinks.target(link) ?: link) to link })
        val plain = body.withoutEmoteMarks()
        val userIds = mentions.filter { message.contains(it.key) && it.value != session.userId }.values.toSet().sorted()
        val room = RoomMention.isIn(message)
        usedEmotes.clear()
        mentions.clear()
        roomLinks.clear()
        val linkPreview = MessageText.firstTypedLink(body)?.takeIf { attachesLinkPreviews }?.let { link ->
            if (link == removedLink) LinkPreviewChoice.Hide else LinkPreviewChoice.Attach(link)
        }
        removedLink = null
        timeline.send(plain, html = html, replyTo = reply, mentions = Mentions(userIds, if (room) true else null), linkPreview = linkPreview)
    }

    suspend fun submit() {
        val message = trimmed.let { if (WizardApplication.instance.prefs.emoticonsToEmoji) Emoticons.replace(it) else it }
        val reply = replyTo?.eventId
        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
        // The keyboard stays up so you can keep typing

        editing?.let { entry ->
            onEditingChange(null)
            setDraft("")
            val html = richHtml(message, usedEmotes, mentions, timeline.client)
            val userIds = mentions.filter { message.contains(it.key) && it.value != session.userId }.values.toSet().sorted()
            val room = RoomMention.isIn(message)
            usedEmotes.clear()
            mentions.clear()
            timeline.edit(entry, message.withoutEmoteMarks(), html, Mentions(userIds, if (room) true else null))
            return
        }

        if (attachments.isNotEmpty()) {
            val (gallery, pending) = attachments.partition { prefs.sendAsGallery && canBeGallery && it.fitsGallery }
            attachments.clear()
            setDraft("")
            onReplyToChange(null)
            val html = if (message.isEmpty()) null else richHtml(message, usedEmotes, mentions, timeline.client)
            val userIds = mentions.filter { message.contains(it.key) && it.value != session.userId }.values.toSet().sorted()
            val room = RoomMention.isIn(message)
            usedEmotes.clear()
            mentions.clear()
            val files = pending.map { Uri.fromFile(it.file) }
            val caption = message.withoutEmoteMarks().ifEmpty { null }
            val mentioned = Mentions(userIds, if (room) true else null)
            if (gallery.isEmpty()) {
                timeline.sendFiles(files, caption, reply, captionHtml = html, mentions = mentioned)
            } else {
                timeline.sendGalleries(gallery.map { it.file }, caption, reply, html, mentioned)
                timeline.sendFiles(files)
            }
            return
        }

        setDraft("")
        onReplyToChange(null)
        if (message.startsWith("/") && !message.startsWith("//")) {
            val result = SlashCommand.run(message.withoutEmoteMarks(), timeline, session, reply)
            if (result != null) {
                when (result) {
                    SlashCommand.Result.unknown -> send(message, reply)
                    SlashCommand.Result.confirmLeave -> confirmingLeave = true
                    SlashCommand.Result.handled -> {}
                }
                return
            }
        }
        send(if (message.startsWith("//")) message.drop(1) else message, reply)
    }

    fun sentSomething() {
        onReplyToChange(null)
        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
        focus(false)
    }

    fun shrinkPicker() {
        pickerSearching = false
        scope.launch { animate(pickerExtra.value, 0f) { value, _ -> pickerExtra = value.dp } }
    }

    suspend fun sendSticker(sticker: PackImage) {
        shrinkPicker()
        val reply = currentReplyTo?.eventId
        val source = JsonObject(mapOf("url" to JsonPrimitive(sticker.url)))
        val packInfo = sticker.info as? JsonObject
        val info = if (packInfo != null && "w" in packInfo && "h" in packInfo) packInfo else runCatching { timeline.client.media(source) }.getOrNull()?.let { data ->
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
            if (bounds.outWidth <= 0) return@let null
            val isGif = data.startsWith(0x47, 0x49, 0x46)
            buildJsonObject {
                put("w", bounds.outWidth)
                put("h", bounds.outHeight)
                put("size", data.size)
                put("mimetype", if (isGif) "image/gif" else if (data.startsWith(0x89, 0x50)) "image/png" else "image/webp")
                if (isAnimatedImage(data)) put("is_animated", true)
            }
        } ?: JsonObject(emptyMap())
        timeline.sendSticker(sticker.url, sticker.text, info, reply)
        sentSomething()
    }

    suspend fun sendGif(gif: org.wizardchat.core.GifFavourite) {
        shrinkPicker()
        if (!timeline.sendGif(gif, currentReplyTo?.eventId)) {
            timeline.sendError = L10n.format("composer.gifSendFailed")
            return
        }
        sentSomething()
    }

    fun deleteBackward() {
        val current = draft.text.toString()
        if (current.isEmpty()) return
        val emote = Regex(Regex.escape(EMOTE_MARK) + ":[^:\\s]+:$").find(current)
        val cut = emote?.range?.first ?: android.icu.text.BreakIterator.getCharacterInstance().run {
            setText(current)
            preceding(current.length).coerceAtLeast(0)
        }
        setDraft(current.substring(0, cut))
    }

    fun insertEmoji(emoji: String, image: PackImage?) {
        if (image != null) usedEmotes[image.shortcode] = image
        setDraft(draft.text.toString() + if (image != null) markedEmote(image.shortcode) else emoji)
    }

    LaunchedEffect(room.id) { packStore.load(session, room.id) }
    if (showPacks) {
        RoomPacksSheet(room.id) {
            showPacks = false
            scope.launch { packStore.load(session, room.id) }
        }
    }
    LaunchedEffect(room.id) { members = timeline.members() }
    LaunchedEffect(room.id) {
        if (draft.text.isEmpty() && currentEditing == null) composerDefaults.getString(draftKey, null)?.let { setDraft(it) }
        snapshotFlow { draft.text.toString() }.collect { value ->
            currentOnTyping(value.isNotEmpty())
            if (currentEditing == null) {
                if (value.isEmpty()) composerDefaults.edit().remove(draftKey).apply()
                else composerDefaults.edit().putString(draftKey, value).apply()
            }
        }
    }
    LaunchedEffect(editing?.id) {
        val entry = editing ?: return@LaunchedEffect
        val text = entry.editableText ?: return@LaunchedEffect
        usedEmotes.clear()
        usedEmotes.putAll(emotesIn(entry.rich.orEmpty()))
        mentions.clear()
        entry.mentions.forEach { mentions.putIfAbsent(it.label, it.userId) }
        setDraft(usedEmotes.keys.fold(text) { marked, code -> marked.replace(":$code:", markedEmote(code)) })
        focus(true)
    }
    LaunchedEffect(replyTo?.id) { if (replyTo != null) focus(true) }
    LaunchedEffect(timeline.sendError) {
        if (timeline.sendError != null) {
            delay(5000)
            timeline.sendError = null
        }
    }

    val pickerBase = if (keyboardHeight > 0) with(density) { keyboardHeight.toDp() }.coerceAtLeast(MIN_PICKER_HEIGHT) else 300.dp
    val pickerMaxExtra = (LocalConfiguration.current.screenHeightDp.dp * 0.6f - pickerBase).coerceAtLeast(0.dp)
    Column(Modifier.fillMaxWidth()) {
        Column(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(if (panelShown) WindowInsets(0) else WindowInsets.navigationBars.union(WindowInsets.ime))
                .padding(horizontal = WZ.Space.space5)
                .padding(top = WZ.Space.space2, bottom = WZ.Space.space4)
                .animateContentSize(tween(WZ.MotionDuration.slow), alignment = Alignment.BottomStart),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            if (overlay == null && suggestions.isNotEmpty()) SuggestionList(suggestions, room, ::apply)
            if (timeline.loadFailed) {
                Notice(tr("timeline.loadFailed"), tr("common.retry")) { scope.launch { timeline.paginateBackwards() } }
            }
            timeline.sendError?.let { error ->
                Notice(error, modifier = Modifier.clickable { timeline.sendError = null })
            }
            if (recorder.state == VoiceRecorder.State.denied || recorder.state == VoiceRecorder.State.failed) {
                val dismiss = Modifier.clickable { recorder.state = VoiceRecorder.State.idle }
                if (recorder.state == VoiceRecorder.State.denied) {
                    Notice(tr("composer.voice.micPermission"), tr("common.settings"), dismiss) {
                        context.startActivity(
                            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                        )
                    }
                } else {
                    Notice(tr("composer.voice.failed"), modifier = dismiss)
                }
                LaunchedEffect(Unit) {
                    delay(5000)
                    recorder.state = VoiceRecorder.State.idle
                }
            }
            if (isRecording) {
                VoiceRow(recorder) {
                    recorder.take()?.let { recording ->
                        val reply = replyTo?.eventId
                        sentSomething()
                        scope.launch { timeline.sendVoiceMessage(recording.file, recording.duration, recording.waveform, reply) }
                    }
                }
            } else {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                    if (editing == null) {
                        Box {
                            Bubble(if (attachOpen) "x" else "plus", if (attachOpen) tr("common.close") else tr("composer.attach")) {
                                if (attachOpen) attachOpen = false else openAttach()
                            }
                        }
                    }
                    Column(Modifier.weight(1f).floatingGlass(RoundedCornerShape(COMPOSER_HEIGHT / 2), theme.bgTertiary)) {
                        replyTo?.let { entry ->
                            ContextBar("arrow-bend-up-left", entry.senderName, entry.replySummary, entry.rich?.emoticons().orEmpty(), entry.senderName to senderStyle(entry.sender, colorId = entry.colorId)) {
                                onReplyToChange(null)
                            }
                        }
                        editing?.let { entry ->
                            ContextBar("pencil-simple", tr("timeline.editing"), entry.summary, entry.rich?.emoticons().orEmpty()) {
                                onEditingChange(null)
                                setDraft("")
                            }
                        }
                        shownLink?.takeIf { it == typedLink && it != removedLink }?.let { link ->
                            Box(Modifier.padding(horizontal = WZ.Space.space2).padding(top = WZ.Space.space2)) {
                                LinkPreviewCard(LinkPreviewPick.Fetch(link), linkPreviewLoader) { removedLink = link }
                            }
                        }
                        if (attachments.isNotEmpty() || preparing > 0) {
                            AttachmentTray(attachments, preparing) { attachment -> attachments.removeAll { it.id == attachment.id } }
                        }
                        AnimatedVisibility(canBeGallery && showGalleryNote) {
                            Column(
                                Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5).padding(top = WZ.Space.space3),
                                verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
                            ) {
                                Text(tr("attachment.sendAsGallery"), style = wizardFont(WZ.FontSize.sm), color = theme.textPrimary)
                                Text(tr("attachment.sendAsGalleryNote"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                            }
                            LaunchedEffect(Unit) {
                                delay(4000)
                                showGalleryNote = false
                            }
                        }
                        if (editing == null) PersonaChip(timeline.client, room.id, trimmed)
                        if (formatting || (focused && hasSelection)) {
                            FormatBar(
                                Modifier.padding(horizontal = WZ.Space.space4).padding(top = WZ.Space.space2),
                                selectionHasLines = text.substring(draft.selection.min, draft.selection.max).contains('\n'),
                                onWrap = ::wrap,
                                onPrefix = ::prefixLines,
                                onClose = if (formatting) ({ formatting = false }) else null,
                            )
                        }
                        Row(verticalAlignment = Alignment.Bottom) {
                            InputField(
                                draft,
                                emotes = usedEmotes,
                                mentions = mentions,
                                ownUserId = session.userId,
                                placeholder = when {
                                    editing != null -> tr("composer.editMessage")
                                    threadRoot != null -> tr("timeline.replyInThread")
                                    else -> L10n.format("composer.messageRoom", room.displayName)
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .pointerInput(Unit) {
                                        awaitEachGesture {
                                            awaitFirstDown(pass = PointerEventPass.Initial)
                                            if (pickerTab != null || attachOpen) showKeyboard()
                                        }
                                    }
                                    .focusRequester(focusRequester)
                                    .onFocusChanged { focused = it.isFocused }
                                    .contentReceiver { content ->
                                        if (content.hasMediaType(MediaType.Text) && !content.hasMediaType(MediaType.Image)) {
                                            val clip = content.clipEntry.clipData
                                            val pasted = clip.takeIf { it.itemCount == 1 }?.getItemAt(0)?.text?.toString()
                                            return@contentReceiver if (pasted != null && linkSelection(draft, pasted)) null else content
                                        }
                                        content.consume { item ->
                                            val uri = item.uri ?: return@consume false
                                            addUri(uri, keepName = false)
                                            true
                                        }
                                    },
                            )
                            if (canBeGallery) {
                                val galleryLabel = tr("attachment.sendAsGallery")
                                Box(
                                    Modifier
                                        .size(COMPOSER_HEIGHT)
                                        .clip(CircleShape)
                                        .toggleable(prefs.sendAsGallery, role = Role.Switch) {
                                            prefs.sendAsGallery = it
                                            showGalleryNote = it
                                        }
                                        .semantics { contentDescription = galleryLabel },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    PhIcon("images", size = WZ.SizeIcon.md, tint = if (prefs.sendAsGallery) theme.accent else theme.textMuted)
                                }
                            }
                            val pickerOpen = pickerTab != null
                            val toggleLabel = if (pickerOpen) tr("composer.showKeyboard") else tr("room.settings.widgets.stickers")
                            Box(
                                Modifier
                                    .padding(end = WZ.Space.space2)
                                    .size(COMPOSER_HEIGHT)
                                    .clip(CircleShape)
                                    .clickable { if (pickerOpen) showKeyboard() else openPicker(lastPickerTab) }
                                    .semantics { contentDescription = toggleLabel },
                                contentAlignment = Alignment.Center,
                            ) {
                                PhIcon(if (pickerOpen) "keyboard" else "sticker", size = WZ.SizeIcon.md, tint = theme.textMuted)
                            }
                        }
                    }
                    AnimatedContent(
                        nothingToSend,
                        transitionSpec = { scaleIn() + fadeIn() togetherWith scaleOut() + fadeOut() },
                        label = "send",
                    ) { voice ->
                        if (voice) {
                            Bubble("microphone", tr("composer.voice.record"), onClick = ::startRecording)
                            return@AnimatedContent
                        }
                        val label = if (editing == null) tr("composer.send") else tr("composer.saveEdit")
                        Box(
                            Modifier
                                .size(COMPOSER_HEIGHT)
                                .alpha(if (canSend) 1f else 0.5f)
                                .clip(CircleShape)
                                .background(theme.accent)
                                .clickable(enabled = canSend) { scope.launch { submit() } }
                                .semantics { contentDescription = label },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (editing == null) {
                                PhIcon("paper-plane-right", PhWeight.fill, size = WZ.SizeIcon.md, tint = theme.textOnAccent)
                            } else {
                                PhIcon("check", PhWeight.bold, size = WZ.SizeIcon.md, tint = theme.textOnAccent)
                            }
                        }
                    }
                }
            }
        }

        (pickerTab ?: coveredTab)?.let { tab ->
            Column(
                Modifier
                    // Dragged down, the panel slides off the bottom at full size and the composer follows its top
                    .layout { measurable, constraints ->
                        val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
                        layout(placeable.width, (placeable.height - pickerDrop.roundToInt()).coerceAtLeast(0)) { placeable.place(0, 0) }
                    }
                    .background(theme.bgSecondary)
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .height(pickerBase + pickerExtra),
            ) {
            PanelHandle(
                Modifier.draggable(
                    rememberDraggableState { delta ->
                        if (pickerDrop > 0f || delta > 0f) {
                            pickerDrop = (pickerDrop + delta).coerceAtLeast(0f)
                        } else {
                            pickerExtra = (pickerExtra - with(density) { delta.toDp() }).coerceIn(0.dp, pickerMaxExtra)
                        }
                    },
                    Orientation.Vertical,
                    onDragStopped = {
                        val drop = with(density) { pickerDrop.toDp() }
                        when {
                            drop > pickerExtra + WZ.Space.space11 -> pickerTab = null
                            drop > WZ.Space.space11 -> {
                                pickerExtra = 0.dp
                                pickerDrop = 0f
                            }
                            pickerDrop > 0f -> animate(pickerDrop, 0f) { value, _ -> pickerDrop = value }
                            pickerExtra > WZ.Space.space11 -> pickerExtra = pickerMaxExtra
                            else -> pickerExtra = 0.dp
                        }
                    },
                ),
            )
            @Composable
            fun picker(searching: Boolean, modifier: Modifier) = MediaPickerPanel(
                tab = tab,
                onTabChange = {
                    pickerTab = it
                    lastPickerTab = it
                },
                store = packStore,
                onEmoji = ::insertEmoji,
                onSticker = { sticker -> scope.launch { sendSticker(sticker) } },
                // Sending closes the search sheet, so it can't run in the sheet's own scope
                onGif = { gif -> scope.launch { sendGif(gif) }.join() },
                searching = searching,
                onSearchingChange = { searching ->
                    if (searching) focus(false)
                    pickerSearching = searching
                },
                onBackspace = ::deleteBackward,
                onManage = { showPacks = true },
                modifier = modifier,
            )
            picker(false, Modifier.weight(1f))
            // Searching needs the keyboard, so the picker opens full height and the keyboard covers its bottom
            if (pickerSearching) {
                ModalBottomSheet(
                    onDismissRequest = { pickerSearching = false },
                    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
                    containerColor = theme.bgSecondary,
                    contentColor = theme.textPrimary,
                    contentWindowInsets = { WindowInsets.statusBars },
                ) {
                    picker(true, Modifier.fillMaxHeight())
                }
            }
            }
        }
        if (attachOpen || attachCovered) {
            fun pick(action: () -> Unit) = { attachOpen = false; action() }
            val items = buildList {
                if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
                    add(MenuItem(tr("composer.camera"), "camera", onClick = pick {
                        val granted = androidx.core.content.ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                            PackageManager.PERMISSION_GRANTED
                        if (granted) launchCamera() else cameraPermission.launch(Manifest.permission.CAMERA)
                    }))
                }
                add(MenuItem(tr("composer.photosVideos"), "images", onClick = pick {
                    photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                }))
                add(MenuItem(tr("composer.file"), "file", onClick = pick { filePicker.launch(arrayOf("*/*")) }))
                if (clipboardHasImages) add(MenuItem(tr("composer.pasteImage"), "clipboard-text", onClick = pick { pasteImages() }))
                add(MenuItem(tr("composer.location.share"), "map-pin", onClick = pick { showLocation = true }))
                add(MenuItem(tr("composer.poll.create"), "chart-bar-horizontal", onClick = pick { showPoll = true }))
                add(MenuItem(tr("composer.formatting.toolbar"), "text-aa", onClick = pick {
                    formatting = !formatting
                    if (formatting) showKeyboard()
                }))
            }
            var attachDrag by remember { mutableStateOf(0f) }
            Column(
                Modifier
                    .background(theme.bgSecondary)
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .height(pickerBase),
            ) {
                PanelHandle(
                    Modifier.draggable(
                        rememberDraggableState { delta -> attachDrag += delta },
                        Orientation.Vertical,
                        onDragStopped = {
                            if (with(density) { attachDrag.toDp() } > WZ.Space.space11) attachOpen = false
                            attachDrag = 0f
                        },
                    ),
                )
                AttachPanel(items, Modifier.weight(1f))
            }
        }
    }
    BackHandler(panelOpen) {
        pickerTab = null
        attachOpen = false
    }

    if (showPoll) {
        PollCreatorSheet(
            onSend = { question, answers, disclosed -> timeline.createPoll(question, answers, disclosed) },
            onDismiss = { showPoll = false },
        )
    }
    if (showLocation) {
        LocationShareSheet(
            onSend = { lat, lon, note ->
                timeline.sendLocation(lat, lon, note, currentReplyTo?.eventId)
                onReplyToChange(null)
            },
            onDismiss = { showLocation = false },
        )
    }
    if (confirmingLeave) {
        ConfirmDialog(
            title = L10n.format("room.info.leaveConfirm", room.displayName),
            confirmLabel = tr("common.leave"),
            onConfirm = {
                confirmingLeave = false
                scope.launch {
                    runCatching { timeline.client.leave(room.id) }
                        .onFailure { timeline.sendError = readableError(it) }
                }
            },
            onDismiss = { confirmingLeave = false },
        )
    }
}

/**
 * HTML only when the message has custom emoji or mentions (otherwise the core turns the Markdown
 * into HTML); its Markdown is rendered first so formatting isn't lost.
 */
internal suspend fun richHtml(
    text: String,
    emotes: Map<String, PackImage>,
    mentions: Map<String, String>,
    client: WizardClient,
    roomLinks: Map<String, String> = emptyMap(),
): String? {
    val usedEmotes = emotes.filter { text.contains(markedEmote(it.key)) }
    val usedMentions = mentions.filter { text.contains(it.key) }
    val usedRooms = roomLinks.filter { text.contains(it.key) }
    if (usedEmotes.isEmpty() && usedMentions.isEmpty() && usedRooms.isEmpty()) return null
    var html = runCatching { client.markdownToHtml(text) }.getOrNull()
        ?: text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br>")
    for ((name, userId) in usedMentions) {
        html = html.replace(name, "<a href=\"https://matrix.to/#/$userId\">$name</a>")
    }
    for ((label, link) in usedRooms.entries.sortedByDescending { it.key.length }) {
        html = html.replace(label, "<a href=\"$link\">$label</a>")
    }
    for ((code, image) in usedEmotes) {
        html = html.replace(
            markedEmote(code),
            "<img data-mx-emoticon height=\"32\" src=\"${image.url}\" alt=\":$code:\" title=\":$code:\">",
        )
    }
    return html.withoutEmoteMarks()
}

/** Picked custom emoji are prefixed with a word joiner, so shortcodes typed by hand stay text */
private const val EMOTE_MARK = "\u2060"

internal fun markedEmote(code: String) = "$EMOTE_MARK:$code:"

internal fun String.withoutEmoteMarks() = replace(EMOTE_MARK, "")

private fun ByteArray.startsWith(vararg bytes: Int) = size >= bytes.size && bytes.indices.all { this[it] == bytes[it].toByte() }

private fun displayName(context: Context, uri: Uri): String? = runCatching {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
    }
}.getOrNull()?.takeIf { it.isNotBlank() }

/** A small preview of an image for the attachment tray */
private suspend fun thumbnail(data: ByteArray): Bitmap? = withContext(Dispatchers.Default) {
    MediaMetadata.decodeImage(data, 320)
}

private val COMPOSER_HEIGHT = 48.dp
private val MIN_PICKER_HEIGHT = 200.dp

@Composable
private fun Bubble(
    icon: String,
    label: String,
    iconSize: Dp = WZ.SizeIcon.md,
    weight: PhWeight = PhWeight.regular,
    tint: Color = theme.textPrimary,
    onClick: () -> Unit,
) {
    Box(
        Modifier
            .size(COMPOSER_HEIGHT)
            .floatingGlass(CircleShape, theme.bgTertiary)
            .clickable(onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, weight, size = iconSize, tint = tint)
    }
}

internal fun emotesIn(blocks: List<RichBlock>): Map<String, PackImage> =
    blocks.emoticons().entries.associate { (text, url) ->
        val code = text.trim(':')
        code to PackImage(shortcode = code, url = url, emoticon = true, sticker = false)
    }

private val linkUrlPattern = Regex("^https?://[^\\s<>\"()]+$", RegexOption.IGNORE_CASE)

internal fun markdownLink(label: String, url: String): String? {
    val link = url.trim()
    if (!linkUrlPattern.matches(link) || label.isBlank() || linkUrlPattern.matches(label.trim())) return null
    if (label.any { it == '[' || it == ']' || it == '\n' || it == '\r' }) return null
    return "[$label]($link)"
}

private fun linkSelection(state: TextFieldState, pasted: String): Boolean {
    val selection = state.selection
    if (selection.collapsed) return false
    val link = markdownLink(state.text.substring(selection.min, selection.max), pasted) ?: return false
    state.edit {
        replace(selection.min, selection.max, link)
        placeCursorAfterCharAt(selection.min + link.length - 1)
    }
    return true
}

private val shortcodePattern = Regex("$EMOTE_MARK:([^\\s:]+):")

private class ComposerOutput(
    private val emotes: Map<String, PackImage>,
    private val mentions: Map<String, String>,
    private val ownUserId: String?,
    private val colors: MentionColors,
) : OutputTransformation {
    override fun TextFieldBuffer.transformOutput() {
        if (emotes.isNotEmpty()) {
            for (match in shortcodePattern.findAll(originalText).toList().asReversed()) {
                if (match.groupValues[1] in emotes) replace(match.range.first, match.range.last + 1, EMOJI_SPACE)
            }
        }
        val text = asCharSequence().toString()
        val taken = BooleanArray(text.length)
        fun pill(range: IntRange, isOwn: Boolean) {
            if (range.any { taken[it] }) return
            range.forEach { taken[it] = true }
            addStyle(colors.pill(isOwn), range.first, range.last + 1)
        }
        for ((label, userId) in mentions.entries.sortedByDescending { it.key.length }) {
            if (label.isEmpty()) continue
            var start = text.indexOf(label)
            while (start >= 0) {
                pill(start until start + label.length, userId == ownUserId)
                start = text.indexOf(label, start + label.length)
            }
        }
        for (range in RoomMention.ranges(text)) pill(range, isOwn = true)
    }
}

private const val EMOJI_SPACE = "\u2003"

/** Sliding over the text moves the cursor, as in Android's own text fields */
@Composable
private fun Modifier.slidesCursor(
    state: TextFieldState,
    emotes: Map<String, PackImage>,
    scroll: ScrollState,
    layout: () -> TextLayoutResult?,
): Modifier {
    val haptics = LocalHapticFeedback.current
    val currentEmotes by rememberUpdatedState(emotes)
    var lens by remember { mutableStateOf(Offset.Unspecified) }
    return claimsHorizontalSwipe()
        .magnifier(sourceCenter = { lens }, cornerRadius = WZ.Radius.xl)
        .pointerInput(state) {
            val origin = Offset(WZ.Space.space6.toPx(), WZ.Space.space5.toPx())
            fun moveTo(position: Offset) {
                val result = layout() ?: return
                val scrolled = Offset(0f, scroll.value.toFloat())
                val shown = result.getOffsetForPosition(position - origin + scrolled)
                val cursor = typedOffset(state.text, currentEmotes, shown)
                if (state.selection != TextRange(cursor)) {
                    state.edit { selection = TextRange(cursor) }
                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                }
                lens = result.getCursorRect(shown).center + origin - scrolled
            }
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val start = awaitSlide(down, scrolls = scroll.maxValue > 0) ?: return@awaitEachGesture
                try {
                    moveTo(start.position)
                    while (true) {
                        val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == start.id } ?: break
                        change.consume()
                        if (!change.pressed) break
                        moveTo(change.position)
                    }
                } finally {
                    lens = Offset.Unspecified
                }
            }
        }
}

private suspend fun AwaitPointerEventScope.awaitSlide(down: PointerInputChange, scrolls: Boolean): PointerInputChange? =
    withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
        while (true) {
            val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
            if (change == null || !change.pressed || change.isConsumed) break
            val moved = change.position - down.position
            val vertical = abs(moved.y) > viewConfiguration.touchSlop
            if (vertical && scrolls) break
            if (vertical || abs(moved.x) > viewConfiguration.touchSlop) {
                change.consume()
                return@withTimeoutOrNull change
            }
        }
        null
    }

/** Custom emoji are typed as `:shortcode:` but shown as one character */
private fun typedOffset(text: CharSequence, emotes: Map<String, PackImage>, shown: Int): Int {
    var offset = shown
    for (match in shortcodePattern.findAll(text)) {
        if (match.groupValues[1] !in emotes) continue
        if (match.range.first >= offset) break
        offset += match.value.length - EMOJI_SPACE.length
    }
    return offset.coerceAtMost(text.length)
}

@Composable
private fun InputField(
    state: TextFieldState,
    emotes: Map<String, PackImage>,
    mentions: Map<String, String>,
    ownUserId: String?,
    placeholder: String,
    modifier: Modifier = Modifier,
) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    var focused by remember { mutableStateOf(false) }
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    val colors = MentionColors(theme.danger, theme.accent)
    val output = remember(emotes.keys.toSet(), mentions, ownUserId, colors) {
        ComposerOutput(emotes.toMap(), mentions, ownUserId, colors)
    }
    BasicTextField(
        state,
        modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }
            .then(if (focused && state.text.isNotEmpty()) Modifier.slidesCursor(state, emotes, scroll) { layout } else Modifier)
            .heightIn(min = COMPOSER_HEIGHT)
            .padding(vertical = WZ.Space.space5, horizontal = WZ.Space.space6),
        textStyle = wizardFont(WZ.FontSize.lg).copy(color = theme.textPrimary, textDirection = TextDirection.Content),
        lineLimits = TextFieldLineLimits.MultiLine(maxHeightInLines = 6),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        outputTransformation = output,
        scrollState = scroll,
        onTextLayout = { result -> layout = result() },
        cursorBrush = SolidColor(theme.accent),
        decorator = { inner ->
            Box(Modifier.heightIn(min = COMPOSER_HEIGHT - WZ.Space.space5 * 2), contentAlignment = Alignment.CenterStart) {
                if (state.text.isEmpty()) {
                    Text(placeholder, style = wizardFont(WZ.FontSize.lg), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Box(Modifier.fillMaxWidth(), propagateMinConstraints = true) { inner() }
                val result = layout
                if (result != null && emotes.isNotEmpty()) {
                    val shown = result.layoutInput.text.text
                    var offset = 0
                    val codes = shortcodePattern.findAll(state.text).map { it.groupValues[1] }.filter { it in emotes }.toList()
                    for (code in codes) {
                        val index = shown.indexOf(EMOJI_SPACE, offset).takeIf { it >= 0 } ?: break
                        offset = index + 1
                        val box = result.getBoundingBox(index)
                        val size = with(density) { minOf(box.width, box.height).toDp() }
                        PackThumb(
                            emotes.getValue(code).url,
                            Modifier
                                .offset { IntOffset(box.left.toInt(), (box.top + (box.height - size.toPx()) / 2).toInt()) }
                                .size(size),
                            rounded = false,
                        )
                    }
                }
            }
        },
    )
}

@Composable
private fun FormatBar(
    modifier: Modifier,
    selectionHasLines: Boolean,
    onWrap: (String, String, Boolean) -> Unit,
    onPrefix: ((Int) -> String) -> Unit,
    onClose: (() -> Unit)?,
) {
    // The same options as the web's toolbar, written as the Markdown sending turns into formatting
    Column(modifier) {
        Row(Modifier.claimsHorizontalSwipe().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            FormatButton("text-b", tr("composer.formatting.bold")) { onWrap("**", "**", false) }
            FormatButton("text-italic", tr("composer.formatting.italic")) { onWrap("_", "_", false) }
            FormatButton("text-strikethrough", tr("composer.formatting.strikethrough")) { onWrap("~~", "~~", false) }
            FormatButton("code", tr("composer.formatting.code")) {
                if (selectionHasLines) onWrap("```\n", "\n```", true) else onWrap("`", "`", false)
            }
            FormatButton("text-h", tr("composer.formatting.heading")) { onPrefix { "# " } }
            FormatButton("list-bullets", tr("composer.formatting.bulletList")) { onPrefix { "- " } }
            FormatButton("list-numbers", tr("composer.formatting.numberedList")) { onPrefix { "$it. " } }
            FormatButton("quotes", tr("composer.formatting.quote")) { onPrefix { "> " } }
            FormatButton("link", tr("composer.formatting.link")) { onWrap("[", "](https://)", false) }
            if (onClose != null) FormatButton("x", tr("common.close"), tint = theme.textMuted, onClick = onClose)
        }
        Box(Modifier.padding(top = WZ.Space.space2).fillMaxWidth().height(1.dp).background(theme.border))
    }
}

@Composable
private fun FormatButton(icon: String, label: String, tint: Color = theme.textPrimary, onClick: () -> Unit) {
    Box(
        Modifier
            .size(WZ.Space.space10, WZ.Space.space9)
            .clip(RoundedCornerShape(WZ.Radius.md))
            .clickable(onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, size = WZ.SizeIcon.sm, tint = tint)
    }
}

@Composable
private fun ContextBar(icon: String, title: String, text: String, emotes: Map<String, String>, name: Pair<String, SenderStyle>? = null, onClose: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = WZ.Space.space5)
            .padding(top = WZ.Space.space4, bottom = WZ.Space.space1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon(icon, tint = theme.textMuted)
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
            Text(
                contextTitle(title, name),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                inlineContent = roleInlineContent(listOfNotNull(name?.second)),
            )
            Box(Modifier.weight(1f)) {
                EmojiText(text, emotes, wizardFont(WZ.FontSize.sm), theme.textMuted, maxLines = 1)
            }
        }
        Box(Modifier.clip(CircleShape).clickable(onClick = onClose)) {
            PhIcon("x-circle", size = WZ.SizeIcon.md, tint = theme.textMuted, contentDescription = tr("common.cancel"))
        }
    }
}

@Composable
private fun AttachmentTray(attachments: List<PendingAttachment>, preparing: Int, onRemove: (PendingAttachment) -> Unit) {
    val scroll = rememberScrollState()
    Row(
        Modifier
            .fillMaxWidth()
            .claimsHorizontalSwipe(scroll)
            .horizontalScroll(scroll)
            .padding(horizontal = WZ.Space.space5)
            .padding(top = WZ.Space.space5),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        attachments.forEach { attachment ->
            Box {
                Box(
                    Modifier.size(WZ.SizeAvatar.xl).clip(RoundedCornerShape(WZ.Radius.lg)).background(theme.fill),
                    contentAlignment = Alignment.Center,
                ) {
                    val thumb = attachment.thumbnail
                    if (thumb != null) {
                        Image(thumb.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    } else {
                        Column(
                            Modifier.padding(WZ.Space.space3),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                        ) {
                            if (attachment.isVideo) {
                                PhIcon("video-camera", PhWeight.regular, size = WZ.SizeIcon.md, tint = theme.textMuted)
                            } else {
                                PhIcon("file", size = WZ.SizeIcon.md, tint = theme.textMuted)
                            }
                            Text(attachment.file.name, style = wizardFont(WZ.FontSize.xs), color = theme.textMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = WZ.Space.space3, y = -WZ.Space.space3)
                        .clip(CircleShape)
                        .background(theme.overlay)
                        .clickable { onRemove(attachment) },
                ) {
                    PhIcon("x-circle", size = WZ.SizeIcon.md, tint = theme.textOnAccent, contentDescription = tr("common.remove"))
                }
            }
        }
        repeat(preparing) {
            val label = tr("composer.preparing")
            Box(
                Modifier
                    .size(WZ.SizeAvatar.xl)
                    .clip(RoundedCornerShape(WZ.Radius.lg))
                    .background(theme.fill)
                    .semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) {
                Spinner(color = theme.textMuted)
            }
        }
    }
}

@Composable
private fun Notice(text: String, action: String? = null, modifier: Modifier = Modifier, onAction: () -> Unit = {}) {
    Row(
        modifier
            .fillMaxWidth()
            .floatingGlass(RoundedCornerShape(WZ.Radius.xl), theme.bgTertiary)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon("warning-circle", size = WZ.SizeIcon.sm, tint = theme.danger)
        Text(text, Modifier.weight(1f), style = wizardFont(WZ.FontSize.sm), color = theme.textPrimary)
        if (action != null) {
            Text(
                action,
                Modifier.clickable(onClick = onAction),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.accent,
            )
        }
    }
}

internal fun shortcodeMatches(code: String, query: String): Boolean {
    val parts = code.replace(Regex("([a-z0-9])([A-Z])"), "$1 $2").split('_', '-', ' ').map { it.lowercase() }
    return code.lowercase().startsWith(query) || parts.any { it.startsWith(query) }
}

private fun <T> List<T>.rankedFor(query: String, code: (T) -> String, uses: (T) -> Long): List<T> =
    sortedWith(
        compareByDescending<T> { code(it).lowercase() == query }
            .thenByDescending { code(it).lowercase().startsWith(query) }
            .thenByDescending { shortcodeMatches(code(it), query) }
            .thenBy { code(it).length }
            .thenByDescending { uses(it) },
    )

class ComposerOverlay {
    internal var suggestions by mutableStateOf<List<Suggestion>>(emptyList())
    internal var onPick: (Suggestion) -> Unit = {}
}

@Composable
fun ComposerSuggestions(overlay: ComposerOverlay, room: RoomSummary, modifier: Modifier = Modifier) {
    if (overlay.suggestions.isEmpty()) return
    Box(modifier) { SuggestionList(overlay.suggestions, room) { overlay.onPick(it) } }
}

@Composable
private fun SuggestionList(suggestions: List<Suggestion>, room: RoomSummary, onPick: (Suggestion) -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .floatingGlass(RoundedCornerShape(WZ.Radius.xl), theme.bgTertiary)
            .padding(vertical = WZ.Space.space2),
    ) {
        suggestions.forEach { suggestion ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = WZ.Space.space10)
                    .clickable { onPick(suggestion) }
                    .padding(horizontal = WZ.Space.space5),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                when (suggestion) {
                    is Suggestion.MemberItem -> {
                        val member = suggestion.member
                        Avatar(member.displayName ?: member.userId, member.avatarUrl, WZ.SizeAvatar.sm, id = member.userId)
                        Text(
                            member.displayName ?: member.userId,
                            style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                            color = theme.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            member.userId,
                            Modifier.weight(1f, fill = false),
                            style = wizardFont(WZ.FontSize.sm),
                            color = theme.textMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    is Suggestion.RoomMentionItem -> {
                        val name = suggestion.label.drop(1)
                        Avatar(name, room.avatarUrl, WZ.SizeAvatar.sm, id = room.id)
                        Text(
                            name,
                            style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                            color = theme.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            tr("timeline.roomMentionNotify"),
                            Modifier.weight(1f, fill = false),
                            style = wizardFont(WZ.FontSize.sm),
                            color = theme.textMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    is Suggestion.RoomItem -> {
                        Avatar(suggestion.name, suggestion.avatarUrl, WZ.SizeAvatar.sm, id = suggestion.id)
                        Text(
                            suggestion.name,
                            style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                            color = theme.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        suggestion.detail?.let {
                            Text(
                                it,
                                Modifier.weight(1f, fill = false),
                                style = wizardFont(WZ.FontSize.sm),
                                color = theme.textMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    is Suggestion.EmojiItem -> {
                        Box(Modifier.widthIn(min = WZ.Space.space8), contentAlignment = Alignment.Center) {
                            Text(suggestion.emoji.e, fontSize = WZ.SizeIcon.lg.value.sp)
                        }
                        Text(
                            ":${suggestion.emoji.s.firstOrNull() ?: suggestion.emoji.label}:",
                            style = wizardFont(WZ.FontSize.md),
                            color = theme.textPrimary,
                            maxLines = 1,
                        )
                    }
                    is Suggestion.Custom -> {
                        PackThumb(suggestion.image.url, Modifier.size(WZ.Space.space8))
                        Text(":${suggestion.image.shortcode}:", style = wizardFont(WZ.FontSize.md), color = theme.textPrimary, maxLines = 1)
                    }
                    is Suggestion.Command -> {
                        Text(
                            "/${suggestion.name}",
                            Modifier.widthIn(min = WZ.SizeAvatar.xl),
                            style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                            color = theme.textPrimary,
                            maxLines = 1,
                        )
                        Text(
                            suggestion.description,
                            Modifier.weight(1f, fill = false),
                            style = wizardFont(WZ.FontSize.sm),
                            color = theme.textMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun VoiceRow(recorder: VoiceRecorder, onSend: () -> Unit) {
    val recording = recorder.recording
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        Bubble("trash", tr("composer.voice.cancel"), tint = theme.error) { recorder.cancel() }
        Row(
            Modifier
                .weight(1f)
                .height(COMPOSER_HEIGHT)
                .floatingGlass(CircleShape, theme.bgTertiary)
                .padding(start = if (recording == null) WZ.Space.space5 else 0.dp, end = WZ.Space.space5),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (recording == null) {
                Box(Modifier.size(WZ.Space.space4).clip(CircleShape).background(theme.danger))
                Spacer(Modifier.width(WZ.Space.space4))
                VoiceTime(recorder.elapsed)
                Spacer(Modifier.width(WZ.Space.space4))
                RecordingWaveform(recorder.samples.takeLast(60), Modifier.weight(1f).height(WZ.Space.space8))
            } else {
                VoicePreview(recorder.playback, recording)
            }
        }
        AnimatedContent(
            recording != null,
            transitionSpec = { scaleIn() + fadeIn() togetherWith scaleOut() + fadeOut() },
            label = "voice",
        ) { recorded ->
            if (!recorded) {
                Bubble("stop", tr("composer.voice.stop"), weight = PhWeight.fill, onClick = recorder::stop)
                return@AnimatedContent
            }
            val label = tr("composer.voice.send")
            Box(
                Modifier
                    .size(COMPOSER_HEIGHT)
                    .clip(CircleShape)
                    .background(theme.accent)
                    .clickable(onClick = onSend)
                    .semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) {
                PhIcon("paper-plane-right", PhWeight.fill, size = WZ.SizeIcon.md, tint = theme.textOnAccent)
            }
        }
    }
}

@Composable
private fun RowScope.VoicePreview(playback: AudioPlayback, recording: VoiceRecorder.Recording) {
    LaunchedEffect(playback, playback.isPlaying) {
        while (playback.isPlaying && isActive) {
            playback.tick()
            delay(50)
        }
    }
    val label = if (playback.isPlaying) tr("common.pause") else tr("common.play")
    Box(
        Modifier
            .size(COMPOSER_HEIGHT)
            .clip(CircleShape)
            .clickable { playback.toggle { recording.file } }
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(if (playback.isPlaying) "pause" else "play", PhWeight.fill, size = WZ.SizeIcon.md, tint = theme.textPrimary)
    }
    Spacer(Modifier.width(WZ.Space.space2))
    VoiceTime(recording.duration * if (playback.progress > 0f) playback.progress else 1f)
    Spacer(Modifier.width(WZ.Space.space4))
    WaveformView(recording.waveform, playback.progress, Modifier.weight(1f).height(WZ.Space.space8))
}

@Composable
private fun VoiceTime(duration: Double) {
    val seconds = duration.toInt()
    Text(
        "%d:%02d".format(seconds / 60, seconds % 60),
        style = wizardFont(WZ.FontSize.md).copy(fontFeatureSettings = "tnum"),
        color = theme.textPrimary,
    )
}

private fun isAnimatedImage(data: ByteArray): Boolean {
    fun ascii(at: Int, text: String) = at + text.length <= data.size && text.indices.all { data[at + it] == text[it].code.toByte() }
    return when {
        ascii(0, "GIF") -> (0 until data.size - 1).count { data[it] == 0x21.toByte() && data[it + 1] == 0xF9.toByte() } > 1
        ascii(0, "RIFF") && ascii(8, "WEBPVP8X") -> data.size > 20 && data[20].toInt() and 0x02 != 0
        data.startsWith(0x89, 0x50) -> {
            val idat = (0 until data.size - 4).firstOrNull { ascii(it, "IDAT") } ?: data.size
            (0 until idat - 4).any { ascii(it, "acTL") }
        }
        else -> false
    }
}

private fun contextTitle(title: String, name: Pair<String, SenderStyle>?): AnnotatedString = buildAnnotatedString {
    val (text, style) = name ?: (title to null)
    val start = title.indexOf(text).takeIf { style != null && text.isNotEmpty() && it >= 0 }
    if (style == null || start == null) {
        append(title)
        return@buildAnnotatedString
    }
    append(title.substring(0, start))
    appendSender(text, style)
    append(title.substring(start + text.length))
}

@Composable
private fun PanelHandle(modifier: Modifier = Modifier) {
    Box(
        modifier
            .fillMaxWidth()
            .padding(top = WZ.Space.space3, bottom = WZ.Space.space1),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(width = 32.dp, height = 4.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f)))
    }
}

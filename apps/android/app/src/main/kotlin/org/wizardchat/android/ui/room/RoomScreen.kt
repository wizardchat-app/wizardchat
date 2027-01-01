package org.wizardchat.android.ui.room

import android.net.Uri
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.TextLayoutResult
import org.wizardchat.android.ui.ActionSheetHeader
import org.wizardchat.android.ui.home.LocalRoomBesideList
import org.wizardchat.android.ui.home.LocalRoomSliding
import org.wizardchat.android.ui.home.RoomSwipe
import org.wizardchat.android.ui.home.claimsHorizontalSwipe
import org.wizardchat.android.ui.home.railPan
import org.wizardchat.android.ui.settings.ChatBackground
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import org.wizardchat.android.ui.ActionSheetRow
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.ActionSheetDivider
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import java.time.Instant
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.Emoji
import org.wizardchat.android.matrix.GifFavourites
import org.wizardchat.android.matrix.MessageLayout
import org.wizardchat.android.matrix.MessageMention
import org.wizardchat.android.matrix.MessageNotifier
import org.wizardchat.android.matrix.PacksStore
import org.wizardchat.android.matrix.RecentEmoji
import org.wizardchat.android.matrix.RoomMention
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.canSendEvent
import org.wizardchat.android.matrix.canSendMessage
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.readsAgainstLayout
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.composer.ComposerOverlay
import org.wizardchat.android.ui.composer.ComposerSuggestions
import org.wizardchat.android.ui.composer.ComposerView
import org.wizardchat.android.ui.composer.MediaPicker
import org.wizardchat.android.ui.composer.MediaPickerTab
import org.wizardchat.android.ui.composer.PackThumb
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.home.LocalCalls
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.home.Route
import org.wizardchat.android.ui.people.RoomSettingsSheet
import org.wizardchat.android.ui.people.UserProfileSheet
import org.wizardchat.android.ui.showsPerson
import org.wizardchat.android.ui.theme.LocalRoomRoles
import org.wizardchat.android.ui.theme.LocalTheme
import org.wizardchat.android.ui.theme.SenderName
import org.wizardchat.android.ui.theme.appendSender
import org.wizardchat.android.ui.theme.rememberRoomRoles
import org.wizardchat.android.ui.theme.roleInlineContent
import org.wizardchat.android.ui.theme.senderStyle
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.withSenderStyles
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.voice.CallBar
import org.wizardchat.android.ui.voice.JoinCallBar
import org.wizardchat.android.ui.voice.floatingGlass
import org.wizardchat.android.ui.voice.rememberMemberProfile
import org.wizardchat.core.CallHistoryView
import org.wizardchat.core.CallOutcome
import org.wizardchat.core.MessageVersion
import org.wizardchat.core.RichBlock
import org.wizardchat.core.RichSpan
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ
import org.wizardchat.android.matrix.title
import org.wizardchat.core.ThreadUnread
import org.wizardchat.core.TimelineKind
import org.wizardchat.core.UnreadStart
import org.wizardchat.android.matrix.UnreadState
import uniffi.wizardchat_core_ffi.linkLabel

/** What a message row can do; null actions (settings preview, pinned list) make it read-only */
class MessageActions(
    val reply: (ChatEntry) -> Unit,
    val react: (String, ChatEntry) -> Unit,
    val moreReactions: (ChatEntry) -> Unit,
    val showReactions: (ChatEntry) -> Unit = {},
    val edit: (ChatEntry) -> Unit,
    val delete: (ChatEntry) -> Unit,
    val vote: (String, ChatEntry) -> Unit,
    val endPoll: (ChatEntry) -> Unit,
    val roomId: String,
    val openProfile: (String) -> Unit,
    val jump: (String) -> Unit,
    val openRoomLink: ((String) -> Unit)? = null,
    val pinnedIds: Set<String> = emptySet(),
    val canPin: Boolean = false,
    val canRedactOthers: Boolean = false,
    val canSendMessage: Boolean = true,
    val canReact: Boolean = true,
    val canRedactOwn: Boolean = true,
    val togglePin: (ChatEntry) -> Unit = {},
    val report: (ChatEntry) -> Unit = {},
    val viewSource: (ChatEntry) -> Unit = {},
    val selectText: (String) -> Unit = {},
    val forward: ((ChatEntry) -> Unit)? = null,
    val editHistory: (ChatEntry) -> Unit = {},
    val openThread: ((ChatEntry) -> Unit)? = null,
    /** Set only in unencrypted rooms */
    val linkPreviews: LinkPreviewLoader? = null,
    val retry: () -> Unit = {},
)

/** A room's timeline and composer, or with `threadRoot` one of its threads */
@Composable
fun RoomScreen(room: RoomSummary, client: WizardClient, onBack: () -> Unit, threadRoot: String? = null) {
    CompositionLocalProvider(LocalRoomRoles provides rememberRoomRoles(room.id)) {
        RoomScreenContent(room, client, onBack, threadRoot)
    }
}

@Composable
private fun RoomScreenContent(room: RoomSummary, client: WizardClient, onBack: () -> Unit, threadRoot: String?) {
    val prefs = LocalPrefs.current
    val session = LocalSession.current
    val calls = LocalCalls.current
    val notifier = MessageNotifier.shared
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val timeline = remember(room.id, threadRoot) { TimelineModel(client, room.id, threadRoot, opensAtUnread = threadRoot == null) }
    LaunchedEffect(timeline, prefs.groupImages) { timeline.groupImages = prefs.groupImages }
    LaunchedEffect(timeline, prefs.showJoinLeave) { timeline.showJoinLeave = prefs.showJoinLeave }
    LaunchedEffect(timeline, prefs.showProfileChanges) { timeline.showProfileChanges = prefs.showProfileChanges }
    LaunchedEffect(timeline, prefs.developerMode) { timeline.showStateEvents = prefs.developerMode }
    val navigator = LocalNavigator.current
    var showThreads by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    var replyTo by remember { mutableStateOf<ChatEntry?>(null) }
    var editing by remember { mutableStateOf<ChatEntry?>(null) }
    var reactingTo by remember { mutableStateOf<ChatEntry?>(null) }
    var reactionDetailsId by remember { mutableStateOf<String?>(null) }
    val reactionPacks = remember { PacksStore() }
    var showSettings by remember { mutableStateOf(false) }
    var showMedia by remember { mutableStateOf(false) }
    var canPin by remember { mutableStateOf(false) }
    var canRedactOthers by remember { mutableStateOf(false) }
    var canSendMessage by remember { mutableStateOf(true) }
    var canReact by remember { mutableStateOf(true) }
    var canRedactOwn by remember { mutableStateOf(true) }
    var replacementRoom by remember { mutableStateOf<String?>(null) }
    var predecessorRoom by remember { mutableStateOf<String?>(null) }
    var reporting by remember { mutableStateOf<ChatEntry?>(null) }
    var deleting by remember { mutableStateOf<ChatEntry?>(null) }
    var forwarding by remember { mutableStateOf<ChatEntry?>(null) }
    var sourceText by remember { mutableStateOf<String?>(null) }
    var selectingText by remember { mutableStateOf<String?>(null) }
    var editHistory by remember { mutableStateOf<List<MessageVersion>?>(null) }
    var linkPreviews by remember { mutableStateOf<LinkPreviewLoader?>(null) }
    var profileUserId by remember { mutableStateOf<String?>(null) }
    var highlightedId by remember { mutableStateOf<String?>(null) }
    var unreadEventId by remember { mutableStateOf<String?>(null) }
    var unreadSeen by remember { mutableStateOf(false) }
    var jumping by remember { mutableStateOf(false) }
    var placeLost by remember { mutableStateOf(false) }
    var lastReadId by remember { mutableStateOf<String?>(null) }

    var positioned by remember { mutableStateOf(false) }
    var userScrolledAway by remember { mutableStateOf(false) }
    var newWhileAway by remember { mutableIntStateOf(0) }
    var farFromBottom by remember { mutableStateOf(false) }
    var loadingOlder by remember { mutableStateOf(false) }
    var loadingNewer by remember { mutableStateOf(false) }
    var opening by remember { mutableStateOf(true) }
    val isDragged by listState.interactionSource.collectIsDraggedAsState()
    val nearTopPx = with(density) { 240.dp.toPx() }

    // Distance from the newest message, estimated from the visible rows (item 0 is the bottom anchor)
    val bottomGap by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val visible = info.visibleItemsInfo
            if (listState.firstVisibleItemIndex == 0) {
                listState.firstVisibleItemScrollOffset.toFloat()
            } else {
                val average = if (visible.isEmpty()) 0f else visible.sumOf { it.size }.toFloat() / visible.size
                listState.firstVisibleItemIndex * average + listState.firstVisibleItemScrollOffset
            }
        }
    }
    val viewport by remember { derivedStateOf { listState.layoutInfo.viewportSize.height.toFloat() } }
    val isAtBottom by remember { derivedStateOf { bottomGap < 80 * density.density } }
    val nearTop by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull() ?: return@derivedStateOf false
            last.index >= info.totalItemsCount - 1 ||
                (last.index >= info.totalItemsCount - 3 && info.viewportEndOffset - (last.offset + last.size) > -nearTopPx)
        }
    }
    val fillsScreen by remember { derivedStateOf { listState.canScrollForward || listState.canScrollBackward } }

    var expandedGroups by remember(room.id) { mutableStateOf(emptySet<String>()) }
    val slidingIn = LocalRoomSliding.current
    val shownEntries by remember(timeline) {
        derivedStateOf {
            // Building the messages drops frames, so they wait for the slide
            if (!positioned && slidingIn()) return@derivedStateOf emptyList()
            val entries = timeline.entries
            val heads = entries.mapNotNullTo(HashSet()) { e -> e.id.takeIf { e.memberSummary != null && e.memberGroup == it } }
            if (heads.isEmpty()) {
                entries
            } else {
                entries.filter { e -> e.memberGroup.let { it == null || it == e.id || it !in heads || it in expandedGroups } }
            }
        }
    }

    /** Index in the reversed list of an entry (0 is the bottom anchor) */
    fun listIndex(id: String): Int? {
        val shown = shownEntries
        var index = shown.indexOfFirst { it.id == id }
        if (index < 0) {
            val group = timeline.entries.firstOrNull { it.id == id }?.memberGroup ?: return null
            index = shown.indexOfFirst { it.id == group }
        }
        return if (index < 0) null else 1 + shown.size - 1 - index
    }

    suspend fun scrollToNewest(animated: Boolean = true) {
        if (animated) listState.animateScrollToItem(0) else listState.scrollToItem(0)
    }

    /** Loads one page of older messages, and keeps going only while the chat is too short to fill the screen */
    fun loadOlder() {
        if (loadingOlder || timeline.reachedStart) return
        loadingOlder = true
        scope.launch {
            try {
                do {
                    timeline.paginateBackwards()
                    delay(80)
                } while (!fillsScreen && !timeline.reachedStart)
            } finally {
                loadingOlder = false
            }
        }
    }

    suspend fun scrollToTop(target: Int) {
        listState.scrollToItem(target)
        val item = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.index == target }
        if (item != null) listState.scrollBy(-(viewport - item.size - item.offset - 16 * density.density).coerceAtLeast(0f))
    }

    suspend fun openAtFirstUnread() {
        try {
            if (threadRoot != null) return
            unreadEventId = timeline.unreadStart?.eventId
            val id = timeline.openAt?.takeIf { !jumping } ?: return
            userScrolledAway = true
            delay(80)
            val target = listIndex(id) ?: return
            scrollToTop(target)
        } finally {
            opening = false
        }
    }

    suspend fun jumpToUnread() {
        jumping = true
        try {
            val entry = timeline.showUnread()
            if (entry == null) {
                CopyToast.show(L10n.format("timeline.messageNotFound"))
                return
            }
            unreadEventId = entry.eventId
            userScrolledAway = true
            delay(100)
            scrollToTop(listIndex(entry.id) ?: return)
            unreadSeen = true
        } finally {
            jumping = false
        }
    }

    fun loadNewer() {
        if (!positioned || opening || loadingNewer) return
        loadingNewer = true
        scope.launch {
            try {
                timeline.paginateForwards()
            } finally {
                loadingNewer = false
            }
        }
    }

    suspend fun jump(eventId: String, isReturn: Boolean = false): Boolean {
        timeline.start()
        withTimeoutOrNull(5000) { snapshotFlow { opening }.first { !it } }
        if (notifier.opensAtMention(room.id) || timeline.entries.none { it.shows(eventId) }) timeline.goLive()
        val found = timeline.show(eventId)
        val entry = timeline.entries.firstOrNull { e -> e.eventId == eventId || e.galleryItems.any { it.eventId == eventId } }
        if (!found || entry == null) {
            if (!isReturn) CopyToast.show(L10n.format("timeline.messageNotFound"))
            return false
        }
        timeline.unreadStart?.timestamp?.let { if (entry.timestamp.toEpochMilli() < it) unreadSeen = true }
        userScrolledAway = true
        entry.memberGroup?.let { expandedGroups = expandedGroups + it }
        if (timeline.entries.indexOf(entry) < 15) timeline.paginateBackwards()
        delay(100)
        val target = listIndex(entry.id) ?: return false
        listState.scrollToItem(target)
        val item = listState.layoutInfo.visibleItemsInfo.firstOrNull { it.index == target }
        val toMiddle = if (item == null) 0f else item.offset - (viewport / 2 - item.size / 2f)
        if (isReturn) {
            listState.scrollBy(toMiddle)
            return true
        }
        listState.animateScrollBy(toMiddle)
        highlightedId = entry.id
        delay(2000)
        highlightedId = null
        return true
    }

    val hidden = org.wizardchat.android.ui.home.LocalRoomHidden.current
    DisposableEffect(timeline) {
        notifier.clear(room.id)
        if (threadRoot == null && !hidden) notifier.activeRoomId = room.id
        onDispose {
            if (threadRoot == null && notifier.activeRoomId == room.id) notifier.activeRoomId = null
            timeline.setTyping(false)
            timeline.close()
        }
    }
    LaunchedEffect(timeline) { timeline.start() }
    val nothingStored = timeline.hasLoaded && timeline.entries.isEmpty()
    LaunchedEffect(timeline, nothingStored) { if (nothingStored) loadOlder() }
    val audioPlaybacks = rememberAudioPlaybacks(timeline)
    LaunchedEffect(timeline) {
        val details = runCatching { client.roomDetails(room.id) }.getOrNull()
        if (details?.isEncrypted == false) linkPreviews = LinkPreviewLoader(client)
    }
    LaunchedEffect(timeline) {
        suspend fun load() {
            runCatching { client.roomDetails(room.id) }.getOrNull()?.permissions?.let {
                canPin = it.pin
                canRedactOthers = it.redactOthers
            }
            canSendMessage = session.canSendMessage(room.id)
            canReact = session.canSendEvent(room.id, "m.reaction")
            canRedactOwn = session.canSendEvent(room.id, "m.room.redaction")
        }
        val changes = Channel<Unit>(Channel.CONFLATED)
        val subscription = client.watchStateChanges {
            if (it.roomId == room.id && it.eventType == "m.room.power_levels") changes.trySend(Unit)
        }
        try {
            load()
            for (change in changes) load()
        } finally {
            subscription.cancel()
        }
    }
    LaunchedEffect(room.id) {
        predecessorRoom = runCatching { client.roomSettings(room.id) }.getOrNull()?.predecessor
    }
    LaunchedEffect(room.isTombstoned) {
        replacementRoom = if (room.isTombstoned) runCatching { client.roomSettings(room.id) }.getOrNull()?.tombstone?.replacementRoom else null
    }
    LaunchedEffect(notifier.eventToFocus) {
        val (roomId, eventId) = notifier.eventToFocus ?: return@LaunchedEffect
        if (threadRoot != null || roomId != room.id) return@LaunchedEffect
        notifier.eventToFocus = null
        jumping = true
        scope.launch {
            try {
                jump(eventId)
            } finally {
                jumping = false
            }
        }
    }
    LaunchedEffect(shownEntries.isEmpty()) {
        if (shownEntries.isEmpty() || positioned) return@LaunchedEffect
        positioned = true
        openAtFirstUnread()
    }
    LaunchedEffect(hidden) {
        if (threadRoot != null) return@LaunchedEffect
        if (hidden) {
            if (notifier.activeRoomId == room.id) notifier.activeRoomId = null
            return@LaunchedEffect
        }
        notifier.activeRoomId = room.id
        notifier.clear(room.id)
    }
    val isShown = !hidden && !showThreads && !showSettings && !showMedia && !timeline.showsMediaViewer && !calls.showCallScreen
    // The newest message while it's on screen, which is when the room counts as read
    val readUpTo = timeline.entries.lastOrNull()?.id
        ?.takeIf { positioned && !opening && !jumping && !placeLost && isShown && isAtBottom && timeline.isLive }
    LaunchedEffect(readUpTo) {
        if (readUpTo == null) return@LaunchedEffect
        lastReadId = timeline.entries.lastOrNull { it.eventId != null }?.eventId
        timeline.markAsRead(prefs.sendReadReceipts)
    }
    // The first message that arrived while you weren't reading gets the line
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val currentlyShown by rememberUpdatedState(isShown)
    LaunchedEffect(timeline) {
        if (threadRoot != null) return@LaunchedEffect
        snapshotFlow { timeline.entries }.collect { entries ->
            val away = !currentlyShown || !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) ||
                userScrolledAway || !timeline.isLive
            val read = lastReadId?.takeIf { away }?.let { id -> entries.indexOfLast { it.shows(id) } } ?: -1
            if (read < 0) return@collect
            val first = entries.drop(read + 1).firstOrNull { it.isContent && !it.isOwn && it.eventId != null } ?: return@collect
            lastReadId = null
            unreadEventId = first.eventId
        }
    }
    // SDK workaround (0.21): after a gap in the sync only the newest messages stay, so go back to your place
    val before = remember(timeline) { ShownBefore() }
    val currentEntries = timeline.entries
    val currentlyLive = timeline.isLive
    SideEffect {
        val old = before.entries
        val wasLive = before.live
        before.entries = currentEntries
        before.live = currentlyLive
        if (old === currentEntries || currentEntries.isEmpty() || !wasLive || !currentlyLive || !userScrolledAway || jumping) return@SideEffect
        val oldest = old.firstNotNullOfOrNull { it.eventId } ?: return@SideEffect
        val byId = old.associateBy { it.id }
        // The list isn't laid out again yet, so this is still what you were looking at
        val seen = listState.layoutInfo.visibleItemsInfo.mapNotNull { byId[it.key]?.eventId }
        val place = seen.getOrNull(seen.size / 2) ?: return@SideEffect
        if (currentEntries.any { it.shows(oldest) || it.shows(place) }) return@SideEffect
        placeLost = true
        jumping = true
        scope.launch {
            try {
                if (jump(place, isReturn = true)) placeLost = false
            } finally {
                jumping = false
            }
        }
    }
    val unreadLine by remember(timeline) {
        derivedStateOf { unreadEventId?.let { id -> timeline.entries.firstOrNull { it.shows(id) } }?.let { listIndex(it.id) } }
    }
    LaunchedEffect(listState) {
        snapshotFlow {
            val line = unreadLine
            val oldest = listState.layoutInfo.visibleItemsInfo.lastOrNull()
            val top = listState.layoutInfo.viewportEndOffset
            !opening && !jumping && line != null && oldest != null &&
                (oldest.index > line || oldest.index == line && oldest.offset + oldest.size <= top)
        }.collect { if (it) unreadSeen = true }
    }
    var previousLastId by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(timeline.entries.lastOrNull()?.id) {
        val previous = previousLastId
        previousLastId = timeline.entries.lastOrNull()?.id
        if (timeline.entries.isEmpty() || !positioned) return@LaunchedEffect
        if (!timeline.isLive) {
            // Compose keeps the scroll position by key, except when anchored at the bottom spacer
            if (listState.firstVisibleItemIndex == 0) previous?.let(::listIndex)?.let { listState.scrollToItem(it) }
            return@LaunchedEffect
        }
        // Unless you scrolled up to read, follow new messages; your own always bring you back down
        if (!userScrolledAway || timeline.entries.lastOrNull()?.isOwn == true) {
            newWhileAway = 0
            scrollToNewest()
        } else {
            newWhileAway += 1
        }
    }
    LaunchedEffect(listState) {
        var dragStartGap: Float? = null
        snapshotFlow { listOf(bottomGap, if (isDragged) 1f else 0f, if (listState.isScrollInProgress) 1f else 0f) }.collect {
            val scrolling = isDragged || listState.isScrollInProgress
            if (isDragged && dragStartGap == null) dragStartGap = bottomGap
            if (isDragged) placeLost = false
            if (!scrolling) dragStartGap = null
            farFromBottom = bottomGap > viewport
            if (isAtBottom || (!scrolling && bottomGap < 150 * density.density)) {
                newWhileAway = 0
                userScrolledAway = false
            } else if (scrolling) {
                val start = dragStartGap
                if (start != null && bottomGap - start > 150 * density.density) userScrolledAway = true
            }
            // Load history only while you're scrolling up to it (or the chat is too short to scroll)
            if (positioned && nearTop && (scrolling || !fillsScreen)) loadOlder()
            if (isAtBottom && !timeline.isLive) loadNewer()
        }
    }
    LaunchedEffect(positioned, fillsScreen, timeline.reachedStart) {
        if (positioned && !fillsScreen && !timeline.reachedStart && nearTop) loadOlder()
    }

    val actions = MessageActions(
        reply = {
            replyTo = it
            editing = null
        },
        react = { key, entry -> scope.launch { timeline.toggleReaction(key, entry) } },
        moreReactions = { reactingTo = it },
        showReactions = { reactionDetailsId = it.id },
        edit = {
            editing = it
            replyTo = null
        },
        delete = { deleting = it },
        vote = { answer, entry -> scope.launch { timeline.vote(answer, entry) } },
        endPoll = { entry -> scope.launch { timeline.endPoll(entry) } },
        roomId = room.id,
        openProfile = { profileUserId = it },
        jump = { eventId ->
            if (threadRoot == null) {
                notifier.eventToFocus = room.id to eventId
            } else {
                scope.launch {
                    if (timeline.isOutsideThread(eventId)) {
                        onBack()
                        notifier.eventToFocus = room.id to eventId
                    } else {
                        jump(eventId)
                    }
                }
            }
        },
        openRoomLink = { url -> RoomLinks.open(url, session.roomList, navigator, room.id) },
        pinnedIds = timeline.pinnedIds,
        canPin = canPin,
        canRedactOthers = canRedactOthers,
        canSendMessage = canSendMessage,
        canReact = canReact,
        canRedactOwn = canRedactOwn,
        togglePin = { entry -> scope.launch { timeline.togglePin(entry) } },
        report = { reporting = it },
        viewSource = { entry -> scope.launch { sourceText = timeline.source(entry) } },
        selectText = { selectingText = it },
        forward = { entry -> if (entry.eventId != null) forwarding = entry },
        editHistory = { entry ->
            val eventId = entry.eventId
            if (eventId != null) {
                scope.launch {
                    runCatching { client.editHistory(room.id, eventId) }
                        .onSuccess { editHistory = it }
                        .onFailure { CopyToast.show(L10n.format("timeline.editHistoryFailed")) }
                }
            }
        },
        openThread = if (threadRoot != null) null else ({ entry -> entry.eventId?.let { navigator.push(Route.Thread(room.id, it)) } }),
        linkPreviews = linkPreviews,
        retry = { timeline.retrySending() },
    )

    fun startCall(video: Boolean) {
        calls.showCallScreen = true
        if (calls.isInCall(room.id)) return
        calls.launchJoin(room, session, if (video) "video" else "audio", ring = true)
    }

    val joinCall: (() -> Unit)? = if (room.inCall || calls.isInCall(room.id)) {
        null
    } else {
        {
            if (!room.isVoice) calls.showCallScreen = true
            calls.launchJoin(room, session, intent = "audio")
        }
    }

    var threadUnreads by remember(room.id) { mutableStateOf(emptyMap<String, ThreadUnread>()) }
    val threadSignature = timeline.entries.mapNotNull { e -> e.thread?.let { "${e.id}|${it.replies}|${it.latestEventId}" } } +
        listOf("${room.unreadMessages}|${room.unreadMentions}|${room.unreadThreads}|${room.lastActivity}|$showThreads")
    suspend fun loadThreadUnreads() {
        runCatching { client.threadUnreads(room.id) }.onSuccess { list -> threadUnreads = list.associateBy { it.rootEventId } }
    }
    fun markThreadRead(root: String) {
        scope.launch {
            runCatching { client.timelineOf(room.id, TimelineKind.Thread(root)).markAsRead(!prefs.sendReadReceipts) }
            loadThreadUnreads()
        }
    }
    LaunchedEffect(threadSignature) {
        if (threadRoot == null) loadThreadUnreads()
    }
    val viewerActions = MediaViewerActions(
        reply = actions.reply.takeIf { canSendMessage },
        react = actions.react.takeIf { canReact },
        moreReactions = actions.moreReactions.takeIf { canReact },
        forward = actions.forward,
        showInChat = if (threadRoot == null) { entry -> entry.eventId?.let { notifier.eventToFocus = room.id to it } } else null,
        openAllMedia = { showMedia = true },
    )
    CompositionLocalProvider(LocalThreadUnreads provides threadUnreads, LocalMediaViewerActions provides viewerActions, LocalMediaTimeline provides timeline, LocalAudioPlaybacks provides audioPlaybacks) {
    val composerOverlay = remember { ComposerOverlay() }
    Box(Modifier.fillMaxSize()) {
    ChatBackground(Modifier.matchParentSize())
    Column(Modifier.fillMaxSize()) {
        RoomTopBar(room, onBack, onShowSettings = { showSettings = true }, onCall = ::startCall,
            inCall = room.inCall || calls.isInCall(room.id),
            inThread = threadRoot != null, threadTitle = timeline.entries.firstNotNullOfOrNull { it.threadTitle }, onShowThreads = { showThreads = true },
            threadsUnread = threadUnreads.values.fold(UnreadState()) { s, t -> s + UnreadState(t.unread > 0, t.mentions.toInt()) })
        Box(Modifier.weight(1f).fillMaxWidth()) {
            LazyColumn(
                Modifier.fillMaxSize().alpha(if (positioned && opening) 0f else 1f),
                state = listState,
                reverseLayout = true,
                contentPadding = PaddingValues(top = WZ.Space.space4, bottom = WZ.Space.space4),
            ) {
                item(key = BOTTOM_ID) { Spacer(Modifier.height(0.dp)) }
                items(shownEntries.asReversed(), key = { it.id }) { entry ->
                    val highlight by animateColorAsState(
                        if (highlightedId == entry.id) theme.accent.copy(alpha = 0.18f) else Color.Transparent,
                        tween(if (highlightedId == entry.id) WZ.MotionDuration.normal else 600),
                        label = "highlight",
                    )
                    Column(Modifier.fillMaxWidth()) {
                        if (unreadEventId?.let(entry::shows) == true) {
                            NewMessagesDivider {
                                unreadEventId = null
                                unreadSeen = true
                            }
                        }
                        val summary = entry.memberSummary?.takeIf { entry.memberGroup == entry.id }
                        val expanded = summary == null || entry.id in expandedGroups
                        if (summary != null) {
                            MemberSummaryRow(summary, expanded) {
                                expandedGroups = if (expanded) expandedGroups - entry.id else expandedGroups + entry.id
                            }
                        }
                        if (expanded) {
                            Box(Modifier.background(highlight)) {
                                TimelineRow(entry, actions, room.isDirect, joinCall)
                            }
                        }
                    }
                }
                item(key = TOP_ID) {
                    if (timeline.reachedStart && threadRoot != null) {
                        Spacer(Modifier.height(0.dp))
                    } else if (timeline.reachedStart) {
                        TimelineStart(room, predecessorRoom) { navigator.openRoom(it) }
                    } else {
                        // Skeleton rows; history loads as they scroll into view
                        TimelinePlaceholder()
                    }
                }
            }
            val callElsewhere = room.inCallElsewhere || room.callParticipants.any { it != session.userId }
            val showsCallBar = threadRoot == null && !calls.isInCall(room.id) && !room.inCall && callElsewhere
            val showsUnreadBar = positioned && !opening && !jumping && !unreadSeen && timeline.unreadStart != null
            Column(Modifier.align(Alignment.TopCenter), horizontalAlignment = Alignment.CenterHorizontally) {
                if (showsCallBar) {
                    JoinCallBar(room, Modifier.padding(top = WZ.Space.space3))
                }
                androidx.compose.animation.AnimatedVisibility(
                    showsUnreadBar,
                    enter = slideInVertically { -it } + fadeIn(),
                    exit = slideOutVertically { -it } + fadeOut(),
                ) {
                    UnreadBar(
                        timeline.unreadStart,
                        onJump = { scope.launch { jumpToUnread() } },
                        onDismiss = {
                            unreadSeen = true
                            scope.launch { session.roomList?.markAsRead(listOf(room)) }
                        },
                    )
                }
                // Three bars at once would be too much
                if (!showsCallBar || !showsUnreadBar) FloatingDate(listState, shownEntries)
            }
            androidx.compose.animation.AnimatedVisibility(
                !isAtBottom && (!timeline.isLive || (userScrolledAway && (farFromBottom || newWhileAway > 0))),
                Modifier.align(Alignment.BottomEnd).padding(end = WZ.Space.space5, bottom = WZ.Space.space4),
                enter = scaleIn(initialScale = 0.6f) + fadeIn(),
                exit = scaleOut(targetScale = 0.6f) + fadeOut(),
            ) {
                JumpToNewestButton(newWhileAway) {
                    newWhileAway = 0
                    userScrolledAway = false
                    placeLost = false
                    scope.launch {
                        timeline.goLive()
                        scrollToNewest()
                    }
                }
            }
            ComposerSuggestions(
                composerOverlay,
                room,
                Modifier.align(Alignment.BottomCenter).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space2),
            )
        }
        Column(
            Modifier
                .fillMaxWidth()
                .background(theme.bgSecondary)
                .padding(bottom = LocalBottomBarInset.current)
                .then(if (replacementRoom != null || !canSendMessage) Modifier.navigationBarsPadding().imePadding() else Modifier),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
        ) {
            if (threadRoot != null && timeline.reachedStart && timeline.entries.count { it.isContent } <= 1) {
                Text(
                    tr("timeline.threadEmpty"),
                    Modifier.fillMaxWidth(),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                    textAlign = TextAlign.Center,
                )
            }
            if (threadRoot == null && calls.isInCall) {
                CallBar(
                    onClick = {
                        val callRoom = calls.room
                        if (callRoom?.isVoice == true) navigator.openRoom(callRoom.id) else calls.showCallScreen = true
                    },
                    modifier = Modifier.padding(horizontal = WZ.Space.space5),
                )
            }
            org.wizardchat.android.ui.composer.IdentityWarning(room.id, client, room.isEncrypted)
            if (LocalSession.current.connectionLost) {
                OfflineStatus()
            } else if (prefs.typingIndicators && timeline.typingNames.isNotEmpty()) {
                TypingIndicator(timeline.typingNames, timeline.typingIds)
            }
            val replacement = replacementRoom
            if (replacement != null) {
                TombstoneBar(room.id, replacement, client) { navigator.openRoom(it) }
            } else if (!canSendMessage) {
                ComposerBlocked()
            } else {
                ComposerView(
                    timeline = timeline,
                    room = room,
                    replyTo = replyTo,
                    onReplyToChange = { replyTo = it },
                    editing = editing,
                    onEditingChange = { editing = it },
                    onTyping = { typing -> if (prefs.typingIndicators) timeline.setTyping(typing) },
                    threadRoot = threadRoot,
                    overlay = composerOverlay,
                )
            }
        }
    }
    }
    }

    val mediaReply: (ChatEntry) -> Unit = { entry ->
        showMedia = false
        showSettings = false
        actions.reply(entry)
    }
    val mediaShowInChat: (ChatEntry) -> Unit = { entry ->
        showMedia = false
        showSettings = false
        entry.eventId?.let { notifier.eventToFocus = room.id to it }
    }
    if (showMedia) {
        FullScreenDialog({ showMedia = false }) {
            val window = (LocalView.current.parent as? DialogWindowProvider)?.window
            val lightBars = !theme.isDark
            LaunchedEffect(window, lightBars) {
                window?.let { WindowCompat.getInsetsController(it, it.decorView).isAppearanceLightStatusBars = lightBars }
            }
            RoomMediaScreen(
                room,
                client,
                onReply = if (canSendMessage) mediaReply else null,
                onShowInChat = if (threadRoot == null) mediaShowInChat else null,
            ) { showMedia = false }
        }
    }
    if (showSettings) {
        RoomSettingsSheet(
            room,
            client,
            onDismiss = {
                showSettings = false
                scope.launch { timeline.loadPinned() }
            },
            onJump = { eventId ->
                showSettings = false
                scope.launch { timeline.loadPinned() }
                notifier.eventToFocus = room.id to eventId
            },
            onMediaReply = if (canSendMessage) mediaReply else null,
        )
    }
    if (showThreads) {
        ThreadListSheet(room, client, threadUnreads, onDismiss = { showThreads = false }, onMarkRead = ::markThreadRead) { root ->
            showThreads = false
            navigator.push(Route.Thread(room.id, root))
        }
    }
    sourceText?.let { SourceSheet(it) { sourceText = null } }
    selectingText?.let { SelectTextSheet(it) { selectingText = null } }
    editHistory?.let { EditHistorySheet(it) { editHistory = null } }
    forwarding?.let { entry -> ForwardSheet(room.id, entry.eventId.orEmpty(), entry.summary) { forwarding = null } }
    deleting?.let { entry ->
        ConfirmDialog(
            title = tr("timeline.deleteMessage"),
            confirmLabel = tr("common.delete"),
            onConfirm = { scope.launch { timeline.redact(entry) } },
            onDismiss = { deleting = null },
            message = tr("timeline.deleteMessageConfirm"),
        )
    }
    reporting?.let { entry -> ReportDialog(onDismiss = { reporting = null }) { reason ->
        scope.launch { if (timeline.reportMessage(entry, reason)) CopyToast.show(L10n.format("timeline.reported")) }
    } }
    profileUserId?.let { UserProfileSheet(it, room.id, onDismiss = { profileUserId = null }) }
    reactionDetailsId?.let { id ->
        val entry = timeline.entries.firstOrNull { it.id == id }
        if (entry == null || entry.reactions.isEmpty()) {
            LaunchedEffect(id) { reactionDetailsId = null }
        } else {
            ReactionDetailsSheet(
                reactions = entry.reactions,
                roomId = room.id,
                canReact = canReact,
                onToggle = { key -> scope.launch { timeline.toggleReaction(key, entry) } },
                onAdd = {
                    reactionDetailsId = null
                    reactingTo = entry
                },
                onDismiss = { reactionDetailsId = null },
            )
        }
    }
    reactingTo?.let { entry ->
        LaunchedEffect(entry.id) { reactionPacks.load(session, room.id) }
        MediaPicker(
            tab = MediaPickerTab.emoji,
            store = reactionPacks,
            onEmoji = { emoji, image -> scope.launch { timeline.toggleReaction(image?.url ?: emoji, entry) } },
            onSticker = {},
            onGif = {},
            onDismiss = { reactingTo = null },
            emojiOnly = true,
        )
    }
}

private const val BOTTOM_ID = "timeline-bottom"
private const val TOP_ID = "timeline-top"

@Composable
private fun RoomTopBar(
    room: RoomSummary,
    onBack: () -> Unit,
    onShowSettings: () -> Unit,
    onCall: (Boolean) -> Unit,
    inCall: Boolean,
    inThread: Boolean,
    threadTitle: String?,
    onShowThreads: () -> Unit,
    threadsUnread: UnreadState,
) {
    RoomHeader(
        room,
        onBack,
        onShowSettings = if (inThread) null else onShowSettings,
        title = { if (inThread) ThreadTitle(room, threadTitle) else RoomTitle(room) },
    ) {
        if (!inThread) {
            BarButton(
                "chat-dots", tr("timeline.threads"), onShowThreads, tint = theme.textPrimary,
                unread = threadsUnread,
            )
            var callMenu by remember { mutableStateOf(false) }
            BarButton("phone", tr("call.startCall"), { callMenu = true }, enabled = !inCall)
            if (callMenu) WizardActionSheet(
                { callMenu = false },
                listOf(
                    MenuItem(tr("timeline.voiceCall"), "phone") { onCall(false) },
                    MenuItem(tr("timeline.videoCall"), "video-camera") { onCall(true) },
                ),
            )
        }
    }
}

@Composable
internal fun RoomHeader(
    room: RoomSummary,
    onBack: () -> Unit,
    onShowSettings: (() -> Unit)?,
    title: @Composable () -> Unit = { RoomTitle(room) },
    actions: @Composable RowScope.() -> Unit,
) {
    val hint = tr("timeline.showsRoomSettingsMembers")
    Row(
        Modifier.fillMaxWidth().background(theme.bgSecondary).statusBarsPadding().height(WZ.Space.space12).padding(horizontal = WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (!LocalRoomBesideList.current) BarButton("arrow-left", tr("common.back"), onBack, tint = theme.textPrimary)
        Box(
            Modifier
                .weight(1f)
                .fillMaxHeight()
                .clickable(enabled = onShowSettings != null, onClick = { onShowSettings?.invoke() })
                .semantics { contentDescription = "${room.displayName}. $hint" }
                .padding(horizontal = WZ.Space.space4),
            contentAlignment = Alignment.CenterStart,
        ) {
            title()
        }
        Row(verticalAlignment = Alignment.CenterVertically, content = actions)
    }
}

@Composable
private fun ThreadTitle(room: RoomSummary, title: String?) {
    Column(horizontalAlignment = Alignment.Start) {
        Text(
            title ?: tr("timeline.threadPanel"),
            style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
            color = theme.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            room.displayName,
            style = wizardFont(WZ.FontSize.xs),
            color = theme.textMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
internal fun RoomTitle(room: RoomSummary, avatarSize: Dp = WZ.SizeIcon.xl) {
    val prefs = LocalPrefs.current
    Column(horizontalAlignment = Alignment.Start) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            if (prefs.showRoomAvatars || room.isDirect) {
                Avatar(room.displayName, room.avatarUrl, avatarSize, initial = !room.showsPerson, id = room.avatarId)
            }
            Text(
                room.title,
                style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
                fontStyle = if (room.isEmpty) FontStyle.Italic else null,
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun PersonaVia(entry: ChatEntry, scale: Float, modifier: Modifier) {
    val account = entry.personaAccountName ?: return
    val label = tr("timeline.personaViaLabel", entry.sender)
    Text(
        tr("timeline.personaVia", account),
        style = wizardFont(WZ.FontSize.xs * scale),
        color = theme.textMuted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier.semantics { contentDescription = label },
    )
}

private fun AnnotatedString.Builder.appendPersonaVia(via: String?, scale: Float, color: Color) {
    via ?: return
    append(" ")
    withStyle(SpanStyle(fontSize = WZ.FontSize.xs * scale, color = color)) { append(via) }
}

private class ShownBefore(var entries: List<ChatEntry> = emptyList(), var live: Boolean = true)

@Composable
private fun NewMessagesDivider(onDismiss: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        HorizontalDivider(Modifier.weight(1f), thickness = 1.dp, color = theme.accent)
        Text(
            tr("timeline.unreadMessages").uppercase(),
            style = wizardFont(WZ.FontSize.xs, FontWeight.Bold).copy(letterSpacing = 0.4.sp),
            color = theme.accent,
            maxLines = 1,
        )
        HorizontalDivider(Modifier.weight(1f), thickness = 1.dp, color = theme.accent)
        Box(
            Modifier
                .size(16.dp)
                .clip(CircleShape)
                .background(theme.accent.copy(alpha = 0.8f))
                .clickable(onClick = onDismiss)
                .semantics { contentDescription = L10n.format("common.dismiss") },
            contentAlignment = Alignment.Center,
        ) {
            PhIcon("x", PhWeight.bold, size = 9.dp, tint = Color.White)
        }
    }
}

@Composable
private fun UnreadBar(start: UnreadStart?, onJump: () -> Unit, onDismiss: () -> Unit) {
    val count = start?.count?.toInt() ?: 0
    val jumpLabel = tr("timeline.jumpToUnread")
    val markRead = tr("common.markRead")
    Row(
        Modifier
            .padding(WZ.Space.space3)
            .shadow(4.dp, CircleShape)
            .clip(CircleShape)
            .background(theme.accent)
            .height(WZ.Space.space10),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .fillMaxHeight()
                .clickable(onClickLabel = jumpLabel, onClick = onJump)
                .padding(start = WZ.Space.space6, end = WZ.Space.space3),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon("arrow-up", size = WZ.SizeIcon.xs, tint = theme.textOnAccent)
            Text(
                when {
                    count == 0 -> tr("timeline.unreadMessages")
                    start?.more == true -> L10n.format("timeline.newMessagesOver", count)
                    else -> L10n.plural("timeline.newMessages", count, count)
                },
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textOnAccent,
                maxLines = 1,
            )
        }
        Box(
            Modifier
                .size(WZ.Space.space10)
                .clickable(onClick = onDismiss)
                .semantics { contentDescription = markRead },
            contentAlignment = Alignment.Center,
        ) {
            PhIcon("x", size = WZ.SizeIcon.xs, tint = theme.textOnAccent)
        }
    }
}

@Composable
private fun dayText(day: Instant, weekday: Boolean = false): String = when {
    Formats.isToday(day) -> tr("timeline.dateToday")
    Formats.isYesterday(day) -> tr("timeline.dateYesterday")
    else -> Formats.longDate(day, weekday)
}

/** The day of the messages at the top, shown while you scroll */
@Composable
private fun FloatingDate(listState: LazyListState, entries: List<ChatEntry>) {
    val isDragged by listState.interactionSource.collectIsDraggedAsState()
    var scrolling by remember { mutableStateOf(false) }
    var bottom by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(listState) {
        snapshotFlow { isDragged to listState.isScrollInProgress }.collectLatest { (dragged, inProgress) ->
            if (dragged) {
                scrolling = true
            } else if (!inProgress) {
                delay(1000)
                scrolling = false
            }
        }
    }
    // What's behind the date doesn't count, so a date line passing it shows the same day
    val day by remember(listState, entries) {
        derivedStateOf {
            val info = listState.layoutInfo
            info.visibleItemsInfo.asReversed().firstNotNullOfOrNull { item ->
                entries.getOrNull(entries.size - item.index)?.takeIf { info.viewportEndOffset - item.offset > bottom }
            }?.timestamp
        }
    }
    var shownDay by remember { mutableStateOf<Instant?>(null) }
    day?.let { shownDay = it }
    Box(
        Modifier
            .padding(vertical = WZ.Space.space3)
            .onGloballyPositioned { bottom = it.positionInParent().y + it.size.height }
            .clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        Text(" ", Modifier.padding(vertical = WZ.Space.space2), style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold))
        androidx.compose.animation.AnimatedVisibility(
            scrolling && shownDay != null && (listState.canScrollForward || listState.canScrollBackward),
            Modifier.matchParentSize().wrapContentSize(unbounded = true),
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            Text(
                shownDay?.let { dayText(it, weekday = true) }.orEmpty(),
                // Fading cuts off everything outside the bounds, so the shadow needs room
                Modifier.padding(WZ.Space.space6).floatingGlass().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space2),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun JumpToNewestButton(newCount: Int, onClick: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(newCount) { if (newCount > 0) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
    val label = if (newCount > 0) L10n.format("timeline.jumpToNewestNew", newCount) else tr("timeline.jumpToNewest")
    Box(Modifier.padding(top = WZ.Space.space4)) {
        Box(
            Modifier
                .size(WZ.Space.space10)
                .shadow(4.dp, CircleShape)
                .clip(CircleShape)
                .background(theme.accent)
                .clickable(onClick = onClick)
                .semantics { contentDescription = label },
            contentAlignment = Alignment.Center,
        ) {
            PhIcon("caret-down", size = WZ.SizeIcon.sm, tint = theme.textOnAccent)
        }
        if (newCount > 0) {
            Text(
                if (newCount > 99) "99+" else "$newCount",
                Modifier
                    .align(Alignment.TopCenter)
                    .offset(y = -WZ.Space.space4)
                    .defaultMinSize(minWidth = WZ.Space.space7, minHeight = WZ.Space.space7)
                    .background(theme.textOnAccent, CircleShape)
                    .padding(horizontal = WZ.Space.space2, vertical = WZ.Space.space1),
                style = wizardFont(WZ.FontSize.xs, FontWeight.Bold),
                color = theme.accent,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun TimelinePlaceholder() {
    val transition = rememberInfiniteTransition(label = "placeholder")
    val pulse by transition.animateFloat(0.5f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "pulse")
    val label = tr("timeline.loadingOlderMessages")
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space5)
            .alpha(pulse)
            .semantics { contentDescription = label },
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
    ) {
        PlaceholderRow(0.55f, 0.35f)
        PlaceholderRow(0.7f, 0.5f)
        PlaceholderRow(0.45f, 0.6f)
    }
}

@Composable
private fun PlaceholderRow(first: Float, second: Float) {
    Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5)) {
        Box(Modifier.size(WZ.Space.space9).background(theme.fill, CircleShape))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
            Box(Modifier.fillMaxWidth(first).height(WZ.Space.space5).background(theme.fill, CircleShape))
            Box(Modifier.fillMaxWidth(second).height(WZ.Space.space5).background(theme.fill, CircleShape))
        }
    }
}

@Composable
private fun TimelineStart(room: RoomSummary, predecessorRoom: String?, onOpenRoom: (String) -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (predecessorRoom != null) {
            val accent = theme.accent
            Text(
                buildAnnotatedString {
                    append(tr("timeline.roomUpgradedFrom"))
                    append(" ")
                    withLink(LinkAnnotation.Clickable("previous-room", TextLinkStyles(SpanStyle(color = accent, fontWeight = FontWeight.SemiBold))) { onOpenRoom(predecessorRoom) }) {
                        append(tr("timeline.viewOldRoom"))
                    }
                },
                Modifier.fillMaxWidth().padding(start = systemRowStart(), end = WZ.Space.space4, top = WZ.Space.space4),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                textAlign = if (centersSystemRows()) TextAlign.Center else null,
            )
        }
        Column(
            Modifier.fillMaxWidth().padding(start = WZ.Space.space6, end = WZ.Space.space6, top = WZ.Space.space9, bottom = WZ.Space.space5),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
        ) {
            Avatar(room.displayName, room.avatarUrl, WZ.SizeAvatar.xl, modifier = Modifier.padding(bottom = WZ.Space.space2), initial = !room.showsPerson, id = room.avatarId)
            Text(
                room.title,
                style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold),
                fontStyle = if (room.isEmpty) FontStyle.Italic else null,
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
            )
            Text(tr("timeline.thisIsTheStart"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TimelineRow(entry: ChatEntry, actions: MessageActions, isPrivateRoom: Boolean, joinCall: (() -> Unit)?) {
    when (val kind = entry.kind) {
        is ChatEntry.Kind.DateDivider -> Row(
            Modifier.fillMaxWidth().padding(start = WZ.Space.space6, end = WZ.Space.space6, top = WZ.Space.space6, bottom = WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
        ) {
            HorizontalDivider(Modifier.weight(1f), thickness = 1.dp, color = theme.border)
            Text(
                dayText(kind.date),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.textMuted,
                maxLines = 1,
            )
            HorizontalDivider(Modifier.weight(1f), thickness = 1.dp, color = theme.border)
        }
        is ChatEntry.Kind.System -> InlineAvatarText(
            buildAnnotatedString {
                append(kind.text)
                kind.links.forEach { link ->
                    addLink(
                        LinkAnnotation.Clickable("profile", TextLinkStyles(SpanStyle(color = theme.textMuted, textDecoration = TextDecoration.None))) {
                            actions.openProfile(link.userId)
                        },
                        link.start,
                        link.end,
                    )
                }
            },
            listOfNotNull(kind.userId?.let { InlineAvatar(kind.name ?: it, kind.avatarUrl, it) }),
            Modifier
                .fillMaxWidth()
                .then(
                    if (LocalPrefs.current.developerMode && entry.eventId != null) {
                        Modifier.combinedClickable(onLongClick = { actions.viewSource(entry) }, onClick = {})
                    } else {
                        Modifier
                    },
                )
                .padding(start = systemRowStart(), end = WZ.Space.space6, top = WZ.Space.space1, bottom = WZ.Space.space1),
            onAvatarClick = actions.openProfile,
        )
        is ChatEntry.Kind.Call -> CallRow(kind.call, actions.roomId, joinCall, actions.openProfile)
        else -> MessageRow(entry, actions, isPrivateRoom)
    }
}

private fun callDuration(milliseconds: Long): String {
    val minutes = Math.round(milliseconds / 60_000.0).toInt()
    return when {
        minutes < 1 -> L10n.format("call.event.fewSeconds")
        minutes < 60 -> L10n.plural("call.event.minutes", minutes, minutes)
        else -> Math.round(minutes / 60.0).toInt().let { L10n.plural("call.event.hours", it, it) }
    }
}

@Composable
private fun CallRow(call: CallHistoryView, roomId: String, joinCall: (() -> Unit)?, openProfile: (String) -> Unit) {
    val me = LocalSession.current.userId
    val profile = rememberMemberProfile(call.startedBy, roomId)
    val name = profile.name ?: call.participants.firstOrNull { it.userId == call.startedBy }?.displayName ?: call.startedBy
    val mine = call.startedBy == me
    val answered = call.outcome == CallOutcome.ongoing || call.outcome == CallOutcome.ended
    val endedAt = call.endedAt
    val line = when (call.outcome) {
        CallOutcome.ongoing -> if (mine) tr("call.event.startedYou") else tr("call.event.started", name)
        CallOutcome.ended -> if (call.partial || endedAt == null) {
            if (mine) tr("call.event.startedYou") else tr("call.event.started", name)
        } else {
            val duration = callDuration(endedAt - call.startedAt)
            if (mine) tr("call.event.lastedYou", duration) else tr("call.event.lasted", name, duration)
        }
        CallOutcome.missed -> tr("call.event.missedFrom", name)
        CallOutcome.declined -> when {
            mine -> tr("call.event.declinedYours")
            me != null && me in call.declinedBy -> tr("call.event.declinedByYou", name)
            else -> tr("call.event.declinedOther", name)
        }
        CallOutcome.unanswered -> if (mine) tr("call.event.unansweredYours") else tr("call.event.unansweredOther", name)
    }.replace(Regex("</?name>"), "")
    val text = buildAnnotatedString {
        appendInlineContent("icon", " ")
        append("  ")
        val start = if (mine) -1 else line.indexOf(name)
        if (start < 0) {
            append(line)
        } else {
            append(line.substring(0, start))
            val link = LinkAnnotation.Clickable(
                "profile",
                TextLinkStyles(SpanStyle(color = theme.textMuted, textDecoration = TextDecoration.None)),
            ) { openProfile(call.startedBy) }
            withLink(link) { append(name) }
            append(line.substring(start + name.length))
        }
        withStyle(SpanStyle(fontSize = WZ.FontSize.xs.value.sp)) {
            append("  ")
            append(Formats.time(Instant.ofEpochMilli(call.startedAt)).replace(' ', '\u00A0'))
        }
    }
    val iconSize = with(LocalDensity.current) { WZ.SizeIcon.sm.toSp() }
    val centered = centersSystemRows()
    Row(
        Modifier.fillMaxWidth().padding(start = systemRowStart(), end = WZ.Space.space6, top = WZ.Space.space1, bottom = WZ.Space.space1),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3, if (centered) Alignment.CenterHorizontally else Alignment.Start),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text,
            Modifier.weight(1f, fill = !centered),
            style = wizardFont(WZ.FontSize.sm),
            color = theme.textMuted,
            textAlign = if (centered) TextAlign.Center else null,
            inlineContent = mapOf(
                "icon" to InlineTextContent(Placeholder(iconSize, iconSize, PlaceholderVerticalAlign.TextCenter)) {
                    PhIcon(
                        if (!answered) "phone-x" else if (call.video) "video-camera" else "phone",
                        if (answered) PhWeight.fill else PhWeight.regular,
                        size = WZ.SizeIcon.sm,
                        tint = if (answered) theme.success else theme.danger,
                    )
                },
            ),
        )
        if (call.outcome == CallOutcome.ongoing && joinCall != null) {
            Text(
                tr("common.join"),
                Modifier
                    .clip(CircleShape)
                    .background(theme.accent)
                    .clickable(onClick = joinCall)
                    .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space2),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.textOnAccent,
                maxLines = 1,
            )
        }
    }
}

/** One message: avatar, name and time, content, link preview, reactions and read receipts */
/** Messages in a list outside the chat: no bubbles, and the date next to the time */
internal val LocalMessageInList = compositionLocalOf { false }

@Composable
private fun messageLayout() = if (LocalMessageInList.current) MessageLayout.modern else LocalPrefs.current.messageLayout

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MessageRow(entry: ChatEntry, actions: MessageActions? = null, isPrivateRoom: Boolean = true, modifier: Modifier = Modifier) {
    val prefs = LocalPrefs.current
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val scale = prefs.chatScale
    val spacing = prefs.chatSpacing
    val isCompact = messageLayout() == MessageLayout.compact
    val alignRight = messageLayout() == MessageLayout.classic && entry.isOwn && prefs.alignOwnRight
    var showFailed by remember { mutableStateOf(false) }
    var showMenu by remember { mutableStateOf(false) }
    var menuEntry by remember { mutableStateOf<ChatEntry?>(null) }
    var menuLink by remember { mutableStateOf<String?>(null) }
    var swipe by remember { mutableFloatStateOf(0f) }
    val replyThreshold = 64f
    val animatedSwipe by animateFloatAsState(swipe, spring(), label = "swipe")
    val isText = entry.kind is ChatEntry.Kind.Message || entry.kind is ChatEntry.Kind.Redacted || entry.kind is ChatEntry.Kind.Undecryptable
    // Only timeline rows have the menu
    val longPress: (() -> Unit)? = if (actions != null && entry.isContent && entry.allowsActions) {
        {
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            menuEntry = null
            menuLink = null
            showMenu = true
        }
    } else {
        null
    }
    val galleryLongPress: ((ChatEntry) -> Unit)? = longPress?.let {
        { image ->
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            menuEntry = image
            menuLink = null
            showMenu = true
        }
    }
    val linkLongPress: ((String) -> Unit)? = longPress?.let {
        { link ->
            it()
            menuLink = link
        }
    }
    val openProfile: Modifier = if (actions == null) Modifier else Modifier.clickable { actions.openProfile(entry.sender) }
    val canSwipe = actions?.canSendMessage == true && entry.canBeRepliedTo && entry.itemKey != null
    val swipesLeft = org.wizardchat.android.ui.home.LocalReplySwipesLeft.current
    var crossed by remember { mutableStateOf(false) }
    var touched by remember { mutableStateOf(false) }
    val pressed = touched || showMenu
    // The delay keeps taps and scrolling from growing the message
    val growth = animateFloatAsState(
        if (pressed) 1.05f else 1f,
        tween(WZ.MotionDuration.normal, delayMillis = if (touched) WZ.MotionDuration.normal else 0),
        label = "growth",
    )

    CompositionLocalProvider(
        LocalMessageLongPress provides longPress,
        LocalGalleryLongPress provides galleryLongPress,
        LocalLinkLongPress provides linkLongPress,
    ) {
        Box(modifier.fillMaxWidth()) {
            if (animatedSwipe > 8f) {
                Box(
                    Modifier
                        .align(if (swipesLeft) Alignment.CenterEnd else Alignment.CenterStart)
                        .padding(horizontal = WZ.Space.space5)
                        .size(WZ.Space.space9)
                        .scale(minOf(animatedSwipe / replyThreshold, 1f))
                        .background(theme.fill, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    PhIcon(
                        "arrow-bend-up-left",
                        size = WZ.SizeIcon.sm,
                        tint = if (animatedSwipe >= replyThreshold) theme.accent else theme.textMuted,
                    )
                }
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .offset { IntOffset((animatedSwipe * density.density * if (swipesLeft) -1 else 1).roundToInt(), 0) }
                    .then(
                        if (canSwipe) {
                            Modifier.railPan(
                                canBegin = { dx -> (dx < 0) == swipesLeft && !RoomSwipe.claims(dx) },
                                onStart = {},
                                onDrag = { delta ->
                                    val dx = delta / density.density * if (swipesLeft) -1 else 1
                                    swipe = (swipe + dx * 0.6f).coerceIn(0f, replyThreshold + 20f)
                                    val over = swipe >= replyThreshold
                                    if (over && !crossed) haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                    crossed = over
                                },
                                onEnd = {
                                    if (swipe >= replyThreshold) actions?.reply?.invoke(entry)
                                    swipe = 0f
                                    crossed = false
                                },
                            )
                        } else {
                            Modifier
                        },
                    )
                    .pointerInput(longPress != null) {
                        if (longPress == null) return@pointerInput
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                            // The list consumes a touch that stops it
                            if (down.isConsumed) return@awaitEachGesture
                            touched = true
                            try {
                                do {
                                    val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
                                } while (change?.pressed == true && (change.position - down.position).getDistance() <= viewConfiguration.touchSlop / 2)
                            } finally {
                                touched = false
                            }
                        }
                    }
                    .then(
                        // Even disabled, it would take taps from a list that opens the message
                        if (actions == null) {
                            Modifier
                        } else {
                            Modifier.combinedClickable(
                                interactionSource = null,
                                indication = null,
                                enabled = longPress != null,
                                onLongClick = longPress,
                                onClick = {},
                            )
                        },
                    )
                    .padding(horizontal = WZ.Space.space6)
                    .padding(
                        top = (if (entry.isGrouped || isCompact) 1 else 6).dp * spacing,
                        bottom = (if (entry.isGrouped || isCompact) 1 else 2).dp * spacing,
                    ),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                if (!isCompact && (entry.isGrouped || alignRight)) {
                    Spacer(Modifier.width(WZ.SizeAvatar.md))
                } else if (!isCompact) {
                    Avatar(
                        entry.senderName,
                        entry.senderAvatarUrl,
                        WZ.SizeAvatar.md,
                        modifier = Modifier.padding(top = WZ.Space.space1).then(openProfile),
                        id = entry.colorId,
                    )
                }
                val receiptRoomId = actions?.roomId?.takeIf { entry.readBy.isNotEmpty() }
                Column(Modifier.weight(1f)) {
                    Column(
                        Modifier.fillMaxWidth().padding(end = WZ.Space.space5),
                        horizontalAlignment = if (alignRight) Alignment.End else Alignment.Start,
                    ) {
                        if (isCompact) {
                            if (entry.kind !is ChatEntry.Kind.Message) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                                    Text(Formats.time(entry.timestamp), style = wizardFont(WZ.FontSize.xs * scale), color = theme.textMuted)
                                    SenderName(
                                        entry.senderName,
                                        entry.sender,
                                        wizardFont(WZ.FontSize.md * scale, FontWeight.SemiBold),
                                        openProfile,
                                        sender = senderStyle(entry.sender, colorId = entry.colorId),
                                    )
                                    PersonaVia(entry, scale, openProfile)
                                }
                            }
                        } else if (!entry.isGrouped) {
                            Row(
                                Modifier.padding(bottom = WZ.Space.space1),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                            ) {
                                if (!alignRight) {
                                    SenderName(
                                        entry.senderName,
                                        entry.sender,
                                        wizardFont(WZ.FontSize.md * scale, FontWeight.SemiBold),
                                        Modifier.weight(1f, fill = false).then(openProfile),
                                        sender = senderStyle(entry.sender, colorId = entry.colorId),
                                    )
                                    PersonaVia(entry, scale, openProfile)
                                }
                                Text(
                                    if (LocalMessageInList.current) Formats.abbreviatedDateTime(entry.timestamp) else Formats.time(entry.timestamp),
                                    style = wizardFont(WZ.FontSize.sm * scale),
                                    color = theme.textMuted,
                                    maxLines = 1,
                                )
                                val eventId = entry.eventId
                                if (eventId != null && actions?.pinnedIds?.contains(eventId) == true) {
                                    PhIcon(
                                        "push-pin",
                                        size = WZ.SizeIcon.xs * scale,
                                        tint = theme.textMuted,
                                        contentDescription = tr("timeline.pinned"),
                                    )
                                }
                            }
                        }
                        entry.replyTo?.let { quote ->
                            val jump = if (actions != null && quote.eventId.isNotEmpty()) {
                                Modifier.messageTap { actions.jump(quote.eventId) }
                            } else {
                                Modifier
                            }
                            ReplyQuoteView(quote, isPrivateRoom, jump)
                        }
                        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                            val sending = entry.isSending && !entry.sendFailed
                            Box(
                                Modifier
                                    .weight(1f, fill = false)
                                    .graphicsLayer {
                                        scaleX = growth.value
                                        scaleY = growth.value
                                    }
                                    .alpha(if (sending && !entry.showsUpload) 0.5f else 1f),
                                contentAlignment = Alignment.Center,
                            ) {
                                ForwardedFrame(entry.isForwarded && entry.allowsActions) {
                                    MessageContent(entry, actions, isPrivateRoom, isText)
                                }
                            }
                            if (entry.sendFailed) {
                                Box {
                                    Box(Modifier.clip(CircleShape).clickable { showFailed = true }) {
                                        PhIcon("warning-circle", size = WZ.SizeIcon.md, tint = theme.danger, contentDescription = tr("timeline.notSent"))
                                    }
                                    if (showFailed) WizardActionSheet(
                                        { showFailed = false },
                                        listOf(
                                            MenuItem(tr("composer.voice.retry"), "arrow-counter-clockwise") { actions?.retry?.invoke() },
                                            MenuItem(tr("common.delete"), "trash", destructive = true) { actions?.delete?.invoke(entry) },
                                        ),
                                    ) { ActionSheetHeader(tr("timeline.notSentTitle")) }
                                }
                            }
                        }
                        val loader = actions?.linkPreviews
                        val body = (entry.kind as? ChatEntry.Kind.Message)?.body
                        if (body != null) {
                            LinkPreviewPick.pick(LocalPrefs.current.linkPreviews, loader != null, entry.linkPreviews, entry.masked ?: body)
                                ?.let { LinkPreviewCard(it, loader) }
                        }
                        if (entry.reactions.isNotEmpty() && entry.allowsActions) {
                            ReactionsBar(entry.reactions) { actions?.showReactions?.invoke(entry) }
                        }
                        val thread = entry.thread
                        val openThread = actions?.openThread
                        if (thread != null && thread.replies > 0 && actions != null && openThread != null) {
                            ThreadSummaryBadge(thread, actions.roomId, entry.eventId) { openThread(entry) }
                        }
                    }
                    if (receiptRoomId != null) {
                        ReadReceiptsView(receiptRoomId, entry.readBy, entry.readAt, Modifier.align(Alignment.End))
                    }
                }
            }
            if (showMenu) {
                MessageMenu(menuEntry ?: entry, menuLink, actions, onDismiss = { showMenu = false })
            }
        }
    }
}

@Composable
private fun MessageContent(entry: ChatEntry, actions: MessageActions?, isPrivateRoom: Boolean, isText: Boolean) {
    val prefs = LocalPrefs.current
    val scale = prefs.chatScale
    if (isText) {
        val isClassic = messageLayout() == MessageLayout.classic
        val contentTheme = if (isClassic && entry.isOwn) theme.ownBubble else theme
        CompositionLocalProvider(LocalTheme provides contentTheme) {
            Box(
                if (isClassic) {
                    Modifier
                        .background(if (entry.isOwn) theme.msgMineBg else theme.msgOtherBg, RoundedCornerShape(WZ.Radius.xl))
                        .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)
                } else {
                    Modifier
                },
            ) {
                TextContent(
                    entry,
                    linkOnAccent = isClassic && entry.isOwn && (theme.isDark || theme.hasSolidOwnBubble),
                    onMention = actions?.openProfile,
                    onRoomLink = actions?.openRoomLink,
                    onEditHistory = actions?.let { { it.editHistory(entry) } },
                )
            }
        }
        return
    }
    val captionStyle = wizardFont(WZ.FontSize.lg * scale)
    val caption = when (val kind = entry.kind) {
        is ChatEntry.Kind.Image -> kind.media.caption
        is ChatEntry.Kind.Video -> kind.media.caption
        is ChatEntry.Kind.File -> kind.media.caption
        is ChatEntry.Kind.Gallery -> kind.caption
        else -> null
    }
    // Media with a caption is one message, so in Classic it gets a bubble, as on web
    val framed = messageLayout() == MessageLayout.classic && caption != null
    // Only the caption and cards take the bubble's colours: overlays on pictures keep the theme's
    val bubbleTheme = if (framed && entry.isOwn) theme.ownBubble else theme
    val linkOnAccent = framed && entry.isOwn && (theme.isDark || theme.hasSolidOwnBubble)
    val inBubble: @Composable (@Composable () -> Unit) -> Unit = { content ->
        CompositionLocalProvider(LocalTheme provides bubbleTheme, content = content)
    }
    val media: @Composable () -> Unit = {
        when (val kind = entry.kind) {
            is ChatEntry.Kind.Image -> MediaStack(framed) {
                if (entry.galleryItems.size >= 2) {
                    GalleryGridView(entry.galleryItems, isPrivateRoom)
                } else {
                    ImageMessageView(kind.media, entry, isPrivateRoom = isPrivateRoom, spoiler = entry.mediaSpoiler)
                }
                kind.media.caption?.let { inBubble { CaptionText(it, entry, captionStyle, linkOnAccent, actions?.openProfile, actions?.openRoomLink) } }
            }
            is ChatEntry.Kind.Sticker -> ImageMessageView(kind.media, isSticker = true, isPrivateRoom = isPrivateRoom)
            is ChatEntry.Kind.Video -> MediaStack(framed) {
                VideoMessageView(kind.media, entry.mediaSpoiler, entry)
                kind.media.caption?.let { inBubble { CaptionText(it, entry, captionStyle, linkOnAccent, actions?.openProfile, actions?.openRoomLink) } }
            }
            is ChatEntry.Kind.Audio -> AudioMessageView(entry, kind.media, kind.isVoice, kind.waveform)
            is ChatEntry.Kind.File -> Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                inBubble { FileMessageView(kind.media, entry.upload) }
                kind.media.caption?.let { inBubble { CaptionText(it, entry, captionStyle, linkOnAccent, actions?.openProfile, actions?.openRoomLink) } }
            }
            is ChatEntry.Kind.Location -> LocationMessageView(kind.geoUri, kind.description)
            is ChatEntry.Kind.Poll -> PollMessageView(
                kind.poll,
                entry.isOwn,
                onVote = { actions?.vote?.invoke(it, entry) },
                onEnd = { actions?.endPoll?.invoke(entry) },
            )
            is ChatEntry.Kind.Gallery -> {
                val images = kind.items.filter { it.kind is ChatEntry.Kind.Image }
                MediaStack(framed && images.isNotEmpty()) {
                    if (images.size >= 2) {
                        Box {
                            GalleryGridView(images, isPrivateRoom)
                            UploadOverlay(entry.upload)
                        }
                    } else {
                        images.firstOrNull()?.let { image ->
                            ImageMessageView((image.kind as ChatEntry.Kind.Image).media, image, isPrivateRoom = isPrivateRoom, spoiler = image.mediaSpoiler)
                        }
                    }
                    kind.items.filter { it.kind !is ChatEntry.Kind.Image }.forEach { item ->
                        when (val itemKind = item.kind) {
                            is ChatEntry.Kind.Video -> VideoMessageView(itemKind.media, item.mediaSpoiler, item)
                            is ChatEntry.Kind.Audio -> inBubble { AudioMessageView(item, itemKind.media, itemKind.isVoice, itemKind.waveform) }
                            is ChatEntry.Kind.File -> inBubble { FileMessageView(itemKind.media) }
                            else -> {}
                        }
                    }
                    kind.caption?.let {
                        inBubble {
                            TextContent(
                                entry.copy(kind = ChatEntry.Kind.Message(it, isEmote = false, isNotice = false), isEdited = false),
                                linkOnAccent = linkOnAccent,
                                onMention = actions?.openProfile,
                                onRoomLink = actions?.openRoomLink,
                            )
                        }
                    }
                }
            }
            else -> {}
        }
    }
    if (framed) {
        val bubble = if (entry.isOwn) theme.msgMineBg else theme.msgOtherBg
        Box(Modifier.background(bubble, RoundedCornerShape(WZ.Radius.xl)).padding(WZ.Space.space4)) { media() }
    } else {
        media()
    }
}

@Composable
private fun MediaStack(fitsMedia: Boolean, content: @Composable () -> Unit) {
    if (!fitsMedia) {
        Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) { content() }
        return
    }
    Layout(content) { measurables, constraints ->
        if (measurables.isEmpty()) return@Layout layout(0, 0) {}
        val gap = WZ.Space.space2.roundToPx()
        val media = measurables.first().measure(constraints.copy(minWidth = 0))
        val below = measurables.drop(1)
        val captionWidth = below.maxOfOrNull { it.maxIntrinsicWidth(Constraints.Infinity) } ?: 0
        val width = maxOf(media.width, minOf(captionWidth, MIN_CAPTION_WIDTH.roundToPx())).coerceAtMost(constraints.maxWidth)
        val placeables = listOf(media) + below.map { it.measure(Constraints(maxWidth = width)) }
        val height = placeables.sumOf { it.height } + gap * (placeables.size - 1)
        layout(width, height) {
            var y = 0
            placeables.forEach {
                it.place(0, y)
                y += it.height + gap
            }
        }
    }
}

private val MIN_CAPTION_WIDTH = 200.dp

@Composable
private fun CaptionText(
    caption: String,
    entry: ChatEntry,
    style: TextStyle,
    linkOnAccent: Boolean,
    onMention: ((String) -> Unit)?,
    onRoomLink: ((String) -> Unit)?,
) {
    val prefs = LocalPrefs.current
    val rich = entry.rich
    if (rich != null) {
        val session = LocalSession.current
        var spoilersRevealed by remember { mutableStateOf(false) }
        val hint = if (entry.masked == null || spoilersRevealed) null else tr("timeline.containsASpoilerTap")
        Box(
            Modifier
                .then(if (entry.masked != null) Modifier.messageTap { spoilersRevealed = !spoilersRevealed } else Modifier)
                .then(if (hint != null) Modifier.clearAndSetSemantics { contentDescription = "${entry.masked} $hint" } else Modifier),
        ) {
            RichBlocks(
                rich,
                RichStyle(
                    text = style,
                    color = theme.textPrimary,
                    linkColor = theme.linkColor,
                    mentionColors = MentionColors(theme.danger, if (linkOnAccent) theme.onBubblePill else theme.accent),
                    mentions = entry.mentions,
                    revealSpoilers = spoilersRevealed || entry.masked == null,
                    prettifyLinks = prefs.prettifyLinks,
                    scale = prefs.chatScale,
                    onMention = onMention,
                    onRoomLink = onRoomLink,
                    roomName = { link, text -> RoomLinks.knownName(link, text, session.roomList) },
                    cover = theme.textMuted,
                ),
            )
        }
        return
    }
    LinkText(
        MessageText.attributed(
            caption,
            prefs.prettifyLinks,
            theme.linkColor,
            mentions = entry.mentions,
            mentionColors = MentionColors(theme.danger, if (linkOnAccent) theme.onBubblePill else theme.accent),
            onMention = onMention,
        ),
        style = style,
        color = theme.textPrimary,
    )
}

@Composable
private fun TextContent(
    entry: ChatEntry,
    linkOnAccent: Boolean,
    onMention: ((String) -> Unit)?,
    onRoomLink: ((String) -> Unit)? = null,
    onEditHistory: (() -> Unit)? = null,
) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val scale = prefs.chatScale
    var spoilersRevealed by remember { mutableStateOf(false) }
    val kindBody = (entry.kind as? ChatEntry.Kind.Message)?.takeIf { !it.isEmote }?.body
    val emojiOnly = prefs.largeEmoji && kindBody != null && entry.rich.let { rich ->
        if (rich == null) return@let MessageText.isEmojiOnly(kindBody)
        val spans = (rich.singleOrNull() as? RichBlock.Paragraph)?.spans ?: return@let false
        spans.any { it.emoticon != null } &&
            spans.all { it.emoticon != null || it.text.isBlank() || MessageText.isEmojiOnly(it.text) }
    }
    val size = WZ.FontSize.lg * scale * (if (emojiOnly) 2.5f else 1f)
    val style = wizardFont(size).copy(lineHeight = (size.value + 3 * scale + 4).sp, textDirection = TextDirection.Content)
    val fillWidth = messageLayout() != MessageLayout.classic
    val rich = entry.rich
    val message = entry.kind as? ChatEntry.Kind.Message
    if (rich != null && message != null) {
        val kind = message
        val hint = if (entry.masked == null || spoilersRevealed) null else tr("timeline.containsASpoilerTap")
        Column(
            Modifier
                .then(if (fillWidth && rich.any { readsAgainstLayout(it.plainText) }) Modifier.fillMaxWidth() else Modifier)
                .then(if (entry.masked != null) Modifier.messageTap { spoilersRevealed = !spoilersRevealed } else Modifier)
                .then(if (hint != null) Modifier.clearAndSetSemantics { contentDescription = "${entry.masked} $hint" } else Modifier),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            if (messageLayout() == MessageLayout.compact) {
                val sender = senderStyle(entry.sender, colorId = entry.colorId)
                val personaVia = entry.personaAccountName?.let { tr("timeline.personaVia", it) }
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontSize = WZ.FontSize.xs * scale, color = theme.textMuted)) { append(Formats.time(entry.timestamp)) }
                        append("  ")
                        appendSender(entry.senderName, sender, icon = true)
                        appendPersonaVia(personaVia, scale, theme.textMuted)
                    },
                    style = style,
                    inlineContent = roleInlineContent(listOf(sender)),
                )
            }
            RichBlocks(
                if (kind.isEmote) rich.prefixed("* ${entry.senderName} ") else rich,
                RichStyle(
                    text = if (kind.isEmote) style.copy(fontStyle = FontStyle.Italic) else style,
                    color = if (kind.isNotice) theme.textMuted else theme.textPrimary,
                    linkColor = theme.linkColor,
                    mentionColors = MentionColors(theme.danger, if (linkOnAccent) theme.onBubblePill else theme.accent),
                    mentions = entry.mentions,
                    revealSpoilers = spoilersRevealed || entry.masked == null,
                    prettifyLinks = prefs.prettifyLinks,
                    scale = scale,
                    onMention = onMention,
                    onRoomLink = onRoomLink,
                    roomName = { link, text -> RoomLinks.knownName(link, text, session.roomList) },
                    cover = theme.textMuted,
                ),
            )
            if (entry.isEdited) {
                Text(
                    tr("timeline.edited"),
                    if (onEditHistory != null) Modifier.clickable(onClick = onEditHistory) else Modifier,
                    style = wizardFont(WZ.FontSize.xs * scale),
                    color = theme.textMuted,
                )
            }
        }
        return
    }
    when (val kind = entry.kind) {
        is ChatEntry.Kind.Message -> {
            val linkColor = theme.linkColor
            val body = if (kind.isEmote) "* ${entry.senderName} ${kind.body}" else kind.body
            val text = MessageText.attributed(
                body,
                prefs.prettifyLinks,
                linkColor,
                entry.mentions,
                MentionColors(theme.danger, if (linkOnAccent) theme.onBubblePill else theme.accent),
                onMention,
                onRoomLink = onRoomLink,
                roomName = { link, text -> RoomLinks.knownName(link, text, session.roomList) },
            )
            val edited = tr("timeline.edited")
            val compact = messageLayout() == MessageLayout.compact
            val sender = senderStyle(entry.sender, colorId = entry.colorId)
            val personaVia = entry.personaAccountName?.let { tr("timeline.personaVia", it) }
            val textMuted = theme.textMuted
            val full = buildAnnotatedString {
                if (compact) {
                    withStyle(SpanStyle(fontSize = WZ.FontSize.xs * scale, color = theme.textMuted)) { append(Formats.time(entry.timestamp)) }
                    append("  ")
                    appendSender(entry.senderName, sender, icon = true)
                    appendPersonaVia(personaVia, scale, textMuted)
                    append("  ")
                }
                withStyle(SpanStyle(fontStyle = if (kind.isEmote) FontStyle.Italic else FontStyle.Normal)) { append(text) }
                if (entry.isEdited) {
                    append(" ")
                    val editedStyle = SpanStyle(fontSize = WZ.FontSize.xs * scale, color = theme.textMuted)
                    if (onEditHistory != null) {
                        withLink(LinkAnnotation.Clickable("edited", TextLinkStyles(editedStyle)) { onEditHistory() }) { append(edited) }
                    } else {
                        withStyle(editedStyle) { append(edited) }
                    }
                }
            }
            LinkText(
                full,
                if (fillWidth && readsAgainstLayout(body)) Modifier.fillMaxWidth() else Modifier,
                style = style,
                color = if (kind.isNotice) theme.textMuted else theme.textPrimary,
                inlineContent = if (compact) roleInlineContent(listOf(sender)) else emptyMap(),
            )
        }
        is ChatEntry.Kind.Redacted -> DeletedLabel("trash", tr("timeline.messageDeleted"), scale)
        is ChatEntry.Kind.Undecryptable -> DeletedLabel("lock", tr("timeline.waitingForThisMessage"), scale)
        else -> {}
    }
}

/** What a formatted message's text needs besides its blocks */
internal data class RichStyle(
    val text: androidx.compose.ui.text.TextStyle,
    val color: Color,
    val linkColor: Color,
    val mentionColors: MentionColors,
    val mentions: List<MessageMention>,
    val revealSpoilers: Boolean,
    val prettifyLinks: Boolean,
    val scale: Float,
    val onMention: ((String) -> Unit)?,
    val onRoomLink: ((String) -> Unit)? = null,
    val roomName: (link: String, text: String) -> String? = { _, _ -> null },
    val cover: Color,
)

/** A formatted message as the web shows it: paragraphs, headings, quotes, lists and code blocks */
@Composable
internal fun RichBlocks(blocks: List<RichBlock>, style: RichStyle, horizontalAlignment: Alignment.Horizontal = Alignment.Start) {
    Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space3), horizontalAlignment = horizontalAlignment) {
        blocks.forEach { block ->
            if (readsAgainstLayout(block.plainText)) {
                val opposite = if (LocalLayoutDirection.current == LayoutDirection.Ltr) LayoutDirection.Rtl else LayoutDirection.Ltr
                val end = Modifier.align(Alignment.End)
                CompositionLocalProvider(LocalLayoutDirection provides opposite) { RichBlockView(block, style, end) }
            } else {
                RichBlockView(block, style)
            }
        }
    }
}

private fun List<RichBlock>.prefixed(prefix: String): List<RichBlock> {
    val span = RichSpan(prefix, bold = false, italic = false, strike = false, underline = false, code = false, spoiler = false)
    val first = firstOrNull() as? RichBlock.Paragraph ?: return listOf(RichBlock.Paragraph(listOf(span))) + this
    return listOf(RichBlock.Paragraph(listOf(span) + first.spans)) + drop(1)
}

private val RichBlock.plainText: String
    get() = when (this) {
        is RichBlock.Paragraph -> spans.joinToString("") { it.text }
        is RichBlock.Heading -> spans.joinToString("") { it.text }
        is RichBlock.Quote -> blocks.firstOrNull()?.plainText.orEmpty()
        is RichBlock.ItemList -> items.firstOrNull()?.firstOrNull()?.plainText.orEmpty()
        else -> ""
    }

@Composable
private fun RichBlockView(block: RichBlock, style: RichStyle, modifier: Modifier = Modifier) {
    when (block) {
        is RichBlock.Paragraph -> LinkText(
            richText(block.spans, style),
            modifier,
            style = style.text,
            color = style.color,
            inlineContent = emojiContent(block.spans),
        )
        is RichBlock.Heading -> {
            val size = when (block.level) {
                1L -> WZ.FontSize.xxl
                2L -> WZ.FontSize.xl
                else -> WZ.FontSize.lg
            } * style.scale
            LinkText(
                richText(block.spans, style),
                modifier,
                style = style.text.copy(fontSize = size, lineHeight = size * 1.3f, fontWeight = FontWeight.Bold),
                color = style.color,
                inlineContent = emojiContent(block.spans),
            )
        }
        is RichBlock.Quote -> Row(modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
            Box(Modifier.width(WZ.Space.space1).fillMaxHeight().clip(RoundedCornerShape(WZ.Radius.xs)).background(theme.border))
            RichBlocks(block.blocks, style.copy(color = theme.textSecondary))
        }
        is RichBlock.ItemList -> Column(modifier, verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
            block.items.forEachIndexed { index, item ->
                Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                    Text(if (block.ordered) "${block.start + index}." else "•", style = style.text, color = theme.textMuted)
                    Box(Modifier.weight(1f, fill = false)) { RichBlocks(item, style) }
                }
            }
        }
        is RichBlock.Code -> {
            val scroll = rememberScrollState()
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(WZ.Radius.md))
                    .background(theme.fill)
                    .claimsHorizontalSwipe(scroll)
                    .horizontalScroll(scroll)
                    .padding(WZ.Space.space4),
            ) {
                Text(
                    block.text,
                    style = style.text.copy(fontFamily = FontFamily.Monospace, fontSize = WZ.FontSize.md * style.scale),
                    color = style.color,
                    softWrap = false,
                )
            }
        }
        RichBlock.Rule -> Box(Modifier.fillMaxWidth().height(WZ.BorderWidth.thin).background(theme.border))
    }
}

@Composable
internal fun EmojiText(text: String, emotes: Map<String, String>, style: TextStyle, color: Color, maxLines: Int = Int.MAX_VALUE) {
    val annotated = remember(text, emotes) {
        buildAnnotatedString {
            var plain = 0
            var from = 0
            while (true) {
                val match = emojiShortcode.find(text, from) ?: break
                val url = emotes[match.value]
                if (url == null) {
                    from = match.range.last
                    continue
                }
                append(text.substring(plain, match.range.first))
                appendInlineContent(url, match.value)
                plain = match.range.last + 1
                from = plain
            }
            append(text.substring(plain))
        }
    }
    Text(annotated, style = style.copy(textDirection = TextDirection.Content), color = color, maxLines = maxLines, overflow = TextOverflow.Ellipsis, inlineContent = emojiContent(emotes.values))
}

private val emojiShortcode = Regex(":[^\\s:]+:")

private fun emojiContent(spans: List<RichSpan>): Map<String, InlineTextContent> = emojiContent(spans.mapNotNull { it.emoticon })

private fun emojiContent(urls: Collection<String>): Map<String, InlineTextContent> =
    urls.distinct().associateWith { url ->
        InlineTextContent(Placeholder(1.2.em, 1.2.em, PlaceholderVerticalAlign.Center)) {
            PackThumb(url, Modifier.fillMaxSize(), rounded = false)
        }
    }

/** Message text that opens the message menu on a long press: Compose would open the link under or near the finger instead */
@Composable
private fun LinkText(
    text: AnnotatedString,
    modifier: Modifier = Modifier,
    style: TextStyle,
    color: Color,
    inlineContent: Map<String, InlineTextContent> = emptyMap(),
) {
    val onLinkLongPress by rememberUpdatedState(LocalLinkLongPress.current)
    val onLongPress by rememberUpdatedState(LocalMessageLongPress.current)
    val shownText by rememberUpdatedState(text)
    val layout = remember { arrayOfNulls<TextLayoutResult>(1) }
    val codeFill = theme.codeFill
    val codeBorder = theme.codeBorder
    val hasCode = text.hasStringAnnotations(INLINE_CODE, 0, text.length)
    val boxed = if (hasCode) modifier.drawBehind { layout[0]?.let { drawInlineCode(it, codeFill, codeBorder) } } else modifier
    val pressable = onLinkLongPress != null && text.hasLinkAnnotations(0, text.length)
    Text(
        text,
        if (!pressable) boxed else boxed.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                val ended = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
                    do {
                        val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
                    } while (change?.pressed == true && (change.position - down.position).getDistance() <= viewConfiguration.touchSlop)
                }
                if (ended != null) return@awaitEachGesture
                val pressed = layout[0]?.linkAt(down.position, shownText)
                val webLink = (pressed as? LinkAnnotation.Url)?.url?.takeIf(RoomLinks::isWeb)
                if (webLink != null) onLinkLongPress?.invoke(webLink) else if (pressed == null) onLongPress?.invoke() else return@awaitEachGesture
                do {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    event.changes.forEach { it.consume() }
                } while (event.changes.any { it.pressed })
            }
        },
        style = style,
        color = color,
        inlineContent = inlineContent,
        onTextLayout = { layout[0] = it },
    )
}

private const val INLINE_CODE = "inlineCode"

private fun DrawScope.drawInlineCode(layout: TextLayoutResult, fill: Color, border: Color) {
    val text = layout.layoutInput.text
    val fontSize = layout.layoutInput.style.fontSize.toPx()
    val radius = CornerRadius(5.dp.toPx())
    for (code in text.getStringAnnotations(INLINE_CODE, 0, text.length)) {
        for ((line, offsets) in (code.start until code.end).groupBy(layout::getLineForOffset)) {
            val boxes = offsets.map(layout::getBoundingBox).filter { it.width > 0 }
            if (boxes.isEmpty()) continue
            val baseline = layout.getLineBaseline(line)
            val topLeft = Offset(boxes.minOf { it.left }, baseline - fontSize * 0.95f)
            val size = Size(boxes.maxOf { it.right } - topLeft.x, fontSize * 1.2f)
            drawRoundRect(fill, topLeft, size, radius)
            drawRoundRect(border, topLeft, size, radius, Stroke(1.dp.toPx()))
        }
    }
}

private fun TextLayoutResult.linkAt(position: Offset, text: AnnotatedString): LinkAnnotation? =
    text.getLinkAnnotations(0, text.length).firstOrNull { link ->
        (link.start until link.end).any { getBoundingBox(it).contains(position) }
    }?.item

/** Styled runs as one annotated string: bold, italic, strikethrough, code, links, mention pills and hidden spoilers */
private fun richText(spans: List<RichSpan>, style: RichStyle): AnnotatedString = buildAnnotatedString {
    val plain = mutableListOf<IntRange>()
    for (span in spans) {
        val start = length
        val decorations = listOfNotNull(
            if (span.strike) TextDecoration.LineThrough else null,
            if (span.underline) TextDecoration.Underline else null,
        )
        var spanStyle = SpanStyle(
            fontWeight = if (span.bold) FontWeight.Bold else null,
            fontStyle = if (span.italic) FontStyle.Italic else null,
            textDecoration = if (decorations.isEmpty()) null else TextDecoration.combine(decorations),
            fontFamily = if (span.code) FontFamily.Monospace else null,
        )
        val hidden = span.spoiler && !style.revealSpoilers
        if (hidden) spanStyle = spanStyle.copy(color = Color.Transparent, background = style.cover)
        val mention = span.mention
        val link = span.link
        val emoticon = span.emoticon
        val roomPill = if (mention == null && link != null) RoomLinks.pillLabel(link, span.text, style.roomName(link, span.text)) else null
        when {
            hidden -> withStyle(spanStyle) { append(span.text) }
            emoticon != null -> appendInlineContent(emoticon, span.text)
            mention != null -> {
                val pill = TextLinkStyles(style.mentionColors.pill(style.mentions.any { it.userId == mention && it.isOwn }))
                val onMention = style.onMention
                pushLink(
                    if (onMention != null) {
                        LinkAnnotation.Clickable(mention, pill) { onMention(mention) }
                    } else {
                        LinkAnnotation.Url("https://matrix.to/#/$mention", pill)
                    },
                )
                append(span.text)
                pop()
            }
            link != null && roomPill != null -> {
                val pill = TextLinkStyles(style.mentionColors.pill(isOwn = false))
                val onRoomLink = style.onRoomLink
                pushLink(if (onRoomLink != null) LinkAnnotation.Clickable(link, pill) { onRoomLink(link) } else LinkAnnotation.Url(link, pill))
                append(roomPill)
                pop()
            }
            link != null && style.onRoomLink != null && RoomLinks.permalink(link) != null -> {
                val onRoomLink = style.onRoomLink
                pushLink(LinkAnnotation.Clickable(link, TextLinkStyles(SpanStyle(color = style.linkColor))) { onRoomLink(link) })
                withStyle(spanStyle) { append(span.text) }
                pop()
            }
            link != null -> {
                pushLink(LinkAnnotation.Url(link, TextLinkStyles(SpanStyle(color = style.linkColor))))
                val pretty = if (style.prettifyLinks) linkLabel(span.text, link) else null
                withStyle(spanStyle) { append(pretty ?: span.text) }
                pop()
            }
            span.code -> {
                pushStringAnnotation(INLINE_CODE, "")
                withStyle(spanStyle) { append("\u202F${span.text}\u202F") }
                pop()
            }
            else -> withStyle(spanStyle) { append(MessageText.attributed(span.text, style.prettifyLinks, style.linkColor, onRoomLink = style.onRoomLink)) }
        }
        if (!hidden && !span.code && mention == null && link == null) plain += start until length
    }
    for (range in RoomMention.ranges(toAnnotatedString().text)) {
        if (plain.any { range.first in it && range.last in it }) {
            addStyle(style.mentionColors.pill(isOwn = true), range.first, range.last + 1)
        }
    }
}

@Composable
private fun DeletedLabel(icon: String, text: String, scale: Float) {
    val lineHeight = WZ.FontSize.lg.value * scale + 3 * scale + 4
    val iconSize = 14f * scale
    val tint = theme.textMuted
    Box(Modifier.heightIn(min = lineHeight.dp), contentAlignment = Alignment.CenterStart) {
        Text(
            buildAnnotatedString {
                appendInlineContent("icon", " ")
                append(" ")
                append(text)
            },
            style = wizardFont(WZ.FontSize.sm * scale).copy(fontStyle = FontStyle.Italic),
            color = tint,
            inlineContent = mapOf(
                "icon" to InlineTextContent(Placeholder(iconSize.sp, iconSize.sp, PlaceholderVerticalAlign.TextCenter)) {
                    PhIcon(icon, size = iconSize.dp, tint = tint)
                },
            ),
        )
    }
}

private val invisibleCharacters = Regex("[\\p{Cc}\\p{Cf}]")

/** The long-press menu of a message, with quick reactions on top */
@Composable
private fun MessageMenu(entry: ChatEntry, link: String?, actions: MessageActions?, onDismiss: () -> Unit) {
    val eventId = entry.eventId
    WizardSheet(onDismiss) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = WZ.Space.space6)) {
            fun run(action: () -> Unit) {
                onDismiss()
                action()
            }

            @Composable
            fun item(label: String, icon: String?, destructive: Boolean = false, action: () -> Unit) =
                ActionSheetRow(label, icon, destructive) { run(action) }

            @Composable
            fun divider() = ActionSheetDivider()

            if (link != null) {
                val uriHandler = LocalUriHandler.current
                Text(
                    link.replace(invisibleCharacters) { Uri.encode(it.value) },
                    Modifier.padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space3),
                    style = wizardFont(WZ.FontSize.md),
                    color = theme.textMuted,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                item(tr("timeline.openLink"), "arrow-square-out") { runCatching { uriHandler.openUri(link) } }
                item(tr("timeline.copyLinkAddress"), "copy") { copyToClipboard(link, L10n.format("timeline.linkCopied")) }
                divider()
            }

            if (actions != null && entry.itemKey != null) {
                if (actions.canReact) Row(
                    Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    val recentEmoji = RecentEmoji.shared
                    val mine = entry.reactions.filter { it.reactedByMe }.map { it.key }.toSet()
                    recentEmoji.quickReactions.forEach { emoji ->
                        val reacted = emoji in mine
                        Box(
                            Modifier
                                .size(WZ.Space.space10)
                                .clip(CircleShape)
                                .background(if (reacted) theme.accent.copy(alpha = 0.18f) else Color.Transparent)
                                .border(WZ.BorderWidth.thin, if (reacted) theme.accent else Color.Transparent, CircleShape)
                                .semantics { selected = reacted }
                                .clickable {
                                    run {
                                        recentEmoji.use(emoji, Emoji.labelOf(emoji))
                                        actions.react(emoji, entry)
                                    }
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(emoji, fontSize = WZ.SizeIcon.xl.value.sp)
                        }
                    }
                    Box(
                        Modifier
                            .size(WZ.Space.space10)
                            .clip(CircleShape)
                            .background(theme.fill)
                            .clickable { run { actions.moreReactions(entry) } }
                            .semantics { contentDescription = L10n.format("timeline.addReaction") },
                        contentAlignment = Alignment.Center,
                    ) {
                        PhIcon("smiley", size = WZ.SizeIcon.lg, tint = theme.textSecondary)
                    }
                }
                if (actions.canReact) divider()
            }

            val copyableText = entry.copyableText
            val main = buildList {
                if (actions != null && entry.itemKey != null && actions.canSendMessage) {
                    if (entry.canBeRepliedTo) {
                        add(MenuItem(tr("timeline.reply"), "arrow-bend-up-left") { actions.reply(entry) })
                        actions.openThread?.let { openThread ->
                            add(MenuItem(tr("timeline.replyInThread"), "chat-dots") { openThread(entry) })
                        }
                    }
                    if (entry.isOwn && entry.isEditable && entry.editableText != null) {
                        add(MenuItem(tr("common.edit"), "pencil-simple") { actions.edit(entry) })
                    }
                }
                if (copyableText != null) add(MenuItem(tr("timeline.copyText"), "copy") { copyToClipboard(copyableText) })
                entry.attachment?.gif?.let { gif ->
                    val favourites = GifFavourites.shared
                    add(MenuItem(tr(if (gif in favourites) "room.removeFavourite" else "room.addFavourite"), "star") { favourites.toggle(gif) })
                }
                val attachment = entry.attachment
                val loader = LocalMedia.current
                if (attachment != null && loader != null && (canSaveToDownloads || entry.kind is ChatEntry.Kind.Image)) {
                    val context = LocalContext.current
                    val scope = rememberCoroutineScope()
                    add(MenuItem(tr("common.download"), "download-simple") {
                        scope.launch {
                            val file = runCatching { loader.file(attachment.source, attachment.filename) }.getOrNull()
                            if (file == null) CopyToast.show(L10n.format("common.somethingWentWrong")) else downloadMedia(context, attachment, file)
                        }
                    })
                }
                if (actions != null && eventId != null) {
                    val forward = actions.forward
                    if (forward != null && entry.isForwardable) add(MenuItem(tr("timeline.forward"), "arrow-bend-up-right") { forward(entry) })
                    if ((entry.isOwn && actions.canRedactOwn) || actions.canRedactOthers) {
                        add(MenuItem(tr("common.delete"), "trash", destructive = true) { actions.delete(entry) })
                    }
                }
            }
            val more = buildList {
                if (actions != null && eventId != null && entry.itemKey != null && actions.canPin) {
                    val pinned = eventId in actions.pinnedIds
                    add(MenuItem(tr(if (pinned) "timeline.unpin" else "timeline.pin"), if (pinned) "push-pin-slash" else "push-pin") {
                        actions.togglePin(entry)
                    })
                }
                if (copyableText != null && actions != null) {
                    add(MenuItem(tr("timeline.selectText"), "text-aa") { actions.selectText(copyableText) })
                }
                if (actions != null && eventId != null) {
                    add(MenuItem(tr("timeline.copyMessageLink"), "link-simple") {
                        copyToClipboard(RoomLinks.eventLink(actions.roomId, eventId, entry.sender), L10n.format("timeline.linkCopied"))
                    })
                }
                if (actions != null && eventId != null) {
                    if (entry.isEdited) add(MenuItem(tr("timeline.editHistory"), "clock-counter-clockwise") { actions.editHistory(entry) })
                    if (LocalPrefs.current.developerMode) add(MenuItem(tr("timeline.viewSource"), "code") { actions.viewSource(entry) })
                    if (!entry.isOwn) add(MenuItem(tr("timeline.report"), "flag", destructive = true) { actions.report(entry) })
                }
            }

            var showsMore by remember { mutableStateOf(false) }
            main.forEach { item(it.label, it.icon, it.destructive, it.onClick) }
            if (main.isNotEmpty() && more.isNotEmpty()) divider()
            if (showsMore || more.size <= 1 || main.isEmpty()) {
                more.forEach { item(it.label, it.icon, it.destructive, it.onClick) }
            } else {
                ActionSheetRow(tr("common.more"), "dots-three") { showsMore = true }
            }
        }
    }
}

/** "Report message" (or a room) with an optional reason */
@Composable
internal fun ReportDialog(
    onDismiss: () -> Unit,
    title: String = tr("timeline.report"),
    message: String = tr("room.reportRoomDesc"),
    onReport: (String?) -> Unit,
) {
    var reason by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgTertiary,
        title = { Text(title, style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                Text(message, style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                WizardTextField(reason, { reason = it }, tr("common.reasonOptional"))
            }
        },
        confirmButton = {
            TextButton(onClick = {
                onDismiss()
                onReport(reason.ifEmpty { null })
            }) {
                Text(tr("timeline.reportShort"), style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = theme.danger)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(tr("common.cancel"), style = wizardFont(WZ.FontSize.lg), color = theme.accent) }
        },
    )
}

@Composable
private fun ComposerBlocked() {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = WZ.Space.space5)
            .padding(top = WZ.Space.space2, bottom = WZ.Space.space4)
            .clip(RoundedCornerShape(WZ.Radius.xl))
            .background(theme.bgTertiary)
            .heightIn(min = 48.dp)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon("prohibit", size = WZ.SizeIcon.md, tint = theme.textMuted)
        Text(tr("composer.noPermission"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
    }
}

@Composable
private fun TombstoneBar(roomId: String, replacementRoom: String, client: WizardClient, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var joined by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(replacementRoom) {
        joined = runCatching { client.roomDetails(replacementRoom) }.isSuccess
    }
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = WZ.Space.space5, end = WZ.Space.space5, bottom = WZ.Space.space2)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.bgTertiary)
            .padding(WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon("arrow-up", size = WZ.SizeIcon.md, tint = theme.textMuted)
        Text(tr("timeline.roomUpgraded"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.sm), color = theme.textPrimary)
        if (busy) {
            Spinner(size = WZ.SizeIcon.xs, color = theme.textMuted)
        } else {
            BarTextButton(
                tr(if (joined) "timeline.viewNewRoom" else "common.join"),
                {
                    busy = true
                    scope.launch {
                        runCatching { client.joinUpgradedRoom(roomId) }
                            .onSuccess(onOpen)
                            .onFailure { CopyToast.show(it.message ?: "") }
                        busy = false
                    }
                },
                bold = true,
            )
        }
    }
}

@Composable
private fun OfflineStatus() {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space8),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spinner(size = WZ.SizeIcon.xs, color = theme.warningColor)
        Text(tr("banner.offline"), style = wizardFont(WZ.FontSize.sm, FontWeight.Medium), color = theme.warningColor, maxLines = 1)
    }
}

@Composable
private fun TypingIndicator(names: List<String>, ids: List<String>) {
    val styled = names.zip(ids).map { (name, id) -> name to senderStyle(id) }
    Text(
        withSenderStyles(
            when (names.size) {
                1 -> L10n.plural("room.header.typing", 1, names[0])
                2 -> tr("timeline.twoTyping", names[0], names[1])
                else -> tr("timeline.typingMany")
            },
            styled,
        ),
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space8),
        style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
        color = theme.textMuted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        inlineContent = roleInlineContent(styled.map { it.second }),
    )
}

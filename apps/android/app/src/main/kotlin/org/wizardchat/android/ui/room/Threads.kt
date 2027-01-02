package org.wizardchat.android.ui.room

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.ThreadSort
import org.wizardchat.android.matrix.avatar
import org.wizardchat.android.matrix.colorId
import org.wizardchat.android.matrix.memberProfile
import org.wizardchat.android.ui.ActionSheetHeader
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.people.PickItem
import org.wizardchat.android.ui.people.PickMenu
import org.wizardchat.android.ui.theme.SenderName
import org.wizardchat.android.ui.theme.senderStyle
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.trPlural
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.ThreadInfo
import org.wizardchat.core.ThreadUnread
import org.wizardchat.core.TimelineKind
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

@Composable
fun ThreadListScreen(
    room: RoomSummary,
    client: WizardClient,
    onBack: () -> Unit,
    onOpen: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val prefs = LocalPrefs.current
    var sortOpen by remember { mutableStateOf(false) }
    var mine by rememberSaveable { mutableStateOf(false) }
    val listState = rememberSaveable(mine, saver = LazyListState.Saver) { LazyListState() }
    var unreads by remember { mutableStateOf(emptyMap<String, ThreadUnread>()) }
    var threads by remember { mutableStateOf<List<ThreadInfo>>(emptyList()) }
    var next by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun timeOf(thread: ThreadInfo) =
        if (prefs.threadSort == ThreadSort.newest) thread.timestamp else thread.latestTimestamp ?: thread.timestamp
    val sorted = threads.sortedByDescending(::timeOf)

    suspend fun load(more: Boolean) {
        if (!more) {
            threads = emptyList()
            next = null
        }
        loading = true
        error = null
        runCatching { client.threads(room.id, mine, if (more) next else null) }
            .onSuccess { page ->
                threads = threads + page.threads.filter { new -> threads.none { it.rootEventId == new.rootEventId } }
                next = page.next
            }
            .onFailure { error = it.message }
        loading = false
    }

    suspend fun refresh() {
        if (threads.isEmpty()) {
            load(more = false)
            return
        }
        val requested = mine
        runCatching { client.threads(room.id, requested, null) }.onSuccess { page ->
            if (requested != mine) return@onSuccess
            val fresh = page.threads.map { it.rootEventId }.toSet()
            threads = page.threads + threads.filter { it.rootEventId !in fresh }
        }
    }

    suspend fun loadUnreads() {
        runCatching { client.threadUnreads(room.id) }.onSuccess { list -> unreads = list.associateBy { it.rootEventId } }
    }
    fun markRead(root: String) {
        scope.launch {
            runCatching { client.timelineOf(room.id, TimelineKind.Thread(root)).markAsRead(!prefs.sendReadReceipts) }
            loadUnreads()
        }
    }

    LaunchedEffect(room.unreadMessages, room.unreadMentions, room.unreadThreads, room.lastActivity) { loadUnreads() }
    LaunchedEffect(mine) { load(more = false) }
    val openedAt = remember { room.lastActivity }
    LaunchedEffect(room.lastActivity) { if (room.lastActivity != openedAt) refresh() }

    Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
        WizardTopBar(tr("timeline.threads"), onBack = onBack) {
            Box {
                BarButton("sort-ascending", tr("nav.sortBy"), { sortOpen = true })
                PickMenu(
                    sortOpen,
                    { sortOpen = false },
                    listOf(
                        PickItem(tr("nav.sortActivity"), checked = prefs.threadSort == ThreadSort.activity) { prefs.threadSort = ThreadSort.activity },
                        PickItem(tr("timeline.threadsSortNewest"), checked = prefs.threadSort == ThreadSort.newest) { prefs.threadSort = ThreadSort.newest },
                    ),
                )
            }
        }
        SegmentedPicker(
            listOf(false to tr("timeline.threadsAll"), true to tr("timeline.threadsMy")),
            mine,
            { mine = it },
            Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
        )
        // An empty list would forget the place to come back to from a thread
        if (threads.isEmpty() && loading) {
            Box(Modifier.fillMaxWidth().padding(WZ.Space.space6), contentAlignment = Alignment.Center) { Spinner() }
            return@Column
        }
        LazyColumn(Modifier.fillMaxWidth().weight(1f).navigationBarsPadding(), listState) {
            error?.let { message ->
                item { Text(message, Modifier.padding(WZ.Space.space6), style = wizardFont(WZ.FontSize.md), color = theme.danger) }
            }
            if (threads.isEmpty() && !loading && error == null) {
                item {
                    Text(
                        tr(if (mine) "timeline.threadListEmptyMy" else "timeline.threadListEmpty"),
                        Modifier.fillMaxWidth().padding(vertical = WZ.Space.space8),
                        style = wizardFont(WZ.FontSize.md),
                        color = theme.textMuted,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            items(sorted, key = { it.rootEventId }) { thread ->
                ThreadRow(
                    thread,
                    room.id,
                    timeOf(thread),
                    unreads[thread.rootEventId],
                    onMarkRead = { markRead(thread.rootEventId) },
                ) { onOpen(thread.rootEventId) }
            }
            if (loading || (next != null && error == null)) {
                item {
                    LaunchedEffect(next) { if (next != null && !loading) scope.launch { load(more = true) } }
                    Box(Modifier.fillMaxWidth().padding(WZ.Space.space6), contentAlignment = Alignment.Center) { Spinner() }
                }
            }
        }
    }
}

@Composable
private fun ThreadRow(
    thread: ThreadInfo,
    roomId: String,
    time: Long,
    unread: ThreadUnread?,
    onMarkRead: () -> Unit,
    onClick: () -> Unit,
) {
    val session = LocalSession.current
    var name by remember(thread.sender) { mutableStateOf<String?>(null) }
    var avatarUrl by remember(thread.sender) { mutableStateOf<String?>(null) }
    var latestName by remember(thread.latestSender) { mutableStateOf<String?>(null) }
    LaunchedEffect(thread.rootEventId, thread.latestSender) {
        val profile = session.memberProfile(thread.sender, roomId)
        name = profile.name
        avatarUrl = profile.avatarUrl
        thread.latestSender?.let { latestName = session.memberProfile(it, roomId).name }
    }
    val rootName = thread.persona?.displayName ?: name ?: thread.sender
    val title = thread.title.ifEmpty { tr(if (thread.deleted) "timeline.messageDeleted" else "timeline.threadPanel") }
    val replies = trPlural("timeline.threadReplies", thread.replies.toInt(), thread.replies.toInt())
    var menuOpen by remember { mutableStateOf(false) }
    if (menuOpen) {
        WizardActionSheet(
            { menuOpen = false },
            listOf(MenuItem(tr("common.markRead"), "envelope-simple-open", onClick = onMarkRead)),
        ) { ActionSheetHeader(title, rootName) }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .combinedClickable(
                onClick = onClick,
                onLongClick = if (unread != null) ({ menuOpen = true }) else null,
            )
            .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space4),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
            Text(
                title,
                Modifier.weight(1f),
                style = wizardFont(WZ.FontSize.lg, if (unread == null) FontWeight.Medium else FontWeight.Bold),
                color = theme.textPrimary,
                maxLines = if (thread.preview.isEmpty()) 2 else 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString(),
                style = wizardFont(WZ.FontSize.xs),
                color = theme.textMuted,
                maxLines = 1,
            )
            if (unread != null) UnreadDot(unread.mentions > 0)
        }
        if (thread.preview.isNotEmpty()) {
            Text(thread.preview, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
            val colorId = thread.persona.colorId(thread.sender)
            Avatar(rootName, thread.persona.avatar(avatarUrl), WZ.SizeAvatar.xs, id = colorId)
            SenderName(
                rootName,
                thread.sender,
                wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                Modifier.widthIn(max = WZ.Size.sidebar / 2),
                icon = false,
                sender = senderStyle(thread.sender, colorId = colorId),
            )
            Row(
                Modifier.clearAndSetSemantics { contentDescription = replies },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                PhIcon("chat-dots", size = WZ.SizeIcon.sm, tint = theme.textMuted)
                Text("${thread.replies}", style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
            val latestSender = thread.latestSender
            val latestTitle = thread.latestTitle
            if (latestSender != null && latestTitle != null) {
                val latestColor = senderStyle(latestSender, colorId = thread.latestPersona.colorId(latestSender)).color
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = latestColor, fontWeight = FontWeight.SemiBold)) {
                            append(thread.latestPersona?.displayName ?: latestName ?: latestSender)
                        }
                        append(": $latestTitle")
                    },
                    Modifier.weight(1f),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

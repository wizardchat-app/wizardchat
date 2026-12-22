package org.wizardchat.android.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.mentionCount
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.CountBadge
import org.wizardchat.android.ui.MentionBadge
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.PersonaView
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.UnreadThread
import org.wizardchat.core.UnreadMention
import org.wizardchat.tokens.WZ

private enum class InboxTab { invites, mentions, threads }

/** Invites and rooms that mention you */
@Composable
fun InboxSheet(
    roomList: RoomListModel,
    onDismiss: () -> Unit,
    onOpenRoom: (String) -> Unit,
    onOpenSpace: (String) -> Unit,
    onOpenThread: (String, String) -> Unit,
    onPreview: (RoomPreviewRequest) -> Unit,
) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf(InboxTab.invites) }
    var busyId by remember { mutableStateOf<String?>(null) }
    var acceptingId by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    val inviters = remember { mutableStateMapOf<String, String>() }
    var threads by remember { mutableStateOf(listOf<Pair<RoomSummary, UnreadThread>>()) }
    var mentions by remember { mutableStateOf(listOf<Pair<RoomSummary, UnreadMention>>()) }
    LaunchedEffect(roomList.mentionRooms.map { Triple(it.id, it.mentionCount, it.lastActivity) }) {
        val client = session.client ?: return@LaunchedEffect
        mentions = roomList.mentionRooms
            .flatMap { room -> runCatching { client.unreadMentions(room.id, 15) }.getOrDefault(emptyList()).map { room to it } }
            .sortedByDescending { it.second.timestamp }
            .take(50)
    }
    val mentionIds = roomList.mentionRooms.map { it.id }.toSet()
    val visibleMentions = mentions.filter { it.first.id in mentionIds }
    LaunchedEffect(roomList.threadRooms.map { Triple(it.id, it.unreadThreads, it.lastActivity) }) {
        val client = session.client ?: return@LaunchedEffect
        threads = roomList.threadRooms
            .flatMap { room -> runCatching { client.unreadThreads(room.id) }.getOrDefault(emptyList()).map { room to it } }
            .sortedByDescending { it.second.latestTimestamp }
    }

    fun accept(invite: RoomSummary) {
        scope.launch {
            busyId = invite.id
            acceptingId = invite.id
            errorMessage = null
            try {
                roomList.accept(invite)
                if (roomList.spaces.any { it.id == invite.id }) onOpenSpace(invite.id) else onOpenRoom(invite.id)
                onDismiss()
            } catch (e: Exception) {
                errorMessage = L10n.format("common.error", e.message ?: e.toString())
            } finally {
                busyId = null
                acceptingId = null
            }
        }
    }

    fun decline(invite: RoomSummary) {
        scope.launch {
            busyId = invite.id
            errorMessage = null
            try {
                roomList.decline(invite)
            } catch (e: Exception) {
                errorMessage = L10n.format("common.error", e.message ?: e.toString())
            } finally {
                busyId = null
            }
        }
    }

    WizardSheet(onDismiss) {
        SheetTopBar(
            tr("inbox.title"),
            leading = { CloseButton(onDismiss) },
        )
        Column(Modifier.fillMaxWidth()) {
            Tabs(tab, roomList.invites.size, if (visibleMentions.isEmpty()) roomList.mentionRooms.size else visibleMentions.size, threads.size, threads.any { it.second.mentions > 0 }) { tab = it }
            errorMessage?.let {
                Text(it, Modifier.padding(horizontal = WZ.Space.space8, vertical = WZ.Space.space3), style = wizardFont(WZ.FontSize.sm), color = theme.error)
            }
            LazyColumn(
                Modifier.weight(1f, fill = false),
                contentPadding = PaddingValues(vertical = WZ.Space.space3),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
            ) {
                when (tab) {
                    InboxTab.invites -> item(key = "invites") {
                        if (roomList.invites.isEmpty()) {
                            Empty(tr("inbox.emptyInvites"), "tray")
                        } else {
                            GroupedSection {
                                roomList.invites.forEachIndexed { index, invite ->
                                    if (index > 0) RowDivider()
                                    LaunchedEffect(invite.id) {
                                        val info = runCatching { session.client?.inviteInfo(invite.id) }.getOrNull()
                                        if (info != null) inviters[invite.id] = info.inviterName ?: info.inviterId
                                    }
                                    InviteRow(invite, inviters[invite.id], busyId == invite.id, acceptingId == invite.id, { accept(invite) }, { decline(invite) }) {
                                        onPreview(RoomPreviewRequest(invite.id))
                                    }
                                }
                            }
                        }
                    }
                    InboxTab.threads -> item(key = "threads") {
                        if (threads.isEmpty()) {
                            Empty(tr("inbox.emptyThreads"), "chat-dots")
                        } else {
                            GroupedSection {
                                threads.forEachIndexed { index, (room, thread) ->
                                    if (index > 0) RowDivider()
                                    ThreadRow(room, thread) {
                                        onOpenThread(room.id, thread.rootEventId)
                                        onDismiss()
                                    }
                                }
                            }
                        }
                    }
                    InboxTab.mentions -> item(key = "mentions") {
                        if (roomList.mentionRooms.isEmpty()) {
                            Empty(tr("inbox.emptyMentions"), "bell")
                        } else {
                            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space6)) {
                                GroupedSection {
                                    GroupedRow(tr("common.markAllRead"), icon = "envelope-simple-open", onClick = {
                                        scope.launch { roomList.markAsRead(roomList.mentionRooms) }
                                    })
                                }
                                GroupedSection {
                                    visibleMentions.forEachIndexed { index, (room, mention) ->
                                        if (index > 0) RowDivider()
                                        MentionMessageRow(
                                            room,
                                            mention,
                                            onOpen = {
                                                onOpenRoom(room.id)
                                                onDismiss()
                                            },
                                            onMarkRead = { scope.launch { roomList.markAsRead(listOf(room)) } },
                                        )
                                    }
                                    if (visibleMentions.isEmpty()) roomList.mentionRooms.forEachIndexed { index, room ->
                                        if (index > 0) RowDivider()
                                        MentionRow(
                                            room,
                                            onOpen = {
                                                onOpenRoom(room.id)
                                                onDismiss()
                                            },
                                            onMarkRead = { scope.launch { roomList.markAsRead(listOf(room)) } },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.navigationBarsPadding())
        }
    }
}

/** Two equal halves, the active one raised, each with its count */
@Composable
private fun Tabs(selected: InboxTab, invites: Int, mentions: Int, threads: Int, threadMention: Boolean, onSelect: (InboxTab) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3)
            .clip(CircleShape)
            .background(theme.fill)
            .padding(WZ.Space.space1),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1),
    ) {
        TabButton(tr("inbox.tabInvites"), invites, theme.accent, selected == InboxTab.invites) { onSelect(InboxTab.invites) }
        TabButton(tr("inbox.tabMentions"), mentions, theme.danger, selected == InboxTab.mentions) { onSelect(InboxTab.mentions) }
        TabButton(tr("inbox.tabThreads"), threads, if (threadMention) theme.danger else theme.accent, selected == InboxTab.threads) { onSelect(InboxTab.threads) }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.TabButton(title: String, count: Int, color: Color, isActive: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .weight(1f)
            .height(WZ.Space.space10)
            .clip(CircleShape)
            .background(if (isActive) theme.bgTertiary else Color.Transparent)
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3, Alignment.CenterHorizontally),
    ) {
        Text(
            title,
            style = wizardFont(WZ.FontSize.md, if (isActive) FontWeight.SemiBold else FontWeight.Normal),
            color = if (isActive) theme.textPrimary else theme.textMuted,
        )
        if (count > 0) CountBadge(count, color)
    }
}

@Composable
private fun Empty(text: String, icon: String) {
    Column(
        Modifier.fillMaxWidth().padding(vertical = WZ.Space.space10),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon(icon, size = WZ.SizeIcon.xl, tint = theme.textMuted)
        Text(text, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
    }
}

/** The room's avatar with the same type badge the room list shows */
@Composable
private fun RoomAvatar(room: RoomSummary) {
    Box {
        Avatar(room.displayName, room.avatarUrl, WZ.SizeAvatar.md, initial = !room.isDirect, id = room.avatarId)
        if (!room.isDirect) {
            Box(
                Modifier
                    .align(Alignment.BottomEnd)
                    .offset(WZ.Space.space2, WZ.Space.space2)
                    .size(WZ.Space.space7)
                    .clip(CircleShape)
                    .background(theme.bgPrimary)
                    .border(WZ.BorderWidth.thin, theme.border, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                PhIcon(
                    if (room.isSpace) "stack" else if (room.isVoice) "speaker-high" else "hash-straight",
                    if (room.isSpace || room.isVoice) PhWeight.regular else PhWeight.bold,
                    size = WZ.SizeIcon.xs,
                    tint = theme.textMuted,
                )
            }
        }
    }
}

@Composable
private fun RoundButton(icon: String, label: String, background: Color, tint: Color, enabled: Boolean, onClick: () -> Unit, weight: PhWeight = PhWeight.bold, loading: Boolean = false, modifier: Modifier = Modifier) {
    Box(
        modifier.size(WZ.Space.space10).clip(CircleShape).background(background).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (loading) {
            Spinner(size = WZ.SizeIcon.sm, color = tint)
        } else {
            PhIcon(icon, weight, size = WZ.SizeIcon.sm, tint = tint, contentDescription = label)
        }
    }
}

@Composable
private fun InviteRow(invite: RoomSummary, inviterName: String?, busy: Boolean, accepting: Boolean, onAccept: () -> Unit, onDecline: () -> Unit, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().alpha(if (busy && !accepting) 0.5f else 1f).clickable(enabled = !busy, onClick = onClick).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        RoomAvatar(invite)
        Column(Modifier.weight(1f)) {
            Text(
                invite.displayName,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            inviterName?.let {
                Text(
                    tr("inbox.invitedBy", it),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        RoundButton("x", tr("common.decline"), theme.fill, theme.textPrimary, !busy, onDecline, modifier = Modifier.alpha(if (accepting) 0.4f else 1f))
        RoundButton("check", tr("common.accept"), theme.accent, theme.textOnAccent, !busy, onAccept, loading = accepting)
    }
}

@Composable
private fun MentionRow(room: RoomSummary, onOpen: () -> Unit, onMarkRead: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        RoomAvatar(room)
        Column(Modifier.weight(1f)) {
            Text(
                room.displayName,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                if (room.mentionCount == 1) tr("inbox.youWereMentioned") else tr("inbox.youWereMentionedTimes", room.mentionCount),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                maxLines = 1,
            )
        }
        MentionBadge(room.mentionCount)
        RoundButton("envelope-simple-open", tr("common.markRead"), theme.fill, theme.textPrimary, true, onMarkRead, PhWeight.regular)
    }
}

@Composable
private fun MentionMessageRow(room: RoomSummary, mention: UnreadMention, onOpen: () -> Unit, onMarkRead: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        RoomAvatar(room)
        Column(Modifier.weight(1f)) {
            Text(
                room.displayName,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                tr("inbox.mentionedYou", withVia(mention.persona, mention.senderName ?: mention.sender)),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        RoundButton("envelope-simple-open", tr("common.markRead"), theme.fill, theme.textPrimary, true, onMarkRead, PhWeight.regular)
    }
}

@Composable
private fun ThreadRow(room: RoomSummary, thread: UnreadThread, onOpen: () -> Unit) {
    val sender = withVia(thread.latestPersona, thread.latestSenderName ?: thread.latestSender)
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        RoomAvatar(room)
        Column(Modifier.weight(1f)) {
            Text(
                thread.rootBody?.let { "${room.displayName} · $it" } ?: room.displayName,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                thread.latestBody?.let { tr("inbox.threadReply", sender, it) } ?: tr("inbox.threadReplied", sender),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        UnreadDot(mention = thread.mentions > 0)
    }
}

@Composable
private fun withVia(persona: PersonaView?, account: String): String {
    val name = persona?.displayName ?: return account
    return "$name (${tr("timeline.personaVia", account)})"
}

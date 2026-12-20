package org.wizardchat.android.ui.people

import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.room.JumpToDateDialog
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import org.wizardchat.android.LocalSession
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.canSendState
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.memberProfile
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.settings.CopyRow as SettingsCopyRow
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.room.PinnedMessagesScreen
import org.wizardchat.android.ui.room.ReportDialog
import org.wizardchat.android.ui.room.RoomMediaScreen
import org.wizardchat.android.ui.search.RoomSearchScreen
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.NotificationMode
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.SoundPack
import org.wizardchat.android.ui.voice.SoundPackEditorScreen
import org.wizardchat.android.ui.voice.RoomSoundPacksScreen
import org.wizardchat.core.WizardClient
import org.wizardchat.core.RichBlock
import org.wizardchat.tokens.WZ

/** Pages pushed inside room and space settings */
internal sealed interface PeoplePage {
    data class Members(val roomId: String) : PeoplePage
    data class Roles(val roomId: String) : PeoplePage
    data class Packs(val roomId: String) : PeoplePage
    data class PackEditor(val roomId: String, val key: String, val content: JsonObject, val canEdit: Boolean) : PeoplePage
    data class SoundPacks(val roomId: String) : PeoplePage
    data class SoundPackEditor(val roomId: String, val pack: SoundPack, val canEdit: Boolean) : PeoplePage
    data object Search : PeoplePage
    data object Media : PeoplePage
    data class Pinned(val canPin: Boolean) : PeoplePage
    data object Bridges : PeoplePage
    data class Nickname(val roomId: String, val space: Boolean) : PeoplePage
    data class Security(val roomId: String, val space: Boolean, val direct: Boolean = false) : PeoplePage
    data class Addresses(val roomId: String) : PeoplePage
    data class Audit(val roomId: String) : PeoplePage
    data class SpaceOverview(val spaceId: String) : PeoplePage
    data object Edit : PeoplePage
}

/** The pages shared by room and space settings; false for pages the caller shows itself */
@Composable
internal fun SharedPage(page: PeoplePage, push: (PeoplePage) -> Unit, pop: () -> Unit): Boolean {
    when (page) {
        is PeoplePage.Members -> MembersScreen(page.roomId, pop)
        is PeoplePage.Roles -> RolesPermissionsScreen(page.roomId, pop)
        is PeoplePage.Nickname -> NicknameScreen(page.roomId, page.space, pop)
        is PeoplePage.Security -> RoomSecurityScreen(page.roomId, page.space, page.direct, pop)
        is PeoplePage.Addresses -> RoomAddressesScreen(page.roomId, pop)
        is PeoplePage.Audit -> AuditLogScreen(page.roomId, pop)
        is PeoplePage.Packs -> RoomPacksScreen(page.roomId, pop) { key, content, canEdit ->
            push(PeoplePage.PackEditor(page.roomId, key, content, canEdit))
        }
        is PeoplePage.PackEditor -> PackEditorScreen(page.roomId, page.key, page.content, page.canEdit, pop)
        is PeoplePage.SoundPacks -> RoomSoundPacksScreen(page.roomId, pop) { pack, canEdit ->
            push(PeoplePage.SoundPackEditor(page.roomId, pack, canEdit))
        }
        is PeoplePage.SoundPackEditor -> {
            val client = LocalSession.current.client
            SoundPackEditorScreen(page.roomId, page.pack, page.canEdit, pop, onDelete = {
                runCatching { client?.deleteSoundPack(page.roomId, page.pack.stateKey ?: "") }
            })
        }
        else -> return false
    }
    return true
}

/** Room details and settings; `onJump` opens a message */
@Composable
fun RoomSettingsSheet(
    room: RoomSummary,
    client: WizardClient,
    onDismiss: () -> Unit,
    onMediaReply: ((ChatEntry) -> Unit)? = null,
    onJump: (String) -> Unit,
) {
    val context = LocalContext.current
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var stack by remember { mutableStateOf(listOf<PeoplePage>()) }
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var topicBlocks by remember { mutableStateOf(emptyList<RichBlock>()) }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var hasCustomAvatar by remember { mutableStateOf(false) }
    var memberCount by remember { mutableStateOf(0L) }
    var alias by remember { mutableStateOf<String?>(null) }
    var canEditName by remember { mutableStateOf(false) }
    var canEditTopic by remember { mutableStateOf(false) }
    var canEditAvatar by remember { mutableStateOf(false) }
    var canPin by remember { mutableStateOf(false) }
    var canAudit by remember { mutableStateOf(false) }
    var roomVersion by remember { mutableStateOf<String?>(null) }
    var confirmUpgrade by remember { mutableStateOf(false) }
    var upgrading by remember { mutableStateOf(false) }
    var bridges by remember { mutableStateOf<List<RoomBridge>>(emptyList()) }
    var pinnedCount by remember { mutableStateOf(0) }
    var showJumpToDate by remember { mutableStateOf(false) }
    var showNotifications by remember { mutableStateOf(false) }
    var notificationMode by remember { mutableStateOf(session.roomList?.notificationMode(room) ?: room.notificationMode) }
    var confirmLeave by remember { mutableStateOf(false) }
    var reportingRoom by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloads by remember { mutableIntStateOf(0) }

    // Coming back from a page refreshes the counts
    LaunchedEffect(reloads, stack.isEmpty()) {
        if (stack.isNotEmpty()) return@LaunchedEffect
        val info = runCatching { client.roomDetails(room.id) }.getOrNull()
        name = info?.name ?: room.name ?: ""
        topic = info?.topic ?: ""
        topicBlocks = info?.topicBlocks.orEmpty()
        val custom = info?.avatarUrl
        hasCustomAvatar = custom != null
        val partner = room.dmUserId
        avatarUrl = when {
            custom != null -> custom
            room.isDirect && partner != null -> session.memberProfile(partner, room.id).avatarUrl ?: room.dmUserAvatar
            info == null -> room.avatarUrl
            else -> null
        }
        alias = info?.canonicalAlias
        pinnedCount = info?.pinnedEventIds?.size ?: 0
        memberCount = info?.memberCount ?: room.memberCount
        info?.permissions?.let { permissions ->
            canEditName = permissions.changeName
            canEditTopic = permissions.changeTopic
            canEditAvatar = permissions.changeAvatar
            canPin = permissions.pin
            canAudit = permissions.kick || permissions.ban || permissions.redactOthers
        }
        bridges = loadBridges(session, room.id)
        if (!room.isDirect && session.canSendState("m.room.tombstone", room.id)) {
            roomVersion = runCatching { client.roomSettings(room.id) }.getOrNull()?.roomVersion
        }
    }

    fun upgrade() {
        // The old room leaves the room list once it's replaced, taking this sheet and its scope with it
        ProcessLifecycleOwner.get().lifecycleScope.launch {
            upgrading = true
            try {
                val parents = runCatching { client.spaceGraph() }.getOrDefault(emptyList())
                    .filter { node -> node.children.any { it.roomId == room.id } }
                    .map { it.spaceId }
                val joinRule = runCatching { client.roomSettings(room.id) }.getOrNull()?.joinRule
                val members = runCatching { client.members(room.id) }.getOrDefault(emptyList())
                val version = client.serverCapabilities().defaultRoomVersion
                val newRoom = client.upgradeRoom(room.id, version)
                coroutineScope {
                    val invites = if (joinRule == "public") emptyList() else members
                        .filter { !it.isInvite && it.userId != session.userId }
                        .map { member -> async { runCatching { client.invite(newRoom, member.userId) } } }
                    val links = parents.map { parent -> async { runCatching { client.addToSpace(parent, newRoom, false) } } }
                    (invites + links).awaitAll()
                }
                onDismiss()
                navigator.openRoom(newRoom)
            } catch (e: Exception) {
                error = L10n.format("room.upgrade.failed", errorText(e))
            } finally {
                upgrading = false
            }
        }
    }

    fun setNotificationMode(mode: NotificationMode?) {
        notificationMode = mode
        scope.launch {
            val roomList = session.roomList
            if (roomList != null) {
                roomList.setNotificationMode(room, mode)
                notificationMode = roomList.notificationMode(room)
            } else {
                runCatching { client.setRoomNotificationMode(room.id, mode) }.onFailure { notificationMode = room.notificationMode }
            }
        }
    }

    val push = { page: PeoplePage -> if (stack.lastOrNull() != page) stack = stack + page }
    val pop = { stack = stack.dropLast(1) }

    WizardSheet(onDismiss) {
        CompositionLocalProvider(LocalCloseParents provides onDismiss) {
            BackHandler(enabled = stack.isNotEmpty()) { pop() }
            val page = stack.lastOrNull()
            if (page == PeoplePage.Edit) {
                RoomEditScreen(
                    room.id, room.displayName, room.id, avatarUrl, name, topic,
                    canEditName, canEditTopic, canEditAvatar,
                    onSaved = { reloads++ },
                    pop = pop,
                    initial = !room.isDirect,
                    resetAvatarConfirm = if (room.isDirect && hasCustomAvatar) tr("room.dm.resetAvatarConfirm", room.dmUserName ?: room.displayName) else null,
                )
            } else if (page != null) {
                if (!SharedPage(page, push, pop)) {
                    SheetPage {
                        when (page) {
                            PeoplePage.Search -> RoomSearchScreen(room, client, { eventId ->
                                onDismiss()
                                onJump(eventId)
                            }, pop)
                            PeoplePage.Media -> RoomMediaScreen(room, client, onMediaReply, { entry -> entry.eventId?.let(onJump) }, pop)
                            is PeoplePage.Pinned -> PinnedMessagesScreen(room, client, page.canPin, pop)
                            PeoplePage.Bridges -> RoomBridgesScreen(room.id, bridges, pop)
                            else -> {}
                        }
                    }
                }
            } else {
            SheetPage {
                SheetBar(
                    tr(if (room.isDirect) "room.info.conversation" else "room.settingsTitle"),
                    leading = { CloseButton(onDismiss) },
                    trailing = {
                        if (canEditName || canEditTopic || canEditAvatar) {
                            BarButton("pencil-simple", tr("common.edit"), { push(PeoplePage.Edit) })
                        }
                    },
                )
                FormList(Modifier.weight(1f)) {
                    item {
                        RoomInfoHeader(
                            {
                                ViewableAvatar(avatarUrl, room.displayName) {
                                    Avatar(room.displayName, avatarUrl, WZ.SizeAvatar.xl, initial = !room.isDirect, id = room.id)
                                }
                            },
                            name.ifEmpty { room.displayName },
                            alias,
                            topicBlocks,
                        )
                    }

                    item {
                        RoomQuickActions {
                            RoomQuickAction(tr("common.search"), "magnifying-glass") { push(PeoplePage.Search) }
                            RoomQuickAction(tr("room.header.jumpToDate"), "clock-counter-clockwise") { showJumpToDate = true }
                            RoomQuickAction(tr(notificationLabel(notificationMode)), notificationIcon(notificationMode)) { showNotifications = true }
                        }
                    }

                    item {
                        GroupedSection {
                            NavRow(tr("timeline.mediaLinksAndDocs"), "images", { push(PeoplePage.Media) })
                            RowDivider()
                            NavRow(tr("room.header.pinnedMessages"), "push-pin", { push(PeoplePage.Pinned(canPin)) }, value = "$pinnedCount")
                            RowDivider()
                            NavRow(tr("common.members"), "users", { push(PeoplePage.Members(room.id)) }, value = "$memberCount")
                        }
                    }

                    item {
                        GroupedSection {
                            NicknameRow(room.id, space = false, push)
                            RowDivider()
                            NavRow(tr("room.settings.security.title"), "lock", { push(PeoplePage.Security(room.id, space = false, direct = room.isDirect)) })
                            if (!room.isDirect) {
                                RowDivider()
                                NavRow(tr("room.settings.emojis.title"), "smiley", { push(PeoplePage.Packs(room.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.sounds.title"), "vinyl-record", { push(PeoplePage.SoundPacks(room.id)) })
                            }
                        }
                    }

                    if (!room.isDirect || roomVersion != null || prefs.developerMode) {
                        item {
                            GroupedSection {
                                var first = true
                                val divider = @Composable { if (first) first = false else RowDivider() }
                                if (!room.isDirect) {
                                    divider()
                                    NavRow(tr("room.settings.addresses.title"), "link-simple", { push(PeoplePage.Addresses(room.id)) })
                                    divider()
                                    NavRow(tr("room.settings.permissions.title"), "shield-check", { push(PeoplePage.Roles(room.id)) })
                                    if (canAudit) {
                                        divider()
                                        NavRow(tr("room.settings.audit.title"), "scroll", { push(PeoplePage.Audit(room.id)) })
                                    }
                                    if (bridges.isNotEmpty()) {
                                        divider()
                                        NavRow(tr("room.settings.bridges.title"), "plugs-connected", { push(PeoplePage.Bridges) }, value = "${bridges.size}")
                                    }
                                }
                                roomVersion?.let { version ->
                                    divider()
                                    NavRow(tr("room.upgrade.title"), "arrow-up", { if (!upgrading) confirmUpgrade = true }, value = version)
                                }
                                if (prefs.developerMode) {
                                    divider()
                                    SettingsCopyRow(tr("room.settings.general.id"), room.id)
                                }
                            }
                        }
                    }

                    item {
                        GroupedSection {
                            ActionRow(
                                tr(if (room.isDirect) "room.dm.leaveDm" else "room.leaveRoom"),
                                "sign-out",
                                { confirmLeave = true },
                                theme.danger,
                            )
                            RowDivider()
                            ActionRow(tr("room.reportRoom"), "flag", { reportingRoom = true }, theme.danger)
                        }
                    }
                    item { ErrorText(error) }
                }
            }

            if (showNotifications) WizardActionSheet(
                { showNotifications = false },
                listOf<NotificationMode?>(null, NotificationMode.all, NotificationMode.mentions, NotificationMode.mute).map { mode ->
                    MenuItem(tr(notificationLabel(mode)), notificationIcon(mode), checked = mode == notificationMode) { setNotificationMode(mode) }
                },
            )
            if (confirmUpgrade) {
                ConfirmDialog(
                    title = tr("room.upgrade.title"),
                    message = tr("room.upgrade.confirm"),
                    confirmLabel = tr("room.upgrade.title"),
                    onConfirm = ::upgrade,
                    onDismiss = { confirmUpgrade = false },
                )
            }
            if (reportingRoom) {
                ReportDialog(
                    onDismiss = { reportingRoom = false },
                    title = tr("room.reportRoomTitle"),
                    message = tr("room.reportRoomDesc"),
                ) { reason ->
                    scope.launch {
                        try {
                            client.reportRoom(room.id, reason.orEmpty())
                            CopyToast.show(L10n.format("room.reportRoomSuccess"))
                        } catch (e: Exception) {
                            error = L10n.format("room.reportRoomFailed", errorText(e))
                        }
                    }
                }
            }
            if (confirmLeave) {
                ConfirmDialog(
                    title = L10n.format("room.info.leaveConfirm", room.displayName),
                    confirmLabel = tr("common.leave"),
                    onConfirm = {
                        scope.launch {
                            runCatching { client.leave(room.id) }
                                .onSuccess { onDismiss() }
                                .onFailure {
                                    confirmLeave = false
                                    error = L10n.format("room.leaveFailed", errorText(it))
                                }
                        }
                    },
                    onDismiss = { confirmLeave = false },
                )
            }
            if (showJumpToDate) {
        JumpToDateDialog(client, room.id, { showJumpToDate = false }, onJump)
    }
            }
        }
    }
}

private fun notificationLabel(mode: NotificationMode?) = when (mode) {
    null -> "room.notifications.default"
    NotificationMode.all -> "room.notifications.all"
    NotificationMode.mentions -> "room.notifications.mentions"
    NotificationMode.mute -> "room.notifications.mute"
}

private fun notificationIcon(mode: NotificationMode?) = when (mode) {
    null -> "bell"
    NotificationMode.all -> "bell-ringing"
    NotificationMode.mentions -> "bell-simple"
    NotificationMode.mute -> "bell-slash"
}

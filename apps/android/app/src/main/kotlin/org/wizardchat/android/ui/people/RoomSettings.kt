package org.wizardchat.android.ui.people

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
import org.wizardchat.android.matrix.canSendState
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.memberProfile
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.settings.CopyRow as SettingsCopyRow
import org.wizardchat.android.ui.L10n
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
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.SoundPack
import org.wizardchat.android.ui.voice.SoundPackEditorScreen
import org.wizardchat.android.ui.voice.RoomSoundPacksScreen
import org.wizardchat.core.WizardClient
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
fun RoomSettingsSheet(room: RoomSummary, client: WizardClient, onDismiss: () -> Unit, onJump: (String) -> Unit) {
    val context = LocalContext.current
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var stack by remember { mutableStateOf(listOf<PeoplePage>()) }
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var originalName by remember { mutableStateOf("") }
    var originalTopic by remember { mutableStateOf("") }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var hasCustomAvatar by remember { mutableStateOf(false) }
    var confirmResetAvatar by remember { mutableStateOf(false) }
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
    var confirmLeave by remember { mutableStateOf(false) }
    var reportingRoom by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var reloads by remember { mutableIntStateOf(0) }
    val hasChanges = name != originalName || topic != originalTopic

    // Coming back from a page refreshes the counts
    LaunchedEffect(reloads, stack.isEmpty()) {
        if (stack.isNotEmpty()) return@LaunchedEffect
        val info = runCatching { client.roomDetails(room.id) }.getOrNull()
        if (!loaded) {
            name = info?.name ?: room.name ?: ""
            topic = info?.topic ?: ""
            originalName = name
            originalTopic = topic
            loaded = true
        }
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

    fun save() {
        scope.launch {
            saving = true
            try {
                if (name != originalName) client.setRoomName(room.id, name)
                if (topic != originalTopic) client.setRoomTopic(room.id, topic)
                originalName = name
                originalTopic = topic
                error = null
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                saving = false
            }
        }
    }

    val pickAvatar = rememberImagePicker { uri ->
        scope.launch {
            saving = true
            try {
                val jpeg = avatarJpeg(context, uri) ?: return@launch
                client.setRoomAvatar(room.id, jpeg, "image/jpeg")
                delay(500)
                avatarUrl = runCatching { client.roomDetails(room.id) }.getOrNull()?.avatarUrl
                hasCustomAvatar = avatarUrl != null
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                saving = false
            }
        }
    }

    val push = { page: PeoplePage -> if (stack.lastOrNull() != page) stack = stack + page }
    val pop = { stack = stack.dropLast(1) }

    WizardSheet(onDismiss) {
        CompositionLocalProvider(LocalCloseParents provides onDismiss) {
            BackHandler(enabled = stack.isNotEmpty()) { pop() }
            val page = stack.lastOrNull()
            if (page != null) {
                if (!SharedPage(page, push, pop)) {
                    SheetPage {
                        when (page) {
                            PeoplePage.Search -> RoomSearchScreen(room, client, { eventId ->
                                onDismiss()
                                onJump(eventId)
                            }, pop)
                            PeoplePage.Media -> RoomMediaScreen(room, client, pop)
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
                    trailing = { BarTextButton(tr("common.done"), onDismiss, bold = true) },
                )
                FormList(Modifier.weight(1f)) {
                    item {
                        Column(
                            Modifier.fillMaxWidth().padding(top = WZ.Space.space6, start = WZ.Space.space6, end = WZ.Space.space6),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                        ) {
                            AvatarWithBadge(room.displayName, avatarUrl, canEditAvatar, saving, pickAvatar, initial = !room.isDirect)
                            if (room.isDirect && canEditAvatar && hasCustomAvatar) {
                                BarTextButton(tr("room.settings.general.resetAvatar"), { confirmResetAvatar = true }, enabled = !saving)
                            }
                            Text(
                                name.ifEmpty { room.displayName },
                                style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold),
                                color = theme.textPrimary,
                                textAlign = TextAlign.Center,
                            )
                            alias?.let { Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textMuted) }
                        }
                    }

                    if (canEditName || canEditTopic || prefs.developerMode) {
                        item {
                            GroupedSection(header = tr("room.settings.general.title")) {
                                if (canEditName) {
                                    LabeledFormField(tr("common.name")) { FormField(name, { name = it }, tr("common.name"), horizontalPadding = 0.dp, verticalPadding = WZ.Space.space1) }
                                }
                                if (canEditName && canEditTopic) RowDivider()
                                if (canEditTopic) {
                                    LabeledFormField(tr("room.topic")) {
                                        FormField(topic, { topic = it }, tr("room.topicPlaceholder"), maxLines = 4, horizontalPadding = 0.dp, verticalPadding = WZ.Space.space1)
                                    }
                                }
                                if (prefs.developerMode) {
                                    if (canEditName || canEditTopic) RowDivider()
                                    SettingsCopyRow(tr("room.settings.general.id"), room.id)
                                }
                                if (hasChanges) {
                                    RowDivider()
                                    ActionRow(tr("common.save"), null, ::save, enabled = !saving)
                                }
                            }
                        }
                    }
                    if (!canEditName && !canEditTopic && topic.isNotEmpty()) {
                        item {
                            GroupedSection(header = tr("room.topic")) {
                                Text(
                                    topic,
                                    Modifier.padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space5),
                                    style = wizardFont(WZ.FontSize.lg),
                                    color = theme.textPrimary,
                                )
                            }
                        }
                    }

                    item {
                        GroupedSection {
                            NicknameRow(room.id, space = false, push)
                            RowDivider()
                            NavRow(tr("common.members"), "users", { push(PeoplePage.Members(room.id)) }, value = "$memberCount")
                            RowDivider()
                            NavRow(tr("search.title"), "magnifying-glass", { push(PeoplePage.Search) })
                            RowDivider()
                            NavRow(tr("timeline.mediaLinksAndDocs"), "images", { push(PeoplePage.Media) })
                            RowDivider()
                            NavRow(tr("room.header.pinnedMessages"), "push-pin", { push(PeoplePage.Pinned(canPin)) }, value = "$pinnedCount")
                            RowDivider()
                            ActionRow(tr("room.header.jumpToDate"), "clock-counter-clockwise", { showJumpToDate = true })
                            RowDivider()
                            NavRow(tr("room.settings.security.title"), "lock", { push(PeoplePage.Security(room.id, space = false, direct = room.isDirect)) })
                            if (!room.isDirect) {
                                RowDivider()
                                NavRow(tr("room.settings.addresses.title"), "link-simple", { push(PeoplePage.Addresses(room.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.permissions.title"), "shield-check", { push(PeoplePage.Roles(room.id)) })
                                if (canAudit) {
                                    RowDivider()
                                    NavRow(tr("room.settings.audit.title"), "scroll", { push(PeoplePage.Audit(room.id)) })
                                }
                                RowDivider()
                                NavRow(tr("room.settings.emojis.title"), "smiley", { push(PeoplePage.Packs(room.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.sounds.title"), "vinyl-record", { push(PeoplePage.SoundPacks(room.id)) })
                                if (bridges.isNotEmpty()) {
                                    RowDivider()
                                    NavRow(tr("room.settings.bridges.title"), "plugs-connected", { push(PeoplePage.Bridges) }, value = "${bridges.size}")
                                }
                            }
                        }
                    }

                    roomVersion?.let { version ->
                        item {
                            GroupedSection(footer = L10n.format("room.upgrade.currentVersion", version)) {
                                ActionRow(tr("room.upgrade.title"), "arrow-up", { confirmUpgrade = true }, enabled = !upgrading)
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

            if (confirmResetAvatar) {
                ConfirmDialog(
                    title = tr("room.dm.resetAvatarConfirm", room.dmUserName ?: room.displayName),
                    confirmLabel = tr("room.settings.general.resetAvatar"),
                    onConfirm = {
                        scope.launch {
                            saving = true
                            try {
                                client.removeRoomAvatar(room.id)
                                hasCustomAvatar = false
                                val partner = room.dmUserId
                                avatarUrl = if (partner != null) session.memberProfile(partner, room.id).avatarUrl ?: room.dmUserAvatar else null
                            } catch (e: Exception) {
                                error = errorText(e)
                            } finally {
                                saving = false
                            }
                        }
                    },
                    onDismiss = { confirmResetAvatar = false },
                )
            }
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

@Composable
internal fun LabeledFormField(label: String, field: @Composable () -> Unit) {
    Column(Modifier.padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)) {
        Text(label, style = wizardFont(WZ.FontSize.sm, FontWeight.Medium), color = theme.textMuted)
        field()
    }
}

@Composable
private fun RoomAvatar(name: String, url: String?, canEdit: Boolean, onPick: () -> Unit, cornerRadius: Dp?, initial: Boolean) {
    if (!canEdit) {
        Avatar(name, url, WZ.SizeAvatar.xl, cornerRadius, initial = initial)
        return
    }
    val label = tr("room.info.changePicture")
    Box(
        Modifier
            .clip(if (cornerRadius == null) CircleShape else RoundedCornerShape(cornerRadius))
            .clickable(onClick = onPick)
            .semantics { contentDescription = label },
    ) {
        Avatar(name, url, WZ.SizeAvatar.xl, cornerRadius, initial = initial)
    }
}

/** A room or space picture with a camera badge when it can be changed */
@Composable
internal fun AvatarWithBadge(
    name: String,
    url: String?,
    canEdit: Boolean,
    saving: Boolean,
    onPick: () -> Unit,
    cornerRadius: Dp? = null,
    badgeSize: Dp = WZ.Space.space9,
    bordered: Boolean = true,
    initial: Boolean = false,
) {
    Box {
        RoomAvatar(name, url, canEdit, onPick, cornerRadius, initial)
        if (canEdit) {
            CameraBadge(
                saving,
                badgeSize,
                Modifier
                    .align(Alignment.BottomEnd)
                    .then(if (bordered) Modifier.border(WZ.BorderWidth.thick, theme.bgSecondary, CircleShape) else Modifier),
            )
        }
    }
}

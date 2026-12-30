package org.wizardchat.android.ui.people

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MemberDirectory
import org.wizardchat.android.matrix.StatusDirectory
import org.wizardchat.android.matrix.StatusEmoji
import org.wizardchat.android.matrix.ignore
import org.wizardchat.android.matrix.memberProfile
import org.wizardchat.android.matrix.profile
import org.wizardchat.android.matrix.pronouns
import org.wizardchat.android.matrix.startDirectMessage
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PresenceStatusMenu
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.room.ReportDialog
import org.wizardchat.android.ui.settings.VerificationModel
import org.wizardchat.android.ui.settings.VerificationSheet
import org.wizardchat.android.ui.theme.ROLE_EVENTS
import org.wizardchat.android.ui.theme.RoleIconView
import org.wizardchat.android.ui.theme.rememberRoomRoles
import org.wizardchat.android.ui.theme.roleColor
import org.wizardchat.android.ui.theme.roleLabel
import org.wizardchat.android.ui.theme.roleOf
import org.wizardchat.android.ui.theme.senderStyle
import org.wizardchat.android.ui.theme.tagColor
import org.wizardchat.android.ui.theme.tagLabel
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.Member
import org.wizardchat.core.MemberEntry
import org.wizardchat.core.MemberRole
import org.wizardchat.core.MutualRoom
import org.wizardchat.core.RoleIcon
import org.wizardchat.core.RoomRoles
import org.wizardchat.core.UserTrust
import org.wizardchat.tokens.WZ

/** A room's members grouped by role (a page inside room or space settings) */
@Composable
internal fun MembersScreen(roomId: String, onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var members by remember { mutableStateOf(listOf<Member>()) }
    var knocking by remember { mutableStateOf(listOf<MemberEntry>()) }
    var banned by remember { mutableStateOf(listOf<MemberEntry>()) }
    var nonMembers by remember { mutableStateOf(listOf<Member>()) }
    val nonMemberProfiles = remember { mutableStateMapOf<String, MemberDirectory.Profile>() }
    var loaded by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<String?>(null) }
    var showInvite by remember { mutableStateOf(false) }
    var canInvite by remember { mutableStateOf(false) }
    var roles by remember { mutableStateOf<RoomRoles?>(null) }

    suspend fun load() {
        val client = session.client ?: return
        members = runCatching { client.members(roomId) }.getOrDefault(emptyList())
        roles = runCatching { client.roomRoles(roomId) }.getOrNull() ?: roles
        val permissions = runCatching { client.roomDetails(roomId) }.getOrNull()?.permissions
        canInvite = permissions?.invite ?: false
        knocking = if (canInvite) runCatching { client.membersInState(roomId, "knock") }.getOrDefault(emptyList()) else emptyList()
        banned = if (permissions?.ban == true) runCatching { client.membersInState(roomId, "ban") }.getOrDefault(emptyList()) else emptyList()
        nonMembers = if (permissions?.changePermissions == true) runCatching { client.roleHoldersOutside(roomId) }.getOrDefault(emptyList()) else emptyList()
        loaded = true
    }
    LaunchedEffect(roomId) {
        load()
        val client = session.client ?: return@LaunchedEffect
        val changes = Channel<Unit>(Channel.CONFLATED)
        val subscription = client.watchStateChanges {
            if (it.roomId == roomId && (it.eventType == "m.room.member" || it.eventType in ROLE_EVENTS)) changes.trySend(Unit)
        }
        try {
            for (change in changes) load()
        } finally {
            subscription.cancel()
        }
    }

    LaunchedEffect(nonMembers) {
        nonMembers.filter { it.displayName == null && it.userId !in nonMemberProfiles }.forEach { member ->
            launch { nonMemberProfiles[member.userId] = session.memberProfile(member.userId, null) }
        }
    }

    fun matching(list: List<Member>) = if (search.isEmpty()) {
        list
    } else {
        list.filter { (it.displayName ?: "").contains(search, ignoreCase = true) || it.userId.contains(search, ignoreCase = true) }
    }
    val filtered = matching(members)
    val joined = filtered.filter { !it.isInvite }
    fun matchingEntries(entries: List<MemberEntry>) = if (search.isEmpty()) {
        entries
    } else {
        entries.filter { (it.displayName ?: "").contains(search, ignoreCase = true) || it.userId.contains(search, ignoreCase = true) }
    }
    val pending = matchingEntries(knocking)
    val bannedMatches = matchingEntries(banned)
    fun sorted(list: List<Member>) = list.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })
    val roleGroups = roles?.let { current ->
        joined.groupBy { current.roleOf(it.userId) }
            .toList()
            .sortedByDescending { (role, _) -> role.level ?: Long.MAX_VALUE }
            .map { (role, list) -> role to sorted(list) }
    }.orEmpty()
    // Leaving a room drops the name from its member list
    val namedNonMembers = nonMembers.map { member ->
        val profile = nonMemberProfiles[member.userId]
        member.copy(displayName = member.displayName ?: profile?.name, avatarUrl = member.avatarUrl ?: profile?.avatarUrl)
    }
    val nonMemberMatches = sorted(matching(namedNonMembers)).sortedByDescending { it.level }
    val invited = sorted(filtered.filter { it.isInvite })

    SheetPage {
        WizardTopBar(tr("common.members"), onBack = onBack)
        WizardSearchField(
            search,
            { search = it },
            tr("room.settings.members.searchMembers"),
            Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
        )
        Box(Modifier.weight(1f)) {
            FormList {
                if (canInvite) {
                    item {
                        GroupedSection {
                            ActionRow(tr("room.members.invite"), "user-plus", { showInvite = true })
                        }
                    }
                }
                if (pending.isNotEmpty()) {
                    item(key = "pending") {
                        EntrySection("${tr("room.members.pending")}  ${pending.size}", pending) { selected = it }
                    }
                }
                roleGroups.forEach { (role, list) ->
                    item(key = "role${role.level}|${role.exact}") {
                        GroupedSection(headerContent = { RoleHeader(role, list.size) }) {
                            list.forEachIndexed { index, member ->
                                if (index > 0) RowDivider()
                                MemberRow(member, roles) { selected = member.userId }
                            }
                        }
                    }
                }
                if (invited.isNotEmpty()) {
                    item(key = "invited") {
                        GroupedSection(header = "${tr("room.members.invited")}  ${invited.size}") {
                            invited.forEachIndexed { index, member ->
                                if (index > 0) RowDivider()
                                MemberRow(member, roles) { selected = member.userId }
                            }
                        }
                    }
                }
                if (nonMemberMatches.isNotEmpty()) {
                    item(key = "nonMembers") {
                        GroupedSection(header = "${tr("room.members.nonMembers")}  ${nonMemberMatches.size}") {
                            nonMemberMatches.forEachIndexed { index, member ->
                                if (index > 0) RowDivider()
                                PersonRow(
                                    member.displayName,
                                    member.userId,
                                    member.avatarUrl,
                                    { selected = member.userId },
                                    subtitle = roles?.roleOf(member.userId)?.let { roleLabel(it) } ?: roleName(member.level),
                                )
                            }
                        }
                    }
                }
                if (bannedMatches.isNotEmpty()) {
                    item(key = "banned") {
                        EntrySection("${tr("room.members.banned")}  ${bannedMatches.size}", bannedMatches) { selected = it }
                    }
                }
            }
            if (!loaded) Spinner(Modifier.align(Alignment.Center))
        }
    }

    selected?.let { userId ->
        UserProfileSheet(userId, roomId, onDismiss = { selected = null }, onChanged = { scope.launch { load() } })
    }
    if (showInvite) {
        UserPickerSheet(UserPickerMode.Invite, { showInvite = false }, roomId, onDone = { scope.launch { load() } })
    }
}

@Composable
private fun RowScope.RoleHeader(role: MemberRole, count: Int) {
    role.icon?.let { RoleIconView(it, WZ.FontSize.sm) }
    Text(
        roleLabel(role),
        Modifier.weight(1f, fill = false),
        style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
        color = theme.textMuted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
    Text("$count", style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textMuted)
}

@Composable
private fun EntrySection(header: String, entries: List<MemberEntry>, onSelect: (String) -> Unit) {
    GroupedSection(header = header) {
        entries.forEachIndexed { index, entry ->
            if (index > 0) RowDivider()
            PersonRow(
                entry.displayName,
                entry.userId,
                entry.avatarUrl,
                { onSelect(entry.userId) },
                subtitle = entry.reason ?: entry.userId,
                showUserId = false,
            )
        }
    }
}

@Composable
private fun MemberRow(member: Member, roles: RoomRoles?, onClick: () -> Unit) {
    val session = LocalSession.current
    val own = member.userId == session.userId
    var fetched by remember(member.userId) { mutableStateOf<String?>(null) }
    LaunchedEffect(member.userId) {
        val client = session.client ?: return@LaunchedEffect
        if (!own && !member.isInvite) fetched = StatusDirectory.status(member.userId, client)?.text
    }
    val status = if (own) session.customStatus?.text else fetched
    PersonRow(
        member.displayName,
        member.userId,
        member.avatarUrl,
        onClick,
        subtitle = status,
        showUserId = false,
        presence = !member.isInvite,
        sender = senderStyle(member.userId, roles),
    )
}

private enum class ProfileAction { Kick, Ban, Ignore }

/** A user's profile and actions */
@Composable
fun UserProfileSheet(userId: String, roomId: String?, onDismiss: () -> Unit, onChanged: () -> Unit = {}) {
    val session = LocalSession.current
    val navigator = LocalNavigator.current
    val closeParents = LocalCloseParents.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf<String?>(null) }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var statusText by remember { mutableStateOf<String?>(null) }
    var pronouns by remember { mutableStateOf<String?>(null) }
    var rights by remember { mutableStateOf(RoleRights(0, false)) }
    var level by remember { mutableStateOf(0L) }
    var isMember by remember { mutableStateOf(false) }
    var isNonMember by remember { mutableStateOf(false) }
    var canInvite by remember { mutableStateOf(false) }
    var canKick by remember { mutableStateOf(false) }
    var canBan by remember { mutableStateOf(false) }
    var canRemoveMessages by remember { mutableStateOf(false) }
    var messagesToRemove by remember { mutableStateOf(listOf<String>()) }
    var knock by remember { mutableStateOf<MemberEntry?>(null) }
    var canApprove by remember { mutableStateOf(false) }
    var ban by remember { mutableStateOf<MemberEntry?>(null) }
    var canUnban by remember { mutableStateOf(false) }
    var confirmUnban by remember { mutableStateOf(false) }
    var canReject by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<ProfileAction?>(null) }
    var reporting by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloads by remember { mutableIntStateOf(0) }
    var existingDm by remember { mutableStateOf<String?>(null) }
    var mutualRooms by remember { mutableStateOf<List<MutualRoom>>(emptyList()) }
    var mutualOpen by remember { mutableStateOf(false) }
    var trust by remember { mutableStateOf<UserTrust?>(null) }
    var trustReloads by remember { mutableIntStateOf(0) }
    var verification by remember { mutableStateOf<VerificationModel?>(null) }
    val isMe = userId == session.userId
    val roles = rememberRoomRoles(roomId)

    LaunchedEffect(userId, trustReloads) {
        if (!isMe) trust = runCatching { session.client?.userTrust(userId) }.getOrNull()
    }

    DisposableEffect(userId) {
        val subscription = if (isMe) null else session.client?.watchTrustChanges { ids -> if (userId in ids) scope.launch { trustReloads++ } }
        onDispose { subscription?.cancel() }
    }

    LaunchedEffect(userId) {
        if (!isMe) existingDm = runCatching { session.client?.existingDm(userId) }.getOrNull()
        pronouns = session.pronouns(userId)
        if (!isMe) mutualRooms = runCatching { session.client?.mutualRooms(userId) }.getOrNull().orEmpty()
    }

    LaunchedEffect(userId, roomId, reloads) {
        val client = session.client
        isNonMember = false
        canInvite = false
        val member = if (roomId != null && client != null) {
            runCatching { client.members(roomId) }.getOrNull()?.firstOrNull { it.userId == userId }
        } else {
            null
        }
        if (roomId != null && client != null && member != null) {
            name = member.displayName
            avatarUrl = member.avatarUrl
            level = member.level
            isMember = true
            rights = RoleRights.load(client, roomId)
            if (!isMe) {
                runCatching { client.roomDetails(roomId) }.getOrNull()?.permissions?.let { permissions ->
                    canKick = permissions.kick && level < rights.ownLevel
                    canBan = permissions.ban && level < rights.ownLevel
                    canRemoveMessages = permissions.redactOthers && level < rights.ownLevel
                }
            }
        } else if (roomId != null && client != null && !isMe) {
            val knocking = runCatching { client.membersInState(roomId, "knock") }.getOrNull()?.firstOrNull { it.userId == userId }
            val banned = if (knocking == null) runCatching { client.membersInState(roomId, "ban") }.getOrNull()?.firstOrNull { it.userId == userId } else null
            (knocking ?: banned)?.let { entry ->
                knock = knocking
                ban = banned
                name = entry.displayName
                avatarUrl = entry.avatarUrl
                runCatching { client.roomDetails(roomId) }.getOrNull()?.permissions?.let { permissions ->
                    canApprove = permissions.invite
                    canReject = permissions.kick
                    canUnban = permissions.ban
                }
            }
            val nonMember = if (knocking == null && banned == null) {
                runCatching { client.roleHoldersOutside(roomId) }.getOrNull()?.firstOrNull { it.userId == userId }
            } else {
                null
            }
            if (nonMember != null) {
                name = nonMember.displayName
                avatarUrl = nonMember.avatarUrl
                level = nonMember.level
                rights = RoleRights.load(client, roomId)
                isNonMember = true
                runCatching { client.roomDetails(roomId) }.getOrNull()?.permissions?.let { permissions ->
                    canInvite = permissions.invite
                    canBan = permissions.ban && level < rights.ownLevel
                    canRemoveMessages = permissions.redactOthers && level < rights.ownLevel
                }
            }
        }
        run {
            session.profile(userId)?.let { profile ->
                name = name ?: profile.displayName
                avatarUrl = avatarUrl ?: profile.avatarUrl
                statusText = profile.customStatus?.takeIf { (it.expiresAt ?: Long.MAX_VALUE) > System.currentTimeMillis() }?.text
            }
        }
    }

    fun message() {
        scope.launch {
            busy = true
            try {
                val room = session.startDirectMessage(userId)
                onDismiss()
                closeParents()
                navigator.openRoom(room)
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                busy = false
            }
        }
    }

    fun invite() {
        val room = roomId ?: return
        scope.launch {
            busy = true
            try {
                session.requireClient.invite(room, userId)
                onChanged()
                onDismiss()
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
            } finally {
                busy = false
            }
        }
    }

    fun answerKnock(approve: Boolean) {
        val room = roomId ?: return
        scope.launch {
            busy = true
            try {
                if (approve) session.requireClient.acceptKnock(room, userId) else session.requireClient.rejectKnock(room, userId)
                onChanged()
                onDismiss()
            } catch (e: Exception) {
                error = L10n.format(if (approve) "common.error" else "common.error", errorText(e))
            } finally {
                busy = false
            }
        }
    }

    fun prepareRemoval() {
        val room = roomId ?: return
        scope.launch {
            val ids = runCatching { session.requireClient.recentUserMessages(room, userId) }.getOrDefault(emptyList())
            if (ids.isEmpty()) CopyToast.show(L10n.format("profile.noMessagesToRemove")) else messagesToRemove = ids
        }
    }

    fun removeMessages(ids: List<String>) {
        val room = roomId ?: return
        scope.launch {
            busy = true
            try {
                session.requireClient.redactEvents(room, ids)
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
            } finally {
                busy = false
            }
        }
    }

    fun unban() {
        val room = roomId ?: return
        scope.launch {
            busy = true
            try {
                session.requireClient.unban(room, userId)
                onChanged()
                onDismiss()
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
            } finally {
                busy = false
            }
        }
    }

    fun perform(action: ProfileAction) {
        val why = reason.ifEmpty { null }
        reason = ""
        scope.launch {
            try {
                when (action) {
                    ProfileAction.Kick -> if (roomId != null) session.requireClient.kick(roomId, userId, why)
                    ProfileAction.Ban -> if (roomId != null) session.requireClient.ban(roomId, userId, why)
                    ProfileAction.Ignore -> session.ignore(userId)
                }
                onChanged()
                onDismiss()
            } catch (e: Exception) {
                error = errorText(e)
            }
        }
    }

    WizardSheet(onDismiss) {
        SheetBar("", leading = { CloseButton(onDismiss) })
        FormList {
            item {
                Column(
                    Modifier.fillMaxWidth().padding(top = WZ.Space.space4, start = WZ.Space.space6, end = WZ.Space.space6),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                ) {
                    Avatar(name ?: userId, avatarUrl, WZ.SizeAvatar.xl, presenceOf = userId, presenceRing = theme.bgPrimary, id = userId)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                        val sender = senderStyle(userId, roles)
                        sender.dot?.let { Box(Modifier.size(WZ.Space.space4).clip(CircleShape).background(it)) }
                        Text(
                            name ?: userId,
                            Modifier.weight(1f, fill = false),
                            style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold),
                            color = sender.color,
                            textAlign = TextAlign.Center,
                        )
                        if (trust?.verified == true) {
                            PhIcon("shield-check", PhWeight.fill, WZ.SizeIcon.md, tint = theme.accent, contentDescription = tr("common.verified"))
                        }
                    }
                    SelectionContainer {
                        Text(userId, style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                    }
                    pronouns?.let {
                        Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textSecondary, textAlign = TextAlign.Center)
                    }
                    statusText?.let {
                        val big = StatusEmoji.isEmojiOnly(it)
                        Text(
                            it,
                            style = if (big) wizardFont(WZ.FontSize.md).copy(fontSize = 32.sp) else wizardFont(WZ.FontSize.md),
                            color = theme.textSecondary,
                            textAlign = TextAlign.Center,
                        )
                    }
                    if (isMember || isNonMember) roles?.let { RoleBadge(it.roleOf(userId)) }
                }
            }
            if (isMe) {
                item { GroupedSection { PresenceStatusMenu() } }
            }
            if (roomId != null && (isMember || isNonMember) && rights.canChange(level, isMe)) {
                item {
                    GroupedSection {
                        RoleMenu(roomId, userId, level, rights, roles) {
                            reloads++
                            onChanged()
                        }
                    }
                }
            }
            if (canInvite) {
                item {
                    GroupedSection {
                        ActionRow(tr("common.invite"), "user-plus", ::invite, enabled = !busy)
                    }
                }
            }
            knock?.takeIf { canApprove || canReject }?.let { entry ->
                item {
                    GroupedSection(header = tr("room.members.pending"), footer = entry.reason?.takeIf { it.isNotEmpty() }) {
                        if (canApprove) ActionRow(tr("room.members.approve"), "check", { answerKnock(true) }, enabled = !busy)
                        if (canApprove && canReject) RowDivider()
                        if (canReject) ActionRow(tr("room.members.reject"), "x", { answerKnock(false) }, theme.danger, enabled = !busy)
                    }
                }
            }
            ban?.takeIf { canUnban }?.let { entry ->
                item {
                    GroupedSection(header = tr("room.members.banned"), footer = entry.reason?.takeIf { it.isNotEmpty() }) {
                        ActionRow(tr("room.members.unban"), "arrow-counter-clockwise", { confirmUnban = true }, enabled = !busy)
                    }
                }
            }
            if (mutualRooms.isNotEmpty()) {
                item {
                    GroupedSection {
                        GroupedRow(
                            L10n.plural("profile.mutualRooms", mutualRooms.size, mutualRooms.size),
                            icon = "users-three",
                            iconTint = theme.control,
                            onClick = { mutualOpen = !mutualOpen },
                        ) {
                            PhIcon(
                                "caret-down",
                                size = WZ.SizeIcon.sm,
                                tint = theme.textMuted,
                                modifier = Modifier.rotate(if (mutualOpen) 180f else 0f),
                            )
                        }
                        if (mutualOpen) {
                            listOf(
                                tr("nav.spaces") to mutualRooms.filter { it.isSpace },
                                tr("nav.rooms") to mutualRooms.filter { !it.isSpace && !it.isDirect },
                                tr("room.dm.directMessages") to mutualRooms.filter { !it.isSpace && it.isDirect },
                            ).filter { it.second.isNotEmpty() }.forEach { (title, rooms) ->
                                RowDivider()
                                Text(
                                    title,
                                    Modifier.padding(start = WZ.Space.space5, top = WZ.Space.space3, bottom = WZ.Space.space1),
                                    style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                                    color = theme.textMuted,
                                )
                                rooms.forEach { room ->
                                    MutualRoomRow(room) {
                                        onDismiss()
                                        closeParents()
                                        if (room.isSpace) navigator.openSpace(room.roomId) else navigator.openRoom(room.roomId)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (!isMe) {
                item {
                    GroupedSection {
                        ActionRow(
                            tr(if (existingDm == null) "room.dm.startChat" else "room.dm.goToChat"),
                            "chat-circle",
                            ::message,
                            enabled = !busy && (existingDm == null || existingDm != roomId),
                        )
                        trust?.takeIf { it.hasIdentity && !it.verified }?.let {
                            RowDivider()
                            ActionRow(tr("verification.verifyUser"), "shield-check", { verification = VerificationModel(VerificationModel.Start.User(userId, name ?: userId)) })
                        }
                    }
                }
            }
            item {
                GroupedSection {
                    CopyRow(tr("profile.copyId"), "copy", userId)
                    RowDivider()
                    CopyRow(tr("common.copyLink"), "link-simple", "https://matrix.to/#/$userId")
                }
            }
            if (!isMe) {
                item {
                    GroupedSection(footer = tr("room.members.ignoreHint")) {
                        if (canRemoveMessages) {
                            ActionRow(tr("profile.removeMessages"), "eraser", ::prepareRemoval, theme.danger, enabled = !busy)
                            RowDivider()
                        }
                        if (canKick) {
                            ActionRow(tr("room.members.kick"), "user-minus", { confirm = ProfileAction.Kick }, theme.danger)
                            RowDivider()
                        }
                        if (canBan) {
                            ActionRow(tr("room.members.ban"), "prohibit", { confirm = ProfileAction.Ban }, theme.danger)
                            RowDivider()
                        }
                        ActionRow(tr("profile.ignoreUser"), "eye-slash", { confirm = ProfileAction.Ignore }, theme.danger)
                        RowDivider()
                        ActionRow(tr("profile.reportUser"), "flag", { reporting = true }, theme.danger)
                    }
                }
            }
            item { ErrorText(error) }
        }
    }

    verification?.let { model ->
        VerificationSheet(model) {
            verification = null
            trustReloads++
        }
    }

    if (reporting) {
        ReportDialog(
            onDismiss = { reporting = false },
            title = tr("profile.reportUser"),
            message = tr("room.reportRoomDesc"),
        ) { reason ->
            scope.launch {
                try {
                    session.requireClient.reportUser(userId, reason.orEmpty())
                    CopyToast.show(L10n.format("profile.reportUserSuccess"))
                } catch (e: Exception) {
                    error = L10n.format("common.error", errorText(e))
                }
            }
        }
    }

    if (messagesToRemove.isNotEmpty()) {
        val who = name ?: userId
        val ids = messagesToRemove
        ConfirmDialog(
            title = L10n.format("profile.removeMessagesConfirmTitle", who),
            confirmLabel = L10n.plural("profile.removeMessagesConfirmButton", ids.size, ids.size),
            onConfirm = { removeMessages(ids) },
            onDismiss = { messagesToRemove = emptyList() },
            message = L10n.plural("profile.removeMessagesConfirmBody", ids.size, ids.size, who),
        )
    }

    if (confirmUnban) {
        val who = name ?: userId
        ConfirmDialog(
            title = L10n.format("room.members.unbanConfirm", who),
            confirmLabel = tr("room.members.unban"),
            onConfirm = ::unban,
            onDismiss = { confirmUnban = false },
            message = L10n.format("room.members.unbanConfirmMessage", who),
            destructive = false,
        )
    }

    confirm?.let { action ->
        val who = name ?: userId
        val title = when (action) {
            ProfileAction.Kick -> L10n.format("room.members.kickConfirm", who)
            ProfileAction.Ban -> L10n.format("room.members.banConfirm", who)
            ProfileAction.Ignore -> L10n.format("profile.ignoreUserConfirmTitle", who)
        }
        val label = when (action) {
            ProfileAction.Kick -> tr("room.members.kick")
            ProfileAction.Ban -> tr("room.members.ban")
            ProfileAction.Ignore -> tr("profile.ignoreUser")
        }
        TextFieldDialog(
            title,
            reason,
            { reason = it },
            tr("common.reasonOptional"),
            label,
            onConfirm = { perform(action) },
            onDismiss = { confirm = null },
            destructive = true,
            showField = action != ProfileAction.Ignore,
        )
    }
}

/** What the signed-in user may do with roles in a room */
internal data class RoleRights(val ownLevel: Long, val canEditLevels: Boolean) {
    fun canChange(targetLevel: Long, isSelf: Boolean) = canEditLevels && (isSelf || targetLevel < ownLevel)

    fun canAssign(level: Long) = canEditLevels && level <= ownLevel

    companion object {
        suspend fun load(client: org.wizardchat.core.WizardClient?, roomId: String): RoleRights {
            val details = runCatching { client?.roomDetails(roomId) }.getOrNull() ?: return RoleRights(0, false)
            return RoleRights(details.ownPowerLevel ?: Long.MAX_VALUE, details.permissions.changePermissions)
        }
    }
}

internal enum class RoleLevel(val value: Long, val titleKey: String, val whoKey: String) {
    Member(0, "room.members.member", "room.members.everyone"),
    Moderator(50, "room.members.moderator", "room.members.moderators"),
    Admin(100, "room.members.admin", "room.members.admins"),
    ;

    companion object {
        fun closest(level: Long) = if (level >= 100) Admin else if (level >= 50) Moderator else Member
    }
}

/** The name of a power level: creator, admin, moderator, member or a custom number */
internal fun roleName(level: Long): String = when {
    level == Long.MAX_VALUE -> L10n.format("room.members.founder")
    level >= 100 -> L10n.format("room.members.admin")
    level >= 50 -> L10n.format("room.members.moderator")
    level == 0L -> L10n.format("room.members.member")
    else -> L10n.format("room.members.customLevel", "$level")
}

/** The role row in a profile; picking a level that can't be undone asks first */
@Composable
private fun RoleMenu(roomId: String, userId: String, currentLevel: Long, rights: RoleRights, roles: RoomRoles?, onChanged: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var expanded by remember { mutableStateOf(false) }
    var confirmLevel by remember { mutableStateOf<Long?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val isSelf = userId == session.userId

    val options = roles?.tags?.mapNotNull { tag -> tag.level?.let { Triple(it, tagLabel(tag), tag) } }?.takeIf { it.isNotEmpty() }
        ?: RoleLevel.entries.map { Triple(it.value, tr(it.titleKey), null) }

    fun set(level: Long) {
        scope.launch {
            try {
                session.requireClient.setPowerLevel(roomId, userId, level.toDouble())
                error = null
                onChanged()
            } catch (e: Exception) {
                error = errorText(e)
            }
        }
    }

    Box {
        GroupedRow(tr("room.members.role"), icon = "shield-check", iconTint = theme.control, onClick = { expanded = true }) {
            Text(roles?.roleOf(userId)?.let { roleLabel(it) } ?: roleName(currentLevel), style = wizardFont(WZ.FontSize.lg), color = theme.textMuted)
        }
        PickMenu(
            expanded,
            { expanded = false },
            options.sortedByDescending { it.first }.map { (level, title, tag) ->
                val color = tag?.let { theme.tagColor(it) }
                PickItem(
                    title,
                    checked = currentLevel == level,
                    enabled = rights.canAssign(level),
                    color = color,
                    icon = { RoleMark(tag?.icon, color) },
                ) {
                    // Making someone your equal, or lowering yourself, can't be undone by you
                    if ((level >= rights.ownLevel && !isSelf) || (isSelf && level < currentLevel)) {
                        confirmLevel = level
                    } else {
                        set(level)
                    }
                }
            },
        )
    }
    ErrorText(error)
    confirmLevel?.let { level ->
        ConfirmDialog(
            title = tr(if (isSelf) "room.members.selfDemoteTitle" else "room.members.equalLevelTitle"),
            confirmLabel = tr("room.members.changeRole"),
            onConfirm = { set(level) },
            onDismiss = { confirmLevel = null },
            message = tr(if (isSelf) "room.members.selfDemoteWarning" else "room.members.equalLevelWarning"),
        )
    }
}

@Composable
private fun MutualRoomRow(room: MutualRoom, onClick: () -> Unit) {
    val name = room.name ?: room.roomId
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Avatar(name, room.avatarUrl, WZ.SizeAvatar.sm, initial = true, id = room.roomId)
        Text(
            name,
            Modifier.weight(1f),
            style = wizardFont(WZ.FontSize.md),
            color = theme.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun RoleMark(icon: RoleIcon?, color: Color?) {
    Box(Modifier.size(WZ.SizeIcon.md), contentAlignment = Alignment.Center) {
        if (icon != null) {
            RoleIconView(icon, WZ.FontSize.lg)
        } else {
            val dot = Modifier.size(WZ.Space.space4).clip(CircleShape)
            Box(if (color != null) dot.background(color) else dot.border(1.5.dp, theme.textMuted, CircleShape))
        }
    }
}


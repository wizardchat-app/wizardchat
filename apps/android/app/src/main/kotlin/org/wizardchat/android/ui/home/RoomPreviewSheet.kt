package org.wizardchat.android.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.platform.LocalDensity
import kotlinx.coroutines.launch
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.ui.semantics.Role
import org.wizardchat.android.ui.WizardSwitch
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.ignore
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.people.UserProfileSheet
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.core.InviteInfo
import org.wizardchat.core.PublicRoom
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.SpaceChild
import org.wizardchat.tokens.WZ

data class RoomPreviewRequest(val idOrAlias: String, val via: List<String> = emptyList(), val initial: PublicRoom? = null) {
    companion object {
        fun parse(idOrAliasOrLink: String, initial: PublicRoom? = null): RoomPreviewRequest {
            val (target, via) = parseJoinTarget(idOrAliasOrLink, emptyList())
            return RoomPreviewRequest(target, via, initial)
        }
    }
}

private fun RoomSummary.asPublicRoom(membership: String) = PublicRoom(
    id = id,
    alias = canonicalAlias,
    name = displayName,
    topic = topic,
    avatarUrl = avatarUrl,
    memberCount = memberCount,
    isSpace = isSpace,
    worldReadable = false,
    membership = membership,
    isDirect = isDirect,
)

private fun joinRuleKey(joinRule: String?) = when (joinRule) {
    "public" -> "roomPreview.joinRulePublic"
    "invite" -> "roomPreview.joinRuleInvite"
    "knock", "knock_restricted" -> "roomPreview.joinRuleKnock"
    "restricted" -> "roomPreview.joinRuleRestricted"
    else -> null
}

@Composable
fun RoomPreviewSheet(
    request: RoomPreviewRequest,
    roomList: RoomListModel,
    onDismiss: () -> Unit,
    onOpen: (String, Boolean) -> Unit,
) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var room by remember(request) {
        val matches = { summary: RoomSummary -> summary.id == request.idOrAlias || summary.canonicalAlias == request.idOrAlias }
        mutableStateOf(
            request.initial
                ?: roomList.invites.firstOrNull(matches)?.asPublicRoom("invited")
                ?: roomList.joinedRooms.firstOrNull(matches)?.asPublicRoom("joined"),
        )
    }
    var loading by remember(request) { mutableStateOf(true) }
    var children by remember(request) { mutableStateOf<List<SpaceChild>?>(null) }
    var childrenLoaded by remember(request) { mutableStateOf(false) }
    var inviteInfo by remember(request) { mutableStateOf<InviteInfo?>(null) }
    var profileUserId by remember { mutableStateOf<String?>(null) }
    var declining by remember { mutableStateOf(false) }
    var noMutualRooms by remember { mutableStateOf(false) }
    var knocked by remember(request) { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var accepting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(request) {
        session.client?.let { client ->
            runCatching { client.roomPreview(request.idOrAlias, request.via) }.onSuccess { room = it }
        }
        loading = false
    }

    val roomId = room?.id
    val isSpace = room?.isSpace == true
    val membership = when {
        roomId != null && (roomList.isJoined(roomId) || roomList.allSpaces.any { it.id == roomId }) -> "joined"
        roomId != null && roomList.invites.any { it.id == roomId } -> "invited"
        knocked || (roomId != null && roomId in roomList.knockedRoomIds) -> "knocked"
        else -> room?.membership
    }

    LaunchedEffect(roomId, isSpace) {
        if (roomId == null || !isSpace) return@LaunchedEffect
        children = runCatching { session.client?.spaceHierarchy(roomId)?.children }.getOrNull()
        childrenLoaded = true
    }
    LaunchedEffect(roomId, membership == "invited") {
        if (roomId == null || membership != "invited") return@LaunchedEffect
        val info = runCatching { session.client?.inviteInfo(roomId) }.getOrNull() ?: return@LaunchedEffect
        inviteInfo = info
        noMutualRooms = runCatching { session.client?.sharesRoomWith(info.inviterId) }.getOrNull() == false
    }
    val inInvites = roomId != null && roomList.invites.any { it.id == roomId }
    var sawInvite by remember(request) { mutableStateOf(false) }
    LaunchedEffect(inInvites) {
        if (inInvites) {
            sawInvite = true
        } else if (sawInvite && !busy && roomId != null && !roomList.isJoined(roomId)) {
            onDismiss()
        }
    }

    fun open(id: String, space: Boolean) {
        onOpen(id, space)
        onDismiss()
    }

    fun perform(failureKey: String, action: suspend () -> Unit) {
        scope.launch {
            busy = true
            errorMessage = null
            try {
                action()
            } catch (e: Exception) {
                errorMessage = L10n.format(failureKey, e.message ?: e.toString())
            } finally {
                busy = false
            }
        }
    }

    fun join() = perform("common.joinFailed") {
        val id = session.joinTarget(request.idOrAlias, request.via)
        val space = room?.isSpace ?: runCatching { session.requireClient.roomDetails(id).isSpace }.getOrDefault(false)
        open(id, space)
    }

    fun knock() = perform("explore.knockFailed") {
        session.knockTarget(request.idOrAlias, request.via)
        knocked = true
    }

    fun accept(id: String) = perform("inbox.failedToAcceptInvite") {
        accepting = true
        try {
            session.requireClient.acceptInvite(id)
            open(id, isSpace)
        } finally {
            accepting = false
        }
    }

    fun decline(id: String) = perform("inbox.failedToDeclineInvite") {
        session.requireClient.declineInvite(id)
        CopyToast.show(L10n.format("roomPreview.declined"))
        onDismiss()
    }

    fun declineAndBlock(id: String, inviterId: String, ignore: Boolean, reportUser: Boolean, reportRoom: Boolean, reason: String) =
        perform("inbox.failedToDeclineInvite") {
            val client = session.requireClient
            val userError = if (reportUser) runCatching { client.reportUser(inviterId, reason) }.exceptionOrNull() else null
            val roomError = if (reportRoom) runCatching { client.reportRoom(id, reason) }.exceptionOrNull() else null
            client.declineInvite(id)
            if (ignore) session.ignore(inviterId)
            val message = { e: Throwable -> e.message ?: e.toString() }
            if (userError != null && roomError != null) {
                CopyToast.show(L10n.format("roomPreview.reportsFailed", message(userError)))
            } else if (userError != null) {
                CopyToast.show(L10n.format("profile.reportUserFailed", message(userError)))
            } else if (roomError != null) {
                CopyToast.show(L10n.format("room.reportRoomFailed", message(roomError)))
            } else {
                CopyToast.show(L10n.format("roomPreview.declined"))
            }
            declining = false
            onDismiss()
        }

    WizardSheet(onDismiss) {
        SheetTopBar("", leading = { CloseButton(onDismiss) })
        Column(Modifier.fillMaxWidth()) {
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(top = WZ.Space.space6, bottom = WZ.Space.space4),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                val shown = room
                when {
                    shown != null -> Header(shown, inviteInfo.takeIf { membership == "invited" }, noMutualRooms) { profileUserId = it }
                    loading -> Box(Modifier.padding(WZ.Space.space10), contentAlignment = Alignment.Center) { Spinner() }
                    else -> {
                        Text(
                            request.idOrAlias,
                            Modifier.padding(horizontal = WZ.Space.space6),
                            style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold),
                            color = theme.textPrimary,
                            textAlign = TextAlign.Center,
                        )
                        Text(
                            tr("roomPreview.noPreview"),
                            Modifier.padding(horizontal = WZ.Space.space6),
                            style = wizardFont(WZ.FontSize.md),
                            color = theme.textMuted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
                if (isSpace) {
                    children?.let { SpaceRooms(it) } ?: run {
                        if (!childrenLoaded) Box(Modifier.fillMaxWidth().padding(WZ.Space.space5), contentAlignment = Alignment.Center) { Spinner() }
                    }
                }
            }
            if (room != null || !loading) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = WZ.Space.space6)
                        .padding(top = WZ.Space.space5, bottom = WZ.Space.space6),
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
                ) {
                    errorMessage?.let { Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.error) }
                    when {
                        membership == "joined" && roomId != null -> {
                            Hint(tr("roomPreview.alreadyJoined"))
                            PrimaryButton(tr("roomPreview.open"), { open(roomId, isSpace) })
                        }
                        membership == "invited" && roomId != null -> {
                            PrimaryButton(tr("roomPreview.accept"), { accept(roomId) }, enabled = !busy, loading = accepting)
                            SecondaryButton(tr("roomPreview.decline"), { decline(roomId) }, enabled = !busy)
                            inviteInfo?.let { info ->
                                SecondaryButton(tr("roomPreview.declineAndBlock"), { declining = true }, enabled = !busy, destructive = true)
                            }
                        }
                        membership == "knocked" -> PrimaryButton(tr("explore.knocking"), {}, enabled = false)
                        needsKnock(room?.joinRule) -> {
                            Hint(tr("explore.knockBody"))
                            PrimaryButton(tr("explore.knock"), ::knock, enabled = !busy)
                        }
                        else -> PrimaryButton(if (busy) tr("explore.joining") else tr("common.join"), ::join, enabled = !busy)
                    }
                }
            }
        }
    }
    profileUserId?.let { UserProfileSheet(it, null, onDismiss = { profileUserId = null }) }
    val info = inviteInfo
    val id = roomId
    if (declining && info != null && id != null) {
        DeclineInviteDialog(info.inviterName ?: info.inviterId, busy, onDismiss = { declining = false }) { ignore, reportUser, reportRoom, reason ->
            declineAndBlock(id, info.inviterId, ignore, reportUser, reportRoom, reason)
        }
    }
}

@Composable
private fun Header(room: PublicRoom, invite: InviteInfo?, noMutualRooms: Boolean, openProfile: (String) -> Unit) {
    val name = room.name ?: room.alias ?: room.id
    Avatar(name, room.avatarUrl, WZ.SizeAvatar.xl, cornerRadius = if (room.isSpace) WZ.Radius.lg else null, initial = true, id = room.id)
    Column(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
    ) {
        Text(name, style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary, textAlign = TextAlign.Center)
        room.alias?.takeIf { it != name }?.let {
            Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, textAlign = TextAlign.Center)
        }
    }
    if (invite != null) {
        InviteSummary(room, invite, noMutualRooms, openProfile)
    } else {
        Row(
            Modifier.padding(horizontal = WZ.Space.space6),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(tr(if (room.isDirect) "roomPreview.directMessage" else if (room.isSpace) "explore.typeSpace" else "explore.typeRoom"))
            joinRuleKey(room.joinRule)?.let { Chip(tr(it)) }
            if (room.memberCount > 0) Chip(memberCountText(room.memberCount))
        }
    }
    invite?.let { InviteMessage(it) }
    room.topic?.takeIf { it.isNotBlank() }?.let {
        SelectionContainer(Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6)) {
            Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun InviteSummary(room: PublicRoom, invite: InviteInfo, noMutualRooms: Boolean, openProfile: (String) -> Unit) {
    Column(
        Modifier.padding(horizontal = WZ.Space.space6),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        if (room.memberCount > 0) {
            val count = room.memberCount.toInt()
            Text(L10n.plural("roomPreview.memberCount", count, count), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, textAlign = TextAlign.Center)
        }
        InviterLine(invite, openProfile)
        if (noMutualRooms) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                PhIcon("warning", size = WZ.SizeIcon.xs, tint = theme.warningColor)
                Text(tr("roomPreview.noMutualRooms"), style = wizardFont(WZ.FontSize.xs, FontWeight.Medium), color = theme.warningColor)
            }
        }
    }
}

private const val INVITER_AVATAR = "inviterAvatar"

@Composable
private fun InviterLine(invite: InviteInfo, openProfile: (String) -> Unit) {
    val name = invite.inviterName ?: invite.inviterId
    val showId = name != invite.inviterId
    val primary = theme.textPrimary
    val muted = theme.textMuted
    val text = remember(invite, primary, muted) {
        val template = L10n.format("inbox.invitedBy", "\u0000")
        val beforeName = template.substringBefore("\u0000")
        val afterName = template.substringAfter("\u0000", "")
        val nameStyle = TextLinkStyles(SpanStyle(color = primary, fontWeight = FontWeight.SemiBold, textDecoration = TextDecoration.None))
        buildAnnotatedString {
            append(beforeName)
            withLink(LinkAnnotation.Clickable("profile", nameStyle) { openProfile(invite.inviterId) }) {
                appendInlineContent(INVITER_AVATAR, "\u00A0")
                append("\u00A0")
                append(name)
            }
            if (showId) withStyle(SpanStyle(color = muted)) { append(" (${invite.inviterId})") }
            append(afterName)
        }
    }
    val avatarSize = with(LocalDensity.current) { (wizardFont(WZ.FontSize.sm).fontSize * 1.25f).toDp() }
    val avatar = mapOf(
        INVITER_AVATAR to InlineTextContent(Placeholder(1.25.em, 1.25.em, PlaceholderVerticalAlign.TextCenter)) {
            Avatar(name, invite.inviterAvatar, avatarSize, id = invite.inviterId, modifier = Modifier.clickable { openProfile(invite.inviterId) })
        },
    )
    Text(text, style = wizardFont(WZ.FontSize.sm), color = primary, textAlign = TextAlign.Center, inlineContent = avatar)
}

@Composable
private fun InviteMessage(invite: InviteInfo) {
    val name = invite.inviterName ?: invite.inviterId
    invite.reason?.let { reason ->
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = WZ.Space.space6)
                .clip(RoundedCornerShape(WZ.Radius.lg))
                .background(theme.fill)
                .padding(WZ.Space.space5),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
        ) {
            Text(tr("roomPreview.inviteMessage", name), style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold), color = theme.textMuted)
            SelectionContainer {
                Text(reason, style = wizardFont(WZ.FontSize.sm), color = theme.textPrimary, maxLines = 6, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun Chip(text: String) {
    Text(
        text,
        Modifier.clip(CircleShape).background(theme.fill).padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space2),
        style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
        color = theme.textMuted,
        maxLines = 1,
    )
}

@Composable
private fun Hint(text: String) {
    Text(text, Modifier.fillMaxWidth(), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, textAlign = TextAlign.Center)
}

@Composable
private fun SpaceRooms(children: List<SpaceChild>) {
    GroupedSection(tr("roomPreview.spaceRooms")) {
        if (children.isEmpty()) {
            Text(
                tr("roomPreview.noRooms"),
                Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space5),
                style = wizardFont(WZ.FontSize.md),
                color = theme.textMuted,
            )
        }
        children.forEachIndexed { index, child ->
            if (index > 0) RowDivider()
            Row(
                Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                Avatar(child.name, child.avatarUrl, WZ.SizeAvatar.md, cornerRadius = if (child.isSpace) WZ.Radius.md else null, initial = true, id = child.id)
                Column(Modifier.weight(1f)) {
                    Text(child.name, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(memberCountText(child.memberCount), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1)
                }
                if (child.joined) Text(tr("explore.joined"), style = wizardFont(WZ.FontSize.sm, FontWeight.Medium), color = theme.textMuted)
            }
        }
    }
}

@Composable
private fun DeclineInviteDialog(
    inviterName: String,
    busy: Boolean,
    onDismiss: () -> Unit,
    onDecline: (Boolean, Boolean, Boolean, String) -> Unit,
) {
    var ignore by remember { mutableStateOf(true) }
    var reportUser by remember { mutableStateOf(false) }
    var reportRoom by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgTertiary,
        title = { Text(tr("roomPreview.declineInvite"), style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                DeclineOption(tr("roomPreview.declineIgnore"), L10n.format("roomPreview.declineIgnoreDesc", inviterName), ignore, enabled = !reportUser) { ignore = it }
                DeclineOption(tr("profile.reportUser"), tr("profile.reportUserDesc"), reportUser) {
                    reportUser = it
                    if (it) ignore = true
                }
                DeclineOption(tr("room.reportRoom"), tr("room.reportRoomDesc"), reportRoom) { reportRoom = it }
                if (reportUser || reportRoom) WizardTextField(reason, { reason = it }, tr("common.reasonOptional"))
            }
        },
        confirmButton = {
            TextButton(onClick = { onDecline(ignore, reportUser, reportRoom, reason.trim()) }, enabled = !busy) {
                Text(tr("roomPreview.declineInvite"), style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = theme.danger)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(tr("common.cancel"), style = wizardFont(WZ.FontSize.lg), color = theme.accent) }
        },
    )
}

@Composable
private fun DeclineOption(title: String, description: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Column(Modifier.weight(1f).alpha(if (enabled) 1f else 0.38f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(title, style = wizardFont(WZ.FontSize.md, FontWeight.Medium), color = theme.textPrimary)
            Text(description, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
        WizardSwitch(checked, onChange, enabled = enabled)
    }
}

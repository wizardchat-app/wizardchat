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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.displayName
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
    var inviter by remember(request) { mutableStateOf<String?>(null) }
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
        runCatching { session.client?.inviteInfo(roomId) }.getOrNull()?.let { inviter = it.inviterName ?: it.inviterId }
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

    WizardSheet(onDismiss, theme.bgSecondary) {
        SheetTopBar("", leading = { CloseButton(onDismiss) }, color = theme.bgSecondary)
        Column(Modifier.fillMaxWidth()) {
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(vertical = WZ.Space.space6),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                val shown = room
                when {
                    shown != null -> Header(shown, inviter.takeIf { membership == "invited" })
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
                        .padding(top = WZ.Space.space3, bottom = WZ.Space.space6),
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
}

@Composable
private fun Header(room: PublicRoom, inviter: String?) {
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
    Row(
        Modifier.padding(horizontal = WZ.Space.space6),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Chip(tr(if (room.isDirect) "roomPreview.directMessage" else if (room.isSpace) "explore.typeSpace" else "explore.typeRoom"))
        joinRuleKey(room.joinRule)?.let { Chip(tr(it)) }
        if (room.memberCount > 0) Chip(memberCountText(room.memberCount))
    }
    inviter?.let {
        Text(tr("roomPreview.invitedBy", it), Modifier.padding(horizontal = WZ.Space.space6), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
    }
    room.topic?.takeIf { it.isNotBlank() }?.let {
        SelectionContainer(Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6)) {
            Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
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

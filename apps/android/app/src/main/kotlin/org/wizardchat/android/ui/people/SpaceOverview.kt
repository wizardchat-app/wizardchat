package org.wizardchat.android.ui.people

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.addChild
import org.wizardchat.android.matrix.canSendState
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.TypeBadge
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.home.RoomPreviewRequest
import org.wizardchat.android.ui.home.RoomPreviewSheet
import org.wizardchat.android.ui.home.SwipeAction
import org.wizardchat.android.ui.home.SwipeActionRow
import org.wizardchat.android.ui.home.joinTarget
import org.wizardchat.android.ui.home.knockTarget
import org.wizardchat.android.ui.home.needsKnock
import org.wizardchat.android.ui.room.EmptyState
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.SpaceChild
import org.wizardchat.tokens.WZ

private enum class AddKind { Rooms, Spaces }

@Composable
fun SpaceOverviewSheet(spaceId: String, roomList: RoomListModel, onDismiss: () -> Unit) {
    val navigator = LocalNavigator.current
    var stack by remember { mutableStateOf(listOf(spaceId)) }
    WizardSheet(onDismiss) {
        CompositionLocalProvider(LocalCloseParents provides onDismiss) {
            BackHandler(enabled = stack.size > 1) { stack = stack.dropLast(1) }
            SpaceOverviewScreen(
                stack.last(),
                roomList,
                onBack = if (stack.size > 1) ({ stack = stack.dropLast(1) }) else null,
                onClose = onDismiss,
                onOpenRoom = { roomId ->
                    onDismiss()
                    navigator.openRoom(roomId)
                },
                onOpenSpace = { stack = stack + it },
            )
        }
    }
}

@Composable
internal fun SpaceOverviewScreen(
    spaceId: String,
    roomList: RoomListModel,
    onBack: (() -> Unit)?,
    onClose: (() -> Unit)? = null,
    onOpenRoom: (String) -> Unit,
    onOpenSpace: (String) -> Unit,
) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var children by remember(spaceId) { mutableStateOf(listOf<SpaceChild>()) }
    var loaded by remember(spaceId) { mutableStateOf(false) }
    var canManage by remember(spaceId) { mutableStateOf(false) }
    var editing by remember(spaceId) { mutableStateOf(false) }
    var preview by remember { mutableStateOf<RoomPreviewRequest?>(null) }
    var leaving by remember { mutableStateOf<SpaceChild?>(null) }
    var removing by remember { mutableStateOf<SpaceChild?>(null) }
    var busy by remember { mutableStateOf(setOf<String>()) }
    var showCreateRoom by remember { mutableStateOf(false) }
    var showCreateSpace by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf<AddKind?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var draggingId by remember { mutableStateOf<String?>(null) }
    var dragOffset by remember { mutableFloatStateOf(0f) }
    val order = remember { mutableStateListOf<String>() }
    val heights = remember { mutableStateMapOf<String, Int>() }

    suspend fun load() {
        val client = session.client ?: return
        canManage = session.canSendState("m.space.child", spaceId)
        if (!canManage) editing = false
        try {
            children = client.spaceChildren(spaceId)
            error = null
        } catch (e: Exception) {
            error = L10n.format("common.error", errorText(e))
        }
        loaded = true
    }
    LaunchedEffect(spaceId) { load() }

    fun reload() {
        scope.launch { load() }
    }

    fun join(child: SpaceChild, knock: Boolean) {
        scope.launch {
            busy = busy + child.id
            try {
                if (knock) session.knockTarget(child.id, child.via) else session.joinTarget(child.id, child.via)
                load()
            } catch (e: Exception) {
                error = L10n.format(if (knock) "common.error" else "common.error", errorText(e))
            } finally {
                busy = busy - child.id
            }
        }
    }

    fun leave(child: SpaceChild) {
        leaving = null
        scope.launch {
            try {
                session.requireClient.leave(child.id)
                load()
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
            }
        }
    }

    fun remove(child: SpaceChild) {
        removing = null
        scope.launch {
            try {
                session.requireClient.removeFromSpace(spaceId, child.id)
                children = children.filter { it.id != child.id }
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
            }
        }
    }

    fun setSuggested(child: SpaceChild, on: Boolean) {
        scope.launch {
            try {
                session.requireClient.updateSpaceChild(spaceId, child.id, on, null, false)
                children = children.map { if (it.id == child.id) it.copy(suggested = on) else it }
            } catch (e: Exception) {
                error = errorText(e)
            }
        }
    }

    fun open(child: SpaceChild) {
        when {
            child.joined && child.isSpace -> onOpenSpace(child.id)
            child.joined -> onOpenRoom(child.id)
            else -> preview = RoomPreviewRequest(child.id, child.via)
        }
    }

    fun drag(dy: Float) {
        val id = draggingId ?: return
        dragOffset += dy
        val index = order.indexOf(id)
        if (index < 0) return
        val own = heights[id] ?: return
        if (dragOffset > 0 && index < order.lastIndex) {
            val next = heights[order[index + 1]] ?: own
            if (dragOffset > next / 2f) {
                order.add(index + 1, order.removeAt(index))
                dragOffset -= next
            }
        } else if (dragOffset < 0 && index > 0) {
            val previous = heights[order[index - 1]] ?: own
            if (-dragOffset > previous / 2f) {
                order.add(index - 1, order.removeAt(index))
                dragOffset += previous
            }
        }
    }

    fun endDrag(section: List<SpaceChild>) {
        val moved = draggingId ?: return
        val ordered = order.toList()
        draggingId = null
        dragOffset = 0f
        if (ordered == section.map { it.id }) return
        val byId = section.associateBy { it.id }
        val queue = ArrayDeque(ordered.mapNotNull { byId[it] })
        children = children.map { if (it.id in byId) queue.removeFirst() else it }
        scope.launch {
            try {
                session.requireClient.reorderSpaceChildren(spaceId, ordered, moved)
            } catch (e: Exception) {
                error = L10n.format("common.error", errorText(e))
                load()
            }
        }
    }

    @Composable
    fun Trailing(child: SpaceChild, section: List<SpaceChild>) {
        when {
            editing -> {
                if (!child.isSpace) {
                    BarButton(
                        "star",
                        tr(if (child.suggested) "space.unsetSuggested" else "space.setSuggested"),
                        { setSuggested(child, !child.suggested) },
                        weight = if (child.suggested) PhWeight.fill else PhWeight.regular,
                        tint = theme.accent,
                    )
                }
                BarButton("trash", tr("space.removeRoom"), { removing = child }, tint = theme.danger)
                if (section.size > 1) {
                    Box(
                        Modifier
                            .size(WZ.Space.space9)
                            .semantics { contentDescription = L10n.format("nav.reorderRooms") }
                            .pointerInput(child.id, section) {
                                detectVerticalDragGestures(
                                    onDragStart = {
                                        order.clear()
                                        order.addAll(section.map { it.id })
                                        dragOffset = 0f
                                        draggingId = child.id
                                    },
                                    onDragEnd = { endDrag(section) },
                                    onDragCancel = { endDrag(section) },
                                    onVerticalDrag = { change, dy ->
                                        change.consume()
                                        drag(dy)
                                    },
                                )
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        PhIcon("dots-six-vertical", PhWeight.bold, size = WZ.SizeIcon.sm, tint = theme.textMuted)
                    }
                }
            }
            else -> SpaceChildJoin(child, child.id in busy, onPreview = { preview = it }, onJoin = { knock -> join(child, knock) })
        }
    }

    @Composable
    fun ChildRow(child: SpaceChild, section: List<SpaceChild>, modifier: Modifier = Modifier) {
        SpaceChildRow(
            child,
            isVoice = roomList.room(child.id)?.isVoice == true,
            modifier
                .background(theme.groupedRow)
                .then(if (editing) Modifier else Modifier.clickable { open(child) })
                .padding(start = WZ.Space.space5, end = if (editing) WZ.Space.space2 else WZ.Space.space5),
        ) { Trailing(child, section) }
    }

    @Composable
    fun Section(title: String, list: List<SpaceChild>) {
        val byId = list.associateBy { it.id }
        val shown = if (draggingId in byId) order.mapNotNull { byId[it] } else list
        GroupedSection(header = title) {
            shown.forEachIndexed { index, child ->
                if (index > 0) RowDivider()
                key(child.id) {
                    val dragging = child.id == draggingId
                    val modifier = Modifier
                        .onSizeChanged { heights[child.id] = it.height }
                        .then(if (dragging) Modifier.zIndex(1f).graphicsLayer { translationY = dragOffset } else Modifier)
                    if (!editing && child.joined) {
                        LeaveSwipeRow(onLeave = { leaving = child }) { ChildRow(child, list) }
                    } else {
                        ChildRow(child, list, modifier)
                    }
                }
            }
        }
    }

    val suggested = children.filter { it.suggested && !it.isSpace }
    val rooms = children.filter { !it.suggested && !it.isSpace }
    val spaces = children.filter { it.isSpace }

    SheetPage {
        SheetBar(
            tr(if (editing) "space.manageRooms" else "space.overview"),
            leading = {
                when {
                    onBack != null -> BarButton("arrow-left", tr("common.back"), onBack, tint = theme.textPrimary)
                    onClose != null -> CloseButton(onClose)
                }
            },
            trailing = {
                if (canManage) {
                    BarButton(
                        if (editing) "check" else "pencil-simple",
                        tr(if (editing) "common.done" else "common.edit"),
                        { editing = !editing },
                        weight = if (editing) PhWeight.bold else PhWeight.regular,
                    )
                }
            },
        )
        Box(Modifier.weight(1f)) {
            FormList {
                if (roomList.isUpgraded(spaceId)) item { SpaceUpgradeNotice(spaceId) }
                if (suggested.isNotEmpty()) item { Section(tr("space.suggested"), suggested) }
                if (rooms.isNotEmpty()) item { Section(tr("nav.rooms"), rooms) }
                if (spaces.isNotEmpty()) item { Section(tr("nav.spaces"), spaces) }
                if (editing) {
                    item {
                        GroupedSection {
                            ActionRow(tr("room.create.title"), "plus", { showCreateRoom = true })
                            RowDivider()
                            ActionRow(tr("space.createSubspace"), "plus", { showCreateSpace = true })
                            RowDivider()
                            ActionRow(tr("space.addExistingRooms"), "stack-plus", { adding = AddKind.Rooms })
                            RowDivider()
                            ActionRow(tr("space.addExistingSubSpace"), "stack-plus", { adding = AddKind.Spaces })
                        }
                    }
                }
                item { ErrorText(error) }
            }
            if (loaded && children.isEmpty() && !editing) {
                EmptyState(tr("nav.noRooms"), "hash-straight", Modifier.align(Alignment.Center))
            }
        }
    }

    leaving?.let { child ->
        ConfirmDialog(
            title = L10n.format(if (child.isSpace) "space.leaveConfirm" else "room.info.leaveConfirm", child.name),
            confirmLabel = tr("common.leave"),
            onConfirm = { leave(child) },
            onDismiss = { leaving = null },
        )
    }
    removing?.let { child ->
        ConfirmDialog(
            title = L10n.format("room.members.removeConfirm", child.name),
            confirmLabel = tr("space.removeRoom"),
            onConfirm = { remove(child) },
            onDismiss = { removing = null },
        )
    }
    if (showCreateRoom) {
        CreateRoomSheet(spaceId, onDismiss = {
            showCreateRoom = false
            reload()
        })
    }
    if (showCreateSpace) {
        CreateRoomSheet(spaceId, onDismiss = {
            showCreateSpace = false
            reload()
        }, onSpaceCreated = {})
    }
    adding?.let { kind ->
        AddSpaceChildrenSheet(spaceId, kind, roomList, children.map { it.id }.toSet()) {
            adding = null
            reload()
        }
    }
    preview?.let { request ->
        RoomPreviewSheet(request, roomList, onDismiss = { preview = null }) { id, isSpace ->
            preview = null
            if (isSpace) reload() else onOpenRoom(id)
        }
    }
}

@Composable
internal fun SpaceChildRow(child: SpaceChild, isVoice: Boolean, modifier: Modifier = Modifier, trailing: @Composable () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .padding(vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        TypeBadge(
            if (child.isSpace) "stack" else if (isVoice) "speaker-high" else "hash-straight",
            if (isVoice) PhWeight.regular else PhWeight.bold,
        ) {
            Avatar(
                child.name,
                child.avatarUrl,
                WZ.SizeAvatar.md,
                cornerRadius = if (child.isSpace) WZ.Radius.md else null,
                initial = true,
                id = child.id,
            )
        }
        Column(Modifier.weight(1f)) {
            Text(child.name, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            child.topic?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) { trailing() }
    }
}

@Composable
internal fun SpaceChildJoin(child: SpaceChild, busy: Boolean, onPreview: (RoomPreviewRequest) -> Unit, onJoin: (knock: Boolean) -> Unit) {
    @Composable
    fun Pill(key: String, onClick: () -> Unit) {
        Box(
            Modifier
                .height(WZ.Space.space9)
                .clip(CircleShape)
                .background(theme.accent)
                .clickable(onClick = onClick)
                .padding(horizontal = WZ.Space.space5),
            contentAlignment = Alignment.Center,
        ) {
            Text(tr(key), style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textOnAccent)
        }
    }
    when {
        busy -> Spinner(size = WZ.SizeIcon.md, color = theme.textMuted)
        child.knocked -> Text(tr("explore.knocking"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        child.invited -> Pill("common.accept") { onPreview(RoomPreviewRequest(child.id, child.via)) }
        !child.joined -> {
            val knock = needsKnock(child.joinRule)
            Pill(if (knock) "explore.knock" else "common.join") { onJoin(knock) }
        }
    }
}

@Composable
internal fun BrowseRoomsRow(modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.bgSecondary)
            .clickable(onClick = onClick)
            .padding(WZ.Space.space5),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        PhIcon("compass", size = WZ.SizeIcon.lg, tint = theme.accent)
        Text(
            tr("space.browseRooms"),
            Modifier.weight(1f),
            style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
            color = theme.textPrimary,
        )
        PhIcon("caret-right", size = WZ.SizeIcon.sm, tint = theme.textMuted)
    }
}

@Composable
private fun LeaveSwipeRow(onLeave: () -> Unit, content: @Composable () -> Unit) {
    val action = SwipeAction(theme.danger, onLeave) {
        PhIcon("sign-out", tint = theme.textOnAccent, size = WZ.SizeIcon.lg, contentDescription = tr("common.leave"))
    }
    SwipeActionRow(end = action) { content() }
}

private data class Candidate(val id: String, val name: String, val avatarUrl: String?, val avatarId: String)

@Composable
private fun AddSpaceChildrenSheet(spaceId: String, kind: AddKind, roomList: RoomListModel, existing: Set<String>, onDismiss: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var selected by remember { mutableStateOf(setOf<String>()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val candidates = when (kind) {
        AddKind.Rooms -> roomList.joinedRooms.filter { !it.isDirect }.map { Candidate(it.id, it.displayName, it.avatarUrl, it.avatarId) }
        AddKind.Spaces -> roomList.allSpaces.filter { it.id != spaceId }.map { Candidate(it.id, it.name, it.avatarUrl, it.id) }
    }
        .filter { it.id !in existing }
        .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })

    fun add() {
        scope.launch {
            busy = true
            try {
                for (id in selected) session.addChild(id, spaceId)
                onDismiss()
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                busy = false
            }
        }
    }

    WizardSheet(onDismiss) {
        SheetPage {
            SheetBar(
                tr(if (kind == AddKind.Spaces) "space.addExistingSubSpace" else "space.addRooms"),
                leading = { CloseButton(onDismiss) },
                trailing = { BarTextButton(tr("common.add"), ::add, enabled = selected.isNotEmpty() && !busy, bold = true) },
            )
            Box(Modifier.weight(1f)) {
                FormList {
                    if (candidates.isNotEmpty()) {
                        item {
                            GroupedSection {
                                candidates.forEachIndexed { index, candidate ->
                                    if (index > 0) RowDivider()
                                    val on = candidate.id in selected
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .clickable { selected = if (on) selected - candidate.id else selected + candidate.id }
                                            .heightIn(min = WZ.Space.space11)
                                            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                                    ) {
                                        Avatar(
                                            candidate.name,
                                            candidate.avatarUrl,
                                            WZ.SizeAvatar.sm,
                                            cornerRadius = if (kind == AddKind.Spaces) WZ.Radius.md else null,
                                            initial = true,
                                            id = candidate.avatarId,
                                        )
                                        Text(
                                            candidate.name,
                                            Modifier.weight(1f),
                                            style = wizardFont(WZ.FontSize.lg),
                                            color = theme.textPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        PhIcon(
                                            if (on) "check-circle" else "circle",
                                            if (on) PhWeight.fill else PhWeight.regular,
                                            size = WZ.SizeIcon.lg,
                                            tint = theme.accent,
                                        )
                                    }
                                }
                            }
                        }
                    }
                    item { ErrorText(error) }
                }
                if (candidates.isEmpty()) {
                    EmptyState(
                        tr(if (kind == AddKind.Spaces) "space.addExistingSubSpaceEmpty" else "space.noOtherRooms"),
                        if (kind == AddKind.Spaces) "squares-four" else "hash-straight",
                        Modifier.align(Alignment.Center),
                    )
                }
            }
        }
    }
}

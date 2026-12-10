package org.wizardchat.android.ui.home

import kotlin.math.roundToInt
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.key
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.SidebarSelection
import org.wizardchat.android.matrix.UnreadState
import org.wizardchat.android.matrix.canMarkRead
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.NewFab
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.WizardMenu
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.people.CreateRoomSheet
import org.wizardchat.android.ui.people.SpaceSettingsSheet
import org.wizardchat.android.ui.people.errorText
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.SpaceSummary
import org.wizardchat.tokens.WZ
import org.wizardchat.android.ui.MentionBadge
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.zIndex
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.rememberUpdatedState

/** The Spaces tab: a grid of the joined spaces, plus "Create or join" and "Explore" */
@Composable
fun SpacesScreen(roomList: RoomListModel, onCreateSpace: () -> Unit, onExplore: () -> Unit, onJoin: () -> Unit) {
    val navigator = LocalNavigator.current
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    var settingsSpace by remember { mutableStateOf<SpaceSummary?>(null) }
    var leavingSpace by remember { mutableStateOf<SpaceSummary?>(null) }
    val spaces = if (search.isEmpty()) roomList.spaces else roomList.spaces.filter { it.name.contains(search, ignoreCase = true) }
    val sidebarSpace = if (prefs.spacesSidebar) roomList.space(prefs.spacesSidebarSpace) ?: roomList.spaces.firstOrNull() else null

    @Composable
    fun menuItems(space: SpaceSummary) = spaceMenuItems(
        space,
        canMarkRead = roomList.rooms(SidebarSelection.Space(space.id)).any { it.canMarkRead },
        onMarkRead = { scope.launch { roomList.markAsRead(roomList.rooms(SidebarSelection.Space(space.id))) } },
        onSettings = { settingsSpace = space },
        onLeave = { leavingSpace = space },
    )

    val spaceIds = roomList.spaces.map { it.id }
    var pendingOrder by remember { mutableStateOf<List<String>?>(null) }
    LaunchedEffect(spaceIds) {
        if (pendingOrder?.let { it == spaceIds || it.toSet() != spaceIds.toSet() } == true) pendingOrder = null
    }
    val railOrder = pendingOrder ?: spaceIds
    val railState = rememberScrollState()

    if (sidebarSpace != null) {
        key(sidebarSpace.id) {
            RoomListScreen(roomList, SidebarSelection.Space(sidebarSpace.id), null, onJoin, embedded = true) {
                SpaceRail(
                    order = railOrder,
                    roomList = roomList,
                    selectedId = sidebarSpace.id,
                    onSelect = { prefs.spacesSidebarSpace = it },
                    onMove = { id, order ->
                        pendingOrder = order
                        scope.launch {
                            runCatching { roomList.client.moveSpace(id, order.indexOf(id).toLong()) }
                                .onFailure { pendingOrder = null }
                        }
                    },
                    state = railState,
                )
            }
        }
    } else Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
        val gridState = rememberLazyGridState()
        val scrolled by remember { derivedStateOf { gridState.firstVisibleItemIndex > 0 || gridState.firstVisibleItemScrollOffset > 0 } }
        WizardTopBar(tr("room.settings.permissions.groups.spaces"), large = true, collapsed = scrolled) {
            BarButton("compass", tr("explore.title"), onExplore)
        }
        WizardSearchField(
            search,
            { search = it },
            tr("common.search"),
            Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2),
        )
        Box(Modifier.fillMaxSize()) {
        LazyVerticalGrid(
            GridCells.Adaptive(92.dp),
            Modifier.fillMaxSize(),
            state = gridState,
            contentPadding = PaddingValues(
                start = WZ.Space.space6,
                end = WZ.Space.space6,
                top = WZ.Space.space4,
                bottom = LocalBottomBarInset.current + WZ.Space.space6,
            ),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space7),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space6),
        ) {
            items(spaces, key = { it.id }) { space ->
                SpaceGridItem(space, roomList.unreadState(SidebarSelection.Space(space.id)), menuItems(space)) {
                    navigator.push(Route.Space(space.id))
                }
            }
        }
        Box(
            Modifier.align(Alignment.BottomEnd)
                .padding(end = WZ.Space.space6, bottom = LocalBottomBarInset.current + WZ.Space.space6),
        ) {
            NewFab(tr("space.chooseCreateJoin"), onCreateSpace)
        }
        }
    }
    settingsSpace?.let { space -> SpaceSettingsSheet(space, roomList, onDismiss = { settingsSpace = null }) }
    leavingSpace?.let { space ->
        ConfirmDialog(
            title = L10n.format("space.leaveConfirm", space.name),
            confirmLabel = tr("common.leave"),
            onConfirm = {
                scope.launch {
                    runCatching { roomList.client.leave(space.id) }
                        .onFailure { CopyToast.show(L10n.format("room.leaveFailed", errorText(it))) }
                }
            },
            onDismiss = { leavingSpace = null },
        )
    }
}

@Composable
private fun spaceMenuItems(
    space: SpaceSummary,
    canMarkRead: Boolean,
    onMarkRead: () -> Unit,
    onSettings: () -> Unit,
    onLeave: () -> Unit,
) = listOfNotNull(
    if (canMarkRead) MenuItem(tr("common.markRead"), "envelope-simple-open") { onMarkRead() } else null,
    MenuItem(tr("common.copyLink"), "link-simple") {
        copyToClipboard("https://matrix.to/#/${space.id}", L10n.format("timeline.linkCopied"))
    },
    MenuItem(tr("space.settingsTitle"), "gear", onClick = onSettings),
    MenuItem(tr("space.leave"), "sign-out", destructive = true, divider = true, onClick = onLeave),
)

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SpaceGridItem(space: SpaceSummary, unread: UnreadState, menuItems: List<MenuItem>, onOpen: () -> Unit) {
    var menuOpen by remember { mutableStateOf(false) }
    Box {
        SpaceTile(space.name, unread, Modifier.combinedClickable(onClick = onOpen, onLongClick = { menuOpen = true })) {
            Avatar(space.name, space.avatarUrl, WZ.SizeAvatar.xl, cornerRadius = WZ.Radius.xl, initial = true)
        }
        WizardMenu(menuOpen, { menuOpen = false }, menuItems)
    }
}

@Composable
private fun SpaceRail(
    order: List<String>,
    roomList: RoomListModel,
    selectedId: String,
    onSelect: (String) -> Unit,
    onMove: (String, List<String>) -> Unit,
    state: ScrollState,
) {
    var dragging by remember { mutableStateOf<String?>(null) }
    var dragFrom by remember { mutableIntStateOf(0) }
    var dragDelta by remember { mutableFloatStateOf(0f) }
    val currentOrder by rememberUpdatedState(order)
    val move by rememberUpdatedState(onMove)
    val density = LocalDensity.current
    val pitch = with(density) { (WZ.SizeAvatar.md + WZ.Space.space5).toPx() }
    val padTop = with(density) { WZ.Space.space4.toPx() }
    val dragTarget = if (dragging == null) dragFrom else (dragFrom + (dragDelta / pitch).roundToInt()).coerceIn(0, order.lastIndex)

    Column(
        Modifier
            .fillMaxHeight()
            .verticalScroll(state, enabled = dragging == null)
            .padding(start = WZ.Space.space4, top = WZ.Space.space2, bottom = LocalBottomBarInset.current + WZ.Space.space4),
    ) {
        Column(
            Modifier
                .width(WZ.SizeAvatar.md + WZ.Space.space4 * 2)
                .clip(RoundedCornerShape(WZ.Radius.xl))
                .background(theme.bgSecondary)
                .pointerInput(Unit) {
                    detectDragGesturesAfterLongPress(
                        onDragStart = { start ->
                            val index = ((start.y - padTop) / pitch).toInt()
                            if (index in currentOrder.indices) {
                                dragFrom = index
                                dragDelta = 0f
                                dragging = currentOrder[index]
                            }
                        },
                        onDrag = { change, amount ->
                            if (dragging == null) return@detectDragGesturesAfterLongPress
                            change.consume()
                            dragDelta += amount.y
                        },
                        onDragEnd = {
                            val id = dragging ?: return@detectDragGesturesAfterLongPress
                            val list = currentOrder
                            val to = (dragFrom + (dragDelta / pitch).roundToInt()).coerceIn(0, list.lastIndex)
                            dragging = null
                            dragDelta = 0f
                            if (to != dragFrom) move(id, list.toMutableList().apply { add(to, removeAt(dragFrom)) })
                        },
                        onDragCancel = {
                            dragging = null
                            dragDelta = 0f
                        },
                    )
                }
                .padding(vertical = WZ.Space.space4),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        ) {
            order.forEachIndexed { index, id ->
                val space = roomList.space(id) ?: return@forEachIndexed
                key(id) {
                    val isDragging = id == dragging
                    val shift = when {
                        dragging == null || isDragging -> 0f
                        index in (dragFrom + 1)..dragTarget -> -pitch
                        index in dragTarget until dragFrom -> pitch
                        else -> 0f
                    }
                    val animatedShift by animateFloatAsState(
                        shift,
                        if (dragging == null) snap() else tween(WZ.MotionDuration.fast),
                        label = "spaceRailShift",
                    )
                    SpaceRailItem(
                        space,
                        roomList.unreadState(SidebarSelection.Space(id)),
                        selected = id == selectedId,
                        lifted = isDragging,
                        modifier = Modifier
                            .zIndex(if (isDragging) 1f else 0f)
                            .graphicsLayer { translationY = if (isDragging) dragDelta else animatedShift },
                    ) { onSelect(id) }
                }
            }
        }
    }
}

@Composable
private fun SpaceRailItem(
    space: SpaceSummary,
    unread: UnreadState,
    selected: Boolean,
    lifted: Boolean,
    modifier: Modifier = Modifier,
    onSelect: () -> Unit,
) {
    val indicator by animateDpAsState(
        when {
            lifted -> 0.dp
            selected -> WZ.Space.space9
            unread.unread -> WZ.Space.space4
            else -> 0.dp
        },
        label = "spaceRailIndicator",
    )
    val elevation by animateDpAsState(if (lifted) WZ.Space.space4 else 0.dp, label = "spaceRailLift")
    Box(modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        Box(
            Modifier
                .align(Alignment.CenterStart)
                .size(WZ.Space.space2, indicator)
                .clip(CircleShape)
                .background(theme.textPrimary),
        )
        Box(
            Modifier
                .graphicsLayer {
                    shadowElevation = elevation.toPx()
                    shape = RoundedCornerShape(WZ.Radius.lg)
                    clip = true
                }
                .semantics { this.selected = selected }
                .clickable(onClickLabel = space.name, onClick = onSelect),
        ) {
            Avatar(space.name, space.avatarUrl, WZ.SizeAvatar.md, cornerRadius = WZ.Radius.lg, initial = true)
            if (unread.mention) {
                MentionBadge(
                    unread.mentions,
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = WZ.Space.space2, y = -WZ.Space.space2)
                        .border(WZ.BorderWidth.thick, theme.bgSecondary, CircleShape),
                )
            }
        }
    }
}

@Composable
private fun SpaceTile(name: String, unread: UnreadState, modifier: Modifier = Modifier, icon: @Composable () -> Unit) {
    Column(
        modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Box {
            icon()
            if (unread.mention) {
                MentionBadge(
                    unread.mentions,
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = WZ.Space.space3, y = -WZ.Space.space2)
                        .border(WZ.BorderWidth.thick, theme.bgPrimary, CircleShape),
                )
            } else if (unread.unread) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = WZ.Space.space2, y = -WZ.Space.space2)
                        .size(WZ.Space.space6)
                        .clip(CircleShape)
                        .background(theme.accent)
                        .border(WZ.BorderWidth.thick, theme.bgPrimary, CircleShape),
                )
            }
        }
        Text(
            name,
            style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
            color = theme.textPrimary,
            textAlign = TextAlign.Center,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private enum class CreateSpaceMode { choose, create, join }

/** Create a new space or join one by address */
@Composable
fun CreateSpaceSheet(
    onDismiss: () -> Unit,
    onCreated: (String) -> Unit,
    startInJoin: Boolean = false,
    onPreview: (RoomPreviewRequest) -> Unit,
    onCreateRoom: (() -> Unit)? = null,
) {
    var mode by remember { mutableStateOf(if (startInJoin) CreateSpaceMode.join else CreateSpaceMode.choose) }
    var joinTarget by remember { mutableStateOf("") }

    if (mode == CreateSpaceMode.create) {
        CreateRoomSheet(null, onDismiss, onSpaceCreated = onCreated, onBack = { mode = CreateSpaceMode.choose })
        return
    }

    fun join() {
        if (joinTarget.isBlank()) return
        onPreview(RoomPreviewRequest.parse(joinTarget))
        onDismiss()
    }

    WizardSheet(onDismiss) {
        SheetTopBar(
            tr(if (mode == CreateSpaceMode.join) "space.join.title" else "space.addSpace"),
            leading = {
                if (mode == CreateSpaceMode.choose || startInJoin) {
                    CloseButton(onDismiss)
                } else {
                    BarButton("arrow-left", tr("common.back"), { mode = CreateSpaceMode.choose }, tint = theme.textPrimary)
                }
            },
        )
        Column(
            Modifier
                .fillMaxWidth()
                .background(theme.bgSecondary)
                .verticalScroll(rememberScrollState())
                .imePadding()
                .navigationBarsPadding()
                .padding(vertical = WZ.Space.space6),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
        ) {
            if (mode == CreateSpaceMode.choose) {
                GroupedSection {
                    Choice("plus-circle", tr("space.create.title"), tr("space.addSpaceHint")) { mode = CreateSpaceMode.create }
                    RowDivider()
                    Choice("link-simple", tr("space.join.title"), tr("space.joinHint")) { mode = CreateSpaceMode.join }
                }
                if (onCreateRoom != null) {
                    Text(
                        tr("space.join.createRoomInstead"),
                        Modifier
                            .padding(horizontal = WZ.Space.space6)
                            .clickable {
                                onDismiss()
                                onCreateRoom()
                            },
                        style = wizardFont(WZ.FontSize.sm).copy(textDecoration = TextDecoration.Underline),
                        color = theme.accent,
                    )
                }
            } else {
                Column(Modifier.padding(horizontal = WZ.Space.space6), verticalArrangement = Arrangement.spacedBy(WZ.Space.space6)) {
                    Field(tr("space.join.spaceId")) {
                        WizardTextField(
                            joinTarget,
                            { joinTarget = it },
                            tr("space.join.spaceIdPlaceholder"),
                            keyboardType = KeyboardType.Uri,
                            onSubmit = ::join,
                        )
                    }
                    PrimaryButton(tr("common.join"), ::join, enabled = joinTarget.isNotBlank())
                    Text(tr("space.joinHint"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                }
            }
        }
    }
}

/** A choice with its explanation under it, opening the next step */
@Composable
private fun Choice(icon: String, title: String, note: String, onClick: () -> Unit) {
    GroupedRow(title, icon = icon, subtitle = note, onClick = onClick)
}

@Composable
private fun Field(label: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
        Text(label, style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textMuted)
        content()
    }
}

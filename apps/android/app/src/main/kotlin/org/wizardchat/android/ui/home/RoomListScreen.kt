package org.wizardchat.android.ui.home

import androidx.activity.compose.BackHandler
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import org.wizardchat.android.ui.ActionSheetHeader
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.zIndex
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.time.Duration.Companion.seconds
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MessageNotifier
import org.wizardchat.android.matrix.RoomGroup
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.SidebarSelection
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.matrix.mentionCount
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.NewFab
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.Note
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.SkeletonRow
import org.wizardchat.android.ui.TypeBadge
import org.wizardchat.android.ui.people.TextFieldDialog
import org.wizardchat.android.ui.showsPerson
import org.wizardchat.core.SpaceChild
import org.wizardchat.core.SpaceSection
import org.wizardchat.android.ui.UnreadIndicator
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.VerificationBanner
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.ActionSheetDivider
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.people.BrowseRoomsRow
import org.wizardchat.android.ui.people.CreateRoomSheet
import org.wizardchat.android.ui.people.SpaceChildJoin
import org.wizardchat.android.ui.people.SpaceChildRow
import org.wizardchat.android.ui.people.RoomSettingsSheet
import org.wizardchat.android.ui.people.SpaceOverviewSheet
import org.wizardchat.android.ui.people.SpaceSettingsSheet
import org.wizardchat.android.ui.people.SpaceUpgradeNotice
import org.wizardchat.android.ui.people.UserPickerMode
import org.wizardchat.android.ui.people.UserPickerSheet
import org.wizardchat.android.ui.people.errorText
import org.wizardchat.android.ui.search.GlobalSearchResults
import org.wizardchat.android.ui.search.RecentSearches
import org.wizardchat.android.ui.settings.InterfaceSettingsSheet
import org.wizardchat.android.ui.settings.SessionsSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.voice.ParticipantStack
import org.wizardchat.core.NotificationMode
import org.wizardchat.core.RoomSection
import org.wizardchat.core.RoomSummary
import org.wizardchat.tokens.WZ
import androidx.compose.ui.text.font.FontStyle
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.delay
import org.wizardchat.android.matrix.title
import org.wizardchat.android.matrix.canMarkRead
import org.wizardchat.android.matrix.isUnread
import org.wizardchat.android.matrix.UnreadState
import org.wizardchat.android.matrix.unreadState
import org.wizardchat.android.ui.room.Formats

@Composable
fun RoomListScreen(
    roomList: RoomListModel,
    selection: SidebarSelection,
    onOpenInbox: (() -> Unit)?,
    onJoin: (() -> Unit)? = null,
    onExplore: (() -> Unit)? = null,
    embedded: Boolean = false,
    onSearch: (() -> Unit)? = null,
    onReorder: (Boolean) -> Unit = {},
) {
    val prefs = LocalPrefs.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    var searchFocused by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    val userId = LocalSession.current.userId
    var leaving by remember { mutableStateOf<RoomSummary?>(null) }
    var settingsRoom by remember { mutableStateOf<RoomSummary?>(null) }
    var invitingRoom by remember { mutableStateOf<RoomSummary?>(null) }
    var showNewRoom by remember { mutableStateOf(false) }
    var showNewMessage by remember { mutableStateOf(false) }
    var showVerify by remember { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    var optionsOpen by remember { mutableStateOf(false) }
    var sortOpen by remember { mutableStateOf(false) }
    var showInterfaceSettings by remember { mutableStateOf(false) }
    var reordering by remember(selection) { mutableStateOf(false) }
    var newSectionFor by remember { mutableStateOf<String?>(null) }
    var renaming by remember { mutableStateOf<RoomSection?>(null) }
    var deleting by remember { mutableStateOf<RoomSection?>(null) }
    var movingRoom by remember { mutableStateOf<RoomSummary?>(null) }
    var sectionError by remember { mutableStateOf<String?>(null) }

    fun sectionTask(work: suspend () -> Unit) = scope.launch {
        try {
            work()
        } catch (e: Exception) {
            sectionError = L10n.format("common.error", e.message ?: "")
        }
    }

    val spaceId = (selection as? SidebarSelection.Space)?.id
    var showSpaceSettings by remember(spaceId) { mutableStateOf(false) }
    var showBrowseRooms by remember(spaceId) { mutableStateOf(false) }
    val title = when (selection) {
        SidebarSelection.Home -> tr("nav.home")
        SidebarSelection.Dms -> tr("room.dm.directMessages")
        is SidebarSelection.Space -> roomList.space(selection.id)?.name ?: tr("explore.typeSpace")
    }
    val rooms = roomList.rooms(selection)
    val groups = if (roomList.isLoaded) roomList.groups(selection) else emptyList()
    val unjoined = spaceId?.let(roomList::unjoined)
    // In a space we're in no room of yet, its rooms take the list's place
    val offersRooms = roomList.isLoaded && search.isBlank() && groups.isEmpty() && !unjoined.isNullOrEmpty()
    var preview by remember(spaceId) { mutableStateOf<RoomPreviewRequest?>(null) }
    var joining by remember { mutableStateOf(setOf<String>()) }
    LaunchedEffect(spaceId, rooms.size) { spaceId?.let { roomList.loadChildren(it) } }
    fun reloadChildren() = scope.launch { spaceId?.let { roomList.loadChildren(it) } }
    val session = LocalSession.current
    fun join(child: SpaceChild, knock: Boolean) = scope.launch {
        joining = joining + child.id
        try {
            if (knock) session.knockTarget(child.id, child.via) else session.joinTarget(child.id, child.via)
            spaceId?.let { roomList.loadChildren(it) }
        } catch (e: Exception) {
            CopyToast.show(L10n.format("common.error", errorText(e)))
        } finally {
            joining = joining - child.id
        }
    }
    val context = androidx.compose.ui.platform.LocalContext.current
    val collapsedPrefs = remember { context.getSharedPreferences("room_list", android.content.Context.MODE_PRIVATE) }
    var collapsed by remember { mutableStateOf(collapsedPrefs.getStringSet("collapsed", emptySet()).orEmpty()) }
    val replaced = spaceId?.let { roomList.space(it)?.replaces }.orEmpty()
    LaunchedEffect(spaceId, replaced) {
        val moved = collapsed.map { key -> replaced.firstOrNull(key::startsWith)?.let { spaceId + key.removePrefix(it) } ?: key }.toSet()
        if (moved == collapsed) return@LaunchedEffect
        collapsed = moved
        collapsedPrefs.edit().putStringSet("collapsed", moved).apply()
    }
    fun collapseKey(group: RoomGroup) = "${roomList.sectionContext(selection)}::${group.id}"
    fun toggle(group: RoomGroup) {
        val key = collapseKey(group)
        collapsed = if (key in collapsed) collapsed - key else collapsed + key
        collapsedPrefs.edit().putStringSet("collapsed", collapsed).apply()
    }
    val anchors = groups.filter { it.kind != RoomGroup.Kind.Favourites && it.kind !is RoomGroup.Kind.Subspace }.map { it.id }

    fun isMovable(group: RoomGroup) = group.rooms.size > 1 && (group.kind == RoomGroup.Kind.Favourites ||
        (group.kind == RoomGroup.Kind.Rooms && selection == SidebarSelection.Home))

    val listState = rememberLazyListState()
    val drag = remember(listState) { RoomDrag(listState) }

    fun saveOrder(group: RoomGroup, ids: List<String>) {
        prefs.sortRoomsByActivity = false
        scope.launch {
            if (group.kind == RoomGroup.Kind.Favourites) roomList.saveFavouriteOrder(ids) else roomList.saveHomeOrder(ids)
            // The list shows the dropped order until the saved one arrives, so rooms don't jump back in between
            withTimeoutOrNull(5.seconds) {
                snapshotFlow { roomList.groups(selection).firstOrNull { it.id == group.id }?.rooms?.map { it.id } }.first { it == ids }
            }
            drag.release(group.id, ids)
        }
    }

    fun move(group: RoomGroup, roomId: String, offset: Int): Boolean {
        val ids = drag.arrange(group).map { it.id }.toMutableList()
        val index = ids.indexOf(roomId)
        if (index < 0 || index + offset !in ids.indices) return false
        java.util.Collections.swap(ids, index, index + offset)
        saveOrder(group, ids)
        return true
    }

    BackHandler(reordering) { reordering = false }
    DisposableEffect(reordering) {
        if (reordering) focusManager.clearFocus()
        onReorder(reordering)
        onDispose { onReorder(false) }
    }
    val whileReordering = if (reordering) Modifier.locked() else Modifier
    LaunchedEffect(drag.roomId) { if (drag.roomId != null) drag.scrollAtEdges() }

    val newItems = buildList {
        if (spaceId == null) add(MenuItem(tr("common.newDm"), "chat-circle") { showNewMessage = true })
        if (selection != SidebarSelection.Dms) add(MenuItem(tr("nav.newRoom"), "hash-straight") { showNewRoom = true })
        if (spaceId != null) add(MenuItem(tr("space.browseRooms"), "stack") { showBrowseRooms = true })
        if (selection != SidebarSelection.Dms && spaceId == null && onJoin != null) add(MenuItem(tr("space.join.title"), "link-simple", onClick = onJoin))
    }
    val newLabel = newItems.singleOrNull()?.label ?: tr("nav.new")
    val openNew = newItems.singleOrNull()?.onClick ?: { menuOpen = true }
    val optionItems = buildList {
        if (selection != SidebarSelection.Dms) add(MenuItem(tr("nav.sortBy"), "sort-ascending") { sortOpen = true })
        add(MenuItem(tr("nav.interfaceSettings"), "gear") { showInterfaceSettings = true })
        if (selection != SidebarSelection.Dms && !(selection == SidebarSelection.Home && roomList.showsFlatHome)) {
            add(MenuItem(tr("room.sections.new"), "list-bullets", divider = true) { newSectionFor = "" })
            if (groups.any(::isMovable)) add(MenuItem(tr("nav.reorderRooms"), "caret-up-down") { reordering = true })
        }
    }
    val scrolled by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0 } }
    Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
        WizardTopBar(
            title,
            large = !embedded,
            collapsed = scrolled,
            onBack = if (spaceId != null && !embedded && !reordering) navigator.pop else null,
        ) {
            if (reordering) {
                BarTextButton(tr("common.done"), { reordering = false }, bold = true)
                return@WizardTopBar
            }
            if (embedded) BarButton("plus", newLabel, openNew)
            optionItems.singleOrNull()?.let { BarButton(it.icon!!, it.label, it.onClick) }
                ?: BarButton("dots-three-vertical", tr("nav.viewOptions"), { optionsOpen = true })
            if (spaceId != null) BarButton("gear", tr("space.settingsTitle"), { showSpaceSettings = true })
            if (onOpenInbox != null) InboxButton(roomList, onOpenInbox)
            if (onSearch != null) BarButton("magnifying-glass", tr("common.search"), onSearch)
        }
        // Typing searches everything, not just this list
        if (!embedded) {
            WizardSearchField(
                search,
                { search = it },
                tr("nav.searchPlaceholder"),
                whileReordering.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2).onFocusChanged { searchFocused = it.hasFocus },
                onSearch = { prefs.addRecentSearch(userId, search) },
            )
        }
        Row(Modifier.weight(1f)) {
            Box(Modifier.weight(1f)) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    state = listState,
                    contentPadding = PaddingValues(bottom = LocalBottomBarInset.current + WZ.Space.space2),
                ) {
                    if (onOpenInbox != null) {
                        item(key = "verify") {
                            Box(whileReordering.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2)) {
                                VerificationBanner { showVerify = true }
                            }
                        }
                    }
                    if (spaceId != null && roomList.isUpgraded(spaceId)) {
                        item(key = "upgraded") {
                            SpaceUpgradeNotice(spaceId, whileReordering.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2))
                        }
                    }
                    val canJoinMore = unjoined?.any { !it.knocked } ?: true
                    if (spaceId != null && search.isBlank() && roomList.isLoaded && !offersRooms && canJoinMore) {
                        item(key = "browse") {
                            BrowseRoomsRow(whileReordering.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2)) { showBrowseRooms = true }
                        }
                    }
                    if (selection == SidebarSelection.Home && search.isBlank() && roomList.isLoaded) {
                        item(key = "active-now") { Box(whileReordering) { ActiveNowSection(roomList) } }
                        val recent = recentRooms(roomList.joinedRooms)
                        if (recent.isNotEmpty()) {
                            item(key = "jump-back-in") { Box(whileReordering) { JumpBackInSection(recent) } }
                        } else if (onJoin != null && onExplore != null) {
                            item(key = "starter-actions") {
                                Box(whileReordering) { StarterActionsSection({ showNewMessage = true }, onJoin, onExplore) }
                            }
                        }
                    }
                    if (!roomList.isLoaded) {
                        items(8) { Box(Modifier.padding(horizontal = WZ.Space.space6)) { SkeletonRow() } }
                    } else if (offersRooms) {
                        items(unjoined.orEmpty(), key = { it.id }) { child ->
                            val show = { request: RoomPreviewRequest -> preview = request }
                            SpaceChildRow(
                                child,
                                isVoice = false,
                                Modifier.clickable { show(RoomPreviewRequest(child.id, child.via)) }.padding(horizontal = WZ.Space.space6),
                            ) { SpaceChildJoin(child, child.id in joining, onPreview = show, onJoin = { knock -> join(child, knock) }) }
                        }
                    } else if (rooms.isEmpty() && (spaceId == null || unjoined != null || search.isNotBlank()) && (selection == SidebarSelection.Dms || search.isNotBlank() || groups.isEmpty())) {
                        item(key = "empty") {
                            Note(
                                tr(if (selection == SidebarSelection.Dms) "nav.noDirectMessagesYet" else "nav.noRoomsHereYet"),
                                Modifier.padding(vertical = WZ.Space.space9),
                            )
                        }
                    }
                    val headers = selection != SidebarSelection.Dms
                    groups.forEach { group ->
                        if (headers) {
                            item(key = "header-${group.id}") {
                                GroupHeader(
                                    group,
                                    anchors,
                                    closed = collapseKey(group) in collapsed && !reordering,
                                    onToggle = { if (!reordering) toggle(group) },
                                    onRename = { renaming = it },
                                    onMove = { offset -> sectionTask { roomList.moveGroup(group.id, offset, groups) } },
                                    onDelete = { deleting = it },
                                )
                            }
                        }
                        val closed = headers && collapseKey(group) in collapsed && !reordering
                        if (headers && !closed && group.kind == RoomGroup.Kind.Dms && group.rooms.isEmpty() && search.isBlank()) {
                            item(key = "empty-${group.id}") {
                                Note(tr("nav.noDirectMessagesYet"), Modifier.padding(vertical = WZ.Space.space6))
                            }
                        }
                        val shown = if (closed) emptyList() else drag.arrange(group)
                        items(shown, key = { it.id }) { room ->
                            val dragged = drag.roomId == room.id
                            val movable = isMovable(group)
                            SwipeableRoomRow(
                                room,
                                showsHashIcon = !prefs.showRoomAvatars && !room.isDirect,
                                modifier = when {
                                    dragged -> Modifier.zIndex(1f).graphicsLayer { translationY = drag.offset }
                                    reordering -> Modifier.animateItem().alpha(if (movable && !drag.isElsewhere(group)) 1f else 0.4f)
                                    else -> Modifier
                                },
                                swipeable = !embedded && !reordering,
                                enabled = !reordering,
                                dragged = dragged,
                                onOpen = { navigator.push(Route.Room(room.id)) },
                                onOpenChat = { navigator.push(Route.Chat(room.id)) },
                                onInvite = { invitingRoom = room },
                                onToggleRead = { read -> scope.launch { roomList.setRead(room, read) } },
                                onLeave = { leaving = room },
                                onOpenSettings = { settingsRoom = room },
                                onToggleFavourite = if (selection == SidebarSelection.Dms) null else ({ sectionTask { roomList.client.setFavourite(room.id, !room.isFavourite) } }),
                                onMoveToSection = if (selection == SidebarSelection.Dms) null else ({ movingRoom = room }),
                                notificationMode = roomList.notificationMode(room),
                                onSetNotificationMode = { mode -> scope.launch { roomList.setNotificationMode(room, mode) } },
                                handle = if (!reordering || !movable) null else ({
                                    DragHandle(
                                        onStart = { drag.start(group, room.id) },
                                        onDrag = drag::dragBy,
                                        onEnd = { drag.end()?.let { saveOrder(group, it) } },
                                        onMove = { offset -> move(group, room.id, offset) },
                                    )
                                }),
                            )
                        }
                    }
                }
                if (search.isNotBlank()) {
                    GlobalSearchResults(roomList, search.trim(), onOpenRoom = { navigator.openRoom(it) })
                } else if (searchFocused && prefs.recentSearches(userId).isNotEmpty()) {
                    BackHandler { focusManager.clearFocus() }
                    RecentSearches { search = it }
                } else if (!reordering && !embedded) {
                    Box(
                        Modifier.align(Alignment.BottomEnd)
                            .padding(end = WZ.Space.space6, bottom = LocalBottomBarInset.current + WZ.Space.space6),
                    ) {
                        NewFab(newLabel, listState, openNew)
                    }
                }
            }
        }
    }

    if (menuOpen) WizardActionSheet({ menuOpen = false }, newItems)
    if (optionsOpen) WizardActionSheet({ optionsOpen = false }, optionItems)
    if (sortOpen) WizardActionSheet(
        { sortOpen = false },
        listOfNotNull(
            MenuItem(tr("nav.sortCustom"), "hand-grabbing", checked = !prefs.sortRoomsByActivity) { prefs.sortRoomsByActivity = false },
            MenuItem(tr("nav.sortActivity"), "clock-counter-clockwise", checked = prefs.sortRoomsByActivity) { prefs.sortRoomsByActivity = true },
            MenuItem(tr("nav.keepSections"), "list-bullets", divider = true, checked = prefs.keepSectionsByActivity) {
                prefs.keepSectionsByActivity = !prefs.keepSectionsByActivity
            }.takeIf { selection == SidebarSelection.Home && prefs.sortRoomsByActivity },
        ),
    ) { ActionSheetHeader(tr("nav.sortBy")) }
    movingRoom?.let { room ->
        val current = roomList.sectionTag(room.id)
        fun moveTo(tag: String?) = sectionTask { roomList.client.setRoomSection(room.id, tag) }
        WizardActionSheet(
            { movingRoom = null },
            roomList.sections.filter { it.spaceId == roomList.sectionContext(selection) || it.tag == current }.map { section ->
                MenuItem(section.name, "list-bullets", checked = section.tag == current) { moveTo(section.tag) }
            } + listOfNotNull(
                MenuItem(tr("room.sections.new"), "plus", divider = true) { newSectionFor = room.id },
                if (current != null) MenuItem(tr("room.sections.remove"), "x") { moveTo(null) } else null,
            ),
        ) { RoomSheetHeader(room, tr("room.sections.moveTo")) }
    }
    if (newSectionFor != null || renaming != null) {
        val section = renaming
        val roomId = newSectionFor
        val title = tr(if (section != null) "room.sections.renameTitle" else "room.sections.new")
        var name by remember { mutableStateOf(section?.name ?: "") }
        TextFieldDialog(
            title,
            name,
            { name = it },
            title,
            tr("common.save"),
            onConfirm = {
                sectionTask {
                    if (section != null) {
                        roomList.client.renameRoomSection(section.tag, name.trim())
                    } else {
                        val tag = roomList.client.createRoomSection(name.trim(), roomList.sectionContext(selection))
                        if (!roomId.isNullOrEmpty()) roomList.client.setRoomSection(roomId, tag)
                    }
                }
            },
            onDismiss = {
                newSectionFor = null
                renaming = null
            },
            plain = true,
            confirmEnabled = name.isNotBlank(),
        )
    }
    deleting?.let { section ->
        ConfirmDialog(
            title = L10n.format("room.sections.deleteTitle", section.name),
            confirmLabel = tr("room.sections.delete"),
            message = tr("room.sections.deleteMessage"),
            onConfirm = {
                deleting = null
                sectionTask { roomList.client.deleteRoomSection(section.tag) }
            },
            onDismiss = { deleting = null },
        )
    }
    sectionError?.let { message ->
        ConfirmDialog(title = message, confirmLabel = tr("common.close"), onConfirm = { sectionError = null }, onDismiss = { sectionError = null }, destructive = false)
    }
    if (showNewMessage) UserPickerSheet(UserPickerMode.DirectMessage, onDismiss = { showNewMessage = false })
    if (showNewRoom) CreateRoomSheet(spaceId, onDismiss = { showNewRoom = false })
    if (showVerify) SessionsSheet(onDismiss = { showVerify = false })
    if (showInterfaceSettings) InterfaceSettingsSheet(onDismiss = { showInterfaceSettings = false })
    if (showBrowseRooms && spaceId != null) SpaceOverviewSheet(spaceId, roomList, onDismiss = {
        showBrowseRooms = false
        reloadChildren()
    })
    preview?.let { request ->
        RoomPreviewSheet(request, roomList, onDismiss = { preview = null }) { id, isSpace ->
            preview = null
            if (isSpace) reloadChildren() else navigator.openRoom(id)
        }
    }
    if (showSpaceSettings && spaceId != null) {
        roomList.space(spaceId)?.let { space -> SpaceSettingsSheet(space, roomList, onDismiss = { showSpaceSettings = false }) }
    }
    invitingRoom?.let { room ->
        UserPickerSheet(UserPickerMode.Invite, { invitingRoom = null }, room.id)
    }
    settingsRoom?.let { room ->
        RoomSettingsSheet(room, roomList.client, onDismiss = { settingsRoom = null }) { eventId ->
            settingsRoom = null
            MessageNotifier.shared.eventToFocus = room.id to eventId
            navigator.push(Route.Room(room.id))
        }
    }
    leaving?.let { room ->
        ConfirmDialog(
            tr("room.info.leaveConfirm", room.displayName),
            tr("common.leave"),
            onConfirm = {
                scope.launch {
                    runCatching { roomList.leave(room) }
                        .onFailure { CopyToast.show(L10n.format("common.error", errorText(it))) }
                }
            },
            onDismiss = { leaving = null },
        )
    }
}

@Composable
private fun InboxButton(roomList: RoomListModel, onClick: () -> Unit) {
    val mentions = roomList.mentionRooms.isNotEmpty()
    val badge = mentions || roomList.invites.isNotEmpty() || roomList.threadRooms.isNotEmpty()
    BarButton("tray", tr("inbox.title"), onClick, badge = if (badge) ({ UnreadDot(mentions) }) else null)
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun SwipeableRoomRow(
    room: RoomSummary,
    showsHashIcon: Boolean,
    swipeable: Boolean,
    onOpen: () -> Unit,
    onOpenChat: () -> Unit,
    onInvite: () -> Unit,
    onToggleRead: (Boolean) -> Unit,
    onLeave: () -> Unit,
    onOpenSettings: () -> Unit,
    onToggleFavourite: (() -> Unit)?,
    onMoveToSection: (() -> Unit)?,
    notificationMode: NotificationMode?,
    onSetNotificationMode: (NotificationMode?) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    dragged: Boolean = false,
    handle: @Composable (() -> Unit)? = null,
) {
    val unread = room.canMarkRead
    var menuOpen by remember { mutableStateOf(false) }
    var notificationsOpen by remember { mutableStateOf(false) }
    SwipeActionRow(
        modifier,
        start = if (!swipeable) null else SwipeAction(theme.accent, { onToggleRead(unread) }) {
            PhIcon(if (unread) "envelope-simple-open" else "envelope-simple", tint = theme.textOnAccent, size = WZ.SizeIcon.lg)
        },
        end = if (!swipeable) null else SwipeAction(theme.danger, onLeave) {
            PhIcon("sign-out", tint = theme.textOnAccent, size = WZ.SizeIcon.lg)
        },
    ) {
        Box(
            Modifier
                .background(if (dragged) theme.bgTertiary else theme.bgPrimary)
                .combinedClickable(enabled = enabled, onClick = onOpen, onLongClick = { menuOpen = true }),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                RoomRow(
                    room,
                    showsHashIcon,
                    Modifier.weight(1f).padding(start = WZ.Space.space6, end = if (handle == null) WZ.Space.space6 else WZ.Space.space0),
                    muted = notificationMode == NotificationMode.mute,
                )
                handle?.invoke()
            }
            if (menuOpen) WizardActionSheet(
                { menuOpen = false },
                listOfNotNull(
                    if (room.isVoice) MenuItem(tr("room.openChat"), "chat-text", onClick = onOpenChat) else null,
                    if (unread) {
                        MenuItem(tr("common.markRead"), "envelope-simple-open") { onToggleRead(true) }
                    } else {
                        MenuItem(tr("nav.markAsUnread"), "envelope-simple") { onToggleRead(false) }
                    },
                    MenuItem(tr("common.settings"), "gear", onClick = onOpenSettings),
                    MenuItem(tr("settings.notifications.title"), "bell") { notificationsOpen = true },
                    onToggleFavourite?.let { MenuItem(tr(if (room.isFavourite) "room.removeFavourite" else "room.addFavourite"), "star", onClick = it) },
                    onMoveToSection?.let { MenuItem(tr("room.sections.moveTo"), "list-bullets", onClick = it) },
                    MenuItem(tr("common.invite"), "user-plus", onClick = onInvite),
                    MenuItem(tr("common.copyLink"), "link-simple") {
                        copyToClipboard("https://matrix.to/#/${room.id}", L10n.format("timeline.linkCopied"))
                    },
                    MenuItem(tr(if (room.isDirect) "room.dm.leaveDm" else "room.leaveRoom"), "sign-out", destructive = true, divider = true, onClick = onLeave),
                ),
                header = { RoomSheetHeader(room) },
            )
            if (notificationsOpen) WizardActionSheet(
                { notificationsOpen = false },
                listOf(
                    Triple(null, "room.notifications.default", "bell"),
                    Triple(NotificationMode.all, "room.notifications.all", "bell-ringing"),
                    Triple(NotificationMode.mentions, "room.notifications.mentions", "bell-simple"),
                    Triple(NotificationMode.mute, "room.notifications.mute", "bell-slash"),
                ).map { (mode, label, icon) ->
                    MenuItem(tr(label), icon, checked = mode == notificationMode) { onSetNotificationMode(mode) }
                },
                header = { RoomSheetHeader(room, tr("settings.notifications.title")) },
            )
        }
    }
}

/** Grayed out and not tappable, but the list still scrolls from here */
private fun Modifier.locked() = alpha(0.4f)
    .clearAndSetSemantics {}
    .pointerInput(Unit) {
        awaitEachGesture { awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial).consume() }
    }

@Composable
private fun DragHandle(onStart: () -> Unit, onDrag: (Float) -> Unit, onEnd: () -> Unit, onMove: (Int) -> Boolean) {
    val start by rememberUpdatedState(onStart)
    val end by rememberUpdatedState(onEnd)
    val moveUp = tr("common.moveUp")
    val moveDown = tr("common.moveDown")
    Box(
        Modifier
            .padding(end = WZ.Space.space2)
            .size(WZ.Space.space11)
            .semantics {
                contentDescription = L10n.format("nav.reorderRooms")
                customActions = listOf(
                    CustomAccessibilityAction(moveUp) { onMove(-1) },
                    CustomAccessibilityAction(moveDown) { onMove(1) },
                )
            }
            .pointerInput(Unit) {
                detectVerticalDragGestures(
                    onDragStart = { start() },
                    onDragEnd = { end() },
                    onDragCancel = { end() },
                    onVerticalDrag = { change, dy ->
                        change.consume()
                        onDrag(dy)
                    },
                )
            },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon("dots-six-vertical", PhWeight.bold, size = WZ.SizeIcon.md, tint = theme.textMuted)
    }
}

private class RoomDrag(private val list: LazyListState) {
    var roomId by mutableStateOf<String?>(null)
        private set
    var offset by mutableFloatStateOf(0f)
        private set
    private var groupId by mutableStateOf<String?>(null)
    private var order by mutableStateOf(emptyList<String>())
    private var before = emptyList<String>()

    fun arrange(group: RoomGroup): List<RoomSummary> {
        if (group.id != groupId) return group.rooms
        val position = order.withIndex().associate { it.value to it.index }
        return group.rooms.sortedBy { position[it.id] ?: Int.MAX_VALUE }
    }

    fun isElsewhere(group: RoomGroup) = roomId != null && group.id != groupId

    fun start(group: RoomGroup, id: String) {
        val ids = arrange(group).map { it.id }
        before = ids
        order = ids
        groupId = group.id
        offset = 0f
        roomId = id
    }

    fun dragBy(dy: Float) {
        offset += dy
        val index = order.indexOf(roomId)
        val next = if (offset > 0) index + 1 else index - 1
        if (index < 0 || next !in order.indices) return
        val height = list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == order[next] }?.size ?: return
        if (abs(offset) <= height / 2f) return
        // The list would otherwise follow its first visible room to that room's new place
        val first = list.layoutInfo.visibleItemsInfo.firstOrNull()?.key
        if (first == roomId || first == order[next]) {
            list.requestScrollToItem(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset)
        }
        order = order.toMutableList().apply { add(next, removeAt(index)) }
        offset -= if (offset > 0) height else -height
    }

    /** The new order, or null if nothing moved */
    fun end(): List<String>? {
        roomId = null
        offset = 0f
        if (order != before) return order
        groupId = null
        return null
    }

    fun release(group: String, ids: List<String>) {
        if (roomId == null && groupId == group && order == ids) groupId = null
    }

    suspend fun scrollAtEdges() {
        while (true) {
            withFrameNanos {}
            val info = list.layoutInfo
            val item = info.visibleItemsInfo.firstOrNull { it.key == roomId } ?: continue
            val top = item.offset + offset
            val bottom = top + item.size
            val end = info.viewportEndOffset - info.afterContentPadding
            val step = when {
                roomId != order.lastOrNull() && bottom > end -> (bottom - end).coerceAtMost(item.size.toFloat())
                roomId != order.firstOrNull() && top < 0 -> top.coerceAtLeast(-item.size.toFloat())
                else -> continue
            }
            dragBy(list.dispatchRawDelta(step / 6))
        }
    }
}

@Composable
private fun RoomSheetHeader(room: RoomSummary, subtitle: String? = null) {
    ActionSheetHeader(room.title, subtitle) {
        Avatar(room.displayName, room.avatarUrl, WZ.SizeAvatar.md, initial = !room.showsPerson, id = room.avatarId)
    }
}

@Composable
fun RoomRow(room: RoomSummary, showsHashIcon: Boolean, modifier: Modifier = Modifier, muted: Boolean = false) {
    val prefs = LocalPrefs.current
    val avatarSize = prefs.roomAvatarSize
    val inCall = room.callParticipants.isNotEmpty()
    val hasUnread = room.isUnread

    val typeIcon = if (room.isVoice) "speaker-high" else "hash-straight"
    val typeWeight = if (!room.isVoice) PhWeight.bold else if (inCall) PhWeight.fill else PhWeight.regular
    val live = room.isVoice && room.inCall

    @Composable
    fun RoomAvatar() = Avatar(
        room.displayName, room.avatarUrl, avatarSize, initial = !room.showsPerson,
        presenceOf = if (room.isDirect) room.dmUserId else null,
        presenceRing = theme.bgPrimary,
        presenceSize = WZ.SizeAvatar.md,
        id = room.avatarId,
    )

    Row(
        modifier.fillMaxWidth().padding(vertical = prefs.roomRowPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        if (showsHashIcon) {
            Box(Modifier.size(avatarSize), contentAlignment = Alignment.Center) {
                PhIcon(typeIcon, typeWeight, size = avatarSize * 0.45f, tint = if (live) theme.success else theme.textMuted)
            }
        } else if (!room.isDirect) {
            TypeBadge(typeIcon, typeWeight, active = live) { RoomAvatar() }
        } else {
            RoomAvatar()
        }
        val preview = if (prefs.showLastMessage && !room.isVoice) lastMessagePreview(room, LocalSession.current.userId) else null
        val hasSecondLine = preview != null || (inCall && room.isVoice)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                Text(
                    room.title,
                    Modifier.weight(1f),
                    style = wizardFont(WZ.FontSize.lg, if (hasUnread) FontWeight.SemiBold else FontWeight.Normal),
                    fontStyle = if (room.isEmpty) FontStyle.Italic else null,
                    color = if (hasUnread) theme.textPrimary else theme.textPrimary.copy(alpha = 0.85f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!hasSecondLine) RoomStatus(inCall && !room.isVoice, muted)
                room.lastActivity?.takeIf { !room.isVoice }?.let { RoomTime(Instant.ofEpochMilli(it), room.unreadState) }
                if (!hasSecondLine) UnreadIndicator(room.unreadState)
            }
            if (hasSecondLine) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                    Box(Modifier.weight(1f)) {
                        if (preview != null) {
                            Text(
                                preview,
                                style = wizardFont(WZ.FontSize.md),
                                color = theme.textMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        } else {
                            ParticipantStack(room.id, room.callParticipants)
                        }
                    }
                    RoomStatus(inCall && !room.isVoice, muted)
                    UnreadIndicator(room.unreadState)
                }
            }
        }
    }
}

@Composable
private fun RoomStatus(inCall: Boolean, muted: Boolean) {
    if (inCall) {
        PhIcon("phone", PhWeight.fill, size = WZ.SizeIcon.sm, tint = theme.success, contentDescription = tr("call.inProgress"))
    }
    if (muted) {
        PhIcon("bell-slash", size = WZ.SizeIcon.sm, tint = theme.textMuted, contentDescription = tr("room.notifications.mute"))
    }
}

@Composable
private fun RoomTime(time: Instant, unread: UnreadState) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var today by remember { mutableStateOf(LocalDate.now()) }
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                today = LocalDate.now()
                delay(Duration.between(ZonedDateTime.now(), today.plusDays(1).atStartOfDay(ZoneId.systemDefault())).toMillis() + 1000)
            }
        }
    }
    val color = when {
        unread.mention -> theme.danger
        unread.unread -> theme.accent
        else -> theme.textMuted
    }
    Text(Formats.recent(time, today), style = wizardFont(WZ.FontSize.sm), color = color, maxLines = 1)
}

@Composable
private fun SpaceIcon(space: SpaceSection) {
    val size = LocalPrefs.current.roomAvatarSize
    TypeBadge("stack") {
        Avatar(
            space.name, space.avatarUrl, size,
            cornerRadius = if (size > WZ.SizeAvatar.md) WZ.Radius.lg else WZ.Radius.md,
            initial = true,
            id = space.spaceId,
        )
    }
}

@Composable
private fun GroupHeader(
    group: RoomGroup,
    anchors: List<String>,
    closed: Boolean,
    onToggle: () -> Unit,
    onRename: (RoomSection) -> Unit,
    onMove: (Int) -> Unit,
    onDelete: (RoomSection) -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val section = (group.kind as? RoomGroup.Kind.Section)?.section
    val prefs = LocalPrefs.current
    val space = (group.kind as? RoomGroup.Kind.Subspace)?.section?.takeIf { prefs.showSpaceAvatars }
    val index = anchors.indexOf(group.id)
    val title = when (val kind = group.kind) {
        RoomGroup.Kind.Favourites -> tr("nav.favourites")
        is RoomGroup.Kind.Section -> kind.section.name
        RoomGroup.Kind.Rooms -> tr("nav.rooms")
        RoomGroup.Kind.Dms -> tr("room.dm.directMessages")
        RoomGroup.Kind.Recent -> tr("nav.recent")
        is RoomGroup.Kind.Subspace -> kind.section.name
    }
    val rotation by androidx.compose.animation.core.animateFloatAsState(if (closed) 0f else 90f, label = "chevron")
    val haptics = androidx.compose.ui.platform.LocalHapticFeedback.current
    val hint = tr(if (closed) "common.expand" else "common.collapse")
    Row(
        Modifier.fillMaxWidth().padding(start = WZ.Space.space5, end = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .heightIn(min = WZ.SizeControl.sm + WZ.Space.space1)
                .clip(RoundedCornerShape(WZ.Radius.md))
                .clickable(onClickLabel = hint) {
                    haptics.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.TextHandleMove)
                    onToggle()
                }
                .padding(horizontal = WZ.Space.space2, vertical = if (space != null) prefs.roomRowPadding else 0.dp)
                .semantics { heading() },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            if (space != null) {
                Box(Modifier.padding(end = WZ.Space.space3)) { SpaceIcon(space) }
            }
            Text(
                title,
                Modifier.weight(1f, fill = false),
                style = wizardFont(if (space != null) WZ.FontSize.lg else WZ.FontSize.md, FontWeight.SemiBold),
                color = if (space != null && group.rooms.any { it.isUnread }) theme.textPrimary else theme.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            PhIcon("caret-right", PhWeight.bold, WZ.SizeIcon.xs, tint = theme.textMuted, modifier = Modifier.rotate(rotation))
            if (closed) {
                if (group.rooms.any { it.isUnread }) UnreadDot(group.rooms.any { it.mentionCount > 0 })
            }
        }
        if (index >= 0 && (anchors.size > 1 || section != null)) {
            BarButton("dots-three-vertical", tr("room.sections.options"), { menuOpen = true }, weight = PhWeight.bold, size = WZ.SizeIcon.sm, tint = theme.textMuted)
            if (menuOpen) WizardActionSheet(
                { menuOpen = false },
                listOfNotNull(
                    section?.let { MenuItem(tr("common.rename"), "pencil-simple") { onRename(it) } },
                    MenuItem(tr("common.moveUp"), "arrow-up") { onMove(-1) }.takeIf { index > 0 },
                    MenuItem(tr("common.moveDown"), "arrow-down") { onMove(1) }.takeIf { index < anchors.size - 1 },
                    section?.let { MenuItem(tr("room.sections.delete"), "trash", destructive = true, divider = true) { onDelete(it) } },
                ),
            ) { ActionSheetHeader(title) }
        }
    }
}

@Composable
private fun lastMessagePreview(room: RoomSummary, ownUserId: String?): String? {
    val last = room.lastMessage ?: return null
    val text = when (last.kind) {
        "text" -> last.body
        "emote" -> "* ${last.body}"
        "poll" -> tr("media.poll", last.body)
        "image", "video", "audio", "voice", "file", "sticker", "location" -> tr("media.${last.kind}")
        else -> last.body
    }
    if (text.isEmpty()) return null
    if (last.sender == ownUserId || room.isDirect) return text
    val name = last.senderName ?: last.sender.removePrefix("@").substringBefore(":")
    return "$name: $text"
}

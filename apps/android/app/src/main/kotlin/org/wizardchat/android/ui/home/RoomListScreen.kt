package org.wizardchat.android.ui.home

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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.RadioMark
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
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.NewFab
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.Note
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.SkeletonRow
import org.wizardchat.android.ui.TypeBadge
import org.wizardchat.core.SpaceSection
import org.wizardchat.android.ui.UnreadIndicator
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.VerificationBanner
import org.wizardchat.android.ui.WizardMenu
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.ActionSheetDivider
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.people.CreateRoomSheet
import org.wizardchat.android.ui.people.RoomSettingsSheet
import org.wizardchat.android.ui.people.SpaceOverviewSheet
import org.wizardchat.android.ui.people.SpaceSettingsSheet
import org.wizardchat.android.ui.people.UserPickerMode
import org.wizardchat.android.ui.people.UserPickerSheet
import org.wizardchat.android.ui.people.errorText
import org.wizardchat.android.ui.search.GlobalSearchResults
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
import org.wizardchat.android.matrix.title
import org.wizardchat.android.matrix.canMarkRead
import org.wizardchat.android.matrix.isUnread
import org.wizardchat.android.matrix.unreadState

@Composable
fun RoomListScreen(
    roomList: RoomListModel,
    selection: SidebarSelection,
    onOpenInbox: (() -> Unit)?,
    onJoin: (() -> Unit)? = null,
    onExplore: (() -> Unit)? = null,
    embedded: Boolean = false,
    onSearch: (() -> Unit)? = null,
) {
    val prefs = LocalPrefs.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    var leaving by remember { mutableStateOf<RoomSummary?>(null) }
    var settingsRoom by remember { mutableStateOf<RoomSummary?>(null) }
    var invitingRoom by remember { mutableStateOf<RoomSummary?>(null) }
    var showNewRoom by remember { mutableStateOf(false) }
    var showNewMessage by remember { mutableStateOf(false) }
    var showSpaceSettings by remember { mutableStateOf(false) }
    var showBrowseRooms by remember { mutableStateOf(false) }
    var showVerify by remember { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    var optionsOpen by remember { mutableStateOf(false) }
    var sortOpen by remember { mutableStateOf(false) }
    var showInterfaceSettings by remember { mutableStateOf(false) }
    var reordering by remember { mutableStateOf(false) }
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
    val title = when (selection) {
        SidebarSelection.Home -> tr("nav.home")
        SidebarSelection.Dms -> tr("room.dm.directMessages")
        is SidebarSelection.Space -> roomList.space(selection.id)?.name ?: tr("explore.typeSpace")
    }
    val rooms = roomList.rooms(selection)
    val groups = if (roomList.isLoaded) roomList.groups(selection) else emptyList()
    val context = androidx.compose.ui.platform.LocalContext.current
    val collapsedPrefs = remember { context.getSharedPreferences("room_list", android.content.Context.MODE_PRIVATE) }
    var collapsed by remember { mutableStateOf(collapsedPrefs.getStringSet("collapsed", emptySet()).orEmpty()) }
    fun collapseKey(group: RoomGroup) = "${roomList.sectionContext(selection)}::${group.id}"
    fun toggle(group: RoomGroup) {
        val key = collapseKey(group)
        collapsed = if (key in collapsed) collapsed - key else collapsed + key
        collapsedPrefs.edit().putStringSet("collapsed", collapsed).apply()
    }
    val anchors = groups.filter { it.kind != RoomGroup.Kind.Favourites && it.kind !is RoomGroup.Kind.Subspace }.map { it.id }

    fun canReorder(group: RoomGroup) = reordering && (group.kind == RoomGroup.Kind.Favourites ||
        (group.kind == RoomGroup.Kind.Rooms && selection == SidebarSelection.Home))

    fun move(group: RoomGroup, index: Int, offset: Int) {
        val ids = group.rooms.map { it.id }.toMutableList()
        if (index + offset !in ids.indices) return
        java.util.Collections.swap(ids, index, index + offset)
        prefs.sortRoomsByActivity = false
        scope.launch {
            if (group.kind == RoomGroup.Kind.Favourites) roomList.saveFavouriteOrder(ids) else roomList.saveHomeOrder(ids)
        }
    }

    val newItems = buildList {
        if (spaceId == null) add(MenuItem(tr("common.newDm"), "chat-circle") { showNewMessage = true })
        if (selection != SidebarSelection.Dms) add(MenuItem(tr("nav.newRoom"), "hash-straight") { showNewRoom = true })
        if (spaceId != null) add(MenuItem(tr("space.browseRooms"), "stack") { showBrowseRooms = true })
        if (selection != SidebarSelection.Dms && spaceId == null && onJoin != null) add(MenuItem(tr("space.join.title"), "link-simple", onClick = onJoin))
    }
    val listState = rememberLazyListState()
    val scrolled by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 0 } }
    Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
        WizardTopBar(
            title,
            large = !embedded,
            collapsed = scrolled,
            onBack = if (spaceId != null && !embedded) navigator.pop else null,
        ) {
            if (embedded && !reordering) {
                Box {
                    BarButton("plus", tr("nav.new"), { menuOpen = true })
                    WizardMenu(menuOpen, { menuOpen = false }, newItems)
                }
            }
            Box {
                BarButton("dots-three-vertical", tr("nav.viewOptions"), { optionsOpen = true })
                WizardMenu(
                    optionsOpen,
                    { optionsOpen = false },
                    buildList {
                        if (selection != SidebarSelection.Dms) add(MenuItem(tr("nav.sortBy"), "sort-ascending") { sortOpen = true })
                        add(MenuItem(tr("nav.interfaceSettings"), "gear") { showInterfaceSettings = true })
                        if (selection != SidebarSelection.Dms && !(selection == SidebarSelection.Home && roomList.showsFlatHome)) {
                            add(MenuItem(tr("room.sections.new"), "list-bullets", divider = true) { newSectionFor = "" })
                            add(MenuItem(tr("nav.reorderRooms"), "caret-up-down") { reordering = true })
                        }
                    },
                )
                WizardMenu(
                    sortOpen,
                    { sortOpen = false },
                    listOfNotNull(
                        MenuItem(tr("nav.sortCustom"), "hand-grabbing", checked = !prefs.sortRoomsByActivity) { prefs.sortRoomsByActivity = false },
                        MenuItem(tr("nav.sortActivity"), "clock-counter-clockwise", checked = prefs.sortRoomsByActivity) { prefs.sortRoomsByActivity = true },
                        MenuItem(tr("nav.keepSections"), "list-bullets", divider = true, checked = prefs.keepSectionsByActivity) {
                            prefs.keepSectionsByActivity = !prefs.keepSectionsByActivity
                        }.takeIf { selection == SidebarSelection.Home && prefs.sortRoomsByActivity },
                    ),
                )
            }
            if (spaceId != null) BarButton("gear", tr("space.settingsTitle"), { showSpaceSettings = true })
            if (reordering) BarTextButton(tr("common.done"), { reordering = false }, bold = true)
            if (onOpenInbox != null) InboxButton(roomList, onOpenInbox)
            if (onSearch != null) BarButton("magnifying-glass", tr("common.search"), onSearch)
        }
        // Typing searches everything, not just this list
        if (!embedded) {
            WizardSearchField(
                search,
                { search = it },
                tr("nav.searchPlaceholder"),
                Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2),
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
                            Box(Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2)) {
                                VerificationBanner { showVerify = true }
                            }
                        }
                    }
                    if (selection == SidebarSelection.Home && search.isBlank() && roomList.isLoaded) {
                        item(key = "active-now") { ActiveNowSection(roomList) }
                        val recent = recentRooms(roomList.joinedRooms)
                        if (recent.isNotEmpty()) {
                            item(key = "jump-back-in") { JumpBackInSection(recent) }
                        } else if (onJoin != null && onExplore != null) {
                            item(key = "starter-actions") {
                                StarterActionsSection({ showNewMessage = true }, onJoin, onExplore)
                            }
                        }
                    }
                    if (!roomList.isLoaded) {
                        items(8) { Box(Modifier.padding(horizontal = WZ.Space.space6)) { SkeletonRow() } }
                    } else if (rooms.isEmpty()) {
                        val emptyRooms = RoomGroup(RoomGroup.Kind.Rooms, emptyList())
                        val sectioned = selection != SidebarSelection.Dms && search.isBlank()
                        val hasRoomsGroup = groups.any { it.kind == RoomGroup.Kind.Rooms }
                        if (sectioned && !hasRoomsGroup) {
                            item(key = "header-empty") {
                                GroupHeader(
                                    emptyRooms,
                                    listOf(emptyRooms.id),
                                    closed = collapseKey(emptyRooms) in collapsed,
                                    onToggle = { toggle(emptyRooms) },
                                    onRename = {},
                                    onMove = {},
                                    onDelete = {},
                                )
                            }
                        }
                        if (!sectioned || (!hasRoomsGroup && collapseKey(emptyRooms) !in collapsed)) {
                            item(key = "empty") {
                                Note(
                                    tr(if (selection == SidebarSelection.Dms) "nav.noDirectMessagesYet" else "nav.noRoomsHereYet"),
                                    Modifier.padding(vertical = if (sectioned) WZ.Space.space6 else WZ.Space.space9),
                                )
                            }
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
                        val builtIn = group.kind == RoomGroup.Kind.Rooms || group.kind == RoomGroup.Kind.Dms ||
                            group.kind == RoomGroup.Kind.Recent
                        if (headers && !closed && builtIn && group.rooms.isEmpty() && search.isBlank()) {
                            item(key = "empty-${group.id}") {
                                Note(
                                    tr(if (group.kind == RoomGroup.Kind.Dms) "nav.noDirectMessagesYet" else "nav.noRoomsHereYet"),
                                    Modifier.padding(vertical = WZ.Space.space6),
                                )
                            }
                        }
                        val shown = if (closed) emptyList() else group.rooms
                        itemsIndexed(shown, key = { _, room -> room.id }) { index, room ->
                            SwipeableRoomRow(
                                room,
                                showsHashIcon = !prefs.showRoomAvatars && !room.isDirect,
                                swipeable = !embedded,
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
                                reorder = if (canReorder(group)) ({ offset -> move(group, index, offset) }) else null,
                            )
                        }
                    }
                }
                if (search.isNotBlank()) {
                    GlobalSearchResults(roomList, search.trim(), onOpenRoom = { navigator.openRoom(it) })
                } else if (!reordering && !embedded) {
                    Box(
                        Modifier.align(Alignment.BottomEnd)
                            .padding(end = WZ.Space.space6, bottom = LocalBottomBarInset.current + WZ.Space.space6),
                    ) {
                        NewFab(tr("nav.new")) { menuOpen = true }
                        WizardMenu(menuOpen, { menuOpen = false }, newItems)
                    }
                }
            }
        }
    }

    movingRoom?.let { room ->
        SectionPickerDialog(
            sections = roomList.sections.filter { it.spaceId == roomList.sectionContext(selection) || it.tag == roomList.sectionTag(room.id) },
            current = roomList.sectionTag(room.id),
            onDismiss = { movingRoom = null },
            onPick = { tag ->
                movingRoom = null
                sectionTask { roomList.client.setRoomSection(room.id, tag) }
            },
            onNew = {
                movingRoom = null
                newSectionFor = room.id
            },
        )
    }
    if (newSectionFor != null || renaming != null) {
        SectionNameDialog(
            title = tr(if (renaming != null) "room.sections.renameTitle" else "room.sections.new"),
            initial = renaming?.name ?: "",
            onDismiss = {
                newSectionFor = null
                renaming = null
            },
            onSave = { name ->
                val section = renaming
                val roomId = newSectionFor
                newSectionFor = null
                renaming = null
                if (name.isNotBlank()) sectionTask {
                    if (section != null) {
                        roomList.client.renameRoomSection(section.tag, name.trim())
                    } else {
                        val tag = roomList.client.createRoomSection(name.trim(), roomList.sectionContext(selection))
                        if (!roomId.isNullOrEmpty()) roomList.client.setRoomSection(roomId, tag)
                    }
                }
            },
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
    if (showBrowseRooms && spaceId != null) SpaceOverviewSheet(spaceId, roomList, onDismiss = { showBrowseRooms = false })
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
    reorder: ((Int) -> Unit)?,
) {
    val unread = room.canMarkRead
    var menuOpen by remember { mutableStateOf(false) }
    var notificationsOpen by remember { mutableStateOf(false) }
    val currentUnread by rememberUpdatedState(unread)
    val currentToggleRead by rememberUpdatedState(onToggleRead)
    val currentLeave by rememberUpdatedState(onLeave)
    val state = rememberSwipeToDismissBoxState(
        confirmValueChange = { value ->
            when (value) {
                SwipeToDismissBoxValue.StartToEnd -> currentToggleRead(currentUnread)
                SwipeToDismissBoxValue.EndToStart -> currentLeave()
                SwipeToDismissBoxValue.Settled -> {}
            }
            false
        },
    )
    SwipeToDismissBox(
        state,
        enableDismissFromStartToEnd = swipeable,
        enableDismissFromEndToStart = swipeable,
        backgroundContent = {
            val leading = state.dismissDirection == SwipeToDismissBoxValue.StartToEnd
            Row(
                Modifier.fillMaxSize().background(if (leading) theme.accent else theme.danger).padding(horizontal = WZ.Space.space8),
                horizontalArrangement = if (leading) Arrangement.Start else Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PhIcon(
                    if (!leading) "sign-out" else if (unread) "envelope-simple-open" else "envelope-simple",
                    tint = theme.textOnAccent,
                    size = WZ.SizeIcon.lg,
                )
            }
        },
    ) {
        Box(
            Modifier
                .background(theme.bgPrimary)
                .combinedClickable(onClick = onOpen, onLongClick = { menuOpen = true }),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                RoomRow(
                    room,
                    showsHashIcon,
                    Modifier.weight(1f).padding(start = WZ.Space.space6, end = if (reorder == null) WZ.Space.space6 else WZ.Space.space0),
                    muted = notificationMode == NotificationMode.mute,
                )
                if (reorder != null) {
                    BarButton("caret-left", tr("common.moveUp"), { reorder(-1) }, modifier = Modifier.rotate(90f), weight = PhWeight.bold, tint = theme.textPrimary)
                    BarButton("caret-left", tr("common.moveDown"), { reorder(1) }, modifier = Modifier.rotate(-90f), weight = PhWeight.bold, tint = theme.textPrimary)
                }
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

@Composable
private fun RoomSheetHeader(room: RoomSummary, subtitle: String? = null) {
    ActionSheetHeader(room.title, subtitle) {
        Avatar(room.displayName, room.avatarUrl, WZ.SizeAvatar.md, initial = !room.isDirect, id = room.avatarId)
    }
}

@Composable
fun RoomRow(room: RoomSummary, showsHashIcon: Boolean, modifier: Modifier = Modifier, muted: Boolean = false) {
    val prefs = LocalPrefs.current
    val avatarSize = prefs.roomAvatarSize
    val inCall = room.callParticipants.isNotEmpty()
    val hasUnread = room.isUnread

    val typeIcon = if (room.isVoice) "speaker-high" else if (inCall) "phone" else "hash-straight"
    val typeWeight = if (room.isVoice || inCall) PhWeight.regular else PhWeight.bold

    @Composable
    fun RoomAvatar() = Avatar(
        room.displayName, room.avatarUrl, avatarSize, initial = !room.isDirect,
        presenceOf = if (room.isDirect && !inCall) room.dmUserId else null,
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
                PhIcon(typeIcon, typeWeight, size = avatarSize * 0.45f, tint = if (inCall) theme.success else theme.textMuted)
            }
        } else if (!room.isDirect || inCall) {
            TypeBadge(typeIcon, typeWeight, active = inCall) { RoomAvatar() }
        } else {
            RoomAvatar()
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
            Text(
                room.title,
                style = wizardFont(WZ.FontSize.lg, if (hasUnread) FontWeight.SemiBold else FontWeight.Normal),
                fontStyle = if (room.isEmpty) FontStyle.Italic else null,
                color = if (hasUnread) theme.textPrimary else theme.textPrimary.copy(alpha = 0.85f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (inCall && room.isVoice) ParticipantStack(room.id, room.callParticipants)
            val preview = if (prefs.showLastMessage && !room.isVoice) lastMessagePreview(room, LocalSession.current.userId) else null
            if (preview != null) {
                Text(
                    preview,
                    style = wizardFont(WZ.FontSize.md),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spacer(Modifier.width(6.dp))
        if (muted) {
            PhIcon("bell-slash", size = WZ.SizeIcon.sm, tint = theme.textMuted, contentDescription = tr("room.notifications.mute"))
            if (hasUnread) Spacer(Modifier.width(WZ.Space.space3))
        }
        UnreadIndicator(room.unreadState)
    }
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
            Box {
                BarButton("dots-three-vertical", tr("room.sections.options"), { menuOpen = true }, weight = PhWeight.bold, size = WZ.SizeIcon.sm, tint = theme.textMuted)
                WizardMenu(
                    menuOpen,
                    { menuOpen = false },
                    listOfNotNull(
                        section?.let { MenuItem(tr("common.rename"), "pencil-simple") { onRename(it) } },
                        MenuItem(tr("common.moveUp"), "caret-up-down") { onMove(-1) }.takeIf { index > 0 },
                        MenuItem(tr("common.moveDown"), "caret-up-down") { onMove(1) }.takeIf { index < anchors.size - 1 },
                        section?.let { MenuItem(tr("room.sections.delete"), "trash", destructive = true, divider = true) { onDelete(it) } },
                    ),
                )
            }
        }
    }
}

@Composable
private fun SectionPickerDialog(
    sections: List<RoomSection>,
    current: String?,
    onDismiss: () -> Unit,
    onPick: (String?) -> Unit,
    onNew: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgPrimary,
        title = { Text(tr("room.sections.moveTo"), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
        text = {
            Column {
                sections.forEach { section ->
                    GroupedRow(section.name, onClick = { onPick(section.tag) }) {
                        RadioMark(section.tag == current)
                    }
                }
                GroupedRow(tr("room.sections.new"), icon = "plus", onClick = onNew)
                if (current != null) GroupedRow(tr("room.sections.remove"), icon = "x", onClick = { onPick(null) })
            }
        },
        confirmButton = { BarTextButton(tr("common.cancel"), onDismiss) },
    )
}

@Composable
private fun SectionNameDialog(title: String, initial: String, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var name by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgPrimary,
        title = { Text(title, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
        text = { WizardTextField(name, { name = it }, title) },
        confirmButton = { BarTextButton(tr("common.save"), { onSave(name) }, bold = true) },
        dismissButton = { BarTextButton(tr("common.cancel"), onDismiss) },
    )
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

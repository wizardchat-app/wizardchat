package org.wizardchat.android.ui.home

import org.wizardchat.android.ui.PredictiveBackStack
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import org.wizardchat.android.ui.people.CreateRoomSheet
import org.wizardchat.android.matrix.SessionStore
import androidx.activity.compose.BackHandler
import org.wizardchat.android.ui.expressiveClickable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.CallManager
import org.wizardchat.android.matrix.MessageNotifier
import org.wizardchat.android.matrix.RecentEmoji
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.SidebarSelection
import org.wizardchat.android.matrix.UnreadState
import org.wizardchat.android.matrix.mentionCount
import org.wizardchat.android.matrix.unreadCount
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.ConnectionBanner
import org.wizardchat.android.ui.CopyToastView
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.room.RoomScreen
import org.wizardchat.android.ui.settings.SettingsScreen
import org.wizardchat.android.ui.settings.VerificationRequests
import org.wizardchat.android.ui.settings.VerificationSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.voice.CallBar
import org.wizardchat.android.ui.voice.CallErrorBanner
import org.wizardchat.android.ui.voice.DMCallScreen
import org.wizardchat.android.ui.voice.AloneNotice
import org.wizardchat.android.ui.voice.IncomingCallBanner
import org.wizardchat.android.ui.voice.VoiceRoomScreen
import org.wizardchat.tokens.WZ
import org.wizardchat.android.ui.MentionBadge
import org.wizardchat.android.matrix.unreadState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import org.wizardchat.android.matrix.PresenceStore

enum class Tab { home, dms, spaces, me }

sealed interface Route {
    /** A room: its voice view for voice rooms, otherwise the chat */
    data class Room(val id: String) : Route
    data class Space(val id: String) : Route
    /** A voice room's text chat */
    data class Chat(val id: String) : Route
    data class Thread(val roomId: String, val rootEventId: String) : Route
}

/** Opens rooms and spaces from anywhere in the main screen (inbox, search, links, notifications) */
class Navigator(
    val openRoom: (String) -> Unit,
    val openSpace: (String) -> Unit,
    val push: (Route) -> Unit,
    val pop: () -> Unit,
    val preview: (RoomPreviewRequest) -> Unit,
)

val LocalNavigator = staticCompositionLocalOf<Navigator> { error("no navigator") }
val LocalCalls = staticCompositionLocalOf<CallManager> { error("no call manager") }
val LocalNotifier = staticCompositionLocalOf<MessageNotifier> { error("no notifier") }

private val islandHeight = WZ.Size.tabBar + WZ.Space.space5 + WZ.Space.space1
private val callBarHeight = WZ.Size.callControl + WZ.Space.space5

@Composable
fun MainScreen(roomList: RoomListModel) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val calls = remember { CallManager.shared }
    val notifier = remember { MessageNotifier.shared }

    var tab by remember { mutableStateOf(Tab.home) }
    val paths = remember { mutableStateMapOf<Tab, List<Route>>() }
    var showInbox by remember { mutableStateOf(false) }
    var showCreateSpace by remember { mutableStateOf(false) }
    var createSpaceStartsInJoin by remember { mutableStateOf(false) }
    var showNewRoom by remember { mutableStateOf(false) }
    var showExplore by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<RoomPreviewRequest?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    var whatsNew by remember { mutableStateOf<org.wizardchat.android.ui.settings.WhatsNew.Entry?>(null) }
    LaunchedEffect(roomList.isLoaded) {
        if (roomList.isLoaded && whatsNew == null) whatsNew = org.wizardchat.android.ui.settings.WhatsNew.unseen(context)
    }
    val keyboardVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0

    fun show(roomId: String) {
        val room = roomList.room(roomId)
        val space = roomList.spaceContaining(roomId)
        when {
            room?.isDirect == true && !prefs.mergeHomeAndDms -> {
                tab = Tab.dms
                paths[Tab.dms] = listOf(Route.Room(roomId))
            }
            space != null -> {
                tab = Tab.spaces
                paths[Tab.spaces] = listOf(Route.Space(space.id), Route.Room(roomId))
            }
            else -> {
                tab = Tab.home
                paths[Tab.home] = listOf(Route.Room(roomId))
            }
        }
    }

    fun showThread(roomId: String, rootEventId: String) {
        show(roomId)
        paths[tab] = paths[tab].orEmpty() + Route.Thread(roomId, rootEventId)
    }

    fun showSpace(spaceId: String) {
        tab = Tab.spaces
        paths[Tab.spaces] = listOf(Route.Space(spaceId))
    }

    LaunchedEffect(prefs.mergeHomeAndDms) {
        if (prefs.mergeHomeAndDms && tab == Tab.dms) tab = Tab.home
    }

    fun select(item: Tab) {
        if (item == tab) paths[item] = emptyList() else tab = item
    }

    fun showsIsland(item: Tab) = !keyboardVisible && paths[item].orEmpty().none { it is Route.Room || it is Route.Chat || it is Route.Thread }

    // Inside rooms the bar sits above the composer instead (RoomScreen)
    fun showsCallBar(item: Tab) = calls.room != null && calls.isInCall && showsIsland(item)

    // Inside chats the offline status sits above the composer instead (RoomScreen)
    fun showsConnectionBanner(item: Tab) = when (val route = paths[item]?.lastOrNull()) {
        is Route.Chat, is Route.Thread -> false
        is Route.Room -> roomList.room(route.id)?.isVoice ?: true
        else -> true
    }

    val navigator = remember(tab) {
        Navigator(
            openRoom = ::show,
            openSpace = ::showSpace,
            push = { route -> if (paths[tab]?.lastOrNull() != route) paths[tab] = paths[tab].orEmpty() + route },
            pop = { paths[tab] = paths[tab].orEmpty().dropLast(1) },
            preview = { preview = it },
        )
    }

    LaunchedEffect(session.userId, session.avatarUrl, session.media) {
        val userId = session.userId ?: return@LaunchedEffect
        val url = session.avatarUrl
        if (url == null) {
            SessionStore.saveAvatar(null, userId)
        } else {
            session.media?.thumbnail(url)?.let { withContext(Dispatchers.IO) { SessionStore.saveAvatar(it, userId) } }
        }
    }

    val recentRooms = roomList.joinedRooms.take(8)
    LaunchedEffect(recentRooms, session.media) {
        val userId = session.userId ?: return@LaunchedEffect
        if (roomList.isLoaded) org.wizardchat.android.matrix.ShareShortcuts.publish(context, userId, recentRooms, session.media)
    }

    LaunchedEffect(session.client, prefs.presenceOverride) {
        if (session.client == null) return@LaunchedEffect
        val active = ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        session.applyPresence(prefs.ownPresence(active))
    }
    LaunchedEffect(session.client) {
        val client = session.client ?: return@LaunchedEffect
        notifier.start(roomList, prefs)
        session.loadSyncedSettings()?.let(prefs::applySynced)
        prefs.onSyncedSettingsChange = { settings -> session.saveSyncedSettings(settings) }
        prefs.watchSynced(client)
        PresenceStore.start(client, session.userId, prefs)
        val active = ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        session.applyPresence(prefs.ownPresence(active))
        calls.watchIncoming(client)
        RecentEmoji.shared.start(client)
        VerificationRequests.shared.start(client)
    }
    // Also runs when the activity is recreated (rotation), so calls end on sign-out instead (MatrixSession)
    DisposableEffect(Unit) {
        onDispose {
            notifier.stop()
            RecentEmoji.shared.stop()
            VerificationRequests.shared.stop()
            prefs.onSyncedSettingsChange = null
            prefs.stopWatchingSynced()
        }
    }
    LaunchedEffect(notifier.roomToOpen, notifier.accountToOpen, roomList.isLoaded) {
        val roomId = notifier.roomToOpen ?: return@LaunchedEffect
        if (!roomList.isLoaded || notifier.accountToOpen != null) return@LaunchedEffect
        notifier.roomToOpen = null
        showCreateSpace = false
        showExplore = false
        val thread = notifier.threadToOpen
        notifier.threadToOpen = null
        val invite = notifier.inviteToOpen
        notifier.inviteToOpen = false
        if (invite || roomList.invites.any { it.id == roomId }) {
            showInbox = true
            preview = RoomPreviewRequest(roomId)
            return@LaunchedEffect
        }
        showInbox = false
        preview = null
        if (thread != null) showThread(roomId, thread) else show(roomId)
    }
    val readRooms = roomList.joinedRooms.filter { it.unreadCount == 0 && it.mentionCount == 0 }.map { "${it.id}|${it.latestEventTs ?: it.lastActivity}" }
    LaunchedEffect(readRooms) { notifier.clearRead(roomList.joinedRooms) }

    BackHandler(enabled = paths[tab].orEmpty().isEmpty() && tab != Tab.home) { tab = Tab.home }

    val stateHolder = rememberSaveableStateHolder()
    CompositionLocalProvider(LocalNavigator provides navigator, LocalCalls provides calls, LocalNotifier provides notifier) {
        Box(Modifier.fillMaxSize().background(theme.bgPrimary)) {
            val inset = (if (showsIsland(tab)) islandHeight else 0.dp) + (if (showsCallBar(tab)) callBarHeight else 0.dp)
            CompositionLocalProvider(LocalBottomBarInset provides inset) {
                stateHolder.SaveableStateProvider(tab) {
                    TabContent(
                        tab,
                        paths[tab].orEmpty(),
                        roomList,
                        onOpenInbox = { showInbox = true },
                        onCreateSpace = {
                            createSpaceStartsInJoin = false
                            showCreateSpace = true
                        },
                        onJoin = {
                            createSpaceStartsInJoin = true
                            showCreateSpace = true
                        },
                        onExplore = { showExplore = true },
                    )
                }
            }

            Column(
                Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = WZ.Space.space1),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                AnimatedVisibility(showsCallBar(tab), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                    CallBar(
                        onClick = {
                            val room = calls.room
                            if (room?.isDirect == true) calls.showCallScreen = true else room?.let { show(it.id) }
                        },
                        modifier = Modifier.padding(horizontal = WZ.Space.space6),
                    )
                }
                AnimatedVisibility(showsIsland(tab), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                    TabIsland(roomList, tab, ::select, Modifier.padding(horizontal = WZ.Space.space6))
                }
            }

            Column(
                Modifier.align(Alignment.TopCenter).statusBarsPadding(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                ConnectionBanner(visible = showsConnectionBanner(tab))
                CopyToastView(Modifier.padding(top = WZ.Space.space2))
                IncomingCallBanner(Modifier.padding(top = WZ.Space.space2))
                CallErrorBanner(Modifier.padding(top = WZ.Space.space2))
                if (!calls.showCallScreen) AloneNotice()
            }
        }

        if (calls.showCallScreen) DMCallScreen(onDismiss = { calls.showCallScreen = false })
        whatsNew?.let { entry ->
            org.wizardchat.android.ui.settings.WhatsNewSheet(entry) {
                org.wizardchat.android.ui.settings.WhatsNew.markSeen(context, entry)
                whatsNew = null
            }
        }
        if (showInbox) InboxSheet(roomList, { showInbox = false }, onOpenRoom = ::show, onOpenSpace = ::showSpace, onOpenThread = ::showThread, onPreview = { preview = it })
        if (showCreateSpace) {
            CreateSpaceSheet(
                { showCreateSpace = false },
                onCreated = ::showSpace,
                startInJoin = createSpaceStartsInJoin,
                onPreview = { preview = it },
                onCreateRoom = {
                    tab = Tab.home
                    paths[Tab.home] = emptyList()
                    showNewRoom = true
                },
            )
        }
        if (showNewRoom) CreateRoomSheet(null, onDismiss = { showNewRoom = false })
        if (showExplore) {
            ExploreSheet(roomList, { showExplore = false }, onPreview = { preview = it }) { roomId ->
                if (roomList.room(roomId) != null) show(roomId) else showSpace(roomId)
            }
        }
        preview?.let { request ->
            RoomPreviewSheet(request, roomList, onDismiss = { preview = null }) { id, isSpace ->
                showInbox = false
                showExplore = false
                if (isSpace) showSpace(id) else show(id)
            }
        }
        VerificationRequests.shared.presented?.let { model ->
            VerificationSheet(model) { VerificationRequests.shared.presented = null }
        }
    }
}

@Composable
private fun TabContent(
    tab: Tab,
    path: List<Route>,
    roomList: RoomListModel,
    onOpenInbox: () -> Unit,
    onCreateSpace: () -> Unit,
    onJoin: () -> Unit,
    onExplore: () -> Unit,
) {
    if (tab == Tab.me) {
        SettingsScreen(isTab = true)
        return
    }
    val navigator = LocalNavigator.current
    val stateHolder = rememberSaveableStateHolder()
    PredictiveBackStack(path, navigator.pop, "navigation") { stack ->
        val route = stack.lastOrNull()
        stateHolder.SaveableStateProvider(route?.let { "${stack.size}:$it" } ?: "root-$tab") {
            when (route) {
                null -> when (tab) {
                    Tab.home -> RoomListScreen(roomList, SidebarSelection.Home, onOpenInbox, onJoin, onExplore)
                    Tab.dms -> RoomListScreen(roomList, SidebarSelection.Dms, onOpenInbox)
                    else -> SpacesScreen(roomList, onCreateSpace = onCreateSpace, onExplore = onExplore, onJoin = onJoin)
                }
                is Route.Space -> RoomListScreen(roomList, SidebarSelection.Space(route.id), null, onJoin)
                is Route.Room, is Route.Chat -> {
                    val id = if (route is Route.Room) route.id else (route as Route.Chat).id
                    val room = roomList.room(id)
                    if (room == null) {
                        LaunchedEffect(id, roomList.isLoaded) {
                            if (!roomList.isLoaded) return@LaunchedEffect
                            delay(5000)
                            navigator.pop()
                            navigator.preview(RoomPreviewRequest(id))
                        }
                    }
                    when {
                        room == null -> Box(Modifier.fillMaxSize().background(theme.bgPrimary), contentAlignment = Alignment.Center) { Spinner() }
                        room.isVoice && route is Route.Room -> VoiceRoomScreen(room, onBack = navigator.pop, onOpenChat = { navigator.push(Route.Chat(id)) })
                        else -> RoomScreen(room, roomList.client, onBack = navigator.pop)
                    }
                }
                is Route.Thread -> {
                    val room = roomList.room(route.roomId)
                    if (room == null) {
                        Box(Modifier.fillMaxSize().background(theme.bgPrimary), contentAlignment = Alignment.Center) { Spinner() }
                    } else {
                        RoomScreen(room, roomList.client, onBack = navigator.pop, threadRoot = route.rootEventId)
                    }
                }
            }
        }
    }
}

@Composable
private fun TabIsland(roomList: RoomListModel, selected: Tab, onSelect: (Tab) -> Unit, modifier: Modifier = Modifier) {
    val session = LocalSession.current
    val spacesUnread = roomList.spaces
        .flatMap { roomList.rooms(SidebarSelection.Space(it.id)) }
        .distinctBy { it.id }
        .fold(UnreadState()) { state, room -> state + room.unreadState }
    Surface(modifier.fillMaxWidth(), shape = CircleShape, color = theme.bgTertiary.copy(alpha = 0.96f), shadowElevation = 8.dp) {
        BoxWithConstraints(Modifier.padding(WZ.Space.space2)) {
            val tabs = if (LocalPrefs.current.mergeHomeAndDms) Tab.entries - Tab.dms else Tab.entries
            val itemWidth = maxWidth / tabs.size
            val indicator by animateDpAsState(
                itemWidth * tabs.indexOf(selected).coerceAtLeast(0),
                spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessMediumLow),
                label = "tab",
            )
            Box(Modifier.matchParentSize()) {
                Box(
                    Modifier
                        .offset(x = indicator)
                        .width(itemWidth)
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .background(theme.control.copy(alpha = 0.12f)),
                )
            }
            Row {
                TabItem(Tab.home, selected, tr("nav.home"), "house", roomList.unreadState(SidebarSelection.Home), onSelect)
                if (Tab.dms in tabs) {
                    TabItem(Tab.dms, selected, tr("search.switcher.prefixDms"), "chat-circle", roomList.unreadState(SidebarSelection.Dms), onSelect)
                }
                TabItem(Tab.spaces, selected, tr("room.settings.permissions.groups.spaces"), "stack", spacesUnread, onSelect)
                val youLabel = tr("nav.you")
                Column(
                    Modifier
                        .weight(1f)
                        .heightIn(min = WZ.Space.space11)
                        .clip(CircleShape)
                        .expressiveClickable({ onSelect(Tab.me) }, role = Role.Tab, pressedScale = 0.92f)
                        .semantics { contentDescription = youLabel }
                        .padding(vertical = WZ.Space.space2),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Avatar(session.displayName ?: session.userId ?: "", session.avatarUrl, WZ.SizeIcon.xl)
                }
            }
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.TabItem(
    tab: Tab,
    selected: Tab,
    title: String,
    icon: String,
    unread: UnreadState,
    onSelect: (Tab) -> Unit,
) {
    val isSelected = selected == tab
    val color by animateColorAsState(if (isSelected) theme.control else theme.textMuted, label = "tabColor")
    Column(
        Modifier
            .weight(1f)
            .heightIn(min = WZ.Space.space11)
            .clip(CircleShape)
            .expressiveClickable({ onSelect(tab) }, role = Role.Tab, pressedScale = 0.92f)
            .padding(vertical = WZ.Space.space2),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
    ) {
        Box {
            PhIcon(icon, if (isSelected) PhWeight.fill else PhWeight.regular, size = WZ.SizeIcon.lg, tint = color)
            when {
                unread.mention -> MentionBadge(unread.mentions, Modifier.align(Alignment.TopEnd).offset(x = WZ.Space.space6, y = -WZ.Space.space2))
                unread.unread -> UnreadDot(modifier = Modifier.align(Alignment.TopEnd).offset(x = WZ.Space.space3))
            }
        }
        Text(title, style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold), color = color, maxLines = 1)
    }
}


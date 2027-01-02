package org.wizardchat.android.ui.home

import android.os.Process
import androidx.compose.runtime.SideEffect
import org.wizardchat.android.ui.PredictiveBackStack
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import org.wizardchat.android.ui.people.CreateRoomSheet
import org.wizardchat.android.ui.people.RoomUpgradeResult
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
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableFloatStateOf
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
import kotlinx.coroutines.Job
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.semantics.onLongClick
import org.wizardchat.android.ui.settings.AccountSwitchSheet
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.CallManager
import org.wizardchat.android.matrix.GifFavourites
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
import org.wizardchat.android.ui.people.UserProfileSheet
import org.wizardchat.android.ui.room.RoomLinks
import org.wizardchat.android.ui.room.RoomScreen
import org.wizardchat.android.ui.room.ThreadListScreen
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
import org.wizardchat.android.ui.voice.VoiceRoomSheet
import org.wizardchat.core.RoomDetails
import org.wizardchat.core.RoomSummary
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
    data class Threads(val roomId: String) : Route
    data class Thread(val roomId: String, val rootEventId: String) : Route
    data class Members(val id: String) : Route
}

internal val Route.shownRoomId: String?
    get() = when (this) {
        is Route.Room -> id
        is Route.Chat -> id
        is Route.Threads -> roomId
        is Route.Thread -> roomId
        is Route.Members -> id
        is Route.Space -> null
    }

/** Opens rooms and spaces from anywhere in the main screen (inbox, search, links, notifications) */
class Navigator(
    val openRoom: (String) -> Unit,
    val openSpace: (String) -> Unit,
    val push: (Route) -> Unit,
    val pop: () -> Unit,
    val preview: (RoomPreviewRequest) -> Unit,
    val close: (String) -> Unit,
)

val LocalNavigator = staticCompositionLocalOf<Navigator> { error("no navigator") }
val LocalCalls = staticCompositionLocalOf<CallManager> { error("no call manager") }
val LocalNotifier = staticCompositionLocalOf<MessageNotifier> { error("no notifier") }

private val tabBarHeight = 80.dp
private val callBarHeight = WZ.Size.callControl + WZ.Space.space5

@Composable
fun MainScreen(roomList: RoomListModel) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val calls = remember { CallManager.shared }
    val notifier = remember { MessageNotifier.shared }

    var tab by remember { mutableStateOf(Tab.home) }
    val paths = remember { mutableStateMapOf<Tab, List<Route>>() }
    var reordering by remember { mutableStateOf(false) }
    var showInbox by remember { mutableStateOf(false) }
    var showCreateSpace by remember { mutableStateOf(false) }
    var createSpaceStartsInJoin by remember { mutableStateOf(false) }
    var showNewRoom by remember { mutableStateOf(false) }
    var showExplore by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<RoomPreviewRequest?>(null) }
    var linkedUser by remember { mutableStateOf<String?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    var whatsNew by remember { mutableStateOf<org.wizardchat.android.ui.settings.WhatsNew.Entry?>(null) }
    LaunchedEffect(roomList.isLoaded) {
        if (roomList.isLoaded && whatsNew == null) whatsNew = org.wizardchat.android.ui.settings.WhatsNew.unseen(context)
    }
    val keyboardVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    var voiceSheet by remember { mutableStateOf<String?>(null) }
    val railMode = (org.wizardchat.android.ui.settings.LayoutHold.held ?: prefs.navigation) == org.wizardchat.android.matrix.NavigationStyle.sidebar
    // Restored in the same process only when the activity is rebuilt, for example after a language change
    var startedIn by rememberSaveable { mutableIntStateOf(0) }
    var startupChat by remember {
        val isStart = startedIn != Process.myPid()
        val opens = if (isStart) prefs.opensLastChat else railMode
        mutableStateOf(if (opens) prefs.lastChat(session.userId) else null)
    }
    val rail = remember { RailNavigator(context, startupChat.takeIf { railMode }) }
    SideEffect { startedIn = Process.myPid() }

    fun opensVoiceSheet(roomId: String): Boolean {
        if (roomList.room(roomId)?.isVoice != true || calls.isInCall(roomId)) return false
        voiceSheet = roomId
        return true
    }

    fun selectRailList(roomId: String) {
        if (roomList.rooms(rail.selection).any { it.id == roomId }) return
        val space = roomList.spaceContaining(roomId)
        rail.selection = when {
            roomList.room(roomId)?.isDirect == true -> if (prefs.mergeHomeAndDms) SidebarSelection.Home else SidebarSelection.Dms
            space != null -> SidebarSelection.Space(space.id)
            else -> SidebarSelection.Home
        }
    }

    fun show(roomId: String, chat: Boolean = false, sheet: Boolean = true) {
        if (sheet && !chat && opensVoiceSheet(roomId)) return
        val room = roomList.room(roomId)
        val space = roomList.spaceContaining(roomId)
        val route = if (chat) Route.Chat(roomId) else Route.Room(roomId)
        if (railMode) {
            selectRailList(roomId)
            rail.open(route)
            return
        }
        when {
            room?.isDirect == true && !prefs.mergeHomeAndDms -> {
                tab = Tab.dms
                paths[Tab.dms] = listOf(route)
            }
            space != null -> {
                tab = Tab.spaces
                paths[Tab.spaces] = listOf(Route.Space(space.id), route)
            }
            else -> {
                tab = Tab.home
                paths[Tab.home] = listOf(route)
            }
        }
    }

    fun showThread(roomId: String, rootEventId: String) {
        show(roomId)
        if (railMode) {
            rail.path = rail.path + Route.Thread(roomId, rootEventId)
            return
        }
        paths[tab] = paths[tab].orEmpty() + Route.Thread(roomId, rootEventId)
    }

    fun showSpace(spaceId: String) {
        if (railMode) {
            rail.selection = SidebarSelection.Space(spaceId)
            rail.show(RailPanel.list)
            return
        }
        tab = Tab.spaces
        paths[Tab.spaces] = listOf(Route.Space(spaceId))
    }

    LaunchedEffect(prefs.mergeHomeAndDms) {
        if (prefs.mergeHomeAndDms && tab == Tab.dms) tab = Tab.home
    }

    fun select(item: Tab) {
        if (item == tab) paths[item] = emptyList() else tab = item
    }

    fun showsIsland(item: Tab) = !keyboardVisible && paths[item].orEmpty().none { it is Route.Room || it is Route.Chat || it is Route.Threads || it is Route.Thread || it is Route.Members }

    fun showsTabBar(item: Tab) = showsIsland(item) && !reordering

    // Inside rooms the bar sits above the composer instead (RoomScreen)
    fun showsCallBar(item: Tab) = calls.room != null && calls.isInCall && showsIsland(item)

    // Inside chats the offline status sits above the composer instead (RoomScreen)
    fun showsConnectionBanner(item: Tab) = when (val route = paths[item]?.lastOrNull()) {
        is Route.Chat, is Route.Thread -> false
        is Route.Room -> roomList.room(route.id)?.isVoice ?: true
        else -> true
    }

    val navigator = remember(tab, railMode) {
        if (railMode) {
            Navigator(
                openRoom = { show(it) },
                openSpace = ::showSpace,
                push = { route ->
                    when {
                        route is Route.Room && opensVoiceSheet(route.id) -> Unit
                        route is Route.Space -> showSpace(route.id)
                        route is Route.Members -> rail.show(RailPanel.members)
                        rail.showsOnlyList || rail.room == null -> rail.open(route)
                        rail.path.lastOrNull() != route -> rail.path = rail.path + route
                    }
                },
                pop = { if (rail.path.isNotEmpty()) rail.path = rail.path.dropLast(1) else rail.show(RailPanel.list) },
                preview = {
                    if (it.idOrAlias == rail.restoredId && it.idOrAlias == rail.roomId) rail.room = null else preview = it
                },
                close = rail::close,
            )
        } else {
            Navigator(
                openRoom = { show(it) },
                openSpace = ::showSpace,
                push = { route ->
                    if (!(route is Route.Room && opensVoiceSheet(route.id)) && paths[tab]?.lastOrNull() != route) {
                        paths[tab] = paths[tab].orEmpty() + route
                    }
                },
                pop = { paths[tab] = paths[tab].orEmpty().dropLast(1) },
                preview = { preview = it },
                close = { roomId ->
                    for ((item, path) in paths.toMap()) {
                        val index = path.indexOfFirst { it.shownRoomId == roomId }
                        if (index >= 0) paths[item] = path.take(index)
                    }
                },
            )
        }
    }

    fun openCall() {
        val room = calls.room
        if (room?.isVoice == true) show(room.id) else calls.showCallScreen = true
    }

    fun railShowsConnectionBanner(): Boolean {
        if (rail.panel != RailPanel.chat) return true
        return when (val route = rail.path.lastOrNull() ?: rail.room) {
            is Route.Chat, is Route.Thread -> false
            is Route.Room -> roomList.room(route.id)?.isVoice ?: true
            else -> true
        }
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
    LaunchedEffect(recentRooms, session.media, prefs.avatarPlaceholder) {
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
        GifFavourites.shared.start(client)
        // Before the requests below, which can wait long for the server's rate limit
        calls.watchIncoming(client)
        RecentEmoji.shared.start(client)
        VerificationRequests.shared.start(client)
        session.loadSyncedSettings()?.let(prefs::applySynced)
        prefs.onSyncedSettingsChange = { settings -> session.saveSyncedSettings(settings) }
        prefs.watchSynced(client)
        PresenceStore.start(client, session.userId, prefs)
        val active = ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        session.applyPresence(prefs.ownPresence(active))
    }
    // Also runs when the activity is recreated (rotation), so calls end on sign-out instead (MatrixSession)
    DisposableEffect(Unit) {
        onDispose {
            notifier.stop()
            RecentEmoji.shared.stop()
            GifFavourites.shared.stop()
            VerificationRequests.shared.stop()
            prefs.onSyncedSettingsChange = null
            prefs.stopWatchingSynced()
        }
    }
    LaunchedEffect(notifier.roomToOpen, notifier.accountToOpen, roomList.isLoaded) {
        val roomId = notifier.roomToOpen ?: return@LaunchedEffect
        if (!roomList.isLoaded || notifier.accountToOpen != null) return@LaunchedEffect
        notifier.roomToOpen = null
        startupChat = null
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
        if (thread != null) showThread(roomId, thread) else show(roomId, chat = notifier.eventToFocus?.first == roomId)
    }
    LaunchedEffect(notifier.linkToOpen, notifier.accountToOpen, roomList.isLoaded) {
        val link = notifier.linkToOpen ?: return@LaunchedEffect
        if (!roomList.isLoaded || notifier.accountToOpen != null) return@LaunchedEffect
        notifier.linkToOpen = null
        startupChat = null
        showCreateSpace = false
        showExplore = false
        showInbox = false
        preview = null
        voiceSheet = null
        linkedUser = RoomLinks.userId(link)
        if (linkedUser == null) RoomLinks.open(link, roomList, navigator)
    }
    LaunchedEffect(roomList.isLoaded && roomList.spacesLoaded) {
        val id = startupChat ?: return@LaunchedEffect
        if (!roomList.isLoaded || !roomList.spacesLoaded) return@LaunchedEffect
        startupChat = null
        if (notifier.roomToOpen != null || notifier.linkToOpen != null || notifier.accountToOpen != null) return@LaunchedEffect
        val isJoined = roomList.room(id) != null
        when {
            railMode -> when {
                rail.restoredId != id -> Unit
                isJoined -> selectRailList(id)
                else -> {
                    rail.close(id)
                    rail.selection = SidebarSelection.Home
                }
            }
            isJoined && tab == Tab.home && paths[Tab.home].isNullOrEmpty() -> show(id, chat = true)
        }
    }
    val openRoomId = if (railMode) rail.roomId else paths[tab]?.lastOrNull { it is Route.Room || it is Route.Chat }?.shownRoomId
    LaunchedEffect(openRoomId) { openRoomId?.let { prefs.saveLastChat(session.userId, it) } }
    val readRooms = roomList.joinedRooms.filter { it.unreadCount == 0 && it.mentionCount == 0 }.map { "${it.id}|${it.latestEventTs ?: it.lastActivity}" }
    LaunchedEffect(readRooms) { notifier.clearRead(roomList.joinedRooms) }

    BackHandler(enabled = !railMode && paths[tab].orEmpty().isEmpty() && tab != Tab.home) { tab = Tab.home }

    val stateHolder = rememberSaveableStateHolder()
    CompositionLocalProvider(LocalNavigator provides navigator, LocalCalls provides calls, LocalNotifier provides notifier) {
        Box(Modifier.fillMaxSize().background(theme.bgPrimary)) {
            if (railMode) {
                RailLayout(
                    roomList,
                    rail,
                    onCreateSpace = {
                        createSpaceStartsInJoin = false
                        showCreateSpace = true
                    },
                    onJoin = {
                        createSpaceStartsInJoin = true
                        showCreateSpace = true
                    },
                    onExplore = { showExplore = true },
                    onInbox = { showInbox = true },
                    onOpenCall = ::openCall,
                    onOpenRoom = { show(it) },
                ) { route -> RouteScreen(route, roomList) }
            } else {
            val navBarInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
            val inset = (if (showsTabBar(tab)) tabBarHeight else 0.dp) + (if (showsIsland(tab)) navBarInset else 0.dp) + (if (showsCallBar(tab)) callBarHeight else 0.dp)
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
                        onReorder = { reordering = it },
                    )
                }
            }

            Column(
                Modifier.align(Alignment.BottomCenter).then(if (showsTabBar(tab)) Modifier else Modifier.navigationBarsPadding()),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                AnimatedVisibility(showsCallBar(tab), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                    CallBar(
                        onClick = ::openCall,
                        modifier = Modifier.padding(horizontal = WZ.Space.space6),
                    )
                }
                AnimatedVisibility(showsTabBar(tab), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                    TabBar(roomList, tab, ::select)
                }
            }
            }

            Column(
                Modifier.align(Alignment.TopCenter).statusBarsPadding(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                ConnectionBanner(visible = if (railMode) railShowsConnectionBanner() else showsConnectionBanner(tab))
                CopyToastView(Modifier.padding(top = WZ.Space.space2))
                IncomingCallBanner(Modifier.padding(top = WZ.Space.space2))
                CallErrorBanner(Modifier.padding(top = WZ.Space.space2))
                if (!calls.showCallScreen) AloneNotice()
            }
            RoomUpgradeResult()
        }

        if (calls.showCallScreen) DMCallScreen(onDismiss = { calls.showCallScreen = false }, onOpenChat = { show(it, chat = true) })
        whatsNew?.let { entry ->
            org.wizardchat.android.ui.settings.WhatsNewSheet(entry) {
                org.wizardchat.android.ui.settings.WhatsNew.markSeen(context, entry)
                whatsNew = null
            }
        }
        voiceSheet?.let { id ->
            VoiceRoomSheet(
                id,
                onDismiss = { voiceSheet = null },
                onOpenCall = {
                    when {
                        railMode -> rail.open(Route.Room(id))
                        tab == Tab.me -> show(id, sheet = false)
                        else -> paths[tab] = paths[tab].orEmpty() + Route.Room(id)
                    }
                },
                onOpenChat = { if (tab == Tab.me && !railMode) show(id, chat = true) else navigator.push(Route.Chat(id)) },
            )
        }
        if (showInbox) InboxSheet(roomList, { showInbox = false }, onOpenRoom = { show(it) }, onOpenMessage = { roomId, eventId ->
            notifier.eventToFocus = roomId to eventId
            show(roomId, chat = true)
        }, onOpenSpace = ::showSpace, onOpenThread = ::showThread, onPreview = { preview = it })
        if (showCreateSpace) {
            CreateSpaceSheet(
                { showCreateSpace = false },
                onCreated = ::showSpace,
                startInJoin = createSpaceStartsInJoin,
                onPreview = { preview = it },
                onCreateRoom = {
                    if (railMode) {
                        rail.selection = SidebarSelection.Home
                        rail.show(RailPanel.list)
                    } else {
                        tab = Tab.home
                        paths[Tab.home] = emptyList()
                    }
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
        linkedUser?.let { UserProfileSheet(it, null, onDismiss = { linkedUser = null }) }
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
    onReorder: (Boolean) -> Unit,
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
                    Tab.home -> RoomListScreen(roomList, SidebarSelection.Home, onOpenInbox, onJoin, onExplore, onReorder = onReorder)
                    Tab.dms -> RoomListScreen(roomList, SidebarSelection.Dms, onOpenInbox)
                    else -> SpacesScreen(roomList, onCreateSpace = onCreateSpace, onExplore = onExplore, onJoin = onJoin)
                }
                is Route.Space -> RoomListScreen(roomList, SidebarSelection.Space(roomList.currentSpaceId(route.id)), null, onJoin, onReorder = onReorder)
                is Route.Room, is Route.Chat -> {
                    val id = if (route is Route.Room) route.id else (route as Route.Chat).id
                    val threshold = with(LocalDensity.current) { WZ.Space.space12.toPx() }
                    var dragged by remember { mutableFloatStateOf(0f) }
                    Box(
                        Modifier.fillMaxSize().railPan(
                            canBegin = { it < 0 && !RoomSwipe.paused && !RoomSwipe.claims(it) },
                            onStart = { dragged = 0f },
                            onDrag = { dragged += it },
                            onEnd = { velocity -> if (dragged < -threshold || velocity < -1000f) navigator.push(Route.Members(id)) },
                        ),
                    ) {
                        RouteScreen(route, roomList)
                    }
                }
                else -> RouteScreen(route, roomList)
            }
        }
    }
}

private fun replacedRoomSummary(details: RoomDetails) = RoomSummary(
    id = details.id,
    name = details.name,
    hasOwnName = false,
    avatarUrl = details.avatarUrl,
    isDirect = details.isDirect,
    isInvite = false,
    isFavourite = details.isFavourite,
    unreadMessages = 0,
    unreadMentions = 0,
    unreadThreads = 0,
    unreadNotifications = 0,
    markedUnread = false,
    isVoice = false,
    isForum = false,
    isLowPriority = false,
    isTombstoned = true,
    isEncrypted = details.isEncrypted,
    topic = details.topic,
    canonicalAlias = details.canonicalAlias,
    memberCount = details.memberCount,
    callParticipants = emptyList(),
    inCall = false,
    inCallElsewhere = false,
    isSpace = details.isSpace,
    isKnocked = false,
    isEmpty = false,
    canSendMessages = false,
)

@Composable
private fun RouteScreen(route: Route, roomList: RoomListModel) {
    val navigator = LocalNavigator.current
    when (route) {
        is Route.Room, is Route.Chat -> {
            val id = if (route is Route.Room) route.id else (route as Route.Chat).id
            var replaced by remember(id) { mutableStateOf<RoomSummary?>(null) }
            val room = roomList.room(id) ?: replaced
            var wasThere by remember(id) { mutableStateOf(false) }
            if (room != null) SideEffect { wasThere = true }
            if (room == null) {
                LaunchedEffect(id, roomList.isLoaded) {
                    if (!roomList.isLoaded) return@LaunchedEffect
                    val settings = runCatching { roomList.client.roomSettings(id) }.getOrNull()
                    if (settings?.tombstone != null) {
                        runCatching { roomList.client.roomDetails(id) }.getOrNull()?.let {
                            replaced = replacedRoomSummary(it)
                            return@LaunchedEffect
                        }
                    }
                    if (wasThere) {
                        delay(300)
                        navigator.close(id)
                        return@LaunchedEffect
                    }
                    delay(5000)
                    navigator.pop()
                    navigator.preview(RoomPreviewRequest(id))
                }
            }
            when {
                room == null -> Box(Modifier.fillMaxSize().background(theme.bgPrimary), contentAlignment = Alignment.Center) { Spinner() }
                room.isVoice && route is Route.Room -> VoiceRoomScreen(room, onBack = navigator.pop, onOpenChat = { navigator.push(Route.Chat(id)) }, onShowPreview = { navigator.push(Route.Room(id)) })
                else -> RoomScreen(room, roomList.client, onBack = navigator.pop)
            }
        }
        is Route.Threads -> {
            val room = roomList.room(route.roomId)
            if (room == null) {
                Box(Modifier.fillMaxSize().background(theme.bgPrimary), contentAlignment = Alignment.Center) { Spinner() }
            } else {
                ThreadListScreen(room, roomList.client, onBack = navigator.pop) { navigator.push(Route.Thread(room.id, it)) }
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
        is Route.Space -> RoomListScreen(roomList, SidebarSelection.Space(roomList.currentSpaceId(route.id)), null)
        is Route.Members -> org.wizardchat.android.ui.people.MembersScreen(route.id, onBack = navigator.pop)
    }
}

@Composable
private fun TabBar(roomList: RoomListModel, selected: Tab, onSelect: (Tab) -> Unit) {
    val session = LocalSession.current
    val spacesUnread = roomList.spaces
        .flatMap { roomList.rooms(SidebarSelection.Space(it.id)) }
        .distinctBy { it.id }
        .fold(UnreadState()) { state, room -> state + room.unreadState }
    val tabs = if (LocalPrefs.current.mergeHomeAndDms) Tab.entries - Tab.dms else Tab.entries
    NavigationBar(containerColor = theme.bgSecondary, tonalElevation = 0.dp) {
        TabItem(Tab.home, selected, tr("nav.home"), "house", roomList.unreadState(SidebarSelection.Home), onSelect)
        if (Tab.dms in tabs) {
            TabItem(Tab.dms, selected, tr("nav.dms"), "chat-circle", roomList.unreadState(SidebarSelection.Dms), onSelect)
        }
        TabItem(Tab.spaces, selected, tr("room.settings.permissions.groups.spaces"), "stack", spacesUnread, onSelect)
        val youInteractions = remember { MutableInteractionSource() }
        var longPressed by remember { mutableStateOf(false) }
        var accountSheet by remember { mutableStateOf(false) }
        val haptics = LocalHapticFeedback.current
        val longPressTimeout = LocalViewConfiguration.current.longPressTimeoutMillis
        val switchLabel = tr("settings.accounts.switch")
        LaunchedEffect(youInteractions) {
            var hold: Job? = null
            youInteractions.interactions.collect { interaction ->
                hold?.cancel()
                if (interaction is PressInteraction.Press) {
                    hold = launch {
                        delay(longPressTimeout)
                        longPressed = true
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        accountSheet = true
                    }
                }
            }
        }
        NavigationBarItem(
            selected = selected == Tab.me,
            onClick = { if (longPressed) longPressed = false else onSelect(Tab.me) },
            icon = { Avatar(session.displayName ?: session.userId ?: "", session.avatarUrl, WZ.SizeIcon.lg, id = session.userId) },
            label = { Text(tr("nav.you"), style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold)) },
            colors = tabColors(),
            interactionSource = youInteractions,
            modifier = Modifier.semantics {
                onLongClick(switchLabel) {
                    accountSheet = true
                    true
                }
            },
        )
        if (accountSheet) AccountSwitchSheet(onDismiss = { accountSheet = false })
    }
}

@Composable
private fun tabColors() = NavigationBarItemDefaults.colors(
    selectedIconColor = theme.control,
    selectedTextColor = theme.control,
    indicatorColor = theme.control.copy(alpha = 0.14f),
    unselectedIconColor = theme.textMuted,
    unselectedTextColor = theme.textMuted,
)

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
    NavigationBarItem(
        selected = isSelected,
        onClick = { onSelect(tab) },
        icon = {
            Box {
                PhIcon(icon, if (isSelected) PhWeight.fill else PhWeight.regular, size = WZ.SizeIcon.lg)
                when {
                    unread.mention -> MentionBadge(unread.mentions, Modifier.align(Alignment.TopEnd).offset(x = WZ.Space.space6, y = -WZ.Space.space2))
                    unread.unread -> UnreadDot(modifier = Modifier.align(Alignment.TopEnd).offset(x = WZ.Space.space3))
                }
            }
        },
        label = { Text(title, style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold), maxLines = 1) },
        colors = tabColors(),
    )
}


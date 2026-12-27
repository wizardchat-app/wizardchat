package org.wizardchat.android.ui.home

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.ui.voice.ScreenRotation
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.CallManager
import org.wizardchat.android.matrix.PresenceOverride
import org.wizardchat.android.matrix.PresenceStore
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.matrix.SessionStore
import org.wizardchat.android.matrix.SidebarSelection
import org.wizardchat.android.matrix.UnreadState
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.MentionBadge
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PredictiveBackStack
import org.wizardchat.android.ui.PresenceDot
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.WizardMenu
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.asOverride
import org.wizardchat.android.ui.people.MembersScreen
import org.wizardchat.android.ui.presenceLabel
import org.wizardchat.android.ui.room.FullScreenDialog
import org.wizardchat.android.ui.search.GlobalSearchResults
import org.wizardchat.android.ui.search.RecentSearches
import org.wizardchat.android.ui.settings.CustomStatusSheet
import org.wizardchat.android.ui.settings.AccountsEditToggle
import org.wizardchat.android.ui.settings.AccountsEditor
import org.wizardchat.android.ui.settings.SettingsPageId
import org.wizardchat.android.ui.settings.SettingsScreen
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.voice.CallBarControls
import org.wizardchat.android.ui.voice.callStatusColor
import org.wizardchat.android.ui.voice.callStatusText
import org.wizardchat.android.ui.L10n
import org.wizardchat.tokens.WZ
import kotlin.math.abs
import kotlin.math.roundToInt

enum class RailPanel { list, chat, members }

val LocalRoomHidden = compositionLocalOf { false }
val LocalReplySwipesLeft = compositionLocalOf { false }
val LocalRoomBesideList = compositionLocalOf { false }
val LocalRoomSliding = staticCompositionLocalOf { { false } }

class RailNavigator(context: Context) {
    private val store = context.getSharedPreferences("rail", Context.MODE_PRIVATE)
    private var selected by mutableStateOf(load())

    var selection: SidebarSelection
        get() = selected
        set(value) {
            selected = value
            store.edit().putString("selection", key(value)).apply()
        }
    var restoredId: String? = store.getString("room", null)
        private set
    private var current by mutableStateOf<Route?>(restoredId?.let { Route.Chat(it) })
    var room: Route?
        get() = current
        set(value) {
            current = value
            store.edit().putString("room", roomOf(value)).apply()
        }
    var path by mutableStateOf(listOf<Route>())
    var panel by mutableStateOf(if (restoredId == null) RailPanel.list else RailPanel.chat)
    var isWide by mutableStateOf(false)
    var slidingIn by mutableStateOf(false)
    val showsOnlyList: Boolean
        get() = panel == RailPanel.list && !isWide

    val roomId: String?
        get() = roomOf(room)

    fun open(route: Route) {
        restoredId = null
        val isNew = room != route
        room = route
        path = emptyList()
        slidingIn = isNew && showsOnlyList
        show(RailPanel.chat)
    }

    fun close(roomId: String) {
        if (this.roomId != roomId) return
        room = null
        path = emptyList()
        show(RailPanel.list)
    }

    fun show(target: RailPanel) {
        panel = if (room == null) RailPanel.list else target
    }

    private fun roomOf(route: Route?) = when (route) {
        is Route.Room -> route.id
        is Route.Chat -> route.id
        is Route.Thread -> route.roomId
        else -> null
    }

    private fun key(selection: SidebarSelection) = when (selection) {
        SidebarSelection.Home -> "home"
        SidebarSelection.Dms -> "dms"
        is SidebarSelection.Space -> "space:${selection.id}"
    }

    private fun load(): SidebarSelection = when (val value = store.getString("selection", null)) {
        null, "home" -> SidebarSelection.Home
        "dms" -> SidebarSelection.Dms
        else -> SidebarSelection.Space(value.removePrefix("space:"))
    }
}

private val panelHeight = 60.dp
private val railWidth = WZ.Size.railItem + WZ.Space.space5 * 2 + WZ.Space.space2

@Composable
fun RailLayout(
    roomList: RoomListModel,
    nav: RailNavigator,
    onCreateSpace: () -> Unit,
    onJoin: () -> Unit,
    onExplore: () -> Unit,
    onInbox: () -> Unit,
    onOpenCall: () -> Unit,
    onOpenRoom: (String) -> Unit,
    roomContent: @Composable (Route) -> Unit,
) {
    val prefs = LocalPrefs.current
    var showSettings by remember { mutableStateOf<SettingsPageId?>(null) }
    var settingsOpen by remember { mutableStateOf(false) }
    var showProfile by remember { mutableStateOf(false) }
    var showSearch by remember { mutableStateOf(false) }

    LaunchedEffect(prefs.mergeHomeAndDms) {
        if (prefs.mergeHomeAndDms && nav.selection == SidebarSelection.Dms) nav.selection = SidebarSelection.Home
    }
    val spaceIds = roomList.spaces.map { it.id }
    LaunchedEffect(spaceIds, roomList.isLoaded) {
        val space = nav.selection as? SidebarSelection.Space ?: return@LaunchedEffect
        if (!roomList.isLoaded || space.id in spaceIds) return@LaunchedEffect
        val replacement = roomList.spaces.firstOrNull { space.id in it.replaces }
        nav.selection = replacement?.let { SidebarSelection.Space(it.id) } ?: SidebarSelection.Home
    }

    BackHandler(enabled = nav.panel == RailPanel.members) { nav.show(RailPanel.chat) }
    BackHandler(enabled = nav.panel == RailPanel.chat && nav.path.isEmpty() && !nav.isWide) { nav.show(RailPanel.list) }

    val navigator = LocalNavigator.current
    val listNavigator = remember(navigator) {
        Navigator(
            openRoom = navigator.openRoom,
            openSpace = navigator.openSpace,
            push = { route ->
                when (route) {
                    is Route.Room -> navigator.openRoom(route.id)
                    is Route.Chat -> nav.open(route)
                    else -> navigator.push(route)
                }
            },
            pop = navigator.pop,
            preview = navigator.preview,
            close = navigator.close,
        )
    }

    val navBar = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val listInset = panelHeight + navBar + WZ.Space.space2

    val navigationPane: @Composable (Modifier) -> Unit = { modifier ->
        Box(modifier.fillMaxSize().background(theme.bgPrimary)) {
            CompositionLocalProvider(LocalBottomBarInset provides listInset, LocalNavigator provides listNavigator) {
                Row(Modifier.fillMaxSize()) {
                    RailSidebar(roomList, nav, onCreateSpace, onJoin, onExplore)
                    Box(Modifier.weight(1f)) {
                        key(nav.selection) {
                            RoomListScreen(
                                roomList,
                                nav.selection,
                                onOpenInbox = null,
                                onJoin = if (nav.selection == SidebarSelection.Dms) null else onJoin,
                                onExplore = if (nav.selection == SidebarSelection.Home) onExplore else null,
                                embedded = true,
                                onSearch = if (nav.selection == SidebarSelection.Home) ({ showSearch = true }) else null,
                            )
                        }
                    }
                }
            }
            RailUserPanel(
                roomList,
                onSettings = {
                    showSettings = null
                    settingsOpen = true
                },
                onProfile = { showProfile = true },
                onInbox = onInbox,
                onOpenCall = onOpenCall,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .padding(horizontal = WZ.Space.space4)
                    .padding(bottom = WZ.Space.space2),
            )
        }
    }

    val roomPane: @Composable (Boolean) -> Unit = { hidden ->
        val room = nav.room
        if (room != null) {
            key(room) {
                val holder = rememberSaveableStateHolder()
                CompositionLocalProvider(LocalRoomHidden provides hidden, LocalRoomSliding provides { nav.slidingIn }) {
                    PredictiveBackStack(nav.path, { nav.path = nav.path.dropLast(1) }, "rail", enabled = !hidden) { stack ->
                        val route = stack.lastOrNull() ?: room
                        CompositionLocalProvider(LocalRoomBesideList provides (nav.isWide && stack.isEmpty())) {
                            holder.SaveableStateProvider("${stack.size}:$route") { roomContent(route) }
                        }
                    }
                }
            }
        }
    }

    val membersPane: @Composable (String, Modifier) -> Unit = { roomId, modifier ->
        Box(modifier.fillMaxSize().background(theme.bgPrimary).blocksTouches()) {
            key(roomId) { MembersScreen(roomId, onBack = { nav.show(RailPanel.chat) }) }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(theme.bgSecondary)) {
        val available = maxWidth
        val isWide = available >= 840.dp && !ScreenRotation.watching
        SideEffect {
            nav.isWide = isWide
            if (isWide) nav.slidingIn = false
        }
        if (isWide) {
            Row(Modifier.fillMaxSize()) {
                navigationPane(Modifier.width(minOf(WZ.Size.panel + railWidth, available * 0.45f)))
                Box(Modifier.weight(1f).fillMaxHeight().background(theme.bgPrimary)) {
                    if (nav.room != null) roomPane(false)
                }
                val roomId = nav.roomId
                if (roomId != null && nav.panel == RailPanel.members) {
                    membersPane(roomId, Modifier.width(WZ.Size.panel))
                }
            }
        } else {
            CompactRail(available, nav, navigationPane, roomPane, membersPane)
        }
    }

    if (settingsOpen) {
        FullScreenDialog({ settingsOpen = false }) {
            SettingsScreen(isTab = false, onDismiss = { settingsOpen = false }, start = showSettings)
        }
    }
    if (showSearch) RailSearch(roomList, onDismiss = { showSearch = false }, onOpenRoom = onOpenRoom)
    if (showProfile) {
        RailProfileSheet(
            onDismiss = { showProfile = false },
            onSettings = { page ->
                showProfile = false
                showSettings = page
                settingsOpen = true
            },
        )
    }
}

@Composable
private fun CompactRail(
    width: Dp,
    nav: RailNavigator,
    navigationPane: @Composable (Modifier) -> Unit,
    roomPane: @Composable (Boolean) -> Unit,
    membersPane: @Composable (String, Modifier) -> Unit,
) {
    val density = LocalDensity.current
    val widthPx = with(density) { width.toPx() }
    val scope = rememberCoroutineScope()
    fun target(panel: RailPanel) = when (panel) {
        RailPanel.list -> widthPx
        RailPanel.chat -> 0f
        RailPanel.members -> -widthPx
    }
    val offset = remember { Animatable(target(nav.panel)) }
    var dragging by remember { mutableStateOf(false) }
    val motion = spring<Float>(dampingRatio = 1f, stiffness = Spring.StiffnessMediumLow)
    suspend fun settle() {
        offset.animateTo(target(nav.panel), motion) { if (abs(value - targetValue) < widthPx / 200) nav.slidingIn = false }
        nav.slidingIn = false
    }
    LaunchedEffect(nav.panel, widthPx) {
        if (!dragging) settle()
    }
    val hasRoom = nav.room != null
    val panel by rememberUpdatedState(nav.panel)

    Box(
        Modifier
            .fillMaxSize()
            .railPan(
                canBegin = { dx ->
                    hasRoom && !RoomSwipe.claims(dx) && when (panel) {
                        RailPanel.list -> dx < 0
                        RailPanel.chat -> dx > 0 && nav.path.isEmpty()
                        RailPanel.members -> dx > 0
                    }
                },
                onStart = { dragging = true },
                onDrag = { dx ->
                    val min = if (panel == RailPanel.members) -widthPx else 0f
                    scope.launch { offset.snapTo((offset.value + dx).coerceIn(min, widthPx)) }
                },
                onEnd = { velocity ->
                    dragging = false
                    val projected = offset.value + velocity * 0.15f
                    val base = target(panel)
                    val next = listOf(RailPanel.list, RailPanel.chat, RailPanel.members)
                        .filter { abs(target(it) - base) <= widthPx && (it != RailPanel.members || panel == RailPanel.members) }
                        .minBy { abs(target(it) - projected) }
                    nav.show(next)
                    scope.launch { settle() }
                },
            ),
    ) {
        val pastChat by remember { derivedStateOf { offset.value < 0 } }
        val roomId = nav.roomId
        navigationPane(Modifier.zIndex(if (pastChat) 0f else 1f).hiddenFromAccessibility(nav.panel != RailPanel.list))
        if (roomId != null && (pastChat || nav.panel == RailPanel.members)) {
            membersPane(roomId, Modifier.zIndex(if (pastChat) 1f else 0f))
        }
        if (hasRoom) {
            Box(
                Modifier
                    .zIndex(2f)
                    .fillMaxSize()
                    .offset { IntOffset(offset.value.roundToInt(), 0) }
                    .graphicsLayer {
                        val resting = offset.value == 0f
                        shadowElevation = if (resting) 0f else 16.dp.toPx()
                        shape = RoundedCornerShape(if (resting) 0.dp else WZ.Radius.xl)
                        clip = true
                    }
                    .background(theme.bgPrimary)
                    .hiddenFromAccessibility(nav.panel != RailPanel.chat)
                    .blocksTouches(),
            ) {
                CompositionLocalProvider(LocalReplySwipesLeft provides true) {
                    roomPane(nav.panel != RailPanel.chat)
                }
            }
        }
    }
}

// A background alone lets taps on empty spots through to the room list behind it.
private fun Modifier.blocksTouches() = pointerInput(Unit) {}

private fun Modifier.hiddenFromAccessibility(hidden: Boolean) = if (hidden) clearAndSetSemantics {} else this

object RoomSwipe {
    var paused by mutableStateOf(false)
    internal var claim: ((Float) -> Boolean)? = null

    fun claims(dx: Float) = claim?.invoke(dx) == true
}

fun Modifier.claimsHorizontalSwipe(scroll: ScrollableState? = null): Modifier = pointerInput(scroll) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        RoomSwipe.claim = { dx -> scroll == null || if (dx > 0) scroll.canScrollBackward else scroll.canScrollForward }
        try {
            do {
                val event = awaitPointerEvent(PointerEventPass.Initial)
            } while (event.changes.any { it.pressed })
        } finally {
            RoomSwipe.claim = null
        }
    }
}

internal fun Modifier.railPan(
    canBegin: (Float) -> Boolean,
    onStart: () -> Unit,
    onDrag: (Float) -> Unit,
    onEnd: (Float) -> Unit,
): Modifier = composed {
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val begin by rememberUpdatedState(canBegin)
    val start by rememberUpdatedState(onStart)
    val drag by rememberUpdatedState(onDrag)
    val end by rememberUpdatedState(onEnd)
    pointerInput(rtl) {
        val sign = if (rtl) -1f else 1f
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            val tracker = VelocityTracker()
            tracker.addPosition(down.uptimeMillis, down.position)
            var totalX = 0f
            var totalY = 0f
            var active = false
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                val change = event.changes.firstOrNull { it.id == down.id } ?: break
                if (!change.pressed) {
                    if (active) end(tracker.calculateVelocity().x * sign)
                    break
                }
                tracker.addPosition(change.uptimeMillis, change.position)
                val delta = change.positionChange()
                if (!active) {
                    if (change.isConsumed) break
                    totalX += delta.x * sign
                    totalY += delta.y
                    val slop = viewConfiguration.touchSlop
                    if (abs(totalX) > slop) {
                        if (abs(totalX) > abs(totalY) * 1.6f && begin(totalX)) {
                            active = true
                            start()
                        } else {
                            break
                        }
                    } else if (abs(totalY) > slop) {
                        break
                    }
                }
                if (active) {
                    change.consume()
                    drag(delta.x * sign)
                }
            }
        }
    }
}

@Composable
private fun RailSidebar(
    roomList: RoomListModel,
    nav: RailNavigator,
    onCreateSpace: () -> Unit,
    onJoin: () -> Unit,
    onExplore: () -> Unit,
) {
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    val spaceIds = roomList.spaces.map { it.id }
    var pendingOrder by remember { mutableStateOf<List<String>?>(null) }
    LaunchedEffect(spaceIds) {
        if (pendingOrder?.let { it == spaceIds || it.toSet() != spaceIds.toSet() } == true) pendingOrder = null
    }
    val order = pendingOrder ?: spaceIds

    var dragging by remember { mutableStateOf<String?>(null) }
    var dragFrom by remember { mutableIntStateOf(0) }
    var dragDelta by remember { mutableFloatStateOf(0f) }
    val currentOrder by rememberUpdatedState(order)
    val haptics = LocalHapticFeedback.current
    val pitch = with(LocalDensity.current) { (WZ.Size.railItem + WZ.Space.space4).toPx() }
    val dragTarget = if (dragging == null) dragFrom else (dragFrom + (dragDelta / pitch).roundToInt()).coerceIn(0, order.lastIndex)
    var addOpen by remember { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxHeight()
            .statusBarsPadding()
            .width(railWidth)
            .background(theme.bgSecondary, RoundedCornerShape(topEnd = WZ.Radius.xl))
            .verticalScroll(rememberScrollState(), enabled = dragging == null)
            .padding(top = WZ.Space.space4, bottom = LocalBottomBarInset.current + WZ.Space.space4),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        FixedItem(nav, roomList, SidebarSelection.Home, "house", tr("nav.home"))
        if (!prefs.mergeHomeAndDms) FixedItem(nav, roomList, SidebarSelection.Dms, "chat-circle", tr("nav.dms"))
        if (order.isNotEmpty()) {
            Box(Modifier.size(WZ.Space.space9, WZ.BorderWidth.thick).clip(CircleShape).background(theme.border))
        }
        Column(
            Modifier.pointerInput(Unit) {
                detectDragGesturesAfterLongPress(
                    onDragStart = { start ->
                        val index = (start.y / pitch).toInt()
                        if (index in currentOrder.indices) {
                            dragFrom = index
                            dragDelta = 0f
                            dragging = currentOrder[index]
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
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
                        if (to != dragFrom) {
                            val next = list.toMutableList().apply { add(to, removeAt(dragFrom)) }
                            pendingOrder = next
                            scope.launch {
                                runCatching { roomList.client.moveSpace(id, next.indexOf(id).toLong()) }
                                    .onFailure { pendingOrder = null }
                            }
                        }
                    },
                    onDragCancel = {
                        dragging = null
                        dragDelta = 0f
                    },
                )
            },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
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
                        label = "railShift",
                    )
                    val elevation by animateDpAsState(if (isDragging) WZ.Space.space4 else 0.dp, label = "railLift")
                    RailItem(
                        roomList.unreadState(SidebarSelection.Space(id)),
                        selected = nav.selection == SidebarSelection.Space(id) && !isDragging,
                        label = space.name,
                        modifier = Modifier
                            .zIndex(if (isDragging) 1f else 0f)
                            .graphicsLayer { translationY = if (isDragging) dragDelta else animatedShift },
                        onClick = { select(nav, SidebarSelection.Space(id)) },
                    ) {
                        Box(
                            Modifier.graphicsLayer {
                                shadowElevation = elevation.toPx()
                                shape = RoundedCornerShape(WZ.Radius.lg)
                                clip = true
                            },
                        ) {
                            Avatar(space.name, space.avatarUrl, WZ.Size.railItem, cornerRadius = WZ.Radius.lg, initial = true, id = space.id)
                        }
                    }
                }
            }
        }
        Box {
            RailItem(UnreadState(), selected = false, label = tr("space.chooseCreateJoin"), onClick = { addOpen = true }) {
                RailGlyph("plus", selected = false)
            }
            WizardMenu(
                addOpen,
                { addOpen = false },
                listOf(
                    MenuItem(tr("space.create.title"), "plus", onClick = onCreateSpace),
                    MenuItem(tr("space.join.title"), "link-simple", onClick = onJoin),
                    MenuItem(tr("explore.title"), "compass", onClick = onExplore),
                ),
            )
        }
    }
}

private fun select(nav: RailNavigator, selection: SidebarSelection) {
    nav.selection = selection
    nav.show(RailPanel.list)
}

@Composable
private fun FixedItem(nav: RailNavigator, roomList: RoomListModel, selection: SidebarSelection, icon: String, label: String) {
    val selected = nav.selection == selection
    RailItem(roomList.unreadState(selection), selected, label, onClick = { select(nav, selection) }) {
        RailGlyph(icon, selected)
    }
}

@Composable
private fun RailGlyph(icon: String, selected: Boolean) {
    Box(
        Modifier
            .size(WZ.Size.railItem)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(if (selected) theme.accent else theme.bgTertiary),
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(
            icon,
            if (selected) PhWeight.fill else PhWeight.regular,
            size = WZ.SizeIcon.lg,
            tint = if (selected) theme.textOnAccent else theme.textPrimary,
        )
    }
}

@Composable
private fun RailItem(
    unread: UnreadState,
    selected: Boolean,
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    icon: @Composable () -> Unit,
) {
    val indicator by animateDpAsState(
        when {
            selected -> WZ.Space.space9
            unread.unread -> WZ.Space.space4
            else -> 0.dp
        },
        label = "railIndicator",
    )
    val interaction = remember { MutableInteractionSource() }
    Box(
        modifier
            .fillMaxWidth()
            .semantics { this.selected = selected }
            .clickable(interaction, indication = null, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .align(Alignment.CenterStart)
                .size(WZ.Space.space2, indicator)
                .clip(RoundedCornerShape(topEnd = WZ.Radius.sm, bottomEnd = WZ.Radius.sm))
                .background(theme.accent),
        )
        Box(
            Modifier
                .clip(RoundedCornerShape(WZ.Radius.lg))
                .indication(interaction, ripple()),
        ) {
            icon()
        }
        if (unread.mention) {
            MentionBadge(
                unread.mentions,
                Modifier
                    .align(Alignment.Center)
                    .offset(x = WZ.Size.railItem / 2, y = -WZ.Size.railItem / 2 + WZ.Space.space2)
                    .border(WZ.BorderWidth.thick, theme.bgSecondary, CircleShape),
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun RailUserPanel(
    roomList: RoomListModel,
    onSettings: () -> Unit,
    onProfile: () -> Unit,
    onInbox: () -> Unit,
    onOpenCall: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val calls = CallManager.shared
    val haptics = LocalHapticFeedback.current
    val callRoom = if (calls.isInCall) calls.room else null
    val name = session.displayName ?: session.userId ?: ""
    val shape = RoundedCornerShape(WZ.Radius.xl)
    Row(
        modifier
            .fillMaxWidth()
            .height(panelHeight)
            .clip(shape)
            .background(theme.bgTertiary)
            .border(WZ.BorderWidth.thin, theme.border, shape)
            .blocksTouches()
            .padding(end = WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .fillMaxHeight()
                .combinedClickable(
                    onClickLabel = tr(if (callRoom != null) "call.returnToCall" else "settings.title"),
                    onClick = { if (callRoom != null) onOpenCall() else onSettings() },
                    onLongClickLabel = tr("settings.account.title"),
                    onLongClick = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onProfile()
                    },
                )
                .padding(start = WZ.Space.space4),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(name, session.avatarUrl, WZ.SizeAvatar.md, presenceOf = session.userId, presenceRing = theme.bgTertiary, id = session.userId)
            Column(Modifier.weight(1f)) {
                Text(name, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val subtitle = if (callRoom != null) {
                    val status = callStatusText()
                    val color = callStatusColor()
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = color)) { append(status) }
                        withStyle(SpanStyle(color = theme.textSecondary)) { append(" · ${callRoom.displayName}") }
                    }
                } else {
                    val shown = if (prefs.presenceOverride == PresenceOverride.auto) session.ownPresence.asOverride() else prefs.presenceOverride
                    buildAnnotatedString { append(session.customStatus?.text ?: presenceLabel(shown)) }
                }
                Text(subtitle, style = wizardFont(WZ.FontSize.sm), color = theme.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (callRoom != null) CallBarControls()
        val mentions = roomList.mentionRooms.isNotEmpty()
        val badge = mentions || roomList.invites.isNotEmpty() || roomList.threadRooms.isNotEmpty()
        BarButton("tray", tr("inbox.title"), onInbox, tint = theme.textSecondary, badge = if (badge) ({ UnreadDot(mentions) }) else null)
    }
}

@Composable
private fun RailProfileSheet(onDismiss: () -> Unit, onSettings: (SettingsPageId?) -> Unit) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    var editingStatus by remember { mutableStateOf(false) }
    var editingAccounts by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { session.refreshAccountProfiles() }
    WizardSheet(onDismiss) {
        SheetTopBar(tr("settings.account.title"), leading = { CloseButton(onDismiss) })
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            val name = session.displayName ?: session.userId ?: ""
            Row(
                Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space4),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Avatar(name, session.avatarUrl, WZ.SizeAvatar.lg, presenceOf = session.userId, presenceRing = theme.groupedBackground, id = session.userId)
                Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
                    Text(name, style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(session.userId ?: "", style = wizardFont(WZ.FontSize.sm), color = theme.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            GroupedSection {
                GroupedRow(
                    session.customStatus?.text ?: tr("status.addStatus"),
                    icon = "smiley",
                    titleColor = if (session.customStatus == null) theme.textMuted else null,
                    onClick = { editingStatus = true },
                )
                RowDivider()
                GroupedRow(tr("profile.editProfile"), icon = "pencil-simple", onClick = { onSettings(SettingsPageId.profile) })
            }
            GroupedSection(header = tr("presence.changeStatus"), footer = if (PresenceStore.supported == false) tr("presence.unsupported") else null) {
                PresenceOverride.entries.forEachIndexed { index, option ->
                    if (index > 0) RowDivider()
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable { prefs.presenceOverride = option }
                            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space5),
                        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.width(WZ.SizeIcon.md), contentAlignment = Alignment.Center) { PresenceDot(option, 12.dp) }
                        Text(presenceLabel(option), Modifier.weight(1f), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
                        if (prefs.presenceOverride == option) PhIcon("check", PhWeight.bold, tint = theme.accent)
                    }
                }
            }
            AccountsEditor(
                editingAccounts,
                onSwitch = { userId ->
                    onDismiss()
                    scope.launch { session.switchAccount(userId) }
                },
                headerContent = {
                    Text(
                        tr(if (editingAccounts) "settings.accounts.manageTitle" else "settings.accounts.switch"),
                        Modifier.weight(1f),
                        style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                        color = theme.accent,
                    )
                    AccountsEditToggle(editingAccounts) { editingAccounts = it }
                },
            )
            GroupedSection {
                GroupedRow(tr("settings.title"), icon = "gear", onClick = { onSettings(null) })
            }
            Spacer(Modifier.height(WZ.Space.space8))
        }
    }
    if (editingStatus) CustomStatusSheet(onDismiss = { editingStatus = false })
}

@Composable
private fun RailSearch(roomList: RoomListModel, onDismiss: () -> Unit, onOpenRoom: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    val prefs = LocalPrefs.current
    val userId = LocalSession.current.userId
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    FullScreenDialog(onDismiss) {
        Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
            WizardTopBar(tr("common.search"), onBack = onDismiss)
            WizardSearchField(
                query,
                { query = it },
                tr("nav.searchPlaceholder"),
                Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2).focusRequester(focus),
                onSearch = { prefs.addRecentSearch(userId, query) },
            )
            Box(Modifier.weight(1f)) {
                if (query.isNotBlank()) {
                    GlobalSearchResults(roomList, query.trim(), onOpenMessage = onDismiss) {
                        onDismiss()
                        onOpenRoom(it)
                    }
                } else {
                    RecentSearches { query = it }
                }
            }
        }
    }
}

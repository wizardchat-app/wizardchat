package org.wizardchat.android.matrix

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import org.wizardchat.android.WizardApplication
import org.wizardchat.core.ListDiff
import org.wizardchat.core.LoadState
import org.wizardchat.core.NotificationMode
import org.wizardchat.core.RoomSection
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.SpaceLink
import org.wizardchat.core.SpaceSummary
import org.wizardchat.core.Subscription
import org.wizardchat.core.WizardClient
import org.wizardchat.android.ui.tr
import androidx.compose.runtime.Composable

val RoomSummary.displayName: String get() = name ?: canonicalAlias ?: id

/** "(was Alice)" once everyone else left, shown in italics */
val RoomSummary.title: String @Composable get() = if (isEmpty) tr("room.emptyWas", displayName) else displayName
/** Messages that notify under the room's notification setting (as on the web), or 1 when marked unread */
val RoomSummary.unreadCount: Int get() = if (unreadNotifications > 0) unreadNotifications.toInt() else if (markedUnread) 1 else 0
val RoomSummary.mentionCount: Int get() = unreadMentions.toInt()
val RoomSummary.isUnread: Boolean get() = unreadMentions > 0 || unreadMessages > 0 || markedUnread
val RoomSummary.unreadState: UnreadState get() = UnreadState(isUnread, mentionCount)
val RoomSummary.canMarkRead: Boolean get() = isUnread || unreadThreads > 0

sealed interface SidebarSelection {
    data object Home : SidebarSelection
    data object Dms : SidebarSelection
    data class Space(val id: String) : SidebarSelection
}

data class UnreadState(val unread: Boolean = false, val mentions: Int = 0) {
    val mention: Boolean get() = mentions > 0

    operator fun plus(other: UnreadState) = UnreadState(unread || other.unread, mentions + other.mentions)
}

class RoomListModel(val client: WizardClient, private val scope: CoroutineScope) {
    var joinedRooms by mutableStateOf(listOf<RoomSummary>())
        private set
    var invites by mutableStateOf(listOf<RoomSummary>())
        private set
    var knockedRoomIds by mutableStateOf(setOf<String>())
        private set
    var mentionRooms by mutableStateOf(listOf<RoomSummary>())
        private set

    var threadRooms by mutableStateOf(listOf<RoomSummary>())
        private set
    var spaces by mutableStateOf(listOf<SpaceSummary>())
        private set
    var allSpaces by mutableStateOf(listOf<SpaceSummary>())
        private set
    private val allSpaceList = mutableListOf<SpaceSummary>()
    var spaceRooms by mutableStateOf(mapOf<String, Set<String>>())
    /** Each space's rooms in the space's own order, subspaces walked in place */
    private var spacePositions by mutableStateOf(mapOf<String, Map<String, Int>>())
        private set
    var isLoaded by mutableStateOf(false)
        private set
    var sections by mutableStateOf(listOf<RoomSection>())
        private set
    var roomTags by mutableStateOf(mapOf<String, Set<String>>())
        private set
    var favouriteOrder by mutableStateOf(mapOf<String, Double>())
        private set
    var homeOrder by mutableStateOf(listOf<String>())
        private set
    var sectionOrder by mutableStateOf(listOf<String>())
        private set
    private val mergesDms get() = WizardApplication.instance.prefs.mergeHomeAndDms
    private val sortsByActivity get() = WizardApplication.instance.prefs.sortRoomsByActivity
    val showsFlatHome get() = sortsByActivity && !WizardApplication.instance.prefs.keepSectionsByActivity

    private var rooms = mutableListOf<RoomSummary>()
    private val spaceList = mutableListOf<SpaceSummary>()
    private var subscriptions = listOf<Subscription>()
    private var graphJob: Job? = null
    private var roomsReceived = false
    private var dataLoaded = false

    fun start() {
        subscriptions = listOf(
            client.watchLoadState { state ->
                if (state != LoadState.loading) {
                    dataLoaded = true
                    if (roomsReceived) isLoaded = true
                }
            },
            client.watchRooms(5000) { diffs -> apply(diffs) },
            client.watchRoomSections { sections = it },
            client.watchRoomSectionOrder { sectionOrder = it },
            client.watchRoomAccountData("m.tag") { pairs -> applyTags(pairs) },
            client.watchHomeOrder { homeOrder = it },
            client.watchSpaces { diffs ->
                diffs.forEach { it.applyTo(spaceList) }
                spaces = spaceList.toList()
                refreshGraph()
            },
            client.watchAllSpaces { diffs ->
                diffs.forEach { it.applyTo(allSpaceList) }
                allSpaces = allSpaceList.toList()
            },
        )
    }

    fun stop() {
        subscriptions.forEach { it.cancel() }
        subscriptions = emptyList()
        graphJob?.cancel()
    }

    fun room(id: String): RoomSummary? = joinedRooms.firstOrNull { it.id == id }

    suspend fun accept(invite: RoomSummary) = client.acceptInvite(invite.id)

    suspend fun decline(invite: RoomSummary) = client.declineInvite(invite.id)

    private val notificationOverrides = mutableStateMapOf<String, NotificationMode?>()
    val linkNames = RoomLinkNames(client, scope)

    fun notificationMode(room: RoomSummary): NotificationMode? =
        if (room.id in notificationOverrides) notificationOverrides[room.id] else room.notificationMode

    suspend fun setNotificationMode(room: RoomSummary, mode: NotificationMode?) {
        val had = room.id in notificationOverrides
        val previous = notificationOverrides[room.id]
        notificationOverrides[room.id] = mode
        runCatching { client.setRoomNotificationMode(room.id, mode) }.onFailure {
            if (had) notificationOverrides[room.id] = previous else notificationOverrides.remove(room.id)
        }
    }

    suspend fun setRead(room: RoomSummary, read: Boolean) {
        if (read) runCatching { client.markRoomAsRead(room.id, !WizardApplication.instance.prefs.sendReadReceipts) }
        runCatching { client.setMarkedUnread(room.id, !read) }
    }

    suspend fun leave(room: RoomSummary) = client.leave(room.id)

    suspend fun markAsRead(rooms: List<RoomSummary>) {
        rooms.forEach { setRead(it, true) }
    }

    fun isJoined(roomId: String) = joinedRooms.any { it.id == roomId } || spaces.any { it.id == roomId }

    fun space(id: String): SpaceSummary? = spaces.firstOrNull { it.id == id }

    fun spaceContaining(roomId: String): SpaceSummary? = spaces.firstOrNull { spaceRooms[it.id]?.contains(roomId) == true }

    fun unreadState(selection: SidebarSelection): UnreadState {
        return rooms(selection).fold(UnreadState()) { state, room -> state + room.unreadState }
    }

    fun rooms(selection: SidebarSelection): List<RoomSummary> = when (selection) {
        SidebarSelection.Home -> {
            val inSpaces = spaceRooms.values.flatten().toSet()
            joinedRooms.filter { if (it.isDirect) mergesDms else it.id !in inSpaces }
        }
        SidebarSelection.Dms -> joinedRooms.filter { it.isDirect }
        is SidebarSelection.Space -> {
            val ids = spaceRooms[selection.id] ?: emptySet()
            joinedRooms.filter { it.id in ids }
        }
    }

    fun groups(selection: SidebarSelection): List<RoomGroup> {
        val byActivity = sortsByActivity
        val positions = (selection as? SidebarSelection.Space)?.let { spacePositions[it.id] }
        val rooms = rooms(selection).let { all ->
            when {
                byActivity -> all.sortedWith(compareByDescending<RoomSummary> { it.lastActivity ?: 0L }.thenBy { it.displayName.lowercase() })
                positions != null -> all.sortedWith(compareBy(nullsLast()) { positions[it.id] })
                else -> all
            }
        }
        if (selection == SidebarSelection.Dms) return listOf(RoomGroup(RoomGroup.Kind.Rooms, rooms))
        val context = sectionContext(selection)
        val favourites = rooms.filter { it.isFavourite }.let { favs ->
            if (byActivity) favs
            else favs.sortedWith(
                compareBy<RoomSummary, Double?>(nullsLast()) { favouriteOrder[it.id] }.thenBy { it.displayName.lowercase() },
            )
        }
        if (selection == SidebarSelection.Home && showsFlatHome) {
            return buildList {
                if (favourites.isNotEmpty()) add(RoomGroup(RoomGroup.Kind.Favourites, favourites))
                add(RoomGroup(if (mergesDms) RoomGroup.Kind.Recent else RoomGroup.Kind.Rooms, rooms.filter { !it.isFavourite }))
            }
        }
        val bySection = mutableMapOf<String, MutableList<RoomSummary>>()
        var rest = mutableListOf<RoomSummary>()
        for (room in rooms) {
            if (room.isFavourite) continue
            val tag = sectionTag(room.id)
            if (tag != null) bySection.getOrPut(tag) { mutableListOf() }.add(room) else rest.add(room)
        }
        if (selection == SidebarSelection.Home && !byActivity && homeOrder.isNotEmpty()) {
            val position = homeOrder.withIndex().associate { it.value to it.index }
            rest = rest.withIndex().sortedWith(
                compareBy<IndexedValue<RoomSummary>, Int?>(nullsLast()) { position[it.value.id] }.thenBy { it.index },
            ).map { it.value }.toMutableList()
        }
        val visible = sections.filter { it.tag in bySection || it.spaceId == context }
        if (selection == SidebarSelection.Home && mergesDms) {
            val dms = rest.filter { it.isDirect }
            val others = rest.filter { !it.isDirect }
            val order = sectionOrder.ifEmpty { listOf(PEOPLE_ANCHOR) + visible.map { it.tag } + ROOMS_ANCHOR }
            return buildList {
                if (favourites.isNotEmpty()) add(RoomGroup(RoomGroup.Kind.Favourites, favourites))
                for (anchor in order) {
                    when (anchor) {
                        PEOPLE_ANCHOR -> add(RoomGroup(RoomGroup.Kind.Dms, dms))
                        ROOMS_ANCHOR -> add(RoomGroup(RoomGroup.Kind.Rooms, others))
                        else -> visible.firstOrNull { it.tag == anchor }?.let {
                            add(RoomGroup(RoomGroup.Kind.Section(it), bySection[it.tag].orEmpty()))
                        }
                    }
                }
            }
        }
        fun block(above: Boolean) = visible.filter { it.aboveRooms == above }
            .map { RoomGroup(RoomGroup.Kind.Section(it), bySection[it.tag].orEmpty()) }
        return buildList {
            if (favourites.isNotEmpty()) add(RoomGroup(RoomGroup.Kind.Favourites, favourites))
            addAll(block(above = true))
            add(RoomGroup(RoomGroup.Kind.Rooms, rest))
            addAll(block(above = false))
        }
    }

    fun sectionContext(selection: SidebarSelection) = (selection as? SidebarSelection.Space)?.id ?: HOME_SPACE

    fun sectionTag(roomId: String): String? {
        val tags = roomTags[roomId] ?: return null
        return sections.firstOrNull { it.tag in tags }?.tag
    }

    suspend fun moveGroup(anchor: String, offset: Int, groups: List<RoomGroup>) {
        val anchors = groups.filter { it.kind != RoomGroup.Kind.Favourites }.map { it.id }.toMutableList()
        val index = anchors.indexOf(anchor)
        if (index < 0 || index + offset !in anchors.indices) return
        java.util.Collections.swap(anchors, index, index + offset)
        client.setRoomSectionOrder(anchors)
    }

    suspend fun saveFavouriteOrder(roomIds: List<String>) {
        val count = roomIds.size.toDouble()
        val next = favouriteOrder.toMutableMap()
        roomIds.forEachIndexed { index, roomId ->
            val order = (index + 1) / (count + 1)
            if (next[roomId] == order) return@forEachIndexed
            next[roomId] = order
            favouriteOrder = next.toMap()
            runCatching { client.setFavouriteOrder(roomId, order) }
        }
    }

    suspend fun saveHomeOrder(roomIds: List<String>) {
        runCatching { client.setHomeOrder(roomIds) }
    }

    private fun applyTags(pairs: List<List<JsonElement>>) {
        val tags = mutableMapOf<String, Set<String>>()
        val orders = mutableMapOf<String, Double>()
        for (pair in pairs) {
            val roomId = (pair.getOrNull(0) as? JsonPrimitive)?.content ?: continue
            val names = ((pair.getOrNull(1) as? JsonObject)?.get("tags") as? JsonObject) ?: continue
            tags[roomId] = names.keys
            ((names["m.favourite"] as? JsonObject)?.get("order") as? JsonPrimitive)?.doubleOrNull?.let { orders[roomId] = it }
        }
        roomTags = tags
        favouriteOrder = orders
    }

    private fun apply(diffs: List<ListDiff<RoomSummary>>) {
        diffs.forEach { it.applyTo(rooms) }
        joinedRooms = rooms.filter { !it.isInvite && !it.isKnocked }
        knockedRoomIds = rooms.filter { it.isKnocked }.map { it.id }.toSet()
        joinedRooms.forEach { room ->
            if (room.id in notificationOverrides && notificationOverrides[room.id] == room.notificationMode) {
                notificationOverrides.remove(room.id)
            }
        }
        invites = rooms.filter { it.isInvite }
        mentionRooms = joinedRooms.filter { it.mentionCount > 0 }
        threadRooms = joinedRooms.filter { it.unreadThreads > 0 }
        roomsReceived = true
        if (dataLoaded || rooms.isNotEmpty()) isLoaded = true
        refreshGraph()
    }

    /** The space graph comes from local state; refresh it shortly after rooms or spaces change */
    private fun refreshGraph() {
        graphJob?.cancel()
        graphJob = scope.launch {
            delay(150)
            val graph = runCatching { client.spaceGraph() }.getOrNull() ?: return@launch
            val children = graph.associate { node -> node.spaceId to node.children.map { it.roomId } }
            fun descendants(id: String, seen: MutableSet<String>) {
                for (child in children[id].orEmpty()) if (seen.add(child)) descendants(child, seen)
            }
            spaceRooms = spaces.associate { space ->
                space.id to mutableSetOf<String>().also { descendants(space.id, it) }
            }
            val links = graph.associate { node -> node.spaceId to node.children.sortedWith(spaceOrder) }
            fun walk(id: String, positions: MutableMap<String, Int>, seen: MutableSet<String>) {
                for (link in links[id].orEmpty()) {
                    if (!seen.add(link.roomId)) continue
                    if (link.roomId in links) walk(link.roomId, positions, seen) else positions[link.roomId] = positions.size
                }
            }
            spacePositions = spaces.associate { space ->
                space.id to mutableMapOf<String, Int>().also { walk(space.id, it, mutableSetOf(space.id)) }
            }
        }
    }
}

data class RoomGroup(val kind: Kind, val rooms: List<RoomSummary>) {
    sealed interface Kind {
        data object Favourites : Kind
        data class Section(val section: RoomSection) : Kind
        data object Rooms : Kind
        data object Dms : Kind
        data object Recent : Kind
    }

    val id: String
        get() = when (kind) {
            Kind.Favourites -> "favourites"
            is Kind.Section -> kind.section.tag
            Kind.Rooms -> ROOMS_ANCHOR
            Kind.Dms -> PEOPLE_ANCHOR
            Kind.Recent -> "recent"
        }
}

const val ROOMS_ANCHOR = "chats"
const val PEOPLE_ANCHOR = "im.vector.fake.direct"
const val HOME_SPACE = "home-space"

private fun validSpaceOrder(order: String?): String? =
    order?.takeIf { it.length in 1..50 && it.all { c -> c.code in 0x20..0x7E } }

private val spaceOrder = Comparator<SpaceLink> { a, b ->
    val x = validSpaceOrder(a.order)
    val y = validSpaceOrder(b.order)
    when {
        x != null && y != null && x != y -> x.compareTo(y)
        x != null && y == null -> -1
        x == null && y != null -> 1
        a.timestamp != b.timestamp -> a.timestamp.compareTo(b.timestamp)
        else -> a.roomId.compareTo(b.roomId)
    }
}

class RoomLinkNames(private val client: WizardClient, private val scope: CoroutineScope) {
    private val names = mutableStateMapOf<String, String>()
    private val started = mutableSetOf<String>()

    fun name(roomId: String, via: List<String>): String? {
        names[roomId]?.let { return it }
        if (!started.add(roomId)) return null
        scope.launch {
            runCatching { client.roomLinkName(roomId, via.ifEmpty { null }) }.getOrNull()?.let { names[roomId] = it }
        }
        return null
    }
}

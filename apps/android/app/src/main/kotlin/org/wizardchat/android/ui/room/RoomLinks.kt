package org.wizardchat.android.ui.room

import android.net.Uri
import org.wizardchat.android.matrix.MessageNotifier
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.home.Navigator
import org.wizardchat.android.ui.home.RoomPreviewRequest
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.SpaceSummary

object RoomLinks {
    private const val PREFIX = "https://matrix.to/#/"

    data class Permalink(val id: String, val eventId: String?)

    fun permalink(url: String): Permalink? {
        if (!url.startsWith(PREFIX)) return null
        val path = url.removePrefix(PREFIX).substringBefore('?')
        val parts = path.split('/').map { Uri.decode(it) }
        val id = parts.firstOrNull() ?: return null
        if (id.length < 2 || !(id.startsWith('!') || (id.startsWith('#') && id.contains(':')))) return null
        val second = parts.getOrNull(1)
        if (second.isNullOrEmpty()) return Permalink(id, null)
        return if (second.startsWith('$')) Permalink(id, second) else null
    }

    fun target(url: String): String? = permalink(url)?.takeIf { it.eventId == null }?.id

    fun pillLabel(url: String, text: String, name: String?): String? {
        val target = permalink(url) ?: return null
        val bare = text == url || text.startsWith("http") || text.startsWith("matrix.to")
        if (target.eventId != null) {
            if (!bare) return null
            if (name != null) return L10n.format("link.messageIn", "#$name")
            return if (target.id.startsWith('#')) L10n.format("link.messageIn", target.id) else L10n.format("link.message")
        }
        if (name != null) return "#$name"
        if (bare) return target.id.takeIf { it.startsWith('#') }
        return if (text.startsWith("#") || text.startsWith("!")) text else "#$text"
    }

    fun eventLink(roomId: String, eventId: String, sender: String): String {
        val servers = listOf(roomId, sender).mapNotNull { id -> id.substringAfter(':', "").takeIf { it.isNotEmpty() } }.distinct()
        val query = servers.joinToString("&") { "via=$it" }
        return PREFIX + roomId + "/" + eventId + if (query.isEmpty()) "" else "?$query"
    }

    fun knownName(url: String, roomList: RoomListModel?): String? {
        val target = permalink(url)?.id ?: return null
        roomList?.joinedRooms?.firstOrNull { it.id == target || it.canonicalAlias == target }?.let { return it.name }
        return roomList?.allSpaces?.firstOrNull { it.id == target }?.name
    }

    fun link(room: RoomSummary): String {
        room.canonicalAlias?.let { return PREFIX + it }
        return PREFIX + room.id + via(room.id)
    }

    fun link(space: SpaceSummary): String = PREFIX + space.id + via(space.id)

    private fun via(id: String): String = id.substringAfter(':', "").takeIf { it.isNotEmpty() }?.let { "?via=$it" } ?: ""

    fun open(url: String, roomList: RoomListModel?, navigator: Navigator, currentRoomId: String? = null) {
        val target = permalink(url) ?: return
        val roomId = roomList?.joinedRooms?.firstOrNull { it.id == target.id || it.canonicalAlias == target.id }?.id
            ?: roomList?.allSpaces?.firstOrNull { it.id == target.id }?.id
        if (roomId == null) {
            navigator.preview(RoomPreviewRequest.parse(url))
            return
        }
        val isSpace = roomList?.allSpaces?.any { it.id == roomId } == true || roomList?.room(roomId)?.isSpace == true
        when {
            isSpace -> navigator.openSpace(roomId)
            roomId != currentRoomId -> navigator.openRoom(roomId)
        }
        if (!isSpace && target.eventId != null) MessageNotifier.shared.eventToFocus = roomId to target.eventId
    }
}

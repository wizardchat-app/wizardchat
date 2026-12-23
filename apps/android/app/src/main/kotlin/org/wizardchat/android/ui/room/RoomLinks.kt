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

    val matrixUriPattern = Regex("""matrix:(?://[^/\s]+/)?(?:u|user|r|room|roomid)/[^\s<>"')]*[^\s<>"').,!?;:]""", RegexOption.IGNORE_CASE)
    private val matrixUriParts = Regex("""^matrix:(?://[^/]*/)?([a-z]+)/([^/?#]+)(?:/(?:e|event)/([^/?#]+))?/?(?:\?([^#]*))?$""", RegexOption.IGNORE_CASE)
    private val matrixUriSigils = mapOf("u" to "@", "user" to "@", "r" to "#", "room" to "#", "roomid" to "!")

    fun matrixTo(uri: String): String? {
        val match = matrixUriParts.matchEntire(uri.trim()) ?: return null
        val sigil = matrixUriSigils[match.groupValues[1].lowercase()] ?: return null
        val id = sigil + Uri.decode(match.groupValues[2]).trimStart('@', '#', '!')
        val event = match.groupValues[3].takeIf { it.isNotEmpty() }?.let { "/\$" + Uri.decode(it).trimStart('\$') } ?: ""
        val via = match.groupValues[4].split('&').filter { it.startsWith("via=") && it.length > 4 }
        return PREFIX + id + event + if (via.isEmpty()) "" else "?" + via.joinToString("&")
    }

    fun permalink(link: String): Permalink? {
        val url = matrixTo(link) ?: link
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

    fun isBare(url: String, text: String): Boolean =
        text == url || text.startsWith("http") || text.startsWith("matrix.to") || text.startsWith("matrix:")

    fun isWeb(link: String): Boolean =
        (link.startsWith("https://", ignoreCase = true) || link.startsWith("http://", ignoreCase = true)) &&
            permalink(link) == null && userId(link) == null

    fun userId(link: String): String? {
        val url = matrixTo(link) ?: link
        if (!url.startsWith(PREFIX)) return null
        val id = Uri.decode(url.removePrefix(PREFIX).substringBefore('?').substringBefore('/'))
        return id.takeIf { it.startsWith('@') && it.contains(':') }
    }

    fun pillLabel(url: String, text: String, name: String?): String? {
        val target = permalink(url) ?: return null
        val bare = isBare(url, text)
        if (target.eventId != null) {
            if (!bare) return null
            if (name != null) return L10n.format("link.messageIn", roomLabel(name))
            return if (target.id.startsWith('#')) L10n.format("link.messageIn", target.id) else L10n.format("link.message")
        }
        if (name != null) return roomLabel(name)
        if (bare) return if (target.id.startsWith('#')) target.id else "#" + shortId(target.id)
        return if (text.startsWith("#") || text.startsWith("!")) text else "#$text"
    }

    fun eventLink(roomId: String, eventId: String, sender: String): String {
        val servers = listOf(roomId, sender).mapNotNull { id -> id.substringAfter(':', "").takeIf { it.isNotEmpty() } }.distinct()
        val query = servers.joinToString("&") { "via=$it" }
        return PREFIX + roomId + "/" + eventId + if (query.isEmpty()) "" else "?$query"
    }

    fun viaServers(link: String): List<String> =
        (matrixTo(link) ?: link).substringAfter('?', "").split('&')
            .filter { it.startsWith("via=") && it.length > 4 }
            .map { Uri.decode(it.removePrefix("via=")) }

    fun knownName(url: String, text: String, roomList: RoomListModel?): String? {
        val target = permalink(url)?.id ?: return null
        roomList?.joinedRooms?.firstOrNull { it.id == target || it.canonicalAlias == target }?.let { return it.name }
        roomList?.allSpaces?.firstOrNull { it.id == target }?.let { return it.name }
        if (!target.startsWith('!') || !isBare(url, text)) return null
        return roomList?.linkNames?.name(target, viaServers(url))
    }

    private fun shortId(id: String): String {
        val bare = id.drop(1).substringBefore(':')
        return if (bare.length > 8) bare.take(8) + "…" else bare
    }

    private fun roomLabel(name: String): String = if (name.startsWith('#')) name else "#$name"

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
            navigator.preview(RoomPreviewRequest.parse(matrixTo(url) ?: url))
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

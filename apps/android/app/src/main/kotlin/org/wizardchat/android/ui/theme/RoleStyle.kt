package org.wizardchat.android.ui.theme

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.core.graphics.ColorUtils
import kotlinx.coroutines.channels.Channel
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoleColorMode
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.avatarColor
import org.wizardchat.core.DefaultRole
import org.wizardchat.core.MemberRole
import org.wizardchat.core.RoleIcon
import org.wizardchat.core.RoleTag
import org.wizardchat.core.RoomRoles
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

val LocalRoomRoles = compositionLocalOf<RoomRoles?> { null }

val ROLE_EVENTS = setOf("m.room.power_levels", "in.cinny.room.power_level_tags")

fun RoomRoles.roleOf(userId: String): MemberRole = users.firstOrNull { it.userId == userId }?.role ?: defaultRole

@Composable
fun rememberRoomRoles(roomId: String?, extraEvents: Set<String> = emptySet()): RoomRoles? {
    val client = LocalSession.current.client
    var roles by remember(roomId) { mutableStateOf<RoomRoles?>(null) }
    LaunchedEffect(roomId, client) {
        if (roomId == null || client == null) return@LaunchedEffect
        watchRoomRoles(client, roomId, extraEvents) { roles = it }
    }
    return roles
}

suspend fun watchRoomRoles(client: WizardClient, roomId: String, extraEvents: Set<String> = emptySet(), onRoles: (RoomRoles) -> Unit) {
    val changes = Channel<Unit>(Channel.CONFLATED)
    val events = ROLE_EVENTS + extraEvents
    val subscription = client.watchStateChanges { if (it.roomId == roomId && it.eventType in events) changes.trySend(Unit) }
    try {
        runCatching { client.roomRoles(roomId) }.getOrNull()?.let(onRoles)
        for (change in changes) runCatching { client.roomRoles(roomId) }.getOrNull()?.let(onRoles)
    } finally {
        subscription.cancel()
    }
}

fun defaultRoleKey(role: DefaultRole) = "room.members.${role.name}"

fun tagName(name: String?, defaultRole: DefaultRole?): String? =
    name?.takeIf { it.isNotBlank() } ?: defaultRole?.let { L10n.format(defaultRoleKey(it)) }

fun roleLabel(role: MemberRole): String {
    val base = tagName(role.name, role.defaultRole) ?: return L10n.format("room.members.levelFallback", "${role.level ?: "∞"}")
    val level = role.level
    return if (role.exact || level == null) base else L10n.format("room.members.roleAtLevel", base, "$level")
}

fun tagLabel(tag: RoleTag): String = tagName(tag.name, tag.defaultRole) ?: L10n.format("room.members.levelFallback", "${tag.level ?: "∞"}")

fun RoomRoles.levelName(level: Long): String? {
    val leveled = tags.filter { it.level != null }
    if (leveled.isEmpty()) return null
    if (level == Long.MAX_VALUE) tags.firstOrNull { it.level == null }?.let { return tagLabel(it) }
    leveled.firstOrNull { it.level == level }?.let { return tagLabel(it) }
    val lower = leveled.filter { it.level!! < level }.maxByOrNull { it.level!! }
    return lower?.let { L10n.format("room.members.roleAtLevel", tagLabel(it), "$level") }
        ?: L10n.format("room.members.levelFallback", "$level")
}

private val HEX = Regex("^#[0-9a-fA-F]{6}$")

fun parseHexColor(hex: String?): Color? =
    hex?.takeIf { HEX.matches(it) }?.let { Color(0xFF000000 or it.substring(1).toLong(16)) }

fun Color.hex(): String = "#%06x".format(toArgb() and 0xFFFFFF)

fun WizardTheme.defaultRoleColor(role: DefaultRole?): Color? = when (role) {
    DefaultRole.founder -> roleFounder
    DefaultRole.admin -> roleAdmin
    DefaultRole.moderator -> roleModerator
    DefaultRole.member, null -> null
}

fun WizardTheme.rawRoleColor(color: String?, defaultRole: DefaultRole?): Color? = parseHexColor(color) ?: defaultRoleColor(defaultRole)

fun WizardTheme.readable(color: Color): Color {
    val background = bgPrimary.copy(alpha = 1f).toArgb()
    var argb = color.copy(alpha = 1f).toArgb()
    val hsl = FloatArray(3)
    ColorUtils.colorToHSL(argb, hsl)
    val step = if (isDark) 0.04f else -0.04f
    while (ColorUtils.calculateContrast(argb, background) < 4.5) {
        val next = (hsl[2] + step).coerceIn(0f, 1f)
        if (next == hsl[2]) break
        hsl[2] = next
        argb = ColorUtils.HSLToColor(hsl)
    }
    return Color(argb)
}

fun WizardTheme.roleColor(role: MemberRole): Color? = rawRoleColor(role.color, role.defaultRole)?.let { readable(it) }

fun WizardTheme.userColor(userId: String): Color = readable(avatarColor(userId, userId))

fun WizardTheme.tagColor(tag: RoleTag): Color? = rawRoleColor(tag.color, tag.defaultRole)?.let { readable(it) }

@Immutable
data class SenderStyle(val color: Color, val dot: Color?, val icon: RoleIcon?)

@Composable
fun senderStyle(userId: String?, roles: RoomRoles? = LocalRoomRoles.current, colorId: String? = userId): SenderStyle {
    val current = theme
    val mode = LocalPrefs.current.roleColors
    val role = userId?.takeIf { it.isNotEmpty() }?.let { roles?.roleOf(it) }
    val color = role?.let { current.roleColor(it) }
    return when {
        mode == RoleColorMode.user && !colorId.isNullOrEmpty() -> SenderStyle(current.userColor(colorId), null, role?.icon)
        color == null || mode == RoleColorMode.off || mode == RoleColorMode.user -> SenderStyle(current.textPrimary, null, role?.icon)
        mode == RoleColorMode.dot -> SenderStyle(current.textPrimary, color, role.icon)
        else -> SenderStyle(color, null, role.icon)
    }
}

@Composable
fun nameColor(userId: String?): Color = senderStyle(userId).color

private fun dotId(color: Color) = "role-dot-${color.toArgb()}"
private fun iconId(icon: RoleIcon) = "role-icon-${icon.key}"

fun AnnotatedString.Builder.appendRoleDot(style: SenderStyle) {
    val dot = style.dot ?: return
    appendInlineContent(dotId(dot), "●")
    append(" ")
}

fun AnnotatedString.Builder.appendRoleIcon(style: SenderStyle) {
    val icon = style.icon ?: return
    append(" ")
    if (icon.isImage) appendInlineContent(iconId(icon), icon.key) else append(icon.key)
}

fun AnnotatedString.Builder.appendSender(name: String, style: SenderStyle, weight: FontWeight? = FontWeight.SemiBold, icon: Boolean = false) {
    appendRoleDot(style)
    withStyle(SpanStyle(fontWeight = weight, color = style.color)) { append(name) }
    if (icon) appendRoleIcon(style)
}

fun roleInlineContent(styles: Collection<SenderStyle>): Map<String, InlineTextContent> = buildMap {
    for (style in styles) {
        style.dot?.let { dot ->
            put(dotId(dot), InlineTextContent(Placeholder(0.5.em, 0.5.em, PlaceholderVerticalAlign.TextCenter)) {
                Box(Modifier.fillMaxSize().clip(CircleShape).background(dot))
            })
        }
        style.icon?.takeIf { it.isImage }?.let { icon ->
            put(iconId(icon), InlineTextContent(Placeholder(1.2.em, 1.2.em, PlaceholderVerticalAlign.TextCenter)) {
                RoleIconImage(icon, Modifier.fillMaxSize())
            })
        }
    }
}

fun withSenderStyles(text: String, names: List<Pair<String, SenderStyle>>): AnnotatedString = androidx.compose.ui.text.buildAnnotatedString {
    var from = 0
    for ((name, style) in names) {
        if (name.isEmpty()) continue
        val start = text.indexOf(name, from).takeIf { it >= 0 } ?: continue
        append(text.substring(from, start))
        appendSender(name, style, weight = null)
        from = start + name.length
    }
    append(text.substring(from))
}

@Composable
fun SenderName(
    name: String,
    userId: String?,
    style: TextStyle,
    modifier: Modifier = Modifier,
    icon: Boolean = true,
    sender: SenderStyle = senderStyle(userId),
) {
    val density = LocalDensity.current
    val fontSize = style.fontSize
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
        sender.dot?.let { dot ->
            Box(Modifier.size(with(density) { (fontSize * 0.5f).toDp() }).clip(CircleShape).background(dot))
        }
        Text(name, Modifier.weight(1f, fill = false), style = style, color = sender.color, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (icon) sender.icon?.let { RoleIconView(it, fontSize) }
    }
}

@Composable
fun RoleIconView(icon: RoleIcon, fontSize: TextUnit, modifier: Modifier = Modifier) {
    if (!icon.isImage) {
        Text(icon.key, modifier, style = TextStyle(fontSize = fontSize), maxLines = 1)
        return
    }
    val size = with(LocalDensity.current) { (fontSize * 1.2f).toDp() }
    RoleIconImage(icon, modifier.size(size))
}

@Composable
private fun RoleIconImage(icon: RoleIcon, modifier: Modifier) {
    val media = LocalMedia.current
    var image by remember(icon.key) { mutableStateOf(media?.cachedThumbnail(icon.key)) }
    var failed by remember(icon.key) { mutableStateOf(false) }
    LaunchedEffect(icon.key, media) {
        if (image != null) return@LaunchedEffect
        image = media?.thumbnail(icon.key, 96)
        failed = image == null
    }
    if (failed) return
    Box(modifier) {
        image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
    }
}

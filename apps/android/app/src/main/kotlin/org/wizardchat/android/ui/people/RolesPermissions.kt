package org.wizardchat.android.ui.people

import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.theme.levelName
import org.wizardchat.android.ui.theme.rememberRoomRoles
import org.wizardchat.android.ui.theme.roleLabel
import org.wizardchat.android.ui.theme.roleOf
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.Member
import org.wizardchat.tokens.WZ

private enum class RowKind { Scalar, State, Message, Nested }
private enum class RowScope { Both, Room, Space }

private data class PermissionRow(
    val id: String,
    val key: String,
    val kind: RowKind,
    val linked: List<String> = emptyList(),
    val scope: RowScope = RowScope.Both,
) {
    private val specDefault: Long
        get() = when (kind) {
            RowKind.State, RowKind.Nested -> 50
            RowKind.Message -> 0
            RowKind.Scalar -> mapOf("kick" to 50L, "ban" to 50L, "redact" to 50L, "state_default" to 50L)[key] ?: 0
        }

    private fun inherited(levels: JsonObject): Long = when (kind) {
        RowKind.State -> levels["state_default"]?.number?.toLong() ?: specDefault
        RowKind.Message -> levels["events_default"]?.number?.toLong() ?: specDefault
        else -> specDefault
    }

    fun effective(levels: JsonObject): Long = when (kind) {
        RowKind.State, RowKind.Message -> (levels["events"] as? JsonObject)?.get(key)?.number?.toLong() ?: inherited(levels)
        RowKind.Nested -> (levels["notifications"] as? JsonObject)?.get(key)?.number?.toLong() ?: specDefault
        RowKind.Scalar -> levels[key]?.number?.toLong() ?: specDefault
    }

    fun updating(levels: JsonObject, value: Long): JsonObject {
        val next = levels.toMutableMap<String, JsonElement>()
        val inherited = inherited(levels)
        fun nested(name: String, keys: List<String>) {
            val map = (levels[name] as? JsonObject)?.toMutableMap() ?: mutableMapOf()
            keys.forEach { if (value == inherited) map.remove(it) else map[it] = JsonPrimitive(value) }
            if (map.isEmpty()) next.remove(name) else next[name] = JsonObject(map)
        }
        when (kind) {
            RowKind.State, RowKind.Message -> nested("events", listOf(key) + linked)
            RowKind.Nested -> nested("notifications", listOf(key))
            RowKind.Scalar -> next[key] = JsonPrimitive(value)
        }
        return JsonObject(next)
    }
}

private val defaultRoleRow = PermissionRow("users_default", "users_default", RowKind.Scalar)

private val permissionGroups: List<Pair<String, List<PermissionRow>>> = listOf(
    "messages" to listOf(
        PermissionRow("send_message", "m.room.message", RowKind.Message, scope = RowScope.Room),
        PermissionRow("send_sticker", "m.sticker", RowKind.Message, scope = RowScope.Room),
        PermissionRow("send_reaction", "m.reaction", RowKind.Message, scope = RowScope.Room),
        PermissionRow("pin_events", "m.room.pinned", RowKind.State, scope = RowScope.Room),
        PermissionRow("notify_everyone", "room", RowKind.Nested, scope = RowScope.Room),
        PermissionRow("other_message_events", "events_default", RowKind.Scalar, scope = RowScope.Room),
    ),
    "calls" to listOf(PermissionRow("start_join_call", "org.matrix.msc3401.call.member", RowKind.State, scope = RowScope.Room)),
    "moderation" to listOf(
        PermissionRow("invite", "invite", RowKind.Scalar),
        PermissionRow("kick", "kick", RowKind.Scalar),
        PermissionRow("ban", "ban", RowKind.Scalar),
        PermissionRow("redact_others", "redact", RowKind.Scalar, scope = RowScope.Room),
        PermissionRow("redact_self", "m.room.redaction", RowKind.Message, scope = RowScope.Room),
    ),
    "profile" to listOf(
        PermissionRow("change_avatar", "m.room.avatar", RowKind.State),
        PermissionRow("change_name", "m.room.name", RowKind.State),
        PermissionRow("change_topic", "m.room.topic", RowKind.State),
        PermissionRow("change_alias", "m.room.canonical_alias", RowKind.State),
    ),
    "settings" to listOf(
        PermissionRow("change_join_rules", "m.room.join_rules", RowKind.State),
        PermissionRow("change_history_visibility", "m.room.history_visibility", RowKind.State, scope = RowScope.Room),
        PermissionRow("change_power_levels", "m.room.power_levels", RowKind.State),
        PermissionRow("change_server_acl", "m.room.server_acl", RowKind.State, scope = RowScope.Room),
        PermissionRow("upgrade_room", "m.room.tombstone", RowKind.State, scope = RowScope.Room),
        PermissionRow("change_encryption", "m.room.encryption", RowKind.State, scope = RowScope.Room),
        PermissionRow("other_state_events", "state_default", RowKind.Scalar),
        PermissionRow("manage_emotes", "im.ponies.room_emotes", RowKind.State, linked = listOf("m.room.image_pack", "moe.crafty.room_soundboard", "org.wizardchat.soundboard")),
        PermissionRow("modify_widgets", "im.vector.modular.widgets", RowKind.State, scope = RowScope.Room),
    ),
    "spaces" to listOf(PermissionRow("space_child", "m.space.child", RowKind.State, scope = RowScope.Space)),
)

private fun levelLabel(level: Long): String {
    val member = L10n.format("room.members.member")
    val moderator = L10n.format("room.members.moderator")
    return when (level) {
        100L -> L10n.format("room.members.admin")
        50L -> moderator
        0L -> member
        in 1L..49L -> L10n.format("room.members.roleAtLevel", member, "$level")
        in 51L..99L -> L10n.format("room.members.roleAtLevel", moderator, "$level")
        else -> L10n.format("room.members.levelFallback", "$level")
    }
}

/** Who has which role and which role may do what */
@Composable
internal fun RolesPermissionsScreen(roomId: String, onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var levels by remember { mutableStateOf<JsonObject?>(null) }
    var isSpace by remember { mutableStateOf(false) }
    var staff by remember { mutableStateOf(listOf<Member>()) }
    var memberLevels by remember { mutableStateOf(setOf<Long>()) }
    var rights by remember { mutableStateOf(RoleRights(0, false)) }
    var selected by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var pending by remember { mutableStateOf<Pair<PermissionRow, Long>?>(null) }
    var customRow by remember { mutableStateOf<PermissionRow?>(null) }
    var customText by remember { mutableStateOf("") }
    val roles = rememberRoomRoles(roomId)

    suspend fun load() {
        val client = session.client ?: return
        rights = RoleRights.load(client, roomId)
        isSpace = runCatching { client.roomDetails(roomId) }.getOrNull()?.isSpace ?: false
        levels = runCatching { client.stateEvent(roomId, "m.room.power_levels", "") }.getOrNull() as? JsonObject ?: JsonObject(emptyMap())
        val members = runCatching { client.members(roomId) }.getOrDefault(emptyList())
        staff = members.filter { !it.isInvite && it.level >= 50 }.sortedByDescending { it.level }
        memberLevels = members.mapNotNull { it.powerLevel?.toLong() }.filter { it >= 0 }.toSet()
    }
    LaunchedEffect(roomId) { load() }

    fun apply(row: PermissionRow, level: Long) {
        val current = levels ?: return
        val client = session.client ?: return
        scope.launch {
            try {
                client.setPowerLevels(roomId, row.updating(current, level))
                error = null
                load()
            } catch (e: Exception) {
                error = L10n.format("room.settings.permissions.saveFailed", errorText(e))
            }
        }
    }

    val tagLevels = roles?.tags?.mapNotNull { it.level }?.filter { it >= 0 }.orEmpty()
    val known = (memberLevels + setOf(0L, 50L, 100L) + tagLevels).distinct().sortedDescending()
    val label: (Long) -> String = { level -> roles?.levelName(level) ?: levelLabel(level) }
    val groups = permissionGroups.mapNotNull { (id, rows) ->
        val shown = rows.filter { it.scope == RowScope.Both || (it.scope == RowScope.Space) == isSpace }
        if (shown.isEmpty()) null else id to shown
    }

    @Composable
    fun row(row: PermissionRow, current: JsonObject) {
        PermissionRowView(
            row,
            row.effective(current),
            known,
            label,
            rights.ownLevel,
            rights.canEditLevels,
            onPick = { pending = row to it },
            onCustom = {
                customText = "${row.effective(current)}"
                customRow = row
            },
        )
    }

    SheetPage {
        WizardTopBar(tr("room.settings.permissions.title"), onBack = onBack)
        FormList(Modifier.weight(1f)) {
            item { RoleTagsSection(roomId, isSpace) }
            item {
                GroupedSection(footer = tr("room.members.changeRoleHint")) {
                    levels?.let { current ->
                        row(defaultRoleRow, current)
                        RowDivider()
                    }
                    if (staff.isEmpty()) {
                        GroupedRow(tr("room.members.noAdminsOrModerators"), titleColor = theme.textMuted)
                    }
                    staff.forEachIndexed { index, member ->
                        if (index > 0) RowDivider()
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = WZ.Space.space11)
                                .clickable { selected = member.userId }
                                .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                        ) {
                            Avatar(member.name, member.avatarUrl, WZ.SizeAvatar.sm, id = member.userId)
                            Text(
                                member.name,
                                Modifier.weight(1f),
                                style = wizardFont(WZ.FontSize.lg),
                                color = theme.textPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(roles?.roleOf(member.userId)?.let { roleLabel(it) } ?: roleName(member.level), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                        }
                    }
                }
            }
            levels?.let { current ->
                groups.forEachIndexed { index, (id, rows) ->
                    item(key = id) {
                        GroupedSection(
                            header = tr("room.settings.permissions.groups.$id"),
                            footer = if (!rights.canEditLevels && index == groups.lastIndex) tr("room.settings.permissions.editHint") else null,
                        ) {
                            rows.forEachIndexed { rowIndex, permission ->
                                if (rowIndex > 0) RowDivider()
                                row(permission, current)
                            }
                        }
                    }
                }
            }
            item { ErrorText(error) }
        }
    }

    selected?.let { userId ->
        UserProfileSheet(userId, roomId, onDismiss = { selected = null }, onChanged = { scope.launch { load() } })
    }
    pending?.let { (permission, level) ->
        ConfirmDialog(
            title = tr("room.settings.permissions.confirmTitle"),
            confirmLabel = tr("room.settings.permissions.confirmDanger"),
            onConfirm = { apply(permission, level) },
            onDismiss = { pending = null },
            message = tr("room.settings.permissions.confirmMessage"),
        )
    }
    customRow?.let { permission ->
        val parsed = customText.trim().toLongOrNull()?.takeIf { it >= 0 && it <= rights.ownLevel }
        AlertDialog(
            onDismissRequest = { customRow = null },
            containerColor = theme.bgTertiary,
            title = { Text(tr("room.settings.permissions.custom"), style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                    Text(tr("room.settings.permissions.confirmMessage"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                    FormField(
                        customText,
                        { text -> customText = text.filter { it.isDigit() } },
                        tr("room.settings.permissions.level"),
                        keyboardType = KeyboardType.Number,
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val level = parsed ?: return@TextButton
                    customRow = null
                    apply(permission, level)
                }, enabled = parsed != null) {
                    Text(
                        tr("room.settings.permissions.confirmDanger"),
                        color = if (parsed != null) theme.danger else theme.textMuted,
                        style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { customRow = null }) {
                    Text(tr("common.cancel"), color = theme.control, style = wizardFont(WZ.FontSize.lg))
                }
            },
        )
    }
}

@Composable
private fun PermissionRowView(
    row: PermissionRow,
    current: Long,
    known: List<Long>,
    levelLabel: (Long) -> String,
    ownLevel: Long,
    enabled: Boolean,
    onPick: (Long) -> Unit,
    onCustom: () -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    val options = (known + current).distinct().sortedDescending()
    Box(Modifier.alpha(if (enabled) 1f else WZ.Opacity.disabled)) {
        GroupedRow(
            tr("room.settings.permissions.rows.${row.id}"),
            subtitle = levelLabel(current),
            onClick = if (enabled) ({ expanded = true }) else null,
        )
        PickMenu(
            expanded,
            { expanded = false },
            options.map { level ->
                PickItem(levelLabel(level), checked = level == current, enabled = level <= ownLevel) { if (level != current) onPick(level) }
            } + PickItem(tr("room.settings.permissions.custom"), onClick = onCustom),
        )
    }
}

package org.wizardchat.android.ui.people

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import org.wizardchat.android.matrix.stateEvents
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

internal data class RoomBridge(
    val key: String,
    val bot: String,
    val creator: String?,
    val protocol: Part,
    val network: Part?,
    val channel: Part,
) {
    data class Part(val id: String, val name: String?, val avatarUrl: String?, val externalUrl: String?) {
        val label get() = name ?: id
    }
}

internal suspend fun loadBridges(session: org.wizardchat.android.matrix.MatrixSession, roomId: String): List<RoomBridge> {
    val byKey = LinkedHashMap<String, RoomBridge>()
    for (type in listOf("m.bridge", "uk.half-shot.bridge")) {
        for ((key, content) in session.stateEvents(type, roomId)) {
            if (key in byKey) continue
            parseBridge(key, content)?.let { byKey[key] = it }
        }
    }
    return byKey.values.toList()
}

private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.takeIf { it.isNotEmpty() }

private fun bridgePart(value: JsonElement?): RoomBridge.Part? {
    val fields = value as? JsonObject ?: return null
    val idValue = fields["id"] as? JsonPrimitive ?: return null
    val id = idValue.contentOrNull?.takeIf { it.isNotEmpty() } ?: return null
    return RoomBridge.Part(
        id = id,
        name = fields["displayname"].text(),
        avatarUrl = fields["avatar_url"].text()?.takeIf { it.startsWith("mxc://") },
        externalUrl = fields["external_url"].text()?.takeIf { it.startsWith("http") },
    )
}

private fun parseBridge(key: String, content: JsonObject): RoomBridge? {
    val bot = content["bridgebot"].text() ?: return null
    val protocol = bridgePart(content["protocol"]) ?: return null
    val channel = bridgePart(content["channel"]) ?: return null
    return RoomBridge(key, bot, content["creator"].text(), protocol, bridgePart(content["network"]), channel)
}

@Composable
internal fun RoomBridgesScreen(roomId: String, bridges: List<RoomBridge>, onBack: () -> Unit) {
    val uriHandler = LocalUriHandler.current
    var profileUserId by remember { mutableStateOf<String?>(null) }
    SheetPage {
        WizardTopBar(tr("room.settings.bridges.title"), onBack = onBack)
        FormList(Modifier.weight(1f)) {
            bridges.forEach { bridge ->
                item(key = bridge.key) {
                    GroupedSection {
                        GroupedRow(
                            bridge.protocol.label,
                            subtitle = listOfNotNull(bridge.network?.label, bridge.channel.label).joinToString(" · "),
                            onClick = bridge.channel.externalUrl?.let { url -> { uriHandler.openUri(url) } },
                        ) {
                            Avatar(bridge.protocol.label, bridge.protocol.avatarUrl, WZ.SizeAvatar.sm, initial = true)
                        }
                        RowDivider()
                        GroupedRow(tr("room.settings.bridges.bot"), subtitle = bridge.bot, onClick = { profileUserId = bridge.bot })
                        bridge.creator?.let { creator ->
                            RowDivider()
                            GroupedRow(tr("room.settings.bridges.createdBy"), subtitle = creator, onClick = { profileUserId = creator })
                        }
                    }
                }
            }
        }
    }
    profileUserId?.let { UserProfileSheet(it, roomId, onDismiss = { profileUserId = null }) }
}

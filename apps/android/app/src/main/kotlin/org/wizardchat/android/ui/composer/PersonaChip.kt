package org.wizardchat.android.ui.composer

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.ActionSheetHeader
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.settings.rememberPersonaCatalog
import org.wizardchat.android.ui.theme.SenderStyle
import org.wizardchat.android.ui.theme.appendSender
import org.wizardchat.android.ui.theme.roleInlineContent
import org.wizardchat.android.ui.theme.senderStyle
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.DraftPersona
import org.wizardchat.core.SavedPersona
import org.wizardchat.core.RoomPersona
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

@Composable
internal fun PersonaChip(client: WizardClient, roomId: String, text: String) {
    val session = LocalSession.current
    val catalog = rememberPersonaCatalog(client)
    val scope = rememberCoroutineScope()
    var room by remember(roomId) { mutableStateOf<RoomPersona?>(null) }
    var draft by remember(roomId) { mutableStateOf<DraftPersona?>(null) }
    var open by remember { mutableStateOf(false) }
    LaunchedEffect(roomId, catalog) { room = runCatching { client.roomPersona(roomId) }.getOrNull() }
    LaunchedEffect(roomId, text, room, catalog) { draft = runCatching { client.draftPersona(roomId, text) }.getOrNull() }

    val personas = catalog?.personas.orEmpty()
    if (personas.isEmpty()) return
    val persona = draft?.persona
    val yourself = tr("composer.persona.yourself")
    val defaultPersona = personas.firstOrNull { it.id == catalog?.defaultId }
    val fallback = defaultPersona?.displayName ?: yourself
    val followLabel = tr("composer.persona.followDefault", fallback)
    fun choose(id: String?) = scope.launch { runCatching { client.setRoomPersona(roomId, id) }.onSuccess { room = it } }

    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable { open = true }
                .padding(horizontal = WZ.Space.space5)
                .padding(top = WZ.Space.space4, bottom = WZ.Space.space1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            SenderAvatar(persona, WZ.SizeAvatar.xs)
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                val style = senderStyle(session.userId, colorId = persona?.id)
                Text(
                    if (persona != null) sendingAs(tr("composer.persona.sendingAs", persona.displayName ?: persona.id), style) else AnnotatedString(tr("composer.persona.sendingAsYourself")),
                    Modifier.weight(1f, fill = false),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    inlineContent = roleInlineContent(listOf(style)),
                )
                if (draft?.triggered == true) {
                    Text(tr("composer.persona.byTrigger"), style = wizardFont(WZ.FontSize.sm), color = theme.textDisabled, maxLines = 1)
                }
            }
            PhIcon("caret-up-down", size = WZ.SizeIcon.sm, tint = theme.textMuted, contentDescription = tr("composer.persona.choose"))
        }
        if (open) WizardActionSheet(
            { open = false },
            listOf(
                MenuItem(followLabel, checked = room?.roomDefault == null, leading = { SenderAvatar(defaultPersona, WZ.SizeIcon.lg) }) { choose(null) },
                MenuItem(yourself, checked = room?.roomDefault == "", divider = true, leading = { SenderAvatar(null, WZ.SizeIcon.lg) }) { choose("") },
            ) + personas.map { p ->
                MenuItem(p.displayName ?: p.id, checked = room?.roomDefault == p.id, leading = { SenderAvatar(p, WZ.SizeIcon.lg) }) { choose(p.id) }
            },
        ) { ActionSheetHeader(tr("composer.persona.choose")) }
    }
}

@Composable
private fun SenderAvatar(persona: SavedPersona?, size: Dp) {
    val session = LocalSession.current
    if (persona != null) {
        Avatar(persona.displayName ?: "?", persona.avatarUrl, size, id = persona.id)
    } else {
        Avatar(session.displayName ?: session.userId ?: "", session.avatarUrl, size, id = session.userId)
    }
}

private fun sendingAs(text: String, style: SenderStyle) = buildAnnotatedString {
    append(text.substringBefore("<name>"))
    appendSender(text.substringAfter("<name>").substringBeforeLast("</name>"), style)
    append(text.substringAfterLast("</name>", ""))
}

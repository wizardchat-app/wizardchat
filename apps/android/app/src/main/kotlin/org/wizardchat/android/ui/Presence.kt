package org.wizardchat.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.PresenceOverride
import org.wizardchat.android.matrix.PresenceStore
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.core.Presence
import org.wizardchat.tokens.WZ

internal fun Presence.asOverride() = when (this) {
    Presence.online -> PresenceOverride.online
    Presence.unavailable -> PresenceOverride.unavailable
    Presence.offline -> PresenceOverride.offline
}

@Composable
internal fun presenceLabel(state: PresenceOverride) = when (state) {
    PresenceOverride.auto -> tr("presence.auto")
    PresenceOverride.online -> tr("presence.online")
    PresenceOverride.unavailable -> tr("presence.away")
    PresenceOverride.offline -> tr("presence.offline")
}

@Composable
private fun presenceColor(state: PresenceOverride): Color = when (state) {
    PresenceOverride.auto -> theme.textPrimary
    PresenceOverride.online -> theme.presenceOnline
    PresenceOverride.unavailable -> theme.presenceAway
    PresenceOverride.offline -> theme.presenceOffline
}

/** Someone's online, away or offline dot on their avatar, when the server shares presence */
@Composable
internal fun PresenceBadge(userId: String, avatarSize: Dp, ring: Color?, modifier: Modifier = Modifier) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val isMe = userId == session.userId
    val visible = PresenceStore.visible
    LaunchedEffect(userId, visible) {
        if (visible && !isMe) PresenceStore.track(userId)
    }
    if (!prefs.showPresenceDots || !visible) return
    val state = (if (isMe) session.ownPresence else PresenceStore.states[userId]) ?: return
    val dot = (avatarSize.value * 0.36f).coerceIn(9f, 21f).dp
    val shift = if (avatarSize >= 64.dp) (-1).dp else 1.dp
    val label = presenceLabel(state.asOverride())
    Box(
        modifier
            .offset(shift, shift)
            .size(dot)
            .background(presenceColor(state.asOverride()), CircleShape)
            .border(2.dp, ring ?: theme.groupedRow, CircleShape)
            .semantics { contentDescription = label },
    )
}

/** The status picker's dot; `auto` is an outlined ring */
@Composable
internal fun PresenceDot(state: PresenceOverride, size: Dp = 10.dp) {
    val color = presenceColor(state)
    Box(
        Modifier
            .size(size)
            .then(if (state == PresenceOverride.auto) Modifier.border(2.dp, color, CircleShape) else Modifier.background(color, CircleShape)),
    )
}

/** Your own status: auto, online, away or offline, as in the web's status menu */
@Composable
internal fun PresenceStatusMenu(dotRing: Color? = null, modifier: Modifier = Modifier) {
    val prefs = LocalPrefs.current
    val session = LocalSession.current
    var expanded by remember { mutableStateOf(false) }
    var explainUnsupported by remember { mutableStateOf(false) }
    val changeStatus = tr("presence.changeStatus")
    val shown = if (prefs.presenceOverride == PresenceOverride.auto) session.ownPresence.asOverride() else prefs.presenceOverride
    Box(modifier) {
        if (dotRing != null) {
            Box(
                Modifier
                    .background(dotRing, CircleShape)
                    .clip(CircleShape)
                    .clickable { expanded = true }
                    .padding(5.dp)
                    .semantics { contentDescription = changeStatus },
            ) {
                PresenceDot(shown, 20.dp)
            }
        } else Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = WZ.Space.space11)
                .clickable { expanded = true }
                .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)
                .semantics { contentDescription = changeStatus },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        ) {
            PresenceDot(shown, 12.dp)
            Column(Modifier.weight(1f)) {
                Text(presenceLabel(shown), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
                if (prefs.presenceOverride == PresenceOverride.auto) {
                    Text(presenceLabel(PresenceOverride.auto), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                }
            }
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }, containerColor = theme.bgTertiary) {
            if (PresenceStore.supported == false) {
                DropdownMenuItem(
                    text = { Text(tr("presence.unsupported"), style = wizardFont(WZ.FontSize.lg), color = theme.danger) },
                    leadingIcon = { PhIcon("warning-circle", tint = theme.danger) },
                    onClick = {
                        expanded = false
                        explainUnsupported = true
                    },
                )
                HorizontalDivider(color = theme.border)
            }
            PresenceOverride.entries.forEach { option ->
                DropdownMenuItem(
                    text = { Text(presenceLabel(option), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
                    leadingIcon = { PresenceDot(option, 12.dp) },
                    trailingIcon = { if (prefs.presenceOverride == option) PhIcon("check", PhWeight.bold, tint = theme.textPrimary) },
                    onClick = {
                        expanded = false
                        prefs.presenceOverride = option
                    },
                )
            }
        }
    }
    if (explainUnsupported) {
        val server = session.userId.orEmpty().split(":").drop(1).joinToString(":")
        AlertDialog(
            onDismissRequest = { explainUnsupported = false },
            containerColor = theme.bgTertiary,
            title = { Text(tr("presence.unsupportedTitle"), style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
            text = { Text(tr("presence.unsupportedMessage", server), style = wizardFont(WZ.FontSize.md), color = theme.textMuted) },
            confirmButton = {
                TextButton(onClick = { explainUnsupported = false }) {
                    Text(tr("common.ok"), color = theme.control, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold))
                }
            },
        )
    }
}

package org.wizardchat.android.ui.people

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.draw.clip
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.RoomVersionInfo
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

/** Outlives the settings sheet, which closes once the new room or space takes the old one's place */
object RoomUpgrades {
    data class Incomplete(val title: String, val message: String)

    var running by mutableStateOf(setOf<String>())
        private set
    var incomplete by mutableStateOf<Incomplete?>(null)

    fun start(roomId: String, client: WizardClient, onRoomDone: ((String) -> Unit)? = null) {
        if (roomId in running) return
        val kind = if (onRoomDone == null) "space" else "room"
        running = running + roomId
        ProcessLifecycleOwner.get().lifecycleScope.launch {
            try {
                val result = client.upgradeRoom(roomId)
                val missing = buildList {
                    if (result.unchanged.isNotEmpty()) add(L10n.format("$kind.upgrade.unchanged", result.unchanged.joinToString(", ")))
                    if (result.notInvited > 0) add(L10n.format("space.upgrade.notInvited", result.notInvited.toString()))
                    if (result.settingsMissing) add(L10n.format("space.upgrade.settingsMissing"))
                }
                onRoomDone?.invoke(result.roomId)
                if (missing.isNotEmpty()) {
                    incomplete = Incomplete(L10n.format("$kind.upgrade.incomplete"), missing.joinToString("\n\n"))
                } else if (onRoomDone == null) {
                    CopyToast.show(L10n.format("space.upgrade.done"))
                }
            } catch (e: Exception) {
                CopyToast.show(L10n.format("common.error", errorText(e)))
            } finally {
                running = running - roomId
            }
        }
    }
}

@Composable
fun RoomUpgradeResult() {
    val result = RoomUpgrades.incomplete ?: return
    ConfirmDialog(
        title = result.title,
        message = result.message,
        confirmLabel = tr("common.ok"),
        onConfirm = {},
        onDismiss = { RoomUpgrades.incomplete = null },
        destructive = false,
        cancellable = false,
    )
}

@Composable
internal fun SpaceUpgradeSection(spaceId: String) {
    val session = LocalSession.current
    var version by remember(spaceId) { mutableStateOf<RoomVersionInfo?>(null) }
    var confirm by remember { mutableStateOf(false) }
    LaunchedEffect(spaceId) { version = runCatching { session.client?.roomVersionInfo(spaceId) }.getOrNull() }

    val shown = version ?: return
    val upgradeTo = shown.upgradeTo
    if (upgradeTo == null) {
        GroupedSection { GroupedRow(tr("room.upgrade.currentVersion", shown.current), icon = "info", iconTint = theme.textSecondary) }
        return
    }
    val upgrading = spaceId in RoomUpgrades.running
    GroupedSection {
        GroupedRow(
            tr("space.upgrade.title"),
            icon = "arrow-up",
            iconTint = theme.textSecondary,
            subtitle = shown.current,
            onClick = { if (!upgrading) confirm = true },
        ) {
            if (upgrading) Spinner(size = WZ.SizeIcon.md, color = theme.textMuted)
        }
    }
    if (confirm) {
        ConfirmDialog(
            title = tr("space.upgrade.title"),
            message = tr("space.upgrade.confirm", upgradeTo),
            confirmLabel = tr("space.upgrade.title"),
            onConfirm = { session.client?.let { RoomUpgrades.start(spaceId, it) } },
            onDismiss = { confirm = false },
        )
    }
}

@Composable
internal fun SpaceUpgradeNotice(spaceId: String, modifier: Modifier = Modifier) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.bgTertiary)
            .padding(WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon("arrow-up", size = WZ.SizeIcon.md, tint = theme.textMuted)
        Text(tr("space.upgrade.upgraded"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.sm), color = theme.textPrimary)
        if (busy) {
            Spinner(size = WZ.SizeIcon.xs, color = theme.textMuted)
        } else {
            BarTextButton(
                tr("common.join"),
                {
                    busy = true
                    scope.launch {
                        runCatching { session.requireClient.joinUpgradedRoom(spaceId) }
                            .onFailure { CopyToast.show(L10n.format("common.error", errorText(it))) }
                        busy = false
                    }
                },
                bold = true,
            )
        }
    }
}

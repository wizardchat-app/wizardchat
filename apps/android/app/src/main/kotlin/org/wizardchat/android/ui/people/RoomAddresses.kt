package org.wizardchat.android.ui.people

import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.ActionSheetHeader
import org.wizardchat.android.ui.WizardSwitch
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.canSendState
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

private val aliasPattern = Regex("^#[A-Za-z0-9.\\-_/=]+:[A-Za-z0-9.\\-_]+$")

@Composable
internal fun RoomAddressesScreen(roomId: String, onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var published by remember { mutableStateOf(false) }
    var isPublic by remember { mutableStateOf(false) }
    var main by remember { mutableStateOf<String?>(null) }
    var others by remember { mutableStateOf<List<String>>(emptyList()) }
    var canEdit by remember { mutableStateOf(false) }
    var newAlias by remember { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var menuFor by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        val client = session.client ?: return
        canEdit = session.canSendState("m.room.canonical_alias", roomId)
        val settings = runCatching { client.roomSettings(roomId) }.getOrNull() ?: return
        published = settings.published
        isPublic = settings.joinRule == "public"
        main = settings.canonicalAlias
        others = (settings.altAliases + settings.localAliases).distinct().filter { it != settings.canonicalAlias }
    }
    LaunchedEffect(roomId) { load() }

    fun run(action: suspend (WizardClient) -> Unit, failure: (Exception) -> String = ::errorText) {
        val client = session.client ?: return
        if (busy) return
        scope.launch {
            busy = true
            try {
                action(client)
                error = null
            } catch (e: Exception) {
                error = failure(e)
            } finally {
                busy = false
            }
            load()
        }
    }

    fun setPublished(value: Boolean) {
        run({ it.setPublished(roomId, value) }) { e ->
            if (Regex("not (allowed|permitted) to publish", RegexOption.IGNORE_CASE).containsMatchIn(errorText(e))) {
                L10n.format("room.settings.addresses.publishRefused")
            } else {
                errorText(e)
            }
        }
    }

    fun add() {
        val alias = newAlias.trim()
        if (!aliasPattern.matches(alias)) return
        run({
            it.addAddress(roomId, alias)
            newAlias = ""
        }) { e ->
            L10n.format(if (errorText(e).contains("already in use")) "room.settings.addresses.aliasInUse" else "room.settings.addresses.invalidFormat")
        }
    }

    @Composable
    fun AliasRow(alias: String, isMain: Boolean) {
        Box {
            GroupedRow(alias, onClick = if (canEdit) ({ menuFor = alias }) else null) {
                if (isMain) Text(tr("room.settings.addresses.mainAddress"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
            if (menuFor == alias) WizardActionSheet(
                { menuFor = null },
                listOfNotNull(
                    if (isMain) null else MenuItem(tr("room.settings.addresses.mainAddress"), "star") { run({ it.setMainAddress(roomId, alias) }) },
                    MenuItem(tr("common.remove"), "trash", destructive = true) { run({ it.removeAddress(roomId, alias) }) },
                ),
            ) { ActionSheetHeader(alias) }
        }
    }

    SheetPage {
        WizardTopBar(tr("room.settings.addresses.title"), onBack = onBack)
        FormList(Modifier.weight(1f)) {
            item {
                val canPublish = canEdit && (published || isPublic)
                GroupedSection(footer = tr(if (published || isPublic) "room.settings.addresses.publishNote" else "room.settings.addresses.publishNeedsPublic")) {
                    GroupedRow(tr("room.settings.addresses.publish"), Modifier.alpha(if (canPublish) 1f else WZ.Opacity.disabled), onClick = null) {
                        WizardSwitch(published, { value -> if (canPublish && !busy) setPublished(value) })
                    }
                }
            }
            item {
                GroupedSection(header = tr("room.settings.addresses.title")) {
                    if (main == null && others.isEmpty()) {
                        GroupedRow(tr("room.settings.addresses.noAddresses"), titleColor = theme.textMuted)
                    }
                    main?.let { AliasRow(it, isMain = true) }
                    others.forEach { alias ->
                        if (main != null || alias != others.first()) RowDivider()
                        AliasRow(alias, isMain = false)
                    }
                    if (canEdit) {
                        RowDivider()
                        ActionRow(tr("room.settings.addresses.addAddress"), "plus", {
                            newAlias = ""
                            adding = true
                        }, enabled = !busy)
                    }
                }
            }
            item { ErrorText(error) }
        }
    }

    if (adding) {
        TextFieldDialog(
            tr("room.settings.addresses.addAddress"),
            newAlias,
            { newAlias = it },
            tr("room.settings.addresses.addressPlaceholder"),
            tr("common.add"),
            onConfirm = ::add,
            onDismiss = { adding = false },
            plain = true,
            confirmEnabled = aliasPattern.matches(newAlias.trim()),
        )
    }
}

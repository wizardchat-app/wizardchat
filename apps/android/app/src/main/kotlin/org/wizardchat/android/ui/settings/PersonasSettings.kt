package org.wizardchat.android.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.uploadMedia
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.people.FormField
import org.wizardchat.android.ui.people.FormList
import org.wizardchat.android.ui.people.SheetBar
import org.wizardchat.android.ui.people.SheetPage
import org.wizardchat.android.ui.people.avatarJpeg
import org.wizardchat.android.ui.people.rememberImagePicker
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.userColor
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.PersonaCatalog
import org.wizardchat.core.PersonaTrigger
import org.wizardchat.core.SavedPersona
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ
import java.util.UUID

@Composable
private fun TriggerTag(trigger: PersonaTrigger, modifier: Modifier = Modifier, size: TextUnit = WZ.FontSize.xs) {
    val muted = theme.textMuted
    Text(
        buildAnnotatedString {
            append(trigger.prefix.orEmpty().trim())
            if (trigger.suffix != null) withStyle(SpanStyle(color = muted)) { append("...") }
            append(trigger.suffix.orEmpty().trim())
        },
        modifier
            .clip(RoundedCornerShape(WZ.Radius.sm))
            .background(theme.fill)
            .padding(horizontal = WZ.Space.space3, vertical = WZ.Space.space1),
        style = TextStyle(fontSize = size, fontFamily = FontFamily.Monospace),
        color = theme.textPrimary,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
internal fun rememberPersonaCatalog(client: WizardClient?): PersonaCatalog? {
    var catalog by remember(client) { mutableStateOf<PersonaCatalog?>(null) }
    DisposableEffect(client) {
        if (client == null) return@DisposableEffect onDispose {}
        val subscription = client.watchPersonas { catalog = it }
        onDispose { subscription.cancel() }
    }
    return catalog
}

private sealed interface Editing {
    data object New : Editing
    data class Existing(val persona: SavedPersona) : Editing
}

@Composable
internal fun PersonasSettings(onBack: (() -> Unit)?) {
    val client = LocalSession.current.client
    val scope = rememberCoroutineScope()
    val catalog = rememberPersonaCatalog(client)
    var editing by remember { mutableStateOf<Editing?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val personas = catalog?.personas.orEmpty()

    fun run(work: suspend () -> Unit) = scope.launch {
        error = null
        runCatching { work() }.onFailure { error = it.text }
    }

    SettingsPage(tr("settings.personas.title"), onBack) {
        SettingsSection(tr("settings.personas.yours"), tr("settings.personas.note")) {
            if (catalog == null) {
                SettingsItem { Text(tr("common.loading"), color = theme.textMuted) }
            } else if (personas.isEmpty()) {
                SettingsItem { Text(tr("settings.personas.empty"), color = theme.textMuted) }
            }
            personas.forEachIndexed { index, persona ->
                if (index > 0) SettingsDivider()
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { editing = Editing.Existing(persona) }
                        .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                ) {
                    Avatar(persona.displayName ?: "?", persona.avatarUrl, WZ.SizeAvatar.md, id = persona.id)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                        Text(persona.displayName ?: persona.id, style = wizardFont(WZ.FontSize.lg), color = theme.userColor(persona.id), maxLines = 1)
                        if (persona.triggers.isNotEmpty()) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                                persona.triggers.take(3).forEach { TriggerTag(it, Modifier.weight(1f, fill = false)) }
                                if (persona.triggers.size > 3) {
                                    Text("+${persona.triggers.size - 3}", style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                                }
                            }
                        }
                    }
                    if (index > 0) {
                        IconAction("arrow-up", tr("common.moveUp")) {
                            run { client?.movePersona(persona.id, (index - 1).toLong()) }
                        }
                    }
                }
            }
            if (personas.isNotEmpty()) SettingsDivider()
            ActionRow(tr("settings.personas.new"), icon = "plus") { editing = Editing.New }
        }
        SettingsSection(note = tr("settings.personas.defaultNote")) {
            PickerRow(
                tr("settings.personas.default"),
                catalog?.defaultId.orEmpty(),
                listOf("" to tr("composer.persona.yourself")) + personas.map { it.id to (it.displayName ?: it.id) },
                onSelect = { id -> run { client?.setDefaultPersona(id.ifEmpty { null }) } },
            )
        }
        error?.let { StatusText(it) }
    }

    editing?.let { current ->
        WizardSheet({ editing = null }) {
            PersonaEditor((current as? Editing.Existing)?.persona) { editing = null }
        }
    }
}

@Composable
private fun PersonaEditor(persona: SavedPersona?, onDone: () -> Unit) {
    val session = LocalSession.current
    val client = session.client
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val id = remember { persona?.id ?: UUID.randomUUID().toString() }
    var name by remember { mutableStateOf(persona?.displayName.orEmpty()) }
    var avatarUrl by remember { mutableStateOf(persona?.avatarUrl) }
    val triggers = remember { mutableStateListOf<PersonaTrigger>().apply { addAll(persona?.triggers.orEmpty()) } }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }
    var avatarMenu by remember { mutableStateOf(false) }
    var editedTrigger by remember { mutableStateOf<Int?>(null) }

    val pickAvatar = rememberImagePicker { uri ->
        scope.launch {
            busy = true
            try {
                val jpeg = avatarJpeg(context, uri) ?: return@launch
                avatarUrl = session.uploadMedia(jpeg, "image/jpeg")
            } catch (failure: Exception) {
                error = failure.text
            } finally {
                busy = false
            }
        }
    }

    fun save() = scope.launch {
        busy = true
        try {
            client?.savePersona(
                SavedPersona(
                    id = id,
                    displayName = name.trim().ifEmpty { null },
                    avatarUrl = avatarUrl,
                    triggers = triggers.toList(),
                ),
            )
            onDone()
        } catch (failure: Exception) {
            error = failure.text
        } finally {
            busy = false
        }
    }

    SheetPage {
        SheetBar(
            if (persona == null) tr("settings.personas.new") else tr("settings.personas.edit"),
            leading = { BarButton("x", tr("common.cancel"), onDone, tint = theme.textPrimary) },
            trailing = { BarTextButton(tr("common.save"), { save() }, enabled = !busy && name.isNotBlank(), bold = true) },
        )
        FormList(Modifier.weight(1f)) {
            item {
                Box(Modifier.fillMaxWidth().padding(top = WZ.Space.space6), contentAlignment = Alignment.Center) {
                    Box {
                        val label = tr("settings.profile.editAvatar")
                        Box(
                            Modifier
                                .clip(CircleShape)
                                .clickable(enabled = !busy) { if (avatarUrl == null) pickAvatar() else avatarMenu = true }
                                .semantics { contentDescription = label },
                            contentAlignment = Alignment.Center,
                        ) {
                            Avatar(name.ifEmpty { "?" }, avatarUrl, WZ.SizeAvatar.xl, id = id)
                            if (busy) Spinner(color = theme.textOnAccent)
                        }
                        EditBadge(Modifier.align(Alignment.TopEnd))
                        if (avatarMenu) WizardActionSheet(
                            { avatarMenu = false },
                            listOfNotNull(
                                MenuItem(L10n.format("settings.profile.changeAvatar"), "image", onClick = pickAvatar),
                                avatarUrl?.let { MenuItem(L10n.format("common.removeAvatar"), "trash", destructive = true) { avatarUrl = null } },
                            ),
                        )
                    }
                }
            }
            item {
                SettingsSection { FormField(name, { name = it.take(255) }, tr("common.name")) }
            }
            item {
                SettingsSection(tr("settings.personas.triggers"), tr("settings.personas.triggersNote")) {
                    triggers.forEachIndexed { index, trigger ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = WZ.Space.space11)
                                .clickable { editedTrigger = index }
                                .padding(start = WZ.Space.space5, end = WZ.Space.space3),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                        ) {
                            Row(
                                Modifier.weight(1f),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                            ) {
                                TriggerTag(trigger, Modifier.weight(1f, fill = false), size = WZ.FontSize.md)
                                Text(
                                    listOfNotNull(
                                        trigger.prefix?.let { tr("settings.personas.prefix") },
                                        trigger.suffix?.let { tr("settings.personas.suffix") },
                                    ).joinToString(" + "),
                                    style = wizardFont(WZ.FontSize.sm),
                                    color = theme.textMuted,
                                    maxLines = 1,
                                )
                            }
                            if (trigger.keepTrigger) {
                                Text(tr("settings.personas.keepTrigger"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1)
                            }
                            IconAction("trash", tr("common.remove"), tint = theme.danger) { triggers.removeAt(index) }
                        }
                        SettingsDivider()
                    }
                    ActionRow(tr("settings.personas.addTrigger"), icon = "plus") { editedTrigger = triggers.size }
                }
            }
            if (persona != null) {
                item {
                    SettingsSection {
                        ActionRow(tr("common.delete"), icon = "trash", destructive = true, enabled = !busy) { confirmDelete = true }
                    }
                }
            }
            item { error?.let { StatusText(it) } }
        }
    }

    editedTrigger?.let { index ->
        TriggerDialog(triggers.getOrNull(index), { editedTrigger = null }) {
            if (index < triggers.size) triggers[index] = it else triggers.add(it)
        }
    }

    if (confirmDelete && persona != null) {
        ConfirmDialog(
            title = tr("settings.personas.deleteTitle"),
            message = L10n.format("settings.personas.deleteMessage", persona.displayName ?: persona.id),
            confirmLabel = tr("common.delete"),
            onConfirm = {
                scope.launch {
                    runCatching { client?.deletePersona(persona.id) }.onFailure { error = it.text }.onSuccess { onDone() }
                }
            },
            onDismiss = { confirmDelete = false },
        )
    }
}

@Composable
private fun TriggerDialog(trigger: PersonaTrigger?, onDismiss: () -> Unit, onSave: (PersonaTrigger) -> Unit) {
    var prefix by remember { mutableStateOf(trigger?.prefix.orEmpty()) }
    var suffix by remember { mutableStateOf(trigger?.suffix.orEmpty()) }
    var keep by remember { mutableStateOf(trigger?.keepTrigger ?: false) }
    val valid = prefix.isNotEmpty() || suffix.isNotEmpty()
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgTertiary,
        title = {
            Text(
                tr(if (trigger == null) "settings.personas.addTrigger" else "common.edit"),
                style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold),
                color = theme.textPrimary,
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                listOf(
                    Triple("settings.personas.prefix", prefix) { it: String -> prefix = it },
                    Triple("settings.personas.suffix", suffix) { it: String -> suffix = it },
                ).forEach { (label, value, onChange) ->
                    Box(Modifier.clip(RoundedCornerShape(WZ.Radius.md)).background(theme.fill)) {
                        FormField(value, onChange, tr(label), plain = true)
                    }
                }
                ToggleRow(tr("settings.personas.keepTrigger"), keep, { keep = it }, note = tr("settings.personas.keepTriggerNote"))
            }
        },
        confirmButton = {
            TextButton(enabled = valid, onClick = {
                onSave(PersonaTrigger(prefix.ifEmpty { null }, suffix.ifEmpty { null }, keep))
                onDismiss()
            }) {
                Text(
                    tr(if (trigger == null) "common.add" else "common.done"),
                    Modifier.alpha(if (valid) 1f else WZ.Opacity.disabled),
                    color = theme.accent,
                    style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(tr("common.cancel"), color = theme.accent, style = wizardFont(WZ.FontSize.lg))
            }
        },
    )
}

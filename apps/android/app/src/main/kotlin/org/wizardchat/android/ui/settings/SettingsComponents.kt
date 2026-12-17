package org.wizardchat.android.ui.settings

import org.wizardchat.android.ui.WizardSwitch
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.TextButton
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

/** The message of an error */
internal val Throwable.text: String get() = message ?: toString()

/** A settings sub-page: an inline title bar with a back button over a grouped, scrolling form */
@Composable
internal fun SettingsPage(
    title: String,
    onBack: (() -> Unit)?,
    onDone: (() -> Unit)? = null,
    pinned: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(theme.groupedBackground)) {
        if (onDone != null) {
            // In a sheet: no status bar to pad, Done at the end
            SheetTopBar(title, leading = { CloseButton(onDone) })
        } else {
            WizardTopBar(title, onBack = onBack, background = theme.groupedBackground)
        }
        pinned?.invoke()
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState()),
        ) {
            content()
            Spacer(Modifier.height(LocalBottomBarInset.current + WZ.Space.space8))
        }
    }
}

/** A titled group of rows, separated with SettingsDivider */
@Composable
internal fun SettingsSection(
    title: String? = null,
    note: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    GroupedSection(header = title, footer = note) {
        Column(Modifier.fillMaxWidth(), content = content)
    }
}

/** A free-form row inside a section, padded like a list row */
@Composable
internal fun SettingsItem(
    modifier: Modifier = Modifier,
    verticalArrangement: Arrangement.Vertical = Arrangement.spacedBy(WZ.Space.space4),
    horizontalAlignment: Alignment.Horizontal = Alignment.Start,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalArrangement = verticalArrangement,
        horizontalAlignment = horizontalAlignment,
        content = content,
    )
}

/** Loose content in a form, in a card of its own */
@Composable
internal fun SettingsCard(content: @Composable ColumnScope.() -> Unit) {
    SettingsSection { SettingsItem(content = content) }
}

@Composable
internal fun SettingsDivider() = RowDivider()

@Composable
private fun RowLabel(label: String, note: String?, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
        Text(label, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
        if (note != null) Text(note, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
    }
}

@Composable
private fun RowFrame(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .then(if (onClick != null) Modifier.clickable(enabled = enabled, onClick = onClick) else Modifier)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)
            .alpha(if (enabled) 1f else 0.5f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        content = content,
    )
}

@Composable
internal fun ToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    note: String? = null,
    disabled: Boolean = false,
) {
    RowFrame(onClick = { onCheckedChange(!checked) }, enabled = !disabled) {
        RowLabel(label, note, Modifier.weight(1f))
        WizardSwitch(checked, onCheckedChange, enabled = !disabled)
    }
}

@Composable
internal fun ActionRow(
    title: String,
    icon: String? = null,
    destructive: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val color = if (destructive) theme.danger else theme.textPrimary
    RowFrame(onClick = onClick, enabled = enabled) {
        if (icon != null) PhIcon(icon, size = WZ.SizeIcon.md, tint = if (destructive) theme.danger else theme.textSecondary)
        Text(title, Modifier.weight(1f), style = wizardFont(WZ.FontSize.lg), color = color)
    }
}

@Composable
internal fun EditRow(label: String, value: String, enabled: Boolean = true, onClick: () -> Unit) {
    RowFrame(onClick = onClick, enabled = enabled) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(label, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
            Text(
                value.ifEmpty { tr("common.notSet") },
                style = wizardFont(WZ.FontSize.sm),
                color = if (value.isEmpty()) theme.textDisabled else theme.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun ValueRow(label: String, value: @Composable RowScope.() -> Unit) {
    RowFrame {
        RowLabel(label, null, Modifier.weight(1f))
        value()
    }
}

@Composable
internal fun CheckRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    RowFrame(
        Modifier.semantics { selected = checked; role = Role.Checkbox },
        onClick = { onCheckedChange(!checked) },
    ) {
        RowLabel(label, null, Modifier.weight(1f))
        Checkbox(checked, onCheckedChange = null, colors = CheckboxDefaults.colors(checkedColor = theme.accent, uncheckedColor = theme.textMuted, checkmarkColor = theme.textOnAccent))
    }
}

@Composable
internal fun <T> PickerRow(
    label: String,
    selection: T,
    options: List<Pair<T, String>>,
    onSelect: (T) -> Unit,
    note: String? = null,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    RowFrame(onClick = { open = true }, enabled = enabled) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(label, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
            Text(
                options.firstOrNull { it.first == selection }?.second ?: "",
                style = wizardFont(WZ.FontSize.md),
                color = theme.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            containerColor = theme.bgTertiary,
            title = { Text(label, style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
            text = {
                Column(Modifier.selectableGroup()) {
                    if (note != null) {
                        Text(
                            note,
                            Modifier.padding(bottom = WZ.Space.space4),
                            style = wizardFont(WZ.FontSize.md),
                            color = theme.textMuted,
                        )
                    }
                    options.forEach { (value, title) ->
                        val checked = value == selection
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = WZ.Space.space11)
                                .clip(RoundedCornerShape(WZ.Radius.md))
                                .selectable(checked, role = Role.RadioButton) {
                                    open = false
                                    if (!checked) onSelect(value)
                                },
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                        ) {
                            RadioButton(
                                checked,
                                onClick = null,
                                colors = RadioButtonDefaults.colors(selectedColor = theme.accent, unselectedColor = theme.textMuted),
                            )
                            Text(title, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { open = false }) {
                    Text(tr("common.cancel"), color = theme.accent, style = wizardFont(WZ.FontSize.lg))
                }
            },
        )
    }
}

/** A value with copy (and reveal, for secrets) buttons */
@Composable
internal fun CopyRow(label: String, value: String, secret: Boolean = false) {
    var revealed by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        Text(label, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5)) {
            Text(
                if (secret && !revealed) "•".repeat(24) else value,
                Modifier.weight(1f),
                style = TextStyle(fontSize = WZ.FontSize.md, fontFamily = FontFamily.Monospace),
                color = theme.textPrimary,
                maxLines = if (secret && revealed) Int.MAX_VALUE else 1,
                overflow = if (secret && revealed) TextOverflow.Clip else TextOverflow.MiddleEllipsis,
            )
            if (secret) {
                IconAction(
                    if (revealed) "eye-slash" else "eye",
                    if (revealed) tr("common.hide") else tr("common.show"),
                ) { revealed = !revealed }
            }
            IconAction(
                if (copied) "check" else "copy",
                tr("common.copy"),
                weight = if (copied) PhWeight.bold else PhWeight.regular,
            ) {
                copyToClipboard(value)
                copied = true
            }
        }
    }
}

@Composable
internal fun IconAction(
    icon: String,
    label: String,
    weight: PhWeight = PhWeight.regular,
    tint: Color = theme.control,
    onClick: () -> Unit,
) {
    Box(
        Modifier.size(WZ.Space.space9).clip(CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, weight, size = WZ.SizeIcon.sm, tint = tint, contentDescription = label)
    }
}

/** An error (or success) line under a section */
@Composable
internal fun StatusText(text: String, isError: Boolean = true) {
    Text(
        text,
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6 + WZ.Space.space5, vertical = WZ.Space.space3),
        style = wizardFont(WZ.FontSize.sm),
        color = if (isError) theme.error else theme.success,
    )
}

/** A primary or secondary capsule button with an icon */
@Composable
internal fun LabelButton(
    text: String,
    icon: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    enabled: Boolean = true,
    color: Color? = null,
) {
    val background = if (primary) color ?: theme.accent else theme.fill
    val content = if (primary) theme.textOnAccent else color ?: theme.control
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .alpha(if (enabled) 1f else 0.4f)
            .clip(CircleShape)
            .background(background)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = WZ.Space.space5),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icon != null) {
            PhIcon(icon, size = WZ.SizeIcon.md, tint = content)
            Spacer(Modifier.width(WZ.Space.space4))
        }
        Text(text, style = wizardFont(WZ.FontSize.lg, if (primary) FontWeight.SemiBold else FontWeight.Medium), color = content, maxLines = 1)
    }
}

/** A filled red button for destructive confirmations (deactivate, remove session) */
@Composable
internal fun DangerButton(text: String, onClick: () -> Unit, enabled: Boolean = true) {
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space10)
            .alpha(if (enabled) 1f else 0.4f)
            .clip(RoundedCornerShape(WZ.Radius.md))
            .background(theme.danger)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textOnAccent)
    }
}


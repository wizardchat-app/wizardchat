package org.wizardchat.android.ui.settings

import android.text.format.DateUtils
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.selection.SelectionContainer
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
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.accountManagementUrl
import org.wizardchat.android.matrix.canLinkDevices
import org.wizardchat.android.matrix.deleteDevices
import org.wizardchat.android.matrix.deviceId
import org.wizardchat.android.matrix.enableRecovery
import org.wizardchat.android.matrix.isOAuthAccount
import org.wizardchat.android.matrix.recover
import org.wizardchat.android.matrix.resetRecoveryKey
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.login.LinkDeviceSheet
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.DeviceInfo
import org.wizardchat.tokens.WZ
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.activity.compose.BackHandler

private val DeviceInfo.name: String? get() = displayName

/** Devices, verification and the recovery key */
@Composable
internal fun SessionsSettings(onBack: (() -> Unit)?, onDone: (() -> Unit)? = null) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var devices by remember { mutableStateOf(listOf<DeviceInfo>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var showRecoveryKeyEntry by remember { mutableStateOf(false) }
    var verification by remember { mutableStateOf<VerificationModel?>(null) }
    var newRecoveryKey by remember { mutableStateOf<String?>(null) }
    var removing by remember { mutableStateOf<DeviceInfo?>(null) }
    var detail by remember { mutableStateOf<String?>(null) }
    var canLinkDevices by remember { mutableStateOf(false) }
    var linkingDevice by remember { mutableStateOf(false) }
    val isVerified = session.encryption?.deviceVerified == true
    val recoveryDisabled = session.encryption?.recovery == "disabled"

    suspend fun reload() {
        loading = true
        try {
            devices = session.requireClient.devices().sortedByDescending { it.lastSeenTs ?: Long.MIN_VALUE }
            error = null
        } catch (failure: Exception) {
            error = L10n.format("settings.sessions.loadSessionsFailed", failure.text)
        } finally {
            loading = false
        }
    }

    fun rename(device: DeviceInfo, name: String) {
        scope.launch {
            try {
                session.requireClient.renameDevice(device.deviceId, name)
                reload()
            } catch (failure: Exception) {
                error = L10n.format("settings.sessions.renameSessionFailed", failure.text)
            }
        }
    }

    fun setUpRecovery(reset: Boolean) = scope.launch {
        try {
            newRecoveryKey = if (reset) session.resetRecoveryKey() else session.enableRecovery()
        } catch (failure: Exception) {
            error = L10n.format("settings.keyBackup.setupFailed", failure.text)
        }
    }

    LaunchedEffect(Unit) {
        reload()
        canLinkDevices = session.canLinkDevices()
    }

    val current = devices.firstOrNull { it.deviceId == session.deviceId }
    val others = devices.filter { it.deviceId != session.deviceId }
    val shown = devices.firstOrNull { it.deviceId == detail }
    BackHandler(enabled = shown != null) { detail = null }

    if (shown != null) {
        val isCurrent = shown.deviceId == session.deviceId
        DeviceDetailPage(
            shown,
            verified = if (isCurrent) isVerified else shown.isVerified,
            isCurrent = isCurrent,
            onBack = { detail = null },
            onRename = ::rename,
            onVerify = { verification = VerificationModel(VerificationModel.Start.Device(it.deviceId)) },
            onRemove = { removing = it },
        )
    } else {
        SettingsPage(tr("settings.sessions.title"), onBack, onDone) {
            SettingsSection(tr("settings.sessions.currentDevice"), if (isVerified) null else tr("settings.encryption.enterRecoveryKeyNote")) {
                if (current != null) {
                    DeviceSummaryRow(current, isVerified) { detail = current.deviceId }
                    SettingsDivider()
                } else if (loading) {
                    SettingsItem(horizontalAlignment = Alignment.CenterHorizontally) { Spinner() }
                    SettingsDivider()
                }
                if (!isVerified) {
                    ActionRow(tr("settings.encryption.verifyWithDevice"), "devices") { verification = VerificationModel(VerificationModel.Start.OwnDevice) }
                    if (!recoveryDisabled) SettingsDivider()
                }
                if (recoveryDisabled) {
                    if (isVerified) ActionRow(tr("settings.encryption.setUpRecoveryKey"), "key") { setUpRecovery(reset = false) }
                } else {
                    ActionRow(tr("settings.keyBackup.enterRecoveryKeyTitle"), "lock-open") { showRecoveryKeyEntry = true }
                }
            }
            if (canLinkDevices && isVerified) {
                SettingsSection {
                    ActionRow(tr("auth.qr.linkTitle"), "qr-code") { linkingDevice = true }
                }
            }
            SettingsSection(tr("settings.sessions.yourDevices"), tr("settings.sessions.devicesDescription")) {
                if (others.isEmpty() && !loading) {
                    SettingsItem { Text(tr("settings.sessions.noSessionsFound"), style = wizardFont(WZ.FontSize.lg), color = theme.textMuted) }
                }
                others.forEachIndexed { index, device ->
                    if (index > 0) SettingsDivider()
                    DeviceSummaryRow(device, device.isVerified) { detail = device.deviceId }
                }
            }
            error?.let { StatusText(it) }
        }
    }

    if (showRecoveryKeyEntry) RecoveryKeyEntrySheet { showRecoveryKeyEntry = false }
    if (linkingDevice) {
        LinkDeviceSheet {
            linkingDevice = false
            scope.launch { reload() }
        }
    }
    verification?.let { model ->
        VerificationSheet(model) {
            verification = null
            scope.launch { reload() }
        }
    }
    removing?.let { device ->
        RemoveDeviceSheet(device, onRemoved = {
            reload()
            detail = null
        }) { removing = null }
    }
    newRecoveryKey?.let { key ->
        AlertDialog(
            onDismissRequest = { newRecoveryKey = null },
            containerColor = theme.bgTertiary,
            title = { Text(tr("settings.encryption.setUpRecoveryKey"), style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
            text = {
                SelectionContainer {
                    Text(tr("settings.encryption.recoveryKeySaveHint", key), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    copyToClipboard(key)
                    newRecoveryKey = null
                }) { Text(tr("common.copy"), color = theme.control, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold)) }
            },
            dismissButton = {
                TextButton(onClick = { newRecoveryKey = null }) {
                    Text(tr("common.done"), color = theme.control, style = wizardFont(WZ.FontSize.lg))
                }
            },
        )
    }
}

private fun deviceIcon(device: DeviceInfo): String {
    val name = (device.name ?: "").lowercase()
    return when {
        "ios" in name || "iphone" in name || "android" in name -> "device-mobile"
        "web" in name || "browser" in name -> "globe-simple"
        else -> "desktop"
    }
}

private fun lastSeen(device: DeviceInfo): String? = device.lastSeenTs?.let {
    DateUtils.getRelativeTimeSpanString(it, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
}

@Composable
private fun DeviceSummaryRow(device: DeviceInfo, verified: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        PhIcon(deviceIcon(device), size = WZ.SizeIcon.lg, tint = theme.textMuted)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(
                device.name ?: device.deviceId,
                style = wizardFont(WZ.FontSize.lg),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val status = if (verified) tr("common.verified") else tr("settings.sessions.unverified")
            val statusColor = if (verified) theme.success else theme.danger
            val muted = theme.textMuted
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = statusColor)) { append(status) }
                    lastSeen(device)?.let { withStyle(SpanStyle(color = muted)) { append(" · $it") } }
                },
                style = wizardFont(WZ.FontSize.sm),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        PhIcon("caret-right", PhWeight.bold, size = WZ.SizeIcon.xs, tint = theme.textMuted)
    }
}

@Composable
private fun DeviceDetailPage(
    device: DeviceInfo,
    verified: Boolean,
    isCurrent: Boolean,
    onBack: () -> Unit,
    onRename: (DeviceInfo, String) -> Unit,
    onVerify: (DeviceInfo) -> Unit,
    onRemove: (DeviceInfo) -> Unit,
) {
    var renaming by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    SettingsPage(device.name ?: device.deviceId, onBack) {
        SettingsSection(note = tr("settings.sessions.renameSessionHint")) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable {
                        newName = device.name ?: ""
                        renaming = true
                    }
                    .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space5),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                Text(tr("common.name"), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
                Text(
                    device.name ?: device.deviceId,
                    Modifier.weight(1f),
                    style = wizardFont(WZ.FontSize.lg),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.End,
                )
            }
        }
        SettingsSection {
            ValueRow(tr("settings.sessions.sessionId")) { DetailValue(device.deviceId) }
            device.lastSeenIp?.let {
                SettingsDivider()
                ValueRow(tr("settings.sessions.lastSeenIp")) { DetailValue(it) }
            }
            lastSeen(device)?.let {
                SettingsDivider()
                ValueRow(tr("settings.sessions.lastSeen")) { DetailValue(it) }
            }
            SettingsDivider()
            ValueRow(tr("settings.encryption.title")) {
                Text(
                    if (verified) tr("common.verified") else tr("settings.sessions.unverified"),
                    style = wizardFont(WZ.FontSize.lg),
                    color = if (verified) theme.success else theme.danger,
                )
            }
        }
        if (!isCurrent && !verified) {
            SettingsSection { ActionRow(tr("settings.sessions.verify"), "shield-check") { onVerify(device) } }
        }
        if (!isCurrent) {
            SettingsSection { ActionRow(tr("settings.sessions.removeSession"), "trash", destructive = true) { onRemove(device) } }
        }
    }
    if (renaming) {
        org.wizardchat.android.ui.people.TextFieldDialog(
            tr("common.rename"),
            newName,
            { newName = it },
            "",
            tr("common.save"),
            onConfirm = { onRename(device, newName) },
            onDismiss = { renaming = false },
        )
    }
}

@Composable
private fun DetailValue(value: String) {
    SelectionContainer { Text(value, style = wizardFont(WZ.FontSize.lg), color = theme.textMuted, maxLines = 1) }
}

/** The body of a small sheet: title bar with Cancel, then padded content */
@Composable
private fun SmallSheet(title: String, onDismiss: () -> Unit, onCancel: () -> Unit = onDismiss, content: @Composable () -> Unit) {
    WizardSheet(onDismiss) {
        SheetTopBar("", leading = { BarTextButton(tr("common.cancel"), onCancel) })
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .navigationBarsPadding()
                .padding(WZ.Space.space6),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        ) {
            Text(title, style = wizardFont(WZ.FontSize.xl, FontWeight.Bold), color = theme.textPrimary)
            content()
        }
    }
}

@Composable
private fun RemoveDeviceSheet(device: DeviceInfo, onRemoved: suspend () -> Unit, onDismiss: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    SmallSheet(tr("settings.sessions.removeSession"), onDismiss) {
        Text(tr("settings.sessions.removeConfirm", device.name ?: device.deviceId), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
        if (session.isOAuthAccount) {
            Text(tr("settings.sessions.sessionNotSupported"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            PrimaryButton(tr("settings.account.manageAccount"), {
                scope.launch {
                    session.accountManagementUrl()?.let(uriHandler::openUri)
                    onDismiss()
                }
            })
        } else {
            WizardTextField(password, { password = it }, tr("settings.sessions.passwordPlaceholder"), password = true)
            DangerButton(
                tr("settings.sessions.confirmRemove"),
                {
                    scope.launch {
                        busy = true
                        try {
                            session.deleteDevices(listOf(device.deviceId), password)
                            onRemoved()
                            onDismiss()
                        } catch (_: Exception) {
                            error = L10n.format("settings.sessions.incorrectPassword")
                        } finally {
                            busy = false
                        }
                    }
                },
                enabled = !busy && password.isNotEmpty(),
            )
        }
        error?.let { InlineStatus(it) }
    }
}

@Composable
internal fun RecoveryKeyEntrySheet(onDismiss: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    SmallSheet(tr("settings.keyBackup.enterRecoveryKeyTitle"), onDismiss) {
        Text(tr("settings.encryption.enterRecoveryKeyNote"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
        androidx.compose.material3.TextField(
            value = key,
            onValueChange = { key = it },
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text("EsTc ...", color = theme.textMuted, style = TextStyle(fontFamily = FontFamily.Monospace)) },
            textStyle = TextStyle(fontSize = WZ.FontSize.md, fontFamily = FontFamily.Monospace, color = theme.textPrimary),
            minLines = 2,
            maxLines = 4,
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                autoCorrectEnabled = false,
                capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.None,
            ),
            shape = androidx.compose.foundation.shape.RoundedCornerShape(WZ.Radius.lg),
            colors = androidx.compose.material3.TextFieldDefaults.colors(
                focusedContainerColor = theme.fill,
                unfocusedContainerColor = theme.fill,
                focusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
                unfocusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
                cursorColor = theme.control,
            ),
        )
        PrimaryButton(
            if (busy) "..." else tr("settings.keyBackup.restoreBtn"),
            {
                scope.launch {
                    busy = true
                    try {
                        if (session.recover(key)) onDismiss() else error = L10n.format("verification.session.backupOnly")
                    } catch (_: Exception) {
                        error = L10n.format("settings.encryption.wrongKey")
                    } finally {
                        busy = false
                    }
                }
            },
            enabled = !busy && key.isNotBlank(),
        )
        error?.let { InlineStatus(it) }
    }
}

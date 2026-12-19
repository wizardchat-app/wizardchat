package org.wizardchat.android.ui.settings

import org.wizardchat.android.matrix.deviceId
import org.wizardchat.android.LocalPrefs
import androidx.compose.runtime.LaunchedEffect
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.BarButton
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MatrixSession
import org.wizardchat.android.matrix.cancelIdentityReset
import org.wizardchat.android.matrix.enableRecovery
import org.wizardchat.android.matrix.resetIdentity
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.WizardError
import org.wizardchat.tokens.WZ

class EncryptionSetupState {
    var busy by mutableStateOf(false)
    var askPassword by mutableStateOf(false)
    var approvalUrl by mutableStateOf<String?>(null)
    var recoveryKey by mutableStateOf<String?>(null)
    var error by mutableStateOf<String?>(null)
    private var cancelled = false

    fun run(session: MatrixSession, scope: CoroutineScope, password: String? = null) {
        busy = true
        error = null
        cancelled = false
        scope.launch {
            try {
                session.resetIdentity(password) { url -> approvalUrl = url }
                recoveryKey = session.enableRecovery()
                session.checkIdentity()
            } catch (failure: WizardError) {
                if (failure.code == "passwordRequired") {
                    askPassword = true
                } else if (!cancelled) {
                    error = L10n.format("settings.keyBackup.setupFailed", failure.message)
                }
            } catch (failure: Exception) {
                if (!cancelled) error = L10n.format("settings.keyBackup.setupFailed", failure.message ?: failure.toString())
            } finally {
                busy = false
                approvalUrl = null
            }
        }
    }

    fun cancelApproval(session: MatrixSession, scope: CoroutineScope) {
        cancelled = true
        approvalUrl = null
        scope.launch { session.cancelIdentityReset() }
    }
}

@Composable
fun EncryptionSetupPrompts(state: EncryptionSetupState) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    if (state.askPassword) {
        var password by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { state.askPassword = false },
            containerColor = theme.bgPrimary,
            title = { Text(tr("settings.keyBackup.uiaTitle"), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                    Text(tr("settings.keyBackup.uiaDescription"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                    WizardTextField(password, { password = it }, tr("settings.keyBackup.uiaPasswordLabel"), password = true)
                }
            },
            confirmButton = {
                BarTextButton(tr("common.confirm"), {
                    state.askPassword = false
                    state.run(session, scope, password)
                }, enabled = password.isNotEmpty(), bold = true)
            },
            dismissButton = { BarTextButton(tr("common.cancel"), { state.askPassword = false }) },
        )
    }
    state.approvalUrl?.let { url ->
        AlertDialog(
            onDismissRequest = {},
            properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
            containerColor = theme.bgPrimary,
            title = { Text(tr("settings.keyBackup.uiaResetTitle"), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space5), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(tr("settings.keyBackup.uiaResetDescription"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                    Spinner()
                }
            },
            confirmButton = { BarTextButton(tr("settings.keyBackup.uiaResetCta"), { uriHandler.openUri(url) }, bold = true) },
            dismissButton = { BarTextButton(tr("common.cancel"), { state.cancelApproval(session, scope) }) },
        )
    }
}

@Composable
fun RecoveryKeyContent(recoveryKey: String, replaced: Boolean = false, modifier: Modifier = Modifier, onDone: () -> Unit) {
    val context = LocalContext.current
    var saved by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.SpaceBetween) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space6),
        ) {
            EncryptionHero(
                "key",
                tr(if (replaced) "settings.keyBackup.newRecoveryKeyGenerated" else "settings.keyBackup.yourRecoveryKey"),
                tr(if (replaced) "settings.keyBackup.oldKeyWarningBody" else "settings.keyBackup.storeKeyWarning"),
            )
            SelectionContainer {
                Text(
                    recoveryKey,
                    Modifier
                        .fillMaxWidth()
                        .background(theme.fill, RoundedCornerShape(WZ.Radius.xl))
                        .padding(WZ.Space.space6),
                    style = wizardFont(WZ.FontSize.lg).copy(fontFamily = FontFamily.Monospace, lineHeight = WZ.FontSize.lg * 1.7),
                    color = theme.textPrimary,
                    textAlign = TextAlign.Center,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                SecondaryButton(tr("common.copy"), {
                    copyToClipboard(recoveryKey)
                    saved = true
                }, Modifier.weight(1f))
                SecondaryButton(tr("common.download"), {
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, recoveryKey)
                    context.startActivity(Intent.createChooser(send, null))
                    saved = true
                }, Modifier.weight(1f))
            }
        }
        PrimaryButton(tr("settings.keyBackup.savedConfirmButton"), onDone, Modifier.padding(top = WZ.Space.space6), enabled = saved)
    }
}

@Composable
private fun EncryptionHero(icon: String, title: String, body: String) {
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Box(
            Modifier.padding(bottom = WZ.Space.space2).size(WZ.SizeAvatar.xl).background(theme.fill, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            PhIcon(icon, size = WZ.SizeIcon.xl, tint = theme.control)
        }
        Text(title, style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold), color = theme.textPrimary, textAlign = TextAlign.Center)
        Text(body, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
    }
}

@Composable
fun EncryptionSetupScreen(state: EncryptionSetupState) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    var confirmSkip by remember { mutableStateOf(false) }
    val key = state.recoveryKey
    val verifying = key == null && !session.needsEncryptionSetup
    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(
            dismissOnBackPress = false,
            dismissOnClickOutside = false,
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Column(Modifier.fillMaxSize().background(theme.bgPrimary).safeDrawingPadding()) {
            SheetTopBar(
                "",
                leading = {
                    if (verifying) BarButton("x", tr("verification.session.skip"), { confirmSkip = true }, tint = theme.textPrimary, enabled = !state.busy)
                },
                trailing = {
                    if (key == null) BarTextButton(tr("settings.account.logout"), { scope.launch { session.logout() } }, enabled = !state.busy)
                },
                color = theme.bgPrimary,
            )
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                val minHeight = maxHeight
                Column(
                    Modifier
                        .verticalScroll(rememberScrollState())
                        .widthIn(max = WZ.Size.sidebar * 2)
                        .fillMaxWidth()
                        .heightIn(min = minHeight)
                        .padding(start = WZ.Space.space7, end = WZ.Space.space7, bottom = WZ.Space.space6),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    when {
                        key != null -> RecoveryKeyContent(key, modifier = Modifier.weight(1f).padding(top = WZ.Space.space6)) { state.recoveryKey = null }
                        session.needsEncryptionSetup -> {
                            Spacer(Modifier.weight(1f))
                            EncryptionHero("lock", tr("verification.session.setupTitle"), tr("verification.session.setupBody"))
                            Spacer(Modifier.weight(1f).heightIn(min = WZ.Space.space6))
                            PrimaryButton(tr("verification.session.setupButton"), { state.run(session, scope) }, loading = state.busy, enabled = !state.busy)
                        }
                        else -> VerifyContent(state)
                    }
                    state.error?.let { StatusText(it) }
                }
            }
        }
        EncryptionSetupPrompts(state)
        if (confirmSkip) {
            ConfirmDialog(
                tr("verification.session.skipConfirmTitle"),
                tr("verification.session.skipConfirm"),
                { prefs.verifySkippedDevice = session.deviceId ?: "" },
                { confirmSkip = false },
                message = tr("verification.session.skipConfirmBody"),
            )
        }
    }
}

@Composable
private fun ColumnScope.VerifyContent(state: EncryptionSetupState) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var hasOtherVerifiedSession by remember { mutableStateOf(false) }
    var verification by remember { mutableStateOf<VerificationModel?>(null) }
    var showRecoveryKeyEntry by remember { mutableStateOf(false) }
    var confirmReset by remember { mutableStateOf(false) }
    val recovery = session.encryption?.recovery
    val hasRecoveryKey = recovery == "enabled" || recovery == "incomplete"
    val cannotVerify = !hasOtherVerifiedSession && !hasRecoveryKey

    LaunchedEffect(Unit) {
        val devices = runCatching { session.requireClient.devices() }.getOrNull() ?: return@LaunchedEffect
        hasOtherVerifiedSession = devices.any { !it.isCurrent && it.crossSignedByOwner }
    }

    Spacer(Modifier.weight(1f))
    EncryptionHero(
        "shield-check",
        tr("verification.session.title"),
        tr(if (cannotVerify) "verification.session.noWayToVerify" else "verification.session.body"),
    )
    Spacer(Modifier.weight(1f).heightIn(min = WZ.Space.space6))
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        when {
            cannotVerify -> PrimaryButton(tr("verification.session.resetAndSetUp"), { state.run(session, scope) }, loading = state.busy, enabled = !state.busy)
            else -> {
                if (hasOtherVerifiedSession) {
                    PrimaryButton(tr("verification.session.useOtherDevice"), { verification = VerificationModel(VerificationModel.Start.OwnDevice) }, enabled = !state.busy)
                }
                if (hasRecoveryKey) {
                    if (hasOtherVerifiedSession) {
                        SecondaryButton(tr("verification.session.useRecoveryKey"), { showRecoveryKeyEntry = true })
                    } else {
                        PrimaryButton(tr("verification.session.useRecoveryKey"), { showRecoveryKeyEntry = true }, enabled = !state.busy)
                    }
                }
                TextButton(onClick = { confirmReset = true }, enabled = !state.busy) {
                    Text(tr("verification.session.reset"), style = wizardFont(WZ.FontSize.md, FontWeight.Medium), color = theme.danger)
                }
            }
        }
    }

    if (showRecoveryKeyEntry) RecoveryKeyEntrySheet { showRecoveryKeyEntry = false }
    verification?.let { model -> VerificationSheet(model) { verification = null } }
    if (confirmReset) {
        ConfirmDialog(
            tr("verification.setupOverwritesTitle"),
            tr("settings.encryption.resetButton"),
            { state.run(session, scope) },
            { confirmReset = false },
            message = tr("verification.setupOverwritesConfirm"),
        )
    }
}

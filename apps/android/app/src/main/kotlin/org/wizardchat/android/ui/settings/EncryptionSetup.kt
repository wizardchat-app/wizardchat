package org.wizardchat.android.ui.settings

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.MatrixSession
import org.wizardchat.android.matrix.SetupStage
import org.wizardchat.android.matrix.cancelIdentityReset
import org.wizardchat.android.matrix.enableRecovery
import org.wizardchat.android.matrix.hasEncryptionIdentity
import org.wizardchat.android.matrix.resetIdentity
import org.wizardchat.android.matrix.resetRecoveryKey
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.people.TextFieldDialog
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
    /** The setup page is showing the steps to a new key */
    var makingKey by mutableStateOf(false)
        private set
    /** The account already has encryption the user may still want to keep */
    var existing by mutableStateOf(false)
        private set
    var replacing = false
        private set
    private var cancelled = false
    // Making a key outlives the page that asked for it
    private val keyScope = MainScope()

    /**
     * Makes the account's keys, or only a new recovery key if the last one was never saved.
     * Existing encryption is only replaced with `replace`.
     */
    fun makeKey(session: MatrixSession, replace: Boolean = false) {
        if (busy) return
        makingKey = true
        replacing = replace
        existing = false
        busy = true
        error = null
        keyScope.launch {
            try {
                val client = session.requireClient
                val hasIdentity = session.hasEncryptionIdentity()
                    ?: throw WizardError("connection", L10n.format("common.connectionFailed"))
                val status = client.encryptionStatus()
                if (!replace && hasIdentity) {
                    if (status.deviceVerified && (session.setupStage == SetupStage.key || status.recovery == "disabled")) {
                        recoveryKey = if (status.recovery == "disabled") session.enableRecovery() else session.resetRecoveryKey()
                    } else {
                        makingKey = false
                        session.checkIdentity()
                    }
                    busy = false
                    return@launch
                }
                val hadEncryption = hasIdentity || status.recovery != "disabled" || client.keyBackupExistsOnServer()
                if (hadEncryption && !replace) {
                    existing = true
                    busy = false
                    return@launch
                }
                if (!hadEncryption) {
                    val context = WizardApplication.instance
                    WhatsNew.latest(context)?.let { WhatsNew.markSeen(context, it) }
                }
                if (session.setupStage != null) session.updateSetupStage(SetupStage.key)
                run(session, keyScope)
            } catch (failure: Exception) {
                error = L10n.format("common.error", failure.message ?: failure.toString())
                busy = false
            }
        }
    }

    fun finish(session: MatrixSession) {
        if (session.setupStage != null) session.updateSetupStage(SetupStage.settings)
        stop()
    }

    fun stop() {
        recoveryKey = null
        makingKey = false
        error = null
    }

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
                } else if (failure.code == "invalidCredentials") {
                    error = L10n.format("auth.errors.credentials")
                } else if (!cancelled) {
                    error = L10n.format("common.error", failure.message)
                }
            } catch (failure: Exception) {
                if (!cancelled) error = L10n.format("common.error", failure.message ?: failure.toString())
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
        TextFieldDialog(
            title = tr("setup.passwordTitle"),
            value = password,
            onValueChange = { password = it },
            placeholder = tr("auth.password"),
            confirmLabel = tr("common.confirm"),
            onConfirm = { state.run(session, scope, password) },
            onDismiss = { state.askPassword = false },
            confirmEnabled = password.isNotEmpty(),
            message = tr("setup.passwordText", session.userId.orEmpty().substringAfter(':')),
            password = true,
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
            RecoveryKeyBox(recoveryKey) { saved = true }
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

/** The key with ways to save it */
@Composable
internal fun RecoveryKeyBox(recoveryKey: String, onSaved: () -> Unit) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space6)) {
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
                onSaved()
            }, Modifier.weight(1f))
            SecondaryButton(tr("common.download"), {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, recoveryKey)
                context.startActivity(Intent.createChooser(send, null))
                onSaved()
            }, Modifier.weight(1f))
        }
    }
}

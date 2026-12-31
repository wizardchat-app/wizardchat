package org.wizardchat.android.ui.setup

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.wizardchat.android.matrix.newClientSecret
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.tr
import org.wizardchat.core.WizardClient
import org.wizardchat.core.WizardError

/** Asks for the account's email address, then for the new password once the emailed link was opened */
@Composable
internal fun ResetPasswordScreen(server: String, onBack: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val secret = remember { newClientSecret() }
    var sid by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableLongStateOf(0) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun run(errcode: String, explanation: String, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                action()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                error = if (failure is WizardError && failure.errcode == errcode) {
                    L10n.format(explanation)
                } else {
                    L10n.format("common.error", failure.message ?: failure.toString())
                }
            } finally {
                busy = false
            }
        }
    }

    fun sendLink() {
        if (email.isBlank()) return
        attempt += 1
        run("M_UNRECOGNIZED", "auth.resetNotSupported") {
            sid = WizardClient.requestPasswordReset(server, email.trim(), secret, attempt)
        }
    }

    fun savePassword() {
        val sid = sid ?: return
        if (password.length < MIN_PASSWORD_LENGTH) return
        run("M_UNAUTHORIZED", "auth.resetClickLinkFirst") {
            WizardClient.resetPassword(server, password, secret, sid, logoutDevices = true)
            onDone()
        }
    }

    if (sid == null) {
        SetupPage(
            0,
            tr("auth.resetTitle"),
            tr("auth.resetEmailPrompt"),
            onBack = onBack,
            actions = { PrimaryButton(tr("auth.resetSendCode"), ::sendLink, enabled = !busy && email.isNotBlank(), loading = busy) },
        ) {
            WizardTextField(email, { email = it }, tr("auth.emailPlaceholder"), keyboardType = KeyboardType.Email, onSubmit = ::sendLink)
            error?.let { SetupError(it) }
        }
    } else {
        SetupPage(
            0,
            tr("auth.resetComplete"),
            tr("auth.resetLinkSent"),
            onBack = onBack,
            actions = {
                PrimaryButton(tr("auth.resetComplete"), ::savePassword, enabled = !busy && password.length >= MIN_PASSWORD_LENGTH, loading = busy)
            },
        ) {
            WizardTextField(password, { password = it }, tr("auth.password"), password = true, onSubmit = ::savePassword)
            if (password.isNotEmpty() && password.length < MIN_PASSWORD_LENGTH) SetupError(tr("auth.passwordTooShort"))
            error?.let { SetupError(it) }
        }
    }
}

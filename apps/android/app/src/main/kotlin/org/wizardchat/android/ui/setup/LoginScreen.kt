package org.wizardchat.android.ui.setup

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.wizardchat.android.BrowserLogin
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.LineDivider
import org.wizardchat.android.ui.Note
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.login.QrSignInSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.IdentityProvider
import org.wizardchat.core.RegistrationInfo
import org.wizardchat.core.ServerInfo
import org.wizardchat.core.WizardClient
import org.wizardchat.core.WizardError
import org.wizardchat.tokens.WZ

internal enum class LoginMode { Login, Register }
private enum class UsernameState { Idle, Checking, Available, Taken, Reserved, Invalid }

internal const val MIN_PASSWORD_LENGTH = 8
private const val SERVER_LIST_URL = "https://servers.joinmatrix.org"
private val LOCALPART = Regex("^[a-z0-9._=\\-/+]+$")

/**
 * Sign in or create an account. Asks the server what it supports first and only offers that: the
 * server's own page (OIDC), a password form, or single sign-on.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun LoginScreen(
    mode: LoginMode,
    server: String,
    onServer: (String) -> Unit,
    username: String,
    onUsername: (String) -> Unit,
    passwordWasReset: Boolean,
    onSwitch: () -> Unit,
    onForgotPassword: (server: String) -> Unit,
    onBack: () -> Unit,
) {
    val session = LocalSession.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var info by remember { mutableStateOf<ServerInfo?>(null) }
    var registration by remember { mutableStateOf<RegistrationInfo?>(null) }
    var registrationRateLimited by remember { mutableStateOf(false) }
    var unreachable by remember { mutableStateOf(false) }
    var checking by remember { mutableStateOf(false) }
    var password by remember { mutableStateOf("") }
    var usernameState by remember { mutableStateOf(UsernameState.Idle) }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var showQrSignIn by remember { mutableStateOf(false) }

    val address = server.trim()
    val serverName = runCatching { android.net.Uri.parse(if ("://" in address) address else "https://$address").host }.getOrNull().orEmpty()

    fun message(error: Throwable): String = when {
        error is WizardError && error.code == "invalidCredentials" -> L10n.format("auth.errors.credentials")
        error is WizardError && error.code == "homeserver" -> L10n.format("auth.errors.homeserver", address)
        error is WizardError -> L10n.format("common.error", error.message)
        else -> L10n.format("common.error", error.message ?: error.toString())
    }

    fun signInWithBrowser(sso: IdentityProvider? = null, createAccount: Boolean = false) = scope.launch {
        busy = true
        errorMessage = null
        try {
            val url = session.startBrowserLogin(address, sso, createAccount)
            val callback = BrowserLogin.open(context, url)
            if (callback == null) session.cancelBrowserLogin() else session.finishBrowserLogin(callback.toString())
        } catch (error: Exception) {
            session.cancelBrowserLogin()
            errorMessage = message(error)
        } finally {
            busy = false
        }
    }

    fun logInWithPassword() = scope.launch {
        if (username.isEmpty() || password.isEmpty()) {
            errorMessage = L10n.format("auth.fillAllFields")
            return@launch
        }
        busy = true
        errorMessage = null
        try {
            session.login(address, username, password)
        } catch (error: Exception) {
            errorMessage = message(error)
        } finally {
            busy = false
        }
    }

    val usernameError = usernameState in listOf(UsernameState.Taken, UsernameState.Reserved, UsernameState.Invalid)
    val canRegister = username.isNotEmpty() && password.length >= MIN_PASSWORD_LENGTH && !usernameError && usernameState != UsernameState.Checking

    fun register() = scope.launch {
        if (!canRegister) return@launch
        // Only flows without extra steps (dummy, terms) can be completed here
        val flows = registration?.flows.orEmpty()
        val supported = { stage: String -> stage == "m.login.dummy" || stage == "m.login.terms" }
        if (flows.isNotEmpty() && flows.none { flow -> flow.all(supported) }) {
            errorMessage = L10n.format("auth.additionalVerification", flows.joinToString(", ") { it.joinToString(" -> ") })
            return@launch
        }
        busy = true
        errorMessage = null
        try {
            session.register(address, username, password)
        } catch (error: WizardError) {
            errorMessage = when (error.errcode) {
                "M_USER_IN_USE" -> L10n.format("auth.usernameTaken")
                "M_INVALID_USERNAME" -> L10n.format("auth.invalidUsername")
                "M_EXCLUSIVE" -> L10n.format("auth.usernameReserved")
                "M_WEAK_PASSWORD" -> L10n.format("auth.weakPassword", error.message)
                else -> L10n.format("common.error", error.message)
            }
        } catch (error: Exception) {
            errorMessage = L10n.format("common.error", error.message ?: "")
        } finally {
            busy = false
        }
    }

    LaunchedEffect(address) {
        info = null
        registration = null
        registrationRateLimited = false
        unreachable = false
        errorMessage = null
        if (serverName.isEmpty()) return@LaunchedEffect
        checking = true
        try {
            delay(400)
            val discovered = session.discover(address)
            try {
                registration = WizardClient.registrationInfo(discovered.homeserverUrl)
            } catch (error: WizardError) {
                registrationRateLimited = error.errcode == "M_LIMIT_EXCEEDED"
            } catch (_: Exception) {
            }
            info = discovered
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (_: Exception) {
            unreachable = true
        } finally {
            checking = false
        }
    }

    LaunchedEffect(address, username, mode, registration?.enabled) {
        if (mode != LoginMode.Register || username.isEmpty() || registration?.enabled != true) {
            usernameState = UsernameState.Idle
            return@LaunchedEffect
        }
        if (!LOCALPART.matches(username)) {
            usernameState = UsernameState.Invalid
            return@LaunchedEffect
        }
        usernameState = UsernameState.Checking
        delay(500)
        usernameState = try {
            if (WizardClient.usernameAvailable(address, username)) UsernameState.Available else UsernameState.Taken
        } catch (error: WizardError) {
            when (error.errcode) {
                "M_USER_IN_USE" -> UsernameState.Taken
                "M_INVALID_USERNAME" -> UsernameState.Invalid
                "M_EXCLUSIVE" -> UsernameState.Reserved
                else -> UsernameState.Idle
            }
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (_: Exception) {
            UsernameState.Idle
        }
    }

    val discovered = info
    val registersWithPassword = discovered?.oauth == false && registration?.enabled == true
    SetupPage(
        0,
        tr(if (mode == LoginMode.Login) "auth.login" else "setup.registerTitle"),
        onBack = onBack,
        actions = {
            when {
                discovered == null -> Unit
                discovered.oauth -> {
                    PrimaryButton(
                        tr("setup.continueOn", serverName),
                        { signInWithBrowser(createAccount = mode == LoginMode.Register) },
                        enabled = !busy,
                        loading = busy,
                    )
                    if (mode == LoginMode.Login && discovered.qrLogin) {
                        SecondaryButton(tr("auth.qr.signInTitle"), { showQrSignIn = true }, enabled = !busy)
                    }
                }
                mode == LoginMode.Login && discovered.password -> PrimaryButton(
                    tr("auth.login"),
                    { logInWithPassword() },
                    enabled = !busy && username.isNotEmpty() && password.isNotEmpty(),
                    loading = busy,
                )
                mode == LoginMode.Register && registersWithPassword ->
                    PrimaryButton(tr("auth.registerSubmit"), { register() }, enabled = !busy && canRegister, loading = busy)
            }
            // Leaves room for the fields above the keyboard
            if (!WindowInsets.isImeVisible) {
                Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                    Text(tr(if (mode == LoginMode.Login) "auth.noAccount" else "auth.haveAccount"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
                    Text(
                        tr(if (mode == LoginMode.Login) "auth.registerSubmit" else "auth.login"),
                        Modifier.clickable(enabled = !busy, onClick = onSwitch),
                        style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                        color = theme.control,
                    )
                }
            }
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space5)) {
            ServerField(server, onServer, enabled = !busy)
            if (mode == LoginMode.Register) {
                val uriHandler = LocalUriHandler.current
                Text(
                    tr("auth.whichServer"),
                    Modifier.clickable { uriHandler.openUri(SERVER_LIST_URL) },
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.linkColor,
                )
            }
            when {
                checking -> SetupWaiting(tr("auth.checkingServer"))
                unreachable -> SetupError(tr("auth.serverUnreachable"))
                discovered == null || discovered.oauth -> Unit
                mode == LoginMode.Login -> {
                    if (discovered.password) {
                        WizardTextField(username, onUsername, tr("auth.username"), enabled = !busy)
                        WizardTextField(password, { password = it }, tr("auth.password"), password = true, enabled = !busy, onSubmit = { logInWithPassword() })
                        Text(
                            tr("auth.forgotPassword"),
                            Modifier.clickable(enabled = !busy) { onForgotPassword(discovered.homeserverUrl) },
                            style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
                            color = theme.control,
                        )
                    }
                    SsoButtons(discovered, afterPassword = discovered.password, busy) { signInWithBrowser(sso = it) }
                    if (!discovered.password && discovered.sso.isEmpty()) Note(tr("auth.noLoginMethod"))
                }
                else -> {
                    if (registersWithPassword) {
                        WizardTextField(username, onUsername, tr("auth.username"), enabled = !busy)
                        usernameHint(usernameState, username, serverName)?.let { hint ->
                            Text(hint, style = wizardFont(WZ.FontSize.sm), color = if (usernameError) theme.error else theme.textMuted)
                        }
                        WizardTextField(password, { password = it }, tr("auth.password"), password = true, enabled = !busy, onSubmit = { register() })
                        if (password.isNotEmpty() && password.length < MIN_PASSWORD_LENGTH) SetupError(tr("auth.passwordTooShort"))
                    }
                    SsoButtons(discovered, afterPassword = registersWithPassword, busy) { signInWithBrowser(sso = it) }
                    if (!registersWithPassword && discovered.sso.isEmpty()) {
                        Note(tr(if (registrationRateLimited) "auth.registrationRateLimited" else "auth.registrationUnavailable"))
                    }
                }
            }
            val failure = errorMessage
            if (failure != null) {
                SetupError(failure)
            } else if (passwordWasReset && mode == LoginMode.Login) {
                Text(tr("auth.resetSuccess"), style = wizardFont(WZ.FontSize.sm), color = theme.success)
            }
        }
    }
    if (showQrSignIn && discovered != null) QrSignInSheet(discovered.homeserverUrl) { showQrSignIn = false }
}

@Composable
private fun SsoButtons(info: ServerInfo, afterPassword: Boolean, busy: Boolean, onClick: (IdentityProvider) -> Unit) {
    if (info.sso.isEmpty()) return
    if (afterPassword) LineDivider(tr("common.or"))
    info.sso.forEach { provider ->
        SecondaryButton(
            if (provider.id == null) tr("common.continueWithSso") else tr("auth.continueWithIdp", provider.name),
            { onClick(provider) },
            enabled = !busy,
        )
    }
}

@Composable
private fun usernameHint(state: UsernameState, username: String, serverName: String): String? {
    if (username.isEmpty() || serverName.isEmpty()) return null
    val fullId = "@$username:$serverName"
    return when (state) {
        UsernameState.Taken -> tr("auth.usernameTaken")
        UsernameState.Reserved -> tr("auth.usernameReserved")
        UsernameState.Invalid -> tr("auth.usernameInvalidChars")
        UsernameState.Available -> tr("auth.usernameAvailable", fullId)
        UsernameState.Checking -> tr("auth.usernameChecking", fullId)
        UsernameState.Idle -> tr("auth.usernameHint", fullId)
    }
}

package org.wizardchat.android.ui.setup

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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.PredictiveBackStack
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.WizardLogo
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.people.PickItem
import org.wizardchat.android.ui.people.PickMenu
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

private sealed interface WelcomePage {
    data object Login : WelcomePage
    data object Register : WelcomePage
    data class ResetPassword(val server: String) : WelcomePage
}

/** The first page without an account, or when adding another one */
@Composable
fun WelcomeScreen(onCancel: (() -> Unit)? = null) {
    var pages by remember { mutableStateOf(emptyList<WelcomePage>()) }
    var server by remember { mutableStateOf(ACCOUNT_PROVIDERS[0]) }
    var username by remember { mutableStateOf("") }
    var passwordWasReset by remember { mutableStateOf(false) }
    val back = { pages = pages.dropLast(1) }

    PredictiveBackStack(pages, back, "welcome") { stack ->
        when (val page = stack.lastOrNull()) {
            null -> Welcome(onCancel, { pages = listOf(WelcomePage.Register) }, { pages = listOf(WelcomePage.Login) })
            WelcomePage.Login, WelcomePage.Register -> LoginScreen(
                mode = if (page == WelcomePage.Login) LoginMode.Login else LoginMode.Register,
                server = server,
                onServer = { server = it },
                username = username,
                onUsername = { username = it },
                passwordWasReset = passwordWasReset,
                onSwitch = { pages = listOf(if (page == WelcomePage.Login) WelcomePage.Register else WelcomePage.Login) },
                onForgotPassword = { pages = pages + WelcomePage.ResetPassword(it) },
                onBack = back,
            )
            is WelcomePage.ResetPassword -> ResetPasswordScreen(page.server, back) {
                passwordWasReset = true
                back()
            }
        }
    }
}

@Composable
private fun Welcome(onCancel: (() -> Unit)?, onRegister: () -> Unit, onLogin: () -> Unit) {
    Column(
        Modifier.fillMaxSize().background(theme.bgPrimary).safeDrawingPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
            if (onCancel != null) BarButton("x", tr("common.cancel"), onCancel, tint = theme.textPrimary)
        }
        Column(
            Modifier
                .weight(1f)
                .widthIn(max = WZ.SizeDialog.md)
                .fillMaxWidth()
                .padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space5),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        ) {
            Spacer(Modifier.weight(1f))
            WizardLogo(WZ.SizeAvatar.xxl)
            Text(
                tr("auth.title"),
                Modifier.semantics { heading() },
                style = wizardFont(WZ.FontSize.display, FontWeight.Bold),
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
            )
            Text(tr("auth.tagline"), style = wizardFont(WZ.FontSize.lg), color = theme.textMuted, textAlign = TextAlign.Center)
            Spacer(Modifier.weight(1f))
            PrimaryButton(tr("auth.registerSubmit"), onRegister)
            SecondaryButton(tr("auth.login"), onLogin)
        }
    }
}

private val ACCOUNT_PROVIDERS = listOf("matrix.org", "mozilla.org", "unredacted.org")

/** Free text with a menu of well-known account providers */
@Composable
internal fun ServerField(server: String, onServer: (String) -> Unit, enabled: Boolean) {
    var open by remember { mutableStateOf(false) }
    WizardTextField(
        server,
        onServer,
        tr("auth.serverUrl"),
        keyboardType = KeyboardType.Uri,
        enabled = enabled,
        label = tr("setup.server"),
        trailingIcon = {
            Box {
                BarButton("caret-down", tr("setup.showServers"), { open = true }, tint = theme.textMuted, size = WZ.SizeIcon.sm, enabled = enabled)
                PickMenu(open, { open = false }, ACCOUNT_PROVIDERS.map { name -> PickItem(name, checked = name == server) { onServer(name) } })
            }
        },
    )
}

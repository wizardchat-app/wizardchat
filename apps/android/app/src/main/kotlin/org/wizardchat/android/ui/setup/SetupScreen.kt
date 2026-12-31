package org.wizardchat.android.ui.setup

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MatrixSession
import org.wizardchat.android.matrix.NavigationStyle
import org.wizardchat.android.matrix.SetupStage
import org.wizardchat.android.matrix.deviceId
import org.wizardchat.android.matrix.recover
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PredictiveBackStack
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.SecondaryButton
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.settings.AppLayoutPreview
import org.wizardchat.android.ui.settings.EncryptionSetupPrompts
import org.wizardchat.android.ui.settings.EncryptionSetupState
import org.wizardchat.android.ui.settings.RecoveryKeyBox
import org.wizardchat.android.ui.settings.ToggleRow
import org.wizardchat.android.ui.settings.VerificationEmojiGrid
import org.wizardchat.android.ui.settings.VerificationModel
import org.wizardchat.android.ui.settings.VerificationRequests
import org.wizardchat.android.ui.settings.VerificationSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.SyncedSettings
import org.wizardchat.tokens.WZ

private sealed interface Page {
    data object OtherDevice : Page
    data object RecoveryKey : Page
    data object Look : Page
}

private enum class Step { Checking, Key, Confirm, Settings }

/** The setup of an account that just signed in, before the app opens */
@Composable
fun AccountSetup(state: EncryptionSetupState) {
    val session = LocalSession.current
    LaunchedEffect(session.client) { session.client?.let(VerificationRequests.shared::start) }
    DisposableEffect(Unit) { onDispose { VerificationRequests.shared.stop() } }
    SetupScreen(state)
    VerificationRequests.shared.presented?.let { model ->
        VerificationSheet(model) { VerificationRequests.shared.presented = null }
    }
}

/**
 * Encryption and settings of an account on this device. After signing in the app waits behind it;
 * when an open app loses its encryption setup, it covers the app.
 */
@Composable
fun SetupScreen(state: EncryptionSetupState) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val step = when {
        state.makingKey -> Step.Key
        !session.identityChecked -> Step.Checking
        session.needsVerification && prefs.verifySkippedDevice != session.deviceId -> Step.Confirm
        session.needsEncryptionSetup || (session.setupStage == SetupStage.key && !session.needsVerification) -> Step.Key
        // Covering an open app there is nothing left to do, and the cover is closing
        else -> if (session.setupStage == null) Step.Checking else Step.Settings
    }
    var pages by remember(step) { mutableStateOf(emptyList<Page>()) }
    var hasOtherDevice by remember { mutableStateOf<Boolean?>(null) }
    var sync by remember { mutableStateOf(true) }
    var hasSettings by remember { mutableStateOf<Boolean?>(null) }
    val back = { pages = pages.dropLast(1) }

    LaunchedEffect(step) {
        when (step) {
            Step.Confirm -> {
                val devices = runCatching { session.requireClient.devices() }.getOrNull()
                hasOtherDevice = devices?.any { !it.isCurrent && it.crossSignedByOwner } ?: false
            }
            Step.Settings -> {
                // Once encryption is done, only the settings are left if the app is reopened
                if (session.setupStage == SetupStage.start) session.updateSetupStage(SetupStage.settings)
                val client = session.client ?: return@LaunchedEffect
                sync = runCatching { client.settingsSyncEnabled() }.getOrDefault(true)
                // Unknown counts as existing, so nobody's settings are replaced by accident
                hasSettings = runCatching { client.syncedSettings() != SyncedSettings() }.getOrDefault(true)
            }
            Step.Checking, Step.Key -> Unit
        }
    }
    LaunchedEffect(step) { if (step == Step.Key && !state.makingKey) state.makeKey(session) }

    PredictiveBackStack(pages, back, "setup") { stack ->
        when (stack.lastOrNull()) {
            Page.OtherDevice -> CompareDevicesPage(back)
            Page.RecoveryKey -> EnterRecoveryKeyPage(back)
            Page.Look -> LookPage(sync, hasSettings ?: true, back)
            null -> when (step) {
                Step.Checking -> SetupPage(1, tr("setup.checkingTitle"), icon = "shield-check", trailing = { AccountMenu(state) }) {
                    SetupWaiting(tr("common.loading"))
                }
                Step.Key -> RecoveryKeyPage(state)
                Step.Confirm -> ConfirmDevicePage(state, hasOtherDevice) {
                    keepExistingKey(session)
                    pages = listOf(it)
                }
                Step.Settings -> SyncPage(state, sync, { sync = it }, loading = hasSettings == null) { pages = listOf(Page.Look) }
            }
        }
    }
    EncryptionSetupPrompts(state)
}

// Confirming with an existing key makes the one that was being made obsolete. Only the user's choice counts:
// right after a restart the new keys can look unconfirmed for a moment
private fun keepExistingKey(session: MatrixSession) {
    if (session.setupStage == SetupStage.key) session.updateSetupStage(SetupStage.start)
}

@Composable
private fun AccountMenu(state: EncryptionSetupState) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var open by remember { mutableStateOf(false) }
    BarButton("user-circle", tr("settings.account.title"), { open = true }, tint = theme.textPrimary, enabled = !state.busy)
    if (open) {
        WizardActionSheet(
            { open = false },
            listOf(MenuItem(tr("settings.account.logout"), "sign-out", destructive = true) { scope.launch { session.logout() } }),
            header = {
                Text(
                    session.userId ?: "",
                    Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space4),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                )
            },
        )
    }
}

/** Makes the account's encryption keys and shows the recovery key until it is saved */
@Composable
private fun RecoveryKeyPage(state: EncryptionSetupState) {
    val session = LocalSession.current
    var saved by remember { mutableStateOf(false) }
    val key = state.recoveryKey
    val menu: @Composable () -> Unit = { AccountMenu(state) }
    when {
        key != null -> SetupPage(
            1,
            tr("setup.saveKeyTitle"),
            tr("setup.saveKeyText"),
            icon = "key",
            trailing = { menu() },
            actions = { PrimaryButton(tr("setup.keySaved"), { state.finish(session) }, enabled = saved) },
        ) {
            RecoveryKeyBox(key) { saved = true }
        }
        state.existing -> SetupPage(
            1,
            tr("setup.startOverTitle"),
            tr("setup.startOverText"),
            icon = "key",
            trailing = { menu() },
            actions = { SecondaryButton(tr("setup.startOver"), { state.makeKey(session, replace = true) }, destructive = true) },
        )
        state.busy || state.askPassword || !state.makingKey ->
            SetupPage(1, tr("verification.thisDevice.setupTitle"), icon = "key", trailing = { menu() }) { SetupWaiting(tr("setup.makingKey")) }
        else -> SetupPage(
            1,
            tr("setup.keyFailedTitle"),
            state.error,
            icon = "key",
            trailing = { menu() },
            actions = {
                PrimaryButton(tr("common.retry"), { state.makeKey(session, replace = state.replacing) })
                if (session.needsVerification) SecondaryButton(tr("common.back"), state::stop)
            },
        )
    }
}

@Composable
private fun ConfirmDevicePage(state: EncryptionSetupState, hasOtherDevice: Boolean?, open: (Page) -> Unit) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    var confirmStartOver by remember { mutableStateOf(false) }
    var confirmSkip by remember { mutableStateOf(false) }
    val recovery = session.encryption?.recovery
    val hasRecoveryKey = recovery == "enabled" || recovery == "incomplete"
    val canConfirm = hasOtherDevice != false || hasRecoveryKey

    SetupPage(
        1,
        tr("setup.confirmTitle"),
        tr(if (canConfirm) "setup.confirmText" else "verification.thisDevice.noWayToConfirm"),
        icon = "shield-check",
        trailing = { AccountMenu(state) },
        actions = {
            if (!canConfirm) PrimaryButton(tr("setup.startOver"), { confirmStartOver = true })
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = if (canConfirm) Arrangement.SpaceBetween else Arrangement.Center,
            ) {
                if (canConfirm) BarTextButton(tr("setup.cantConfirm"), { confirmStartOver = true })
                BarTextButton(tr("verification.thisDevice.skip"), { confirmSkip = true })
            }
        },
    ) {
        if (hasOtherDevice == null) {
            SetupWaiting(tr("common.loading"))
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                if (hasOtherDevice) {
                    SetupOption("devices", tr("verification.thisDevice.useOtherDevice"), tr("setup.otherDeviceHint")) { open(Page.OtherDevice) }
                }
                if (hasRecoveryKey) {
                    SetupOption("key", tr("verification.thisDevice.useRecoveryKey"), tr("setup.recoveryKeyHint")) { open(Page.RecoveryKey) }
                }
            }
        }
    }
    if (confirmStartOver) {
        ConfirmDialog(
            tr("setup.startOverTitle"),
            tr("setup.startOver"),
            { state.makeKey(session, replace = true) },
            { confirmStartOver = false },
            message = tr("setup.startOverText"),
        )
    }
    if (confirmSkip) {
        ConfirmDialog(
            tr("verification.thisDevice.skipConfirmTitle"),
            tr("verification.thisDevice.skipConfirm"),
            {
                keepExistingKey(session)
                prefs.verifySkippedDevice = session.deviceId ?: ""
            },
            { confirmSkip = false },
            message = tr("verification.thisDevice.skipConfirmBody"),
        )
    }
}

@Composable
private fun CompareDevicesPage(onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var model by remember { mutableStateOf(VerificationModel(VerificationModel.Start.OwnDevice)) }
    var confirmed by remember(model) { mutableStateOf(false) }
    LaunchedEffect(model) { model.begin(session.client, scope) }
    DisposableEffect(model) { onDispose { MainScope().launch { model.cancel() } } }

    val step = model.step
    when {
        step is VerificationModel.Step.Failed || step == VerificationModel.Step.Cancelled -> SetupPage(
            1,
            tr("verification.cancelled"),
            (step as? VerificationModel.Step.Failed)?.message ?: tr("verification.cancelledNote"),
            icon = "devices",
            onBack = onBack,
            actions = { PrimaryButton(tr("common.retry"), { model = VerificationModel(VerificationModel.Start.OwnDevice) }) },
        )
        confirmed || step == VerificationModel.Step.Done -> SetupPage(1, tr("setup.almostDone"), icon = "shield-check", onBack = onBack) {
            SetupWaiting(tr("setup.waitingForOtherDevice"))
        }
        step is VerificationModel.Step.Compare -> SetupPage(
            1,
            tr("setup.compareTitle"),
            tr("verification.compareEmojis"),
            onBack = onBack,
            actions = {
                PrimaryButton(tr("verification.theyMatch"), {
                    confirmed = true
                    scope.launch { model.confirm(true) }
                })
                SecondaryButton(tr("verification.theyDontMatch"), { scope.launch { model.confirm(false) } })
            },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space6)) { VerificationEmojiGrid(step.emojis) }
        }
        else -> SetupPage(1, tr("setup.otherDeviceTitle"), tr("verification.otherDeviceHint"), icon = "devices", onBack = onBack) {
            SetupWaiting(tr("verification.waitingForOtherDevice"))
        }
    }
}

@Composable
private fun EnterRecoveryKeyPage(onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val focus = remember { FocusRequester() }
    var key by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val monospace = TextStyle(fontSize = WZ.FontSize.lg, fontFamily = FontFamily.Monospace)

    fun submit() = scope.launch {
        busy = true
        error = null
        try {
            if (!session.recover(key)) error = L10n.format("verification.thisDevice.noIdentityBackup")
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            error = L10n.format("settings.encryption.wrongKey")
        } finally {
            busy = false
        }
    }

    LaunchedEffect(Unit) { focus.requestFocus() }
    SetupPage(
        1,
        tr("settings.keyBackup.enterRecoveryKeyTitle"),
        tr("setup.recoveryKeyHint"),
        onBack = onBack,
        actions = { PrimaryButton(tr("common.confirm"), { submit() }, enabled = !busy && key.isNotBlank(), loading = busy) },
    ) {
        val label = tr("settings.encryption.recoveryKey")
        TextField(
            value = key,
            onValueChange = {
                key = it
                error = null
            },
            modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = label },
            placeholder = { Text("EsTq XofW VuGm Tele ...", color = theme.textMuted, style = monospace) },
            textStyle = monospace.copy(color = theme.textPrimary),
            minLines = 2,
            maxLines = 4,
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, capitalization = KeyboardCapitalization.None),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = theme.fill,
                unfocusedContainerColor = theme.fill,
                focusedIndicatorColor = theme.control,
                unfocusedIndicatorColor = theme.textMuted,
                cursorColor = theme.control,
            ),
        )
        error?.let { SetupError(it) }
    }
}

@Composable
private fun SyncPage(state: EncryptionSetupState, sync: Boolean, onSync: (Boolean) -> Unit, loading: Boolean, onContinue: () -> Unit) {
    SetupPage(
        2,
        tr("setup.stepSettings"),
        icon = "sliders",
        trailing = { AccountMenu(state) },
        actions = { PrimaryButton(tr("common.continue"), onContinue, enabled = !loading) },
    ) {
        if (loading) {
            SetupWaiting(tr("common.loading"))
        } else {
            Box(Modifier.clip(RoundedCornerShape(WZ.Radius.xl)).background(theme.fill)) {
                ToggleRow(tr("settings.privacy.syncSettings"), sync, onSync)
            }
        }
    }
}

enum class SetupLayout(val label: String, val showRoomAvatars: Boolean, val mergeHomeAndDms: Boolean, val navigation: NavigationStyle) {
    Default("setup.layoutDefault", showRoomAvatars = true, mergeHomeAndDms = false, NavigationStyle.tabs),
    Community("setup.layoutCommunity", showRoomAvatars = false, mergeHomeAndDms = true, NavigationStyle.sidebar),
}

@Composable
private fun LookPage(sync: Boolean, hasSettings: Boolean, onBack: () -> Unit) {
    val session = LocalSession.current
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    // None keeps the settings the account already has
    var layout by remember { mutableStateOf(if (hasSettings) null else SetupLayout.Default) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun save() = scope.launch {
        val client = session.client ?: return@launch
        val chosen = layout
        saving = true
        error = null
        try {
            client.setSettingsSyncEnabled(sync)
            if (chosen != null) {
                client.updateSyncedSettings(
                    SyncedSettings(
                        showRoomAvatars = chosen.showRoomAvatars,
                        mergeHomeAndDms = chosen.mergeHomeAndDms,
                        navigation = chosen.navigation.name,
                    ),
                )
                prefs.showRoomAvatars = chosen.showRoomAvatars
                prefs.mergeHomeAndDms = chosen.mergeHomeAndDms
                prefs.navigation = chosen.navigation
            }
            session.updateSetupStage(null)
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = L10n.format("common.error", failure.message ?: failure.toString())
            saving = false
        }
    }

    SetupPage(
        2,
        tr("setup.settingsTitle"),
        tr("setup.settingsText"),
        onBack = onBack,
        actions = { PrimaryButton(tr("common.continue"), { save() }, enabled = !saving, loading = saving) },
    ) {
        if (hasSettings) KeepOrSwitch(layout, sync) { layout = it } else LayoutCards(layout) { layout = it }
        error?.let { SetupError(it) }
    }
}

@Composable
private fun LayoutCards(selected: SetupLayout?, onSelect: (SetupLayout) -> Unit) {
    val shape = RoundedCornerShape(WZ.Radius.xl)
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5)) {
        SetupLayout.entries.forEach { layout ->
            val active = layout == selected
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(shape)
                    .background(theme.fill)
                    .border(if (active) WZ.BorderWidth.thick else WZ.BorderWidth.thin, if (active) theme.accent else theme.border, shape)
                    .selectable(active, role = Role.RadioButton) { onSelect(layout) },
            ) {
                LayoutPreview(layout, Modifier.weight(1f))
                Text(
                    tr(layout.label),
                    Modifier.fillMaxWidth().padding(WZ.Space.space5),
                    style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                    color = theme.textPrimary,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** The app's own room list, scaled down */
@Composable
private fun LayoutPreview(layout: SetupLayout, modifier: Modifier = Modifier) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density * PREVIEW_SCALE, 1f)) {
        AppLayoutPreview(layout, modifier.fillMaxSize().clearAndSetSemantics {})
    }
}

private const val PREVIEW_SCALE = 0.5f

@Composable
private fun ColumnScope.KeepOrSwitch(layout: SetupLayout?, sync: Boolean, onSelect: (SetupLayout?) -> Unit) {
    SetupOption("sliders", tr("setup.keepSettings"), tr("setup.keepSettingsHint"), selected = layout == null) { onSelect(null) }
    Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        Text(tr("setup.otherLayout"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        SegmentedPicker(SetupLayout.entries.map { it to tr(it.label) }, layout, { onSelect(it) }, Modifier.fillMaxWidth())
        if (layout != null && sync) Text(tr("setup.layoutOtherDevices"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
    }
}

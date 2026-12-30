package org.wizardchat.android.ui.settings

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.PredictiveBackStack
import androidx.compose.runtime.LaunchedEffect
import org.wizardchat.android.matrix.SessionStore
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.login.LoginScreen
import org.wizardchat.android.ui.room.FullScreenDialog
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

/** The settings pages */
internal enum class SettingsPageId(val titleKey: String, val icon: String) {
    profile("settings.profile.title", "user-circle"),
    account("settings.account.title", "user"),
    privacy("settings.privacy.title", "shield"),
    emojis("settings.emojisStickers.title", "smiley-sticker"),
    soundboard("call.soundboard.title", "vinyl-record"),
    personas("settings.personas.title", "mask-happy"),
    notifications("settings.notifications.title", "bell"),
    voiceVideo("settings.voiceVideo.title", "microphone"),
    appearance("settings.appearance.title", "palette"),
    accessibility("settings.accessibility.title", "person-simple-circle"),
    language("settings.language.title", "globe-simple"),
    sessions("settings.sessions.title", "devices"),
    encryption("settings.encryption.title", "lock-key"),
    developer("developer.title", "wrench"),
    about("settings.about.title", "info"),
    accounts("settings.accounts.switch", "users"),
    chatAppearance("settings.appearance.chat", "chat-text"),
    appLayout("settings.appearance.appLayout", "squares-four"),
    soundCredits("settings.about.sounds", "music-note"),
}

private val stackSaver = Saver<List<SettingsPageId>, ArrayList<String>>(
    save = { ArrayList(it.map(SettingsPageId::name)) },
    restore = { saved -> saved.mapNotNull { name -> SettingsPageId.entries.firstOrNull { it.name == name } } },
)

/**
 * The You tab: the profile, the settings pages and signing out. Pages push inside the tab; outside
 * the tab (`isTab = false`) a Done button calls `onDismiss`.
 */
@Composable
internal fun SettingsScreen(isTab: Boolean, onDismiss: (() -> Unit)? = null, start: SettingsPageId? = null) {
    // Saveable so a language switch (which recreates the activity) stays on its page
    var stack by rememberSaveable(stateSaver = stackSaver) { mutableStateOf(listOfNotNull(start)) }
    HoldsLayout()
    val pop = { stack = stack.dropLast(1) }

    PredictiveBackStack(stack, pop, "settings") { path ->
        when (path.lastOrNull()) {
            null -> SettingsRoot(isTab, onDismiss) { if (stack.lastOrNull() != it) stack = stack + it }
            SettingsPageId.profile -> ProfileSettings(pop)
            SettingsPageId.account -> AccountSettings(pop) { stack = stack + SettingsPageId.accounts }
            SettingsPageId.privacy -> PrivacySettings(pop)
            SettingsPageId.emojis -> EmojisSettings(pop)
            SettingsPageId.soundboard -> org.wizardchat.android.ui.voice.SoundboardSettings(pop)
            SettingsPageId.personas -> PersonasSettings(pop)
            SettingsPageId.notifications -> NotificationSettingsPage(pop)
            SettingsPageId.voiceVideo -> VoiceVideoSettings(pop)
            SettingsPageId.appearance -> AppearanceSettings(pop) { stack = stack + it }
            SettingsPageId.accessibility -> AccessibilitySettings(pop)
            SettingsPageId.language -> LanguageSettings(pop)
            SettingsPageId.sessions -> SessionsSettings(pop)
            SettingsPageId.encryption -> EncryptionSettings(pop)
            SettingsPageId.developer -> DeveloperSettings(pop)
            SettingsPageId.about -> AboutSettings(pop) { stack = stack + it }
            SettingsPageId.accounts -> AccountsPage(pop)
            SettingsPageId.chatAppearance -> ChatAppearanceSettings(pop)
            SettingsPageId.appLayout -> AppLayoutSettings(pop)
            SettingsPageId.soundCredits -> SoundCreditsSettings(pop)
        }
    }
}

@Composable
private fun SettingsRoot(isTab: Boolean, onDismiss: (() -> Unit)?, open: (SettingsPageId) -> Unit) {
    val session = LocalSession.current
    var search by remember { mutableStateOf("") }
    val scroll = rememberScrollState()
    Column(Modifier.fillMaxSize().background(theme.groupedBackground)) {
        WizardTopBar(tr("common.settings"), large = true, collapsed = scroll.value > 0, background = theme.groupedBackground) {
            if (!isTab && onDismiss != null) CloseButton(onDismiss)
        }
        WizardSearchField(
            search,
            { search = it },
            tr("settings.search"),
            Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2),
        )
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll)) {
            val query = search.trim()
            if (query.isNotEmpty()) {
                val matches = SettingsPageId.entries.filter { L10n.format(it.titleKey).contains(query, ignoreCase = true) }
                if (matches.isEmpty()) {
                    Text(tr("nav.noMatches"), Modifier.fillMaxWidth().padding(WZ.Space.space9), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                } else {
                    PageRows(matches, open)
                }
            } else {
            SettingsSection {
                val name = session.displayName ?: session.userId ?: ""
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { open(SettingsPageId.profile) }
                        .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4 + WZ.Space.space2),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                ) {
                    Avatar(name, session.avatarUrl, size = WZ.SizeAvatar.lg, presenceOf = session.userId, id = session.userId)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
                        Text(
                            name,
                            style = wizardFont(WZ.FontSize.xxl, FontWeight.SemiBold),
                            color = theme.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        session.customStatus?.text?.let {
                            Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.textSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            PageRows(listOf(SettingsPageId.account, SettingsPageId.privacy, SettingsPageId.notifications, SettingsPageId.emojis, SettingsPageId.soundboard, SettingsPageId.personas), open)
            PageRows(listOf(SettingsPageId.voiceVideo, SettingsPageId.appearance, SettingsPageId.accessibility, SettingsPageId.language), open)
            PageRows(listOf(SettingsPageId.sessions, SettingsPageId.encryption, SettingsPageId.developer, SettingsPageId.about), open)
            }
            Spacer(Modifier.height(LocalBottomBarInset.current + WZ.Space.space8))
        }
    }
}

@Composable
fun AddAccountScreen() {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val close = {
        session.isAddingAccount = false
        scope.launch { session.cancelBrowserLogin() }
        Unit
    }
    FullScreenDialog(close) {
        Column(Modifier.fillMaxSize().background(theme.bgPrimary)) {
            WizardTopBar(tr("auth.addAccountTitle"), onBack = close)
            Box(Modifier.weight(1f)) { LoginScreen() }
        }
    }
}

@Composable
private fun PageRows(pages: List<SettingsPageId>, open: (SettingsPageId) -> Unit) {
    SettingsSection {
        pages.forEachIndexed { index, page ->
            if (index > 0) SettingsDivider()
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = WZ.Space.space11)
                    .clickable { open(page) }
                    .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                PhIcon(page.icon, size = WZ.SizeIcon.md, tint = theme.textMuted)
                Row(
                    Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                ) {
                    Text(tr(page.titleKey), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
                    if (page == SettingsPageId.personas) {
                        Text(
                            tr("common.beta"),
                            Modifier
                                .clip(CircleShape)
                                .background(theme.accent.copy(alpha = 0.15f))
                                .padding(horizontal = WZ.Space.space3, vertical = WZ.Space.space1),
                            style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold),
                            color = theme.accent,
                        )
                    }
                }
            }
        }
    }
}

/** Sessions and verification in a sheet, opened from the verification banner */
@Composable
fun InterfaceSettingsSheet(onDismiss: () -> Unit) {
    WizardSheet(onDismiss) {
        Box(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            CompositionLocalProvider(LocalBottomBarInset provides WZ.Space.space0) {
                HoldsLayout()
                AppLayoutSettings(onBack = null, onDone = onDismiss)
            }
        }
    }
}

@Composable
fun SessionsSheet(onDismiss: () -> Unit) {
    WizardSheet(onDismiss) {
        Box(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            CompositionLocalProvider(LocalBottomBarInset provides WZ.Space.space0) {
                SessionsSettings(onBack = null, onDone = onDismiss)
            }
        }
    }
}

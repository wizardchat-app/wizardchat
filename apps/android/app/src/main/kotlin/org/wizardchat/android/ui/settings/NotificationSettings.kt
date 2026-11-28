package org.wizardchat.android.ui.settings

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.rtc.IncomingCallNotifier
import org.wizardchat.android.push.Push
import org.wizardchat.android.push.PushProvider
import org.wizardchat.android.push.PushSetup
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.people.TextFieldDialog
import org.wizardchat.core.NotificationGroup
import org.wizardchat.core.NotificationLevel
import org.wizardchat.core.NotificationRules
import org.wizardchat.tokens.WZ

private fun notificationsAllowed(context: Context): Boolean {
    val permitted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    return permitted && NotificationManagerCompat.from(context).areNotificationsEnabled()
}

/** Device notification switches and the account's push rules */
@Composable
internal fun NotificationSettingsPage(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    val session = LocalSession.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var rules by remember { mutableStateOf<NotificationRules?>(null) }
    var busy by remember { mutableStateOf(false) }
    var keyword by remember { mutableStateOf("") }
    var addingKeyword by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var bannersDenied by remember { mutableStateOf(false) }
    var pushSetup by remember { mutableStateOf(PushProvider.setup()) }
    var fullScreenDenied by remember { mutableStateOf(!IncomingCallNotifier.canUseFullScreen()) }

    LifecycleResumeEffect(Unit) {
        pushSetup = PushProvider.setup()
        fullScreenDenied = !IncomingCallNotifier.canUseFullScreen()
        val registering = if (pushSetup is PushSetup.OpenDistributor) {
            scope.launch {
                Push.register()
                delay(2_000)
                pushSetup = PushProvider.setup()
            }
        } else {
            null
        }
        onPauseOrDispose { registering?.cancel() }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        bannersDenied = !granted || !notificationsAllowed(context)
    }

    fun requestAuthorization() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationsAllowed(context)) {
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            bannersDenied = !notificationsAllowed(context)
        }
    }

    suspend fun reload() {
        try {
            rules = session.requireClient.notificationRules()
        } catch (failure: Exception) {
            error = failure.text
        }
    }

    suspend fun run(work: suspend () -> Unit) {
        busy = true
        error = null
        try {
            work()
            reload()
        } catch (failure: Exception) {
            error = failure.text
        } finally {
            busy = false
        }
    }

    fun addKeyword() {
        val word = keyword.trim()
        if (word.isEmpty()) return
        if (rules?.keywords?.contains(word) == true) {
            error = L10n.format("settings.notifications.keywordExists")
            return
        }
        keyword = ""
        scope.launch { run { session.requireClient.addNotificationKeyword(word) } }
    }

    LaunchedEffect(Unit) { reload() }

    @Composable
    fun LevelRow(label: String, group: NotificationGroup, level: NotificationLevel) {
        PickerRow(
            label,
            level,
            NotificationLevel.entries.map { it to L10n.format("settings.notifications.level.${it.name}") },
            { level -> scope.launch { run { session.requireClient.setNotificationLevel(group, level) } } },
            enabled = !busy,
        )
    }

    @Composable
    fun Unavailable() {
        SettingsItem {
            Text(tr("settings.notifications.ruleUnavailable"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
    }

    SettingsPage(tr("room.notifications.title"), onBack) {
        SettingsSection(tr("settings.notifications.deviceLabel")) {
            ToggleRow(
                tr("settings.notifications.notificationSounds"),
                prefs.notificationSounds,
                {
                    prefs.notificationSounds = it
                    if (it) requestAuthorization()
                },
                note = tr("settings.notifications.notificationSoundsNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.notifications.notificationBanners"),
                prefs.notificationBanners,
                {
                    prefs.notificationBanners = it
                    if (it) requestAuthorization()
                },
                note = tr("settings.notifications.bannerNote"),
            )
        }
        if (bannersDenied) {
            LinkRow(tr("common.settings"), tr("settings.notifications.systemDisabledAndroid")) {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runCatching { context.startActivity(intent) }
            }
        }
        if (fullScreenDenied && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            LinkRow(tr("common.settings"), tr("settings.notifications.fullScreenCallsAndroid")) {
                val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.fromParts("package", context.packageName, null))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runCatching { context.startActivity(intent) }
            }
        }
        when (val setup = pushSetup) {
            PushSetup.Ready -> {}
            PushSetup.NoDistributor -> {
                LinkRow(tr("settings.notifications.pushGetNtfy"), tr("settings.notifications.pushNoDistributor"), PushProvider::openDistributor)
            }
            is PushSetup.OpenDistributor -> {
                LinkRow(tr("settings.notifications.pushOpenApp", setup.name), tr("settings.notifications.pushOpenDistributor", setup.name), PushProvider::openDistributor)
            }
        }

        val current = rules
        if (current != null) {
            SettingsSection(tr("room.settings.permissions.groups.messages"), tr("settings.notifications.levelHint")) {
                LevelRow(tr("room.dm.directMessages"), NotificationGroup.directChats, current.directChats)
                SettingsDivider()
                LevelRow(tr("settings.notifications.rooms"), NotificationGroup.groupChats, current.groupChats)
            }
            SettingsSection(tr("settings.notifications.otherEventsLabel")) {
                current.userMentions?.let { LevelRow(tr("settings.notifications.userMention"), NotificationGroup.userMentions, it) } ?: Unavailable()
                SettingsDivider()
                current.roomMentions?.let { LevelRow(tr("settings.notifications.roomMention"), NotificationGroup.roomMentions, it) } ?: Unavailable()
            }
            SettingsSection(tr("settings.notifications.keywordsLabel"), tr("settings.notifications.keywordsNote")) {
                current.keywords.forEach { word ->
                    KeywordRow(word) { scope.launch { run { session.requireClient.removeNotificationKeyword(word) } } }
                    SettingsDivider()
                }
                ActionRow(tr("settings.notifications.addKeyword"), "plus", enabled = !busy) {
                    keyword = ""
                    addingKeyword = true
                }
            }
        } else {
            Box(Modifier.fillMaxWidth().padding(WZ.Space.space6), contentAlignment = Alignment.Center) { Spinner() }
        }
        error?.let { StatusText(it) }
    }

    if (addingKeyword) {
        TextFieldDialog(
            tr("settings.notifications.addKeyword"),
            keyword,
            { keyword = it },
            tr("settings.notifications.keywordPlaceholder"),
            tr("common.add"),
            onConfirm = ::addKeyword,
            onDismiss = { addingKeyword = false },
            confirmEnabled = keyword.isNotBlank(),
        )
    }
}

@Composable
private fun KeywordRow(word: String, onRemove: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .padding(start = WZ.Space.space5, end = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(word, Modifier.weight(1f), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
        IconButton(onClick = onRemove) { PhIcon("x", size = WZ.SizeIcon.sm, tint = theme.textMuted, contentDescription = tr("common.remove")) }
    }
}

@Composable
private fun LinkRow(text: String, note: String, onClick: () -> Unit) {
    SettingsSection(note = note) {
        ActionRow(text, "arrow-square-out", onClick = onClick)
    }
}


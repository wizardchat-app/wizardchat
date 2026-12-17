package org.wizardchat.android.ui.settings

import android.view.View
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.core.content.pm.PackageInfoCompat
import java.time.Instant
import java.util.Locale
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.AppPreferences
import org.wizardchat.android.matrix.AvatarPlaceholderStyle
import org.wizardchat.android.matrix.Density
import org.wizardchat.android.matrix.NavigationStyle
import org.wizardchat.android.matrix.LinkPreviews
import org.wizardchat.android.matrix.MediaVisibility
import org.wizardchat.android.matrix.MessageLayout
import org.wizardchat.android.matrix.TimeFormat
import org.wizardchat.android.matrix.MessageMention
import org.wizardchat.android.matrix.ReducedMotion
import org.wizardchat.android.matrix.deviceId
import org.wizardchat.android.matrix.accountDataJSON
import org.wizardchat.android.matrix.setAccountDataJSON
import org.wizardchat.android.matrix.profile
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.L10n
import org.wizardchat.core.UserProfile
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.WizardLogo
import org.wizardchat.android.ui.room.Formats
import org.wizardchat.android.ui.room.MentionColors
import org.wizardchat.android.ui.room.MessageText
import org.wizardchat.android.ui.theme.ThemeChoice
import org.wizardchat.android.ui.theme.ThemeMode
import org.wizardchat.android.ui.theme.themeOptions
import org.wizardchat.android.ui.theme.WizardTheme
import org.wizardchat.android.ui.theme.LocalRoomRoles
import org.wizardchat.android.ui.theme.SenderName
import org.wizardchat.android.matrix.RoleColorMode
import org.wizardchat.core.DefaultRole
import org.wizardchat.core.MemberRole
import org.wizardchat.core.RoomRoles
import org.wizardchat.core.UserRole
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ
import org.wizardchat.core.SoundCredit

@Composable
internal fun AppearanceSettings(onBack: (() -> Unit)?, onDone: (() -> Unit)? = null, jumpToInterface: Boolean = false) {
    val prefs = LocalPrefs.current
    val themeHasIcon = theme.custom == null && theme.id != WZ.Theme.CARBON
    val interfaceSection = remember { BringIntoViewRequester() }
    LaunchedEffect(jumpToInterface) {
        if (!jumpToInterface) return@LaunchedEffect
        delay(300)
        interfaceSection.bringIntoView()
    }

    SettingsPage(tr("settings.appearance.title"), onBack, onDone) {
        SettingsSection { ChatPreview() }

        SettingsSection {
            ThemeModeControl()
            SettingsDivider()
            ThemePicker(tr("settings.appearance.lightTheme"), dark = false)
            SettingsDivider()
            ThemePicker(tr("settings.appearance.darkTheme"), dark = true)
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.themedAppIcon"),
                themeHasIcon && prefs.themedAppIcon,
                { prefs.themedAppIcon = it },
                disabled = !themeHasIcon,
            )
        }

        SettingsSection(tr("settings.appearance.chat")) {
            PickerRow(
                tr("settings.appearance.messageLayout"),
                prefs.messageLayout,
                listOf(
                    MessageLayout.modern to tr("settings.appearance.modern"),
                    MessageLayout.classic to tr("settings.appearance.classic"),
                    MessageLayout.compact to tr("settings.appearance.compact"),
                ),
                { prefs.messageLayout = it },
            )
            SettingsDivider()
            if (prefs.messageLayout == MessageLayout.classic) {
                ToggleRow(tr("settings.appearance.alignOwnRight"), prefs.alignOwnRight, { prefs.alignOwnRight = it })
                SettingsDivider()
            }
            SettingsItem {
                Row(
                    Modifier.pointerInput(Unit) {
                        detectTapGestures(onDoubleTap = { prefs.chatFontSize = AppPreferences.DEFAULT_CHAT_FONT_SIZE })
                    },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(tr("settings.appearance.textSize"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                    Text(
                        tr("settings.appearance.textSizePx", "${prefs.chatFontSize.toInt()}"),
                        style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
                        color = theme.textMuted,
                    )
                }
                val sizes = AppPreferences.CHAT_FONT_SIZES
                Slider(
                    value = sizes.indexOf(prefs.chatFontSize).takeIf { it >= 0 }?.toFloat() ?: 2f,
                    onValueChange = { prefs.chatFontSize = sizes[Math.round(it).coerceIn(0, sizes.lastIndex)] },
                    valueRange = 0f..sizes.lastIndex.toFloat(),
                    steps = sizes.size - 2,
                    colors = SliderDefaults.colors(
                        thumbColor = theme.accent,
                        activeTrackColor = theme.accent,
                        inactiveTrackColor = theme.fill,
                        activeTickColor = theme.textOnAccent.copy(alpha = 0.5f),
                        inactiveTickColor = theme.textMuted.copy(alpha = 0.5f),
                    ),
                )
            }
            SettingsDivider()
            PickerRow(tr("settings.appearance.density"), prefs.chatDensity, densityOptions(), { prefs.chatDensity = it })
            SettingsDivider()
            PickerRow(
                tr("settings.appearance.roleColors"),
                prefs.roleColors,
                listOf(
                    RoleColorMode.names to tr("settings.appearance.roleColorsNames"),
                    RoleColorMode.dot to tr("settings.appearance.roleColorsDot"),
                    RoleColorMode.user to tr("settings.appearance.roleColorsUser"),
                    RoleColorMode.off to tr("settings.appearance.roleColorsOff"),
                ),
                { prefs.roleColors = it },
            )
            SettingsDivider()
            PickerRow(
                tr("settings.appearance.avatarPlaceholder"),
                prefs.avatarPlaceholder,
                listOf(
                    AvatarPlaceholderStyle.hat to tr("settings.appearance.avatarPlaceholderHat"),
                    AvatarPlaceholderStyle.letter to tr("settings.appearance.avatarPlaceholderLetter"),
                ),
                { prefs.avatarPlaceholder = it },
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.groupImages"),
                prefs.groupImages,
                { prefs.groupImages = it },
                note = tr("settings.appearance.groupImagesNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.largeEmoji"),
                prefs.largeEmoji,
                { prefs.largeEmoji = it },
                note = tr("settings.appearance.largeEmojiNote"),
            )
            SettingsDivider()
            ToggleRow(tr("settings.appearance.showJoinLeave"), prefs.showJoinLeave, { prefs.showJoinLeave = it })
            SettingsDivider()
            ToggleRow(tr("settings.appearance.showProfileChanges"), prefs.showProfileChanges, { prefs.showProfileChanges = it })
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.emoticonsToEmoji"),
                prefs.emoticonsToEmoji,
                { prefs.emoticonsToEmoji = it },
                note = tr("settings.appearance.emoticonsToEmojiNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.prettifyLinks"),
                prefs.prettifyLinks,
                { prefs.prettifyLinks = it },
                note = tr("settings.appearance.prettifyLinksNote"),
            )
        }

        Column(Modifier.bringIntoViewRequester(interfaceSection)) {
            SettingsSection {
                PickerRow(
                    tr("settings.appearance.uiDensity"),
                    prefs.uiDensity,
                    densityOptions(),
                    { prefs.uiDensity = it },
                    note = tr("settings.appearance.uiDensityNote"),
                )
                SettingsDivider()
                ToggleRow(tr("settings.appearance.showRoomAvatars"), prefs.showRoomAvatars, { prefs.showRoomAvatars = it })
                SettingsDivider()
                ToggleRow(tr("settings.appearance.showLastMessage"), prefs.showLastMessage, { prefs.showLastMessage = it })
                SettingsDivider()
                ToggleRow(tr("settings.appearance.mergeHomeAndDms"), prefs.mergeHomeAndDms, { prefs.mergeHomeAndDms = it })
                SettingsDivider()
                PickerRow(
                    tr("settings.appearance.navigation"),
                    prefs.navigation,
                    listOf(
                        NavigationStyle.tabs to tr("settings.appearance.navigationTabs"),
                        NavigationStyle.sidebar to tr("settings.appearance.navigationSidebar"),
                    ),
                    { prefs.navigation = it },
                )
            }
            SettingsSection(note = tr("settings.appearance.showPresenceDotsNote")) {
                ToggleRow(tr("settings.appearance.showPresenceDots"), prefs.showPresenceDots, { prefs.showPresenceDots = it })
            }
        }
    }
}

@Composable
private fun densityOptions() = listOf(
    Density.compact to tr("settings.appearance.densityCompact"),
    Density.default to tr("settings.appearance.densityDefault"),
    Density.spacious to tr("settings.appearance.densitySpacious"),
)

private fun swatch(option: WZ.Theme): Brush {
    val (first, second) = WizardTheme(option).let { it.bgSecondary to it.accent }
    return Brush.linearGradient(0f to first, 0.5f to first, 0.5f to second, 1f to second)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ThemeModeControl() {
    val prefs = LocalPrefs.current
    val modes = listOf(
        ThemeMode.system to tr("settings.appearance.themeModeSystem"),
        ThemeMode.light to tr("settings.appearance.themeModeLight"),
        ThemeMode.dark to tr("settings.appearance.themeModeDark"),
    )
    SettingsItem {
        Text(tr("settings.appearance.themeMode"), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
        SegmentedPicker(modes, prefs.themeMode, { prefs.themeMode = it }, Modifier.fillMaxWidth())
    }
}

@Composable
private fun ThemePicker(label: String, dark: Boolean) {
    val prefs = LocalPrefs.current
    val current = prefs.theme(dark)
    val customs = prefs.customThemes(dark)
    val inUse = theme.isDark == dark
    SettingsItem(Modifier.alpha(if (inUse) 1f else 0.55f)) {
        val inUseLabel = tr("settings.appearance.themeInUse")
        Text(
            label,
            style = wizardFont(WZ.FontSize.md),
            color = theme.textPrimary,
            modifier = Modifier.semantics { if (inUse) stateDescription = inUseLabel },
        )
        Row(
            Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
        ) {
            themeOptions(dark).forEach { option ->
                ThemeSwatch(swatch(option), option.label, current.custom == null && current.id == option) {
                    prefs.setChoice(ThemeChoice.Builtin(option), dark)
                }
            }
            if (customs.isNotEmpty()) {
                Box(
                    Modifier
                        .align(Alignment.CenterVertically)
                        .size(width = 1.dp, height = WZ.Space.space7)
                        .background(theme.border),
                )
            }
            customs.forEach { custom ->
                ThemeSwatch(custom.gradient, custom.name, current.custom?.id == custom.id) {
                    prefs.setChoice(ThemeChoice.Custom(custom.id), dark)
                }
            }
        }
    }
}

@Composable
private fun ThemeSwatch(fill: Brush, label: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .padding(WZ.Space.space1)
            .size(WZ.Space.space9)
            .clip(CircleShape)
            .background(fill)
            .border(if (selected) 2.5.dp else 1.dp, if (selected) theme.accent else theme.border, CircleShape)
            .clickable(onClick = onClick)
            .semantics {
                contentDescription = label
                this.selected = selected
                role = Role.RadioButton
            },
    )
}

/** Two sample messages in the current theme, text size, density and layout */
@Composable
private fun ChatPreview() {
    val session = LocalSession.current
    val now = remember { System.currentTimeMillis() }
    val ownName = session.displayName ?: session.userId ?: tr("nav.you")
    val sampleRoles = remember {
        RoomRoles(
            tags = emptyList(),
            hasEvent = false,
            canEdit = false,
            hasCreators = false,
            users = listOf(UserRole(PREVIEW_SENDER, MemberRole(level = 100, defaultRole = DefaultRole.admin, exact = true))),
            defaultRole = MemberRole(level = 0, defaultRole = DefaultRole.member, exact = true),
        )
    }
    CompositionLocalProvider(LocalRoomRoles provides sampleRoles) {
        Column(Modifier.fillMaxWidth().padding(vertical = WZ.Space.space4)) {
            PreviewMessage(
                "Merlin",
                null,
                "settings.appearance.previewOtherMessage",
                mention = mentionLabel(ownName),
                mentionsMe = true,
                isOwn = false,
                senderId = PREVIEW_SENDER,
                timestamp = now - 120_000,
            )
            PreviewMessage(
                ownName,
                session.avatarUrl,
                "settings.appearance.previewOwnMessage",
                mention = mentionLabel("Merlin"),
                mentionsMe = false,
                senderId = session.userId ?: "@you:wizardchat.org",
                isOwn = true,
                timestamp = now - 60_000,
            )
        }
    }
}

private const val PREVIEW_SENDER = "@merlin:wizardchat.org"

private fun mentionLabel(name: String) = if (name.startsWith("@")) name else "@$name"

@Composable
private fun PreviewMessage(
    sender: String,
    avatarUrl: String?,
    textKey: String,
    mention: String,
    mentionsMe: Boolean,
    isOwn: Boolean,
    senderId: String,
    timestamp: Long,
) {
    val body = tr(textKey, mention)
    val prefs = LocalPrefs.current
    val context = LocalContext.current
    val scale = prefs.chatScale
    val spacing = prefs.chatSpacing
    val isClassic = prefs.messageLayout == MessageLayout.classic
    val alignRight = isClassic && isOwn && prefs.alignOwnRight
    val bubble = if (isClassic && isOwn) theme.ownBubble else theme
    val onAccent = isClassic && isOwn && (theme.isDark || theme.hasSolidOwnBubble)
    val linkColor = bubble.linkColor
    val text = MessageText.attributed(
        body,
        prefs.prettifyLinks,
        linkColor,
        mentions = listOf(MessageMention(mention, "", isOwn = mentionsMe)),
        mentionColors = MentionColors(bubble.danger, if (onAccent) bubble.onBubblePill else bubble.accent),
        onMention = {},
        underlineLinks = onAccent,
    )
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = WZ.Space.space6)
            .padding(top = (6 * spacing).dp, bottom = (2 * spacing).dp),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        if (alignRight) {
            Spacer(Modifier.width(WZ.SizeAvatar.md))
        } else {
            Avatar(sender, avatarUrl, size = WZ.SizeAvatar.md, modifier = Modifier.padding(top = WZ.Space.space1), id = senderId)
        }
        Column(
            Modifier.weight(1f).padding(end = WZ.Space.space5),
            horizontalAlignment = if (alignRight) Alignment.End else Alignment.Start,
        ) {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                if (!alignRight) {
                    SenderName(
                        sender,
                        senderId,
                        wizardFont(WZ.FontSize.md * scale, FontWeight.SemiBold),
                        Modifier.weight(1f, fill = false),
                    )
                }
                Text(
                    Formats.time(Instant.ofEpochMilli(timestamp)),
                    style = wizardFont(WZ.FontSize.sm * scale),
                    color = theme.textMuted,
                )
            }
            Text(
                text,
                Modifier
                    .then(
                        if (isClassic) {
                            Modifier
                                .clip(RoundedCornerShape(WZ.Radius.xl))
                                .background(if (isOwn) theme.msgMineBg else theme.msgOtherBg)
                                .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)
                        } else {
                            Modifier
                        },
                    ),
                style = wizardFont(WZ.FontSize.lg * scale).copy(lineHeight = WZ.FontSize.lg * scale * 1.25f),
                color = when {
                    isClassic && isOwn && theme.isDark -> theme.textOnAccent
                    isClassic && isOwn -> theme.ownBubble.textPrimary
                    else -> theme.textPrimary
                },
            )
        }
    }
}

@Composable
internal fun AccessibilitySettings(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    SettingsPage(tr("settings.accessibility.title"), onBack) {
        SettingsSection {
            PickerRow(
                tr("settings.accessibility.reducedMotion"),
                prefs.reducedMotion,
                listOf(
                    ReducedMotion.system to tr("settings.accessibility.reducedMotionSystem"),
                    ReducedMotion.on to tr("settings.accessibility.reducedMotionOn"),
                    ReducedMotion.off to tr("settings.accessibility.reducedMotionOff"),
                ),
                { prefs.reducedMotion = it },
                note = tr("settings.accessibility.reducedMotionNote"),
            )
        }
        SettingsSection(note = tr("settings.accessibility.autoplayGifsNote")) {
            ToggleRow(tr("settings.accessibility.autoplayGifs"), prefs.autoplayGifs, { prefs.autoplayGifs = it })
        }
    }
}

@Composable
internal fun PrivacySettings(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    val session = LocalSession.current
    SettingsPage(tr("settings.privacy.title"), onBack) {
        SettingsSection(tr("settings.privacy.chat")) {
            ToggleRow(
                tr("settings.privacy.typingIndicators"),
                prefs.typingIndicators,
                { prefs.typingIndicators = it },
                note = tr("settings.privacy.typingIndicatorsNote"),
            )
            SettingsDivider()
            ToggleRow(tr("settings.privacy.sendReadReceipts"), prefs.sendReadReceipts, { prefs.sendReadReceipts = it }, note = tr("settings.privacy.readReceiptsNote"))
            SettingsDivider()
            PickerRow(
                tr("settings.privacy.linkPreviews"),
                prefs.linkPreviews,
                listOf(
                    LinkPreviews.off to tr("settings.privacy.linkPreviewsOff"),
                    LinkPreviews.unencrypted to tr("settings.privacy.linkPreviewsUnencrypted"),
                    LinkPreviews.all to tr("settings.privacy.linkPreviewsAll"),
                ),
                { prefs.linkPreviews = it },
                note = tr("settings.privacy.linkPreviewsNote"),
            )
        }
        SettingsSection(tr("settings.privacy.media")) {
            PickerRow(
                tr("settings.privacy.mediaVisibility"),
                prefs.mediaVisibility,
                listOf(
                    MediaVisibility.always to tr("settings.privacy.mediaVisibilityAlways"),
                    MediaVisibility.private to tr("settings.privacy.mediaVisibilityPrivate"),
                    MediaVisibility.never to tr("settings.privacy.mediaVisibilityNever"),
                ),
                { prefs.mediaVisibility = it },
            )
        }
        BlockInvitesSection()
        IgnoredUsersSection()
    }
}

@Composable
private fun BlockInvitesSection() {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var eventType by remember { mutableStateOf<String?>(null) }
    var blocked by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        val features = runCatching { session.client?.serverFeatures() }.getOrNull()?.unstableFeatures ?: return@LaunchedEffect
        val type = when {
            "org.matrix.msc4380.stable" in features -> "m.invite_permission_config"
            "org.matrix.msc4380" in features -> "org.matrix.msc4380.invite_permission_config"
            else -> return@LaunchedEffect
        }
        blocked = (session.accountDataJSON(type)?.get("default_action") as? JsonPrimitive)?.contentOrNull == "block"
        eventType = type
    }
    val type = eventType ?: return
    SettingsSection(note = tr("settings.privacy.blockInvitesNote")) {
        ToggleRow(tr("settings.privacy.blockInvites"), blocked, { next ->
            blocked = next
            scope.launch {
                try {
                    session.setAccountDataJSON(type, if (next) buildJsonObject { put("default_action", "block") } else JsonObject(emptyMap()))
                    error = null
                } catch (e: Exception) {
                    blocked = !next
                    error = L10n.format("settings.privacy.blockInvitesFailed", e.message ?: e.toString())
                }
            }
        })
    }
    error?.let { StatusText(it) }
}

@Composable
private fun IgnoredUsersSection() {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var ignored by remember { mutableStateOf(listOf<UserProfile>()) }
    var loaded by remember { mutableStateOf(false) }
    var unignoring by remember { mutableStateOf<UserProfile?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        val content = session.accountDataJSON("m.ignored_user_list")
        val ids = (content?.get("ignored_users") as? JsonObject)?.keys?.sorted().orEmpty()
        ignored = ids.map { id -> session.profile(id) ?: UserProfile(id, isIgnored = true) }
        loaded = true
    }
    SettingsSection(tr("settings.privacy.ignoredUsers")) {
        if (!loaded) {
            SettingsItem(horizontalAlignment = Alignment.CenterHorizontally) { Spinner() }
        } else if (ignored.isEmpty()) {
            Text(
                tr("settings.privacy.noIgnoredUsers"),
                Modifier.padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space5),
                style = wizardFont(WZ.FontSize.md),
                color = theme.textMuted,
            )
        }
        ignored.forEachIndexed { index, user ->
            if (index > 0) SettingsDivider()
            val name = user.displayName?.ifEmpty { null } ?: TimelineModel.localpart(user.userId)
            Row(
                Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            ) {
                Avatar(name, user.avatarUrl, WZ.SizeAvatar.sm, id = user.userId)
                Column(Modifier.weight(1f)) {
                    Text(name, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(user.userId, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    tr("profile.unignoreUser"),
                    Modifier.clickable { unignoring = user }.padding(WZ.Space.space2),
                    style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                    color = theme.control,
                )
            }
        }
    }
    error?.let { StatusText(it) }
    unignoring?.let { user ->
        ConfirmDialog(
            title = tr("profile.unignoreUserConfirmTitle", user.displayName?.ifEmpty { null } ?: TimelineModel.localpart(user.userId)),
            confirmLabel = tr("profile.unignoreUser"),
            onConfirm = {
                scope.launch {
                    try {
                        session.requireClient.unignoreUser(user.userId)
                        error = null
                        ignored = ignored.filter { it.userId != user.userId }
                    } catch (e: Exception) {
                        error = L10n.format("profile.ignoreFailed", e.message ?: e.toString())
                    }
                }
            },
            onDismiss = { unignoring = null },
            message = tr("profile.unignoreUserConfirmBody"),
            destructive = false,
        )
    }
}

/** The app language and time format; Android applies the language right away (per-app languages), so there's no "reopen" note */
@Composable
internal fun LanguageSettings(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    SettingsPage(tr("settings.language.title"), onBack) {
        SettingsSection {
            PickerRow(
                tr("settings.language.languageDisplay"),
                prefs.language,
                listOf("" to tr("settings.language.languageSystem")) + prefs.languages.map { it to languageLabel(it) },
                { prefs.language = it },
            )
            SettingsDivider()
            PickerRow(
                tr("settings.language.timeFormat"),
                prefs.timeFormat,
                listOf(
                    TimeFormat.automatic to tr("settings.language.timeFormatAuto"),
                    TimeFormat.twelveHour to tr("settings.language.timeFormat12h"),
                    TimeFormat.twentyFourHour to tr("settings.language.timeFormat24h"),
                ),
                { prefs.timeFormat = it },
            )
            if (LocalConfiguration.current.layoutDirection == View.LAYOUT_DIRECTION_RTL) {
                SettingsDivider()
                ToggleRow(tr("settings.language.mirrorRtl"), prefs.mirrorRtl, { prefs.mirrorRtl = it })
            }
        }
    }
}

@Composable
internal fun DeveloperSettings(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    val session = LocalSession.current
    var tokenExpanded by remember { mutableStateOf(false) }
    var showAccountData by remember { mutableStateOf(false) }
    SettingsPage(tr("developer.title"), onBack) {
        SettingsSection {
            ToggleRow(
                tr("developer.enable"),
                prefs.developerMode,
                { prefs.developerMode = it },
                note = tr("developer.enableDescription"),
            )
        }
        if (prefs.developerMode) {
            SettingsSection {
                val rotation by animateFloatAsState(if (tokenExpanded) 90f else 0f, label = "disclosure")
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = WZ.Space.space11)
                        .clickable { tokenExpanded = !tokenExpanded }
                        .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(tr("developer.accessToken"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                    Box(Modifier.rotate(rotation)) {
                        PhIcon("caret-right", org.wizardchat.android.ui.PhWeight.bold, size = WZ.SizeIcon.xs, tint = theme.control)
                    }
                }
                AnimatedVisibility(tokenExpanded) {
                    Column {
                        Row(
                            Modifier.padding(horizontal = WZ.Space.space5),
                            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
                        ) {
                            PhIcon("warning", size = WZ.SizeIcon.sm, tint = theme.warningColor)
                            Text(tr("developer.accessTokenWarning"), style = wizardFont(WZ.FontSize.sm), color = theme.warningColor)
                        }
                        CopyRow(tr("developer.accessToken"), session.client?.session?.accessToken ?: "", secret = true)
                    }
                }
                SettingsDivider()
                CopyRow(tr("developer.homeserverUrl"), session.client?.session?.homeserverUrl ?: "")
                session.deviceId?.let { deviceId ->
                    SettingsDivider()
                    CopyRow(tr("settings.sessions.deviceId"), deviceId)
                }
            }
            SettingsSection {
                Text(
                    tr("developer.accountData.title"),
                    Modifier
                        .fillMaxWidth()
                        .clickable { showAccountData = true }
                        .heightIn(min = WZ.Space.space11)
                        .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
                    style = wizardFont(WZ.FontSize.md),
                    color = theme.textPrimary,
                )
            }
        }
    }
    if (showAccountData) AccountDataSheet(onDismiss = { showAccountData = false })
}

@Composable
internal fun AboutSettings(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    val whatsNew = remember { WhatsNew.latest(context) }
    var showWhatsNew by remember { mutableStateOf(false) }
    val version = remember {
        runCatching {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            "v${info.versionName ?: "?"} (${PackageInfoCompat.getLongVersionCode(info)})"
        }.getOrDefault("v? (?)")
    }
    SettingsPage(tr("settings.about.title"), onBack) {
        SettingsSection {
            SettingsItem(horizontalAlignment = Alignment.CenterHorizontally) {
                WizardLogo(size = WZ.Space.space12)
                Text(tr("app.name"), style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold), color = theme.textPrimary)
                Text(tr("auth.tagline"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                Text(version, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
        }

        SettingsSection {
            GroupedRow(tr("settings.about.viewSourceOnGitLab"), icon = "code", iconTint = theme.textPrimary, onClick = {
                uriHandler.openUri("https://gitlab.com/wizardchat/wizardchat")
            })
            if (whatsNew != null) {
                SettingsDivider()
                GroupedRow(tr("whatsNew.title"), icon = "sparkle", iconTint = theme.textPrimary, onClick = { showWhatsNew = true })
            }
            SettingsDivider()
            GroupedRow(tr("settings.about.shareLogs"), icon = "file-text", iconTint = theme.textPrimary, onClick = {
                scope.launch { shareLogs(context) }
            })
            SettingsDivider()
            GroupedRow(tr("settings.about.privacyPolicy"), icon = "shield-check", iconTint = theme.textPrimary, onClick = {
                uriHandler.openUri("https://wizardchat.org/privacy/")
            })
        }

        SettingsSection(tr("settings.about.credits")) {
            SettingsItem { Credit("matrix-rust-sdk", "https://github.com/matrix-org/matrix-rust-sdk", tr("settings.about.creditMatrix")) }
            SettingsDivider()
            SettingsItem { Credit("Roboto", "https://fonts.google.com/specimen/Roboto", tr("settings.about.creditRoboto")) }
            SettingsDivider()
            SettingsItem { Credit("RNNoise", "https://github.com/xiph/rnnoise", tr("settings.about.creditRnnoise")) }
            SettingsDivider()
            SoundCredits()
        }
    }
    if (showWhatsNew && whatsNew != null) WhatsNewSheet(whatsNew) { showWhatsNew = false }
}

@Composable
private fun SoundCredits() {
    val client = LocalSession.current.client
    var expanded by remember { mutableStateOf(false) }
    var credits by remember { mutableStateOf<List<SoundCredit>>(emptyList()) }
    LaunchedEffect(expanded, client) {
        if (expanded && credits.isEmpty() && client != null) credits = runCatching { client.soundboardCredits() }.getOrDefault(emptyList())
    }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { expanded = !expanded }
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(tr("settings.about.sounds"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
        PhIcon("caret-down", size = WZ.SizeIcon.sm, tint = theme.textMuted, modifier = Modifier.rotate(if (expanded) 180f else 0f))
    }
    AnimatedVisibility(expanded) {
        Column {
            credits.forEach {
                SettingsDivider()
                SettingsItem { Credit(it.title, it.url, tr("settings.about.creditSound", it.author)) }
            }
        }
    }
}

@Composable
private fun Credit(name: String, url: String, text: String) {
    val accent = theme.accent
    val muted = theme.textMuted
    Text(
        buildAnnotatedString {
            withLink(LinkAnnotation.Url(url, TextLinkStyles(SpanStyle(color = accent)))) { append(name) }
            withStyle(SpanStyle(color = muted)) { append(" $text") }
        },
        style = wizardFont(WZ.FontSize.sm),
    )
}

private fun languageLabel(code: String): String {
    val locale = Locale.forLanguageTag(code)
    return locale.getDisplayName(locale).replaceFirstChar { it.titlecase(locale) }
}

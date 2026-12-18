package org.wizardchat.android.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.AppPreferences
import org.wizardchat.android.matrix.AvatarPlaceholderStyle
import org.wizardchat.android.matrix.MessageLayout
import org.wizardchat.android.matrix.NavigationStyle
import org.wizardchat.android.matrix.RoleColorMode
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

object LayoutHold {
    var held by mutableStateOf<NavigationStyle?>(null)
        private set
    private var count = 0

    fun add() {
        count += 1
    }

    fun remove() {
        count = maxOf(0, count - 1)
        if (count == 0) held = null
    }

    fun change(prefs: AppPreferences, to: NavigationStyle) {
        if (count > 0 && held == null) held = prefs.navigation
        if (held == to) held = null
        prefs.navigation = to
    }
}

@Composable
internal fun HoldsLayout() {
    DisposableEffect(Unit) {
        LayoutHold.add()
        onDispose { LayoutHold.remove() }
    }
}

@Composable
private fun PinnedPreview(content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(26.dp)
    Box(
        Modifier
            .fillMaxWidth()
            .background(theme.groupedBackground)
            .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space4),
    ) {
        Box(Modifier.fillMaxWidth().clip(shape).border(1.dp, theme.border, shape)) { content() }
    }
}

@Composable
internal fun ChatAppearanceSettings(onBack: () -> Unit) {
    val prefs = LocalPrefs.current
    SettingsPage(
        tr("settings.appearance.chat"),
        onBack,
        pinned = {
            PinnedPreview {
                Box {
                    ChatBackground(Modifier.matchParentSize())
                    ChatPreview(showcase = true)
                }
            }
        },
    ) {
        ChatBackgroundSection()

        SettingsSection(tr("settings.appearance.messages")) {
            SettingsItem {
                Text(tr("settings.appearance.messageLayout"), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                SegmentedPicker(
                    listOf(
                        MessageLayout.modern to tr("settings.appearance.modern"),
                        MessageLayout.classic to tr("settings.appearance.classic"),
                        MessageLayout.compact to tr("settings.appearance.compact"),
                    ),
                    prefs.messageLayout,
                    { prefs.messageLayout = it },
                    Modifier.fillMaxWidth(),
                )
            }
            SettingsDivider()
            if (prefs.messageLayout == MessageLayout.classic) {
                ToggleRow(tr("settings.appearance.alignOwnRight"), prefs.alignOwnRight, { prefs.alignOwnRight = it })
                SettingsDivider()
            }
            TextSizeItem()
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
        }

        SettingsSection(tr("settings.appearance.showInChat")) {
            ToggleRow(tr("settings.appearance.showJoinLeave"), prefs.showJoinLeave, { prefs.showJoinLeave = it })
            SettingsDivider()
            ToggleRow(tr("settings.appearance.showProfileChanges"), prefs.showProfileChanges, { prefs.showProfileChanges = it })
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.largeEmoji"),
                prefs.largeEmoji,
                { prefs.largeEmoji = it },
                note = tr("settings.appearance.largeEmojiNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.prettifyLinks"),
                prefs.prettifyLinks,
                { prefs.prettifyLinks = it },
                note = tr("settings.appearance.prettifyLinksNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.groupImages"),
                prefs.groupImages,
                { prefs.groupImages = it },
                note = tr("settings.appearance.groupImagesNote"),
            )
        }

        SettingsSection(note = tr("settings.appearance.emoticonsToEmojiNote")) {
            ToggleRow(tr("settings.appearance.emoticonsToEmoji"), prefs.emoticonsToEmoji, { prefs.emoticonsToEmoji = it })
        }
    }
}

@Composable
private fun TextSizeItem() {
    val prefs = LocalPrefs.current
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
}

@Composable
internal fun AppLayoutSettings(onBack: (() -> Unit)?, onDone: (() -> Unit)? = null) {
    val prefs = LocalPrefs.current
    SettingsPage(
        tr("settings.appearance.appLayout"),
        onBack,
        onDone,
        pinned = { PinnedPreview { AppLayoutPreview() } },
    ) {
        SettingsSection(tr("settings.appearance.navigation")) {
            SettingsItem {
                SegmentedPicker(
                    listOf(
                        NavigationStyle.tabs to tr("settings.appearance.navigationTabs"),
                        NavigationStyle.sidebar to tr("settings.appearance.navigationSidebar"),
                    ),
                    prefs.navigation,
                    { LayoutHold.change(prefs, it) },
                    Modifier.fillMaxWidth(),
                )
            }
            SettingsDivider()
            ToggleRow(tr("settings.appearance.mergeHomeAndDms"), prefs.mergeHomeAndDms, { prefs.mergeHomeAndDms = it })
        }

        SettingsSection(tr("settings.appearance.roomList"), note = tr("settings.appearance.uiDensityNote")) {
            ToggleRow(tr("settings.appearance.showRoomAvatars"), prefs.showRoomAvatars, { prefs.showRoomAvatars = it })
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.showLastMessage"),
                prefs.showLastMessage,
                { prefs.showLastMessage = it },
                note = tr("settings.appearance.showLastMessageNote"),
            )
            SettingsDivider()
            ToggleRow(
                tr("settings.appearance.showPresenceDots"),
                prefs.showPresenceDots,
                { prefs.showPresenceDots = it },
                note = tr("settings.appearance.showPresenceDotsNote"),
            )
            SettingsDivider()
            PickerRow(tr("settings.appearance.uiDensity"), prefs.uiDensity, densityOptions(), { prefs.uiDensity = it })
        }
    }
}

private class PreviewRoom(val id: String, val name: String, val message: String, val isDirect: Boolean = false)

@Composable
private fun AppLayoutPreview() {
    val prefs = LocalPrefs.current
    val merged = prefs.mergeHomeAndDms
    val rooms = listOf(
        PreviewRoom("preview-tower", tr("settings.appearance.previewRoomTower"), tr("settings.appearance.previewRoomTowerMessage")),
        if (merged) {
            PreviewRoom("preview-morgana", tr("settings.appearance.previewRoomMorgana"), tr("settings.appearance.previewRoomMorganaMessage"), isDirect = true)
        } else {
            PreviewRoom("preview-lab", tr("settings.appearance.previewRoomLab"), tr("settings.appearance.previewRoomLabMessage"))
        },
        PreviewRoom("preview-club", tr("settings.appearance.previewRoomClub"), tr("settings.appearance.previewRoomClubMessage")),
    )
    val list: @Composable (Modifier) -> Unit = { modifier ->
        Column(modifier.padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space3)) {
            rooms.forEach { PreviewRoomRow(it) }
        }
    }
    Box(Modifier.background(theme.bgPrimary)) {
        if (prefs.navigation == NavigationStyle.sidebar) {
            Row(Modifier.height(IntrinsicSize.Min)) {
                PreviewRail(merged)
                list(Modifier.weight(1f))
            }
        } else {
            Column {
                list(Modifier.fillMaxWidth())
                PreviewTabBar(merged)
            }
        }
    }
}

@Composable
private fun PreviewRoomRow(room: PreviewRoom) {
    val prefs = LocalPrefs.current
    val size = prefs.roomAvatarSize
    Row(
        Modifier.fillMaxWidth().padding(vertical = prefs.roomRowPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        if (!prefs.showRoomAvatars && !room.isDirect) {
            Box(Modifier.size(size).clip(CircleShape).background(theme.fill), contentAlignment = Alignment.Center) {
                PhIcon("hash-straight", PhWeight.bold, size = size * 0.45f, tint = theme.textMuted)
            }
        } else {
            Box {
                Avatar(room.name, null, size, initial = !room.isDirect, id = room.id)
                if (room.isDirect && prefs.showPresenceDots) {
                    val dot = WZ.SizeAvatar.md * 0.35f
                    Box(
                        Modifier
                            .align(Alignment.BottomEnd)
                            .offset(WZ.Space.space1, WZ.Space.space1)
                            .size(dot)
                            .clip(CircleShape)
                            .background(theme.bgPrimary)
                            .padding(2.dp)
                            .clip(CircleShape)
                            .background(theme.success),
                    )
                }
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
            Text(room.name, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (prefs.showLastMessage) {
                Text(room.message, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun PreviewTabBar(merged: Boolean) {
    val session = LocalSession.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(theme.bgSecondary)
            .padding(vertical = WZ.Space.space4),
    ) {
        PreviewTab(tr("nav.home"), selected = true) { PhIcon("house", PhWeight.fill, WZ.SizeIcon.md, tint = theme.control) }
        if (!merged) PreviewTab(tr("nav.dms")) { PhIcon("chat-circle", size = WZ.SizeIcon.md, tint = theme.textMuted) }
        PreviewTab(tr("room.settings.permissions.groups.spaces")) { PhIcon("stack", size = WZ.SizeIcon.md, tint = theme.textMuted) }
        PreviewTab(tr("nav.you")) {
            Avatar(session.displayName ?: session.userId ?: "", session.avatarUrl, WZ.SizeIcon.md, id = session.userId)
        }
    }
}

@Composable
private fun RowScope.PreviewTab(label: String, selected: Boolean = false, icon: @Composable () -> Unit) {
    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
        Box(
            Modifier
                .size(48.dp, 26.dp)
                .clip(CircleShape)
                .background(if (selected) theme.control.copy(alpha = 0.14f) else theme.bgSecondary),
            contentAlignment = Alignment.Center,
        ) { icon() }
        Text(
            label,
            style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold),
            color = if (selected) theme.control else theme.textMuted,
            maxLines = 1,
        )
    }
}

@Composable
private fun PreviewRail(merged: Boolean) {
    Column(
        Modifier
            .fillMaxHeight()
            .background(theme.bgSecondary)
            .padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space4),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PreviewRailGlyph("house", selected = true)
        if (!merged) PreviewRailGlyph("chat-circle", selected = false)
        Box(Modifier.size(WZ.Space.space9, WZ.BorderWidth.thick).clip(CircleShape).background(theme.border))
        Avatar(
            tr("settings.appearance.previewSpaceArcana"), null, WZ.SizeAvatar.md,
            cornerRadius = WZ.Radius.lg, initial = true, id = "preview-arcana",
        )
    }
}

@Composable
private fun PreviewRailGlyph(icon: String, selected: Boolean) {
    Box(
        Modifier
            .size(WZ.SizeAvatar.md)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(if (selected) theme.accent else theme.bgTertiary),
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(
            icon,
            if (selected) PhWeight.fill else PhWeight.regular,
            size = WZ.SizeIcon.lg,
            tint = if (selected) theme.textOnAccent else theme.textPrimary,
        )
    }
}

@Composable
internal fun AppLayoutThumbnail(modifier: Modifier = Modifier) {
    val sidebar = LocalPrefs.current.navigation == NavigationStyle.sidebar
    val lines: @Composable (Modifier) -> Unit = { m ->
        Column(m.padding(WZ.Space.space3), verticalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
            repeat(4) { ThumbnailLine(if (it % 2 == 0) 24.dp else 18.dp) }
        }
    }
    Box(modifier.background(theme.bgPrimary)) {
        if (sidebar) {
            Row(Modifier.fillMaxSize()) {
                Column(
                    Modifier.fillMaxHeight().width(12.dp).background(theme.bgSecondary).padding(vertical = WZ.Space.space3),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                ) {
                    Box(Modifier.size(7.dp).clip(RoundedCornerShape(2.dp)).background(theme.accent))
                    repeat(2) { Box(Modifier.size(7.dp).clip(RoundedCornerShape(2.dp)).background(theme.border)) }
                }
                lines(Modifier.weight(1f))
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                lines(Modifier.weight(1f))
                Row(
                    Modifier.fillMaxWidth().height(11.dp).background(theme.bgSecondary),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(5.dp).clip(CircleShape).background(theme.accent))
                    repeat(2) { Box(Modifier.size(5.dp).clip(CircleShape).background(theme.border)) }
                }
            }
        }
    }
}

@Composable
private fun ThumbnailLine(width: Dp) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(theme.border))
        Box(Modifier.size(width - 6.dp, 4.dp).clip(CircleShape).background(theme.border))
    }
}

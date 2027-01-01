package org.wizardchat.android.ui.people

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import org.wizardchat.android.ui.room.MediaViewerItem
import org.wizardchat.android.ui.room.MediaViewer
import org.wizardchat.android.matrix.ChatEntry
import kotlinx.serialization.json.put
import kotlinx.serialization.json.buildJsonObject
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.settings.EditBadge
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.room.MentionColors
import org.wizardchat.android.ui.room.RichBlocks
import org.wizardchat.android.ui.room.RichStyle
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.HistoryReaders
import org.wizardchat.core.RichBlock
import org.wizardchat.core.RoomDetails
import org.wizardchat.tokens.WZ

/** Edits a room's or space's name, topic and picture; nothing is saved until Save */
@Composable
internal fun RoomEditScreen(
    roomId: String,
    displayName: String,
    avatarId: String?,
    avatarUrl: String?,
    originalName: String,
    originalTopic: String,
    canEditName: Boolean,
    canEditTopic: Boolean,
    canEditAvatar: Boolean,
    onSaved: () -> Unit,
    pop: () -> Unit,
    cornerRadius: Dp? = null,
    initial: Boolean = true,
    resetAvatarConfirm: String? = null,
) {
    val context = LocalContext.current
    val client = LocalSession.current.client
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(originalName) }
    var topic by remember { mutableStateOf(originalTopic) }
    var newAvatar by remember { mutableStateOf<Pair<ByteArray, Bitmap>?>(null) }
    var removeAvatar by remember { mutableStateOf(false) }
    var confirmResetAvatar by remember { mutableStateOf(false) }
    var avatarMenu by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var previewTopic by remember { mutableStateOf(false) }
    var topicPreview by remember { mutableStateOf(emptyList<RichBlock>()) }
    val hasChanges = name != originalName || topic != originalTopic || newAvatar != null || removeAvatar

    val pickAvatar = rememberImagePicker { uri ->
        scope.launch {
            val jpeg = avatarJpeg(context, uri) ?: return@launch
            val preview = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return@launch
            newAvatar = jpeg to preview
            removeAvatar = false
        }
    }

    fun save() {
        val client = client ?: return
        scope.launch {
            saving = true
            try {
                if (name != originalName) client.setRoomName(roomId, name)
                if (topic != originalTopic) client.setRoomTopicMarkdown(roomId, topic)
                newAvatar?.let { (jpeg, _) -> client.setRoomAvatar(roomId, jpeg, "image/jpeg") }
                    ?: run { if (removeAvatar) client.removeRoomAvatar(roomId) }
                delay(500)
                onSaved()
                pop()
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                saving = false
            }
        }
    }

    LaunchedEffect(previewTopic, topic) {
        if (previewTopic) topicPreview = runCatching { client?.topicPreview(topic) }.getOrNull().orEmpty()
    }

    BackHandler(onBack = pop)

    SheetPage {
        SheetBar(
            tr("common.edit"),
            leading = { BarButton("x", tr("common.cancel"), pop, tint = theme.textPrimary) },
            trailing = {
                if (saving) {
                    Spinner(color = theme.textMuted)
                } else {
                    BarTextButton(tr("common.save"), ::save, enabled = hasChanges, bold = true)
                }
            },
        )
        FormList(Modifier.weight(1f)) {
            item {
                Column(
                    Modifier.fillMaxWidth().padding(top = WZ.Space.space6, start = WZ.Space.space6, end = WZ.Space.space6),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                ) {
                    val preview = newAvatar?.second
                    val shown = if (preview != null || removeAvatar) null else avatarUrl
                    if (canEditAvatar) {
                        val label = tr("room.info.changePicture")
                        val hasSaved = avatarUrl != null && !removeAvatar
                        Box {
                            Box(
                                Modifier
                                    .clip(if (cornerRadius == null) CircleShape else RoundedCornerShape(cornerRadius))
                                    .clickable(enabled = !saving) { if (preview != null || hasSaved) avatarMenu = true else pickAvatar() }
                                    .semantics { contentDescription = label },
                            ) {
                                Avatar(displayName, shown, WZ.SizeAvatar.xl, cornerRadius, fallback = preview, initial = initial, id = avatarId)
                            }
                            EditBadge(Modifier.align(Alignment.TopEnd))
                            if (avatarMenu) WizardActionSheet(
                                { avatarMenu = false },
                                listOfNotNull(
                                    MenuItem(L10n.format("settings.profile.changeAvatar"), "image", onClick = pickAvatar),
                                    if (preview != null || hasSaved) {
                                        MenuItem(
                                            L10n.format(if (resetAvatarConfirm != null) "room.settings.general.resetAvatar" else "common.removeAvatar"),
                                            "trash",
                                            destructive = true,
                                        ) { if (hasSaved) confirmResetAvatar = true else newAvatar = null }
                                    } else {
                                        null
                                    },
                                ),
                            )
                        }
                    } else {
                        Avatar(displayName, shown, WZ.SizeAvatar.xl, cornerRadius, initial = initial, id = avatarId)
                    }
                }
            }
            if (canEditName) {
                item {
                    GroupedSection {
                        FormField(name, { name = it }, tr("common.name"))
                    }
                }
            }
            if (canEditTopic) {
                item {
                    GroupedSection(
                        headerContent = {
                            Text(tr("room.topic"), Modifier.weight(1f), style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.accent)
                            SegmentedPicker(
                                listOf(false to tr("common.edit"), true to tr("room.topicPreview")),
                                previewTopic,
                                { previewTopic = it },
                            )
                        },
                    ) {
                        if (previewTopic) {
                            Box(Modifier.fillMaxWidth().padding(WZ.Space.space5)) {
                                if (topic.isBlank()) {
                                    Text(tr("room.topicPlaceholder"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                                } else {
                                    RichBlocks(topicPreview, topicRichStyle())
                                }
                            }
                        } else {
                            FormField(topic, { topic = it }, tr("room.topic"), maxLines = 6, hint = tr("room.topicPlaceholder"))
                        }
                    }
                }
            }
            item { ErrorText(error) }
        }
    }

    if (confirmResetAvatar) {
        ConfirmDialog(
            title = resetAvatarConfirm ?: tr("common.removeAvatar"),
            confirmLabel = tr(if (resetAvatarConfirm != null) "room.settings.general.resetAvatar" else "common.removeAvatar"),
            onConfirm = {
                removeAvatar = true
                newAvatar = null
            },
            onDismiss = { confirmResetAvatar = false },
            message = if (resetAvatarConfirm != null) null else tr("common.removeAvatarConfirm"),
        )
    }
}

@Composable
internal fun ViewableAvatar(url: String?, name: String, shape: Shape = CircleShape, content: @Composable () -> Unit) {
    var viewing by remember { mutableStateOf(false) }
    Box(if (url != null) Modifier.clip(shape).clickable { viewing = true } else Modifier) { content() }
    if (viewing && url != null) {
        val media = ChatEntry.MediaContent(
            source = buildJsonObject { put("url", url) },
            body = name,
            caption = null,
            shownCaption = null,
            filename = name,
            mimetype = null,
            width = null,
            height = null,
            size = null,
            duration = null,
            thumbnail = null,
            isAnimated = false,
        )
        MediaViewer(listOf(MediaViewerItem(media)), name) { viewing = false }
    }
}

@Composable
private fun topicRichStyle(align: TextAlign = TextAlign.Start) = RichStyle(
    text = wizardFont(WZ.FontSize.md).copy(textAlign = align),
    color = theme.textPrimary,
    linkColor = theme.linkColor,
    mentionColors = MentionColors(theme.danger, theme.accent),
    mentions = emptyList(),
    revealSpoilers = true,
    prettifyLinks = false,
    scale = 1f,
    onMention = null,
    cover = theme.textMuted,
)

/** One of the buttons under a room's header: an icon over a short label */
@Composable
internal fun RowScope.RoomQuickAction(title: String, icon: String, onClick: () -> Unit) {
    Column(
        Modifier
            .weight(1f)
            .clip(RoundedCornerShape(WZ.Radius.xl))
            .background(theme.groupedRow)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = WZ.Space.space5, horizontal = WZ.Space.space2),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        PhIcon(icon, size = WZ.SizeIcon.lg, tint = theme.control)
        Text(
            title,
            style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
            color = theme.control,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
    }
}

/** The read-only header of room and space settings: picture, name, address and topic */
@Composable
internal fun RoomInfoHeader(
    avatar: @Composable () -> Unit,
    name: String,
    alias: String?,
    topic: List<RichBlock>,
    details: RoomDetails? = null,
) {
    Column(
        Modifier.fillMaxWidth().padding(top = WZ.Space.space6, start = WZ.Space.space6, end = WZ.Space.space6),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
    ) {
        Box(Modifier.padding(bottom = WZ.Space.space3)) { avatar() }
        Text(name, style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold), color = theme.textPrimary, textAlign = TextAlign.Center)
        alias?.let { Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textMuted) }
        details?.let { StatusChips(it) }
        if (topic.isNotEmpty()) {
            Box(Modifier.padding(top = WZ.Space.space2)) {
                RichBlocks(topic, topicRichStyle(TextAlign.Center), Alignment.CenterHorizontally)
            }
        }
    }
}

@Composable
private fun StatusChips(details: RoomDetails) {
    FlowRow(
        Modifier.padding(vertical = WZ.Space.space3),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        when {
            details.isPublic -> StatusChip("room.access.public", "globe")
            details.isEncrypted -> StatusChip("room.header.encrypted", "lock")
            else -> StatusChip("room.header.notEncrypted", "lock-open")
        }
        when (details.historyReaders) {
            HistoryReaders.newMembers -> StatusChip("room.header.historyNewMembers", "clock-counter-clockwise")
            HistoryReaders.anyone -> StatusChip("room.header.historyAnyone", "eye")
            HistoryReaders.members -> StatusChip("room.header.historyMembers", "eye-slash")
        }
    }
}

@Composable
private fun StatusChip(text: String, icon: String) {
    Row(
        Modifier
            .background(theme.fill, CircleShape)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        PhIcon(icon, size = WZ.SizeIcon.xs, tint = theme.textSecondary)
        Text(tr(text), style = wizardFont(WZ.FontSize.sm, FontWeight.Medium), color = theme.textSecondary)
    }
}

@Composable
internal fun RoomQuickActions(content: @Composable RowScope.() -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(start = WZ.Space.space6, end = WZ.Space.space6, top = WZ.Space.space6),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        content = content,
    )
}

package org.wizardchat.android.ui.room

import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.RoundedCornerShape
import java.time.Instant
import org.wizardchat.core.MessageVersion
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.CopyToastView
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.WizardActionSheet
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

/** The room's pinned messages, newest first */
@Composable
fun PinnedMessagesScreen(room: RoomSummary, client: WizardClient, canPin: Boolean, onJump: (ChatEntry) -> Unit, onBack: () -> Unit) {
    val timeline = remember(room.id) { TimelineModel(client, room.id, pinnedOnly = true) }
    DisposableEffect(timeline) { onDispose { timeline.close() } }
    LaunchedEffect(timeline) { timeline.start() }
    val audioPlaybacks = rememberAudioPlaybacks(timeline)
    val scope = rememberCoroutineScope()
    var menuFor by remember { mutableStateOf<ChatEntry?>(null) }
    val messages = timeline.entries
        .filter { it.kind !is ChatEntry.Kind.DateDivider && it.kind !is ChatEntry.Kind.System && it.kind !is ChatEntry.Kind.Call }
        .map { it.copy(isGrouped = false) }
        .asReversed()

    menuFor?.let { entry ->
        val text = entry.copyableText
        WizardActionSheet(
            { menuFor = null },
            buildList {
                add(MenuItem(tr("room.header.jumpToMessage"), "chat-circle") { onJump(entry) })
                if (text != null) add(MenuItem(tr("timeline.copyText"), "copy") { copyToClipboard(text) })
                if (canPin) add(MenuItem(tr("timeline.unpin"), "push-pin-slash") { scope.launch { timeline.togglePin(entry) } })
            },
        )
    }

    Column(Modifier.fillMaxSize().background(theme.groupedBackground)) {
        WizardTopBar(tr("room.header.pinnedMessages"), onBack = onBack, background = theme.groupedBackground)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            CompositionLocalProvider(LocalAudioPlaybacks provides audioPlaybacks, LocalMessageInList provides true) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(
                        start = WZ.Space.space6,
                        top = WZ.Space.space6,
                        end = WZ.Space.space6,
                        bottom = LocalBottomBarInset.current + WZ.Space.space6,
                    ),
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
                ) {
                    itemsIndexed(messages, key = { _, entry -> entry.id }) { index, entry ->
                        val top = if (index == 0) WZ.Radius.xl else 0.dp
                        val bottom = if (index == messages.lastIndex) WZ.Radius.xl else 0.dp
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(top, top, bottom, bottom))
                                .background(theme.groupedRow)
                                .combinedClickable(
                                    onClickLabel = tr("room.header.jumpToMessage"),
                                    onLongClick = { menuFor = entry },
                                    onClick = { onJump(entry) },
                                )
                                .padding(top = WZ.Space.space2, bottom = WZ.Space.space3),
                        ) { MessageRow(entry, isPrivateRoom = room.isDirect) }
                    }
                }
            }
            if (messages.isEmpty()) {
                EmptyState(
                    tr("timeline.pinnedEmpty"),
                    "push-pin",
                    Modifier.align(Alignment.Center),
                    description = tr("timeline.pinImportantMessagesFrom"),
                )
            }
        }
    }
}

/** An event's JSON */
@Composable
fun SourceSheet(json: String, onDismiss: () -> Unit) {
    WizardSheet(onDismiss) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            Box(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
                Box(Modifier.align(Alignment.CenterEnd)) { BarButton("copy", tr("common.copy"), { copyToClipboard(json) }) }
                Text(
                    tr("timeline.viewSource"),
                    Modifier.align(Alignment.CenterStart).padding(start = WZ.Space.space11 + WZ.Space.space2),
                    style = wizardFont(WZ.FontSize.xl),
                    color = theme.textPrimary,
                )
                Box(Modifier.align(Alignment.CenterStart)) { CloseButton(onDismiss) }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                SelectionContainer {
                    Text(
                        json,
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .horizontalScroll(rememberScrollState())
                            .padding(WZ.Space.space6)
                            .navigationBarsPadding(),
                        style = wizardFont(WZ.SizeIcon.xs.value.sp).copy(fontFamily = FontFamily.Monospace),
                        color = theme.textPrimary,
                        softWrap = false,
                    )
                }
                CopyToastView(Modifier.align(Alignment.TopCenter).padding(top = WZ.Space.space2))
            }
        }
    }
}

@Composable
fun SelectTextSheet(text: String, onDismiss: () -> Unit) {
    WizardSheet(onDismiss) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            Box(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
                Box(Modifier.align(Alignment.CenterEnd)) { BarButton("copy", tr("common.copy"), { copyToClipboard(text) }) }
                Text(
                    tr("timeline.selectText"),
                    Modifier.align(Alignment.CenterStart).padding(start = WZ.Space.space11 + WZ.Space.space2),
                    style = wizardFont(WZ.FontSize.xl),
                    color = theme.textPrimary,
                )
                Box(Modifier.align(Alignment.CenterStart)) { CloseButton(onDismiss) }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                SelectionContainer {
                    Text(
                        text,
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4)
                            .navigationBarsPadding(),
                        style = wizardFont(WZ.FontSize.lg),
                        color = theme.textPrimary,
                    )
                }
                CopyToastView(Modifier.align(Alignment.TopCenter).padding(top = WZ.Space.space2))
            }
        }
    }
}

@Composable
fun EditHistorySheet(versions: List<MessageVersion>, onDismiss: () -> Unit) {
    val newestFirst = versions.reversed()
    WizardSheet(onDismiss) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f)) {
            Box(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
                Text(
                    tr("timeline.editHistory"),
                    Modifier.align(Alignment.CenterStart).padding(start = WZ.Space.space11 + WZ.Space.space2),
                    style = wizardFont(WZ.FontSize.xl),
                    color = theme.textPrimary,
                )
                Box(Modifier.align(Alignment.CenterStart)) { CloseButton(onDismiss) }
            }
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(WZ.Space.space6),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                items(newestFirst.size) { index ->
                    val version = newestFirst[index]
                    val label = when (index) {
                        0 -> tr("timeline.editHistoryCurrent")
                        newestFirst.lastIndex -> tr("timeline.editHistoryOriginal")
                        else -> null
                    }
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(WZ.Radius.md))
                            .background(theme.bgTertiary)
                            .padding(WZ.Space.space5),
                        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                    ) {
                        Text(
                            listOfNotNull(label, Formats.abbreviatedDateTime(Instant.ofEpochMilli(version.timestamp))).joinToString(" · "),
                            style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
                            color = theme.textMuted,
                        )
                        SelectionContainer {
                            Text(version.masked ?: version.body, style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                        }
                    }
                }
            }
        }
    }
}

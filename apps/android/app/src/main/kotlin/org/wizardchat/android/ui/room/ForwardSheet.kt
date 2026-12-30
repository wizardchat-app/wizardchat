package org.wizardchat.android.ui.room

import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.displayName
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.WizardTextField
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.people.FormList
import org.wizardchat.android.ui.people.SheetBar
import org.wizardchat.android.ui.people.SheetPage
import org.wizardchat.android.ui.people.errorText
import org.wizardchat.android.ui.showsPerson
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.RoomSummary
import org.wizardchat.tokens.WZ

/** Picks rooms or DMs to forward a message to, with an optional message */
@Composable
internal fun ForwardSheet(fromRoomId: String, eventId: String, preview: String, onDismiss: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var search by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf(listOf<String>()) }
    var message by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    val query = search.trim()
    val eligible = session.roomList?.joinedRooms.orEmpty()
        .filter { !it.isInvite && !it.isSpace && it.canSendMessages && (it.isDirect || !it.isVoice) }
        .filter { query.isEmpty() || it.displayName.contains(query, ignoreCase = true) }
    val rooms = if (query.isEmpty()) {
        eligible.sortedWith(
            compareByDescending<RoomSummary> { it.unreadMentions > 0 }
                .thenByDescending { it.unreadMessages }
                .thenByDescending { it.latestEventTs ?: it.lastActivity ?: 0L },
        )
    } else {
        eligible.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.displayName })
    }

    fun toggle(roomId: String) {
        selected = if (roomId in selected) selected - roomId else selected + roomId
    }

    fun send() {
        if (sending || selected.isEmpty()) return
        val client = session.client ?: return
        val text = message.trim().ifEmpty { null }
        sending = true
        scope.launch {
            try {
                for (roomId in selected) client.forwardEvent(fromRoomId, eventId, roomId, text)
                onDismiss()
            } catch (e: Exception) {
                CopyToast.show(L10n.format("common.error", errorText(e)))
            } finally {
                sending = false
            }
        }
    }

    WizardSheet(onDismiss) {
        SheetPage {
            SheetBar(tr("timeline.forwardPickerTitle"), leading = { CloseButton(onDismiss) })
            WizardSearchField(
                search,
                { search = it },
                tr("timeline.forwardSearchPlaceholder"),
                Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space2),
            )
            FormList(Modifier.weight(1f)) {
                item {
                    GroupedSection {
                        rooms.forEachIndexed { index, room ->
                            if (index > 0) RowDivider()
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .clickable(enabled = !sending) { toggle(room.id) }
                                    .heightIn(min = WZ.Space.space11)
                                    .padding(start = WZ.Space.space5, end = WZ.Space.space2, top = WZ.Space.space2, bottom = WZ.Space.space2),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                            ) {
                                Avatar(room.displayName, room.avatarUrl, WZ.SizeAvatar.sm, initial = !room.showsPerson, id = room.avatarId)
                                Text(
                                    room.displayName,
                                    Modifier.weight(1f),
                                    style = wizardFont(WZ.FontSize.lg),
                                    color = theme.textPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Checkbox(
                                    room.id in selected,
                                    onCheckedChange = null,
                                    colors = CheckboxDefaults.colors(checkedColor = theme.accent, uncheckedColor = theme.textMuted),
                                )
                            }
                        }
                    }
                }
            }
            Column(
                Modifier
                    .fillMaxWidth()
                    .imePadding()
                    .navigationBarsPadding()
                    .padding(WZ.Space.space6),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                if (preview.isNotEmpty()) {
                    ForwardedFrame(true) {
                        Text(preview, style = wizardFont(WZ.FontSize.md), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                WizardTextField(message, { message = it }, tr("timeline.forwardMessagePlaceholder"), singleLine = false, enabled = !sending)
                PrimaryButton(tr("common.send"), ::send, enabled = selected.isNotEmpty() && !sending, loading = sending)
            }
        }
    }
}

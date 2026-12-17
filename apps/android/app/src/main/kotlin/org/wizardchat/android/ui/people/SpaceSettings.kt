package org.wizardchat.android.ui.people

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.SpaceSummary
import org.wizardchat.tokens.WZ

/** A space's details and settings */
@Composable
fun SpaceSettingsSheet(space: SpaceSummary, roomList: RoomListModel, onDismiss: () -> Unit) {
    val session = LocalSession.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var stack by remember { mutableStateOf(listOf<PeoplePage>()) }
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var original by remember { mutableStateOf<Pair<String, String>?>(null) }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var canEditName by remember { mutableStateOf(false) }
    var canEditTopic by remember { mutableStateOf(false) }
    var canEditAvatar by remember { mutableStateOf(false) }
    var canAudit by remember { mutableStateOf(false) }
    val navigator = LocalNavigator.current
    var confirmLeave by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(space.id) {
        val client = session.client ?: return@LaunchedEffect
        val info = runCatching { client.roomDetails(space.id) }.getOrNull()
        if (original == null) {
            name = info?.name ?: space.name
            topic = info?.topic ?: ""
            original = name to topic
        }
        avatarUrl = info?.avatarUrl ?: space.avatarUrl
        canEditName = info?.permissions?.changeName ?: false
        canEditTopic = info?.permissions?.changeTopic ?: false
        canEditAvatar = info?.permissions?.changeAvatar ?: false
        canAudit = info?.permissions?.let { it.kick || it.ban || it.redactOthers } ?: false
    }

    fun save() {
        scope.launch {
            saving = true
            try {
                if (name != original?.first) session.requireClient.setRoomName(space.id, name)
                if (topic != original?.second) session.requireClient.setRoomTopic(space.id, topic)
                original = name to topic
                error = null
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                saving = false
            }
        }
    }

    fun open(roomId: String) {
        onDismiss()
        navigator.openRoom(roomId)
    }

    val pickAvatar = rememberImagePicker { uri ->
        scope.launch {
            saving = true
            try {
                val jpeg = avatarJpeg(context, uri) ?: return@launch
                session.requireClient.setRoomAvatar(space.id, jpeg, "image/jpeg")
                delay(500)
                avatarUrl = runCatching { session.client?.roomDetails(space.id) }.getOrNull()?.avatarUrl
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                saving = false
            }
        }
    }

    val push = { page: PeoplePage -> if (stack.lastOrNull() != page) stack = stack + page }
    val pop = { stack = stack.dropLast(1) }

    WizardSheet(onDismiss) {
        CompositionLocalProvider(LocalCloseParents provides onDismiss) {
            BackHandler(enabled = stack.isNotEmpty()) { pop() }
            val page = stack.lastOrNull()
            if (page is PeoplePage.SpaceOverview) {
                SpaceOverviewScreen(
                    page.spaceId,
                    roomList,
                    onBack = pop,
                    onOpenRoom = ::open,
                    onOpenSpace = { push(PeoplePage.SpaceOverview(it)) },
                )
            } else if (page != null) {
                SharedPage(page, push, pop)
            } else {
                SheetPage {
                    SheetBar(tr("space.settingsTitle"), leading = { CloseButton(onDismiss) })
                    FormList(Modifier.weight(1f)) {
                        item {
                            Column(
                                Modifier.fillMaxWidth().padding(top = WZ.Space.space6, start = WZ.Space.space6, end = WZ.Space.space6),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                            ) {
                                AvatarWithBadge(
                                    space.name,
                                    avatarUrl,
                                    canEditAvatar,
                                    saving,
                                    pickAvatar,
                                    cornerRadius = WZ.Radius.xl,
                                    badgeSize = WZ.Space.space8,
                                    bordered = false,
                                    initial = true,
                                    id = space.id,
                                )
                                Text(name.ifEmpty { space.name }, style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold), color = theme.textPrimary)
                            }
                        }

                        if (canEditName || canEditTopic) {
                            item {
                                GroupedSection(header = tr("room.settings.general.title")) {
                                    if (canEditName) {
                                        FormField(name, { name = it }, tr("common.name"))
                                    }
                                    if (canEditName && canEditTopic) RowDivider()
                                    if (canEditTopic) {
                                        FormField(topic, { topic = it }, tr("room.topic"), maxLines = 4, hint = tr("room.topicPlaceholder"))
                                    }
                                    if ((name to topic) != original) {
                                        RowDivider()
                                        ActionRow(tr("common.save"), null, ::save, enabled = !saving)
                                    }
                                }
                            }
                        }

                        item {
                            GroupedSection {
                                NavRow(tr("space.overview"), "stack", { push(PeoplePage.SpaceOverview(space.id)) })
                            }
                        }

                        item {
                            GroupedSection {
                                NicknameRow(space.id, space = true, push)
                                RowDivider()
                                NavRow(tr("common.members"), "users", { push(PeoplePage.Members(space.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.security.title"), "lock", { push(PeoplePage.Security(space.id, space = true)) })
                                RowDivider()
                                NavRow(tr("room.settings.addresses.title"), "link-simple", { push(PeoplePage.Addresses(space.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.permissions.title"), "shield-check", { push(PeoplePage.Roles(space.id)) })
                                if (canAudit) {
                                    RowDivider()
                                    NavRow(tr("room.settings.audit.title"), "scroll", { push(PeoplePage.Audit(space.id)) })
                                }
                                RowDivider()
                                NavRow(tr("room.settings.emojis.title"), "smiley", { push(PeoplePage.Packs(space.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.sounds.title"), "vinyl-record", { push(PeoplePage.SoundPacks(space.id)) })
                            }
                        }

                        item {
                            GroupedSection {
                                ActionRow(tr("space.leave"), "sign-out", { confirmLeave = true }, theme.danger)
                            }
                        }
                        item { ErrorText(error) }
                    }
                }

                if (confirmLeave) {
                    ConfirmDialog(
                        title = L10n.format("room.info.leaveConfirm", space.name),
                        confirmLabel = tr("common.leave"),
                        onConfirm = {
                            scope.launch {
                                runCatching { session.client?.leave(space.id) }
                                    .onSuccess { onDismiss() }
                                    .onFailure {
                                        confirmLeave = false
                                        error = L10n.format("room.leaveFailed", errorText(it))
                                    }
                            }
                        },
                        onDismiss = { confirmLeave = false },
                    )
                }
            }
        }
    }
}


package org.wizardchat.android.ui.people

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import androidx.compose.foundation.shape.RoundedCornerShape
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.RoomListModel
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.tr
import org.wizardchat.core.SpaceSummary
import org.wizardchat.core.RichBlock
import org.wizardchat.tokens.WZ

/** A space's details and settings */
@Composable
fun SpaceSettingsSheet(space: SpaceSummary, roomList: RoomListModel, onDismiss: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var stack by remember { mutableStateOf(listOf<PeoplePage>()) }
    var name by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var topicBlocks by remember { mutableStateOf(emptyList<RichBlock>()) }
    var alias by remember { mutableStateOf<String?>(null) }
    var avatarUrl by remember { mutableStateOf<String?>(null) }
    var canEditName by remember { mutableStateOf(false) }
    var canEditTopic by remember { mutableStateOf(false) }
    var canEditAvatar by remember { mutableStateOf(false) }
    var canAudit by remember { mutableStateOf(false) }
    val navigator = LocalNavigator.current
    var confirmLeave by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloads by remember { mutableIntStateOf(0) }

    LaunchedEffect(space.id, reloads) {
        val client = session.client ?: return@LaunchedEffect
        val info = runCatching { client.roomDetails(space.id) }.getOrNull()
        name = info?.name ?: space.name
        topic = info?.topic ?: ""
        topicBlocks = info?.topicBlocks.orEmpty()
        alias = info?.canonicalAlias
        avatarUrl = info?.avatarUrl ?: space.avatarUrl
        canEditName = info?.permissions?.changeName ?: false
        canEditTopic = info?.permissions?.changeTopic ?: false
        canEditAvatar = info?.permissions?.changeAvatar ?: false
        canAudit = info?.permissions?.let { it.kick || it.ban || it.redactOthers } ?: false
    }

    val currentId = roomList.currentSpaceId(space.id)
    LaunchedEffect(currentId) { if (currentId != space.id) onDismiss() }

    fun open(roomId: String) {
        onDismiss()
        navigator.openRoom(roomId)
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
            } else if (page == PeoplePage.Edit) {
                RoomEditScreen(
                    space.id, space.name, space.id, avatarUrl, name, topic,
                    canEditName, canEditTopic, canEditAvatar,
                    onSaved = { reloads++ },
                    pop = pop,
                    cornerRadius = WZ.Radius.xl,
                )
            } else if (page != null) {
                SharedPage(page, push, pop)
            } else {
                SheetPage {
                    SheetBar(
                        tr("space.settingsTitle"),
                        leading = { CloseButton(onDismiss) },
                        trailing = {
                            if (canEditName || canEditTopic || canEditAvatar) {
                                BarButton("pencil-simple", tr("common.edit"), { push(PeoplePage.Edit) })
                            }
                        },
                    )
                    FormList(Modifier.weight(1f)) {
                        item {
                            RoomInfoHeader(
                                {
                                    ViewableAvatar(avatarUrl, space.name, RoundedCornerShape(WZ.Radius.xl)) {
                                        Avatar(space.name, avatarUrl, WZ.SizeAvatar.xl, WZ.Radius.xl, initial = true, id = space.id)
                                    }
                                },
                                name.ifEmpty { space.name },
                                alias,
                                topicBlocks,
                            )
                        }

                        item {
                            GroupedSection {
                                NavRow(tr("space.overview"), "stack", { push(PeoplePage.SpaceOverview(space.id)) })
                                RowDivider()
                                NavRow(tr("common.members"), "users", { push(PeoplePage.Members(space.id)) })
                            }
                        }

                        item {
                            GroupedSection {
                                NicknameRow(space.id, space = true, push)
                                RowDivider()
                                NavRow(tr("room.settings.security.title"), "lock", { push(PeoplePage.Security(space.id, space = true)) })
                                RowDivider()
                                NavRow(tr("settings.emojisStickers.title"), "smiley", { push(PeoplePage.Packs(space.id)) })
                                RowDivider()
                                NavRow(tr("call.soundboard.title"), "vinyl-record", { push(PeoplePage.SoundPacks(space.id)) })
                            }
                        }

                        item {
                            GroupedSection {
                                NavRow(tr("room.settings.addresses.title"), "link-simple", { push(PeoplePage.Addresses(space.id)) })
                                RowDivider()
                                NavRow(tr("room.settings.permissions.title"), "shield-check", { push(PeoplePage.Roles(space.id)) })
                                if (canAudit) {
                                    RowDivider()
                                    NavRow(tr("room.settings.audit.title"), "scroll", { push(PeoplePage.Audit(space.id)) })
                                }
                            }
                        }

                        item { SpaceUpgradeSection(space.id) }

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
                                        error = L10n.format("common.error", errorText(it))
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

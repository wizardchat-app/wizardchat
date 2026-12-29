package org.wizardchat.android.ui.people

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import android.content.Context
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.matrix.MatrixSession
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.searchUsers
import org.wizardchat.android.matrix.startDirectMessage
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.home.LocalNavigator
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.UserResult
import org.wizardchat.tokens.WZ

enum class UserPickerMode { DirectMessage, Invite, Select }

/** Finds people to start a conversation with or (with `roomId`) to invite; `onDone` runs after inviting */
@Composable
fun UserPickerSheet(
    mode: UserPickerMode,
    onDismiss: () -> Unit,
    roomId: String? = null,
    onDone: () -> Unit = {},
    title: String? = null,
    exclude: Set<String> = emptySet(),
    onSelect: (List<UserResult>) -> Unit = {},
) {
    val session = LocalSession.current
    val navigator = LocalNavigator.current
    val closeParents = LocalCloseParents.current
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf(listOf<UserResult>()) }
    var selected by remember { mutableStateOf(listOf<UserResult>()) }
    var searchedTerm by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var members by remember { mutableStateOf(setOf<String>()) }
    val context = LocalContext.current
    val isInvite = mode != UserPickerMode.DirectMessage

    val excluded = exclude + members + listOfNotNull(session.userId)
    val trimmed = query.trim()
    val searching = trimmed.isNotEmpty() && searchedTerm != trimmed
    val recent = RecentPeople.suggestions(context, session).filter { it.userId !in excluded }.let { all ->
        if (trimmed.isEmpty()) {
            all.take(RecentPeople.LIMIT)
        } else {
            val needle = trimmed.lowercase()
            all.filter { (it.displayName ?: "").lowercase().contains(needle) || it.userId.lowercase().contains(needle) }
        }
    }
    val shownIds = recent.map { it.userId }.toSet()
    val directory = if (trimmed.isEmpty()) {
        emptyList()
    } else {
        val found = results.filter { it.userId !in excluded && it.userId !in shownIds }
        val typed = trimmed.startsWith("@") && trimmed.contains(":") && trimmed !in excluded && trimmed !in shownIds && results.none { it.userId == trimmed }
        if (typed) listOf(UserResult(trimmed, null, null)) + found else found
    }

    LaunchedEffect(query) {
        delay(300)
        val found = session.searchUsers(trimmed)
        ensureActive()
        results = found
        searchedTerm = trimmed
    }

    LaunchedEffect(roomId) {
        val client = session.client ?: return@LaunchedEffect
        if (mode == UserPickerMode.Invite && roomId != null) {
            members = runCatching { client.members(roomId) }.getOrDefault(emptyList()).map { it.userId }.toSet()
        }
    }

    fun toggle(user: UserResult) {
        selected = if (selected.any { it.userId == user.userId }) selected.filter { it.userId != user.userId } else selected + user
    }

    fun pick(user: UserResult) {
        if (isInvite) {
            toggle(user)
            return
        }
        scope.launch {
            busy = true
            try {
                val room = session.startDirectMessage(user.userId)
                RecentPeople.record(context, session, listOf(user))
                onDismiss()
                closeParents()
                navigator.openRoom(room)
            } catch (e: Exception) {
                error = errorText(e)
            } finally {
                busy = false
            }
        }
    }

    fun invite() {
        val client = session.client ?: return
        val roomId = roomId ?: return
        scope.launch {
            busy = true
            val failed = mutableMapOf<String, String>()
            for (user in selected) {
                try {
                    client.invite(roomId, user.userId)
                } catch (e: Exception) {
                    failed[user.userId] = errorText(e)
                }
            }
            busy = false
            RecentPeople.record(context, session, selected.filter { it.userId !in failed })
            onDone()
            if (failed.isEmpty()) {
                onDismiss()
            } else {
                error = L10n.format("common.error", failed.entries.joinToString("\n") { "${it.key}: ${it.value}" })
                selected = selected.filter { it.userId in failed }
            }
        }
    }

    @Composable
    fun PeopleRows(people: List<UserResult>) {
        people.forEachIndexed { index, user ->
            if (index > 0) RowDivider()
            PersonRow(user.displayName, user.userId, user.avatarUrl, { pick(user) }, enabled = !busy) {
                if (isInvite) {
                    val on = selected.any { it.userId == user.userId }
                    PhIcon(
                        if (on) "check-circle" else "circle",
                        if (on) PhWeight.fill else PhWeight.regular,
                        size = WZ.SizeIcon.lg,
                        tint = theme.accent,
                    )
                }
            }
        }
    }

    WizardSheet(onDismiss) {
        SheetPage {
            SheetBar(
                title ?: tr(if (isInvite) "room.members.invite" else "common.newDm"),
                leading = { CloseButton(onDismiss) },
                trailing = {
                    if (mode == UserPickerMode.Select) {
                        BarTextButton(tr("common.add"), { onSelect(selected); onDismiss() }, enabled = selected.isNotEmpty(), bold = true)
                    } else if (isInvite) {
                        BarTextButton(tr("common.invite"), ::invite, enabled = selected.isNotEmpty() && !busy, bold = true)
                    }
                },
            )
            WizardSearchField(
                query,
                { query = it },
                tr("room.members.searchPlaceholder"),
                Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
                keyboardType = KeyboardType.Email,
                loading = searching,
            )
            FormList(Modifier.weight(1f)) {
                if (selected.isNotEmpty()) {
                    item {
                        GroupedSection {
                            LazyRow(
                                contentPadding = PaddingValues(WZ.Space.space4),
                                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                            ) {
                                items(selected, key = { it.userId }) { user -> SelectedChip(user) { toggle(user) } }
                            }
                        }
                    }
                }
                val hint = when {
                    trimmed.isEmpty() -> "room.members.searchHint"
                    recent.isEmpty() && directory.isEmpty() && results.isEmpty() && !searching -> "room.members.noOneFound"
                    else -> null
                }
                hint?.let {
                    item {
                        Text(
                            tr(it),
                            Modifier.padding(horizontal = WZ.Space.space8, vertical = WZ.Space.space6),
                            style = wizardFont(WZ.FontSize.sm),
                            color = theme.textMuted,
                        )
                    }
                }
                if (recent.isNotEmpty()) {
                    item {
                        GroupedSection(header = tr("invite.recent")) { PeopleRows(recent) }
                    }
                }
                if (directory.isNotEmpty()) {
                    item {
                        GroupedSection(header = if (recent.isEmpty()) null else tr("invite.directory")) { PeopleRows(directory) }
                    }
                }
                item { ErrorText(error) }
            }
        }
    }
}

@Composable
private fun SelectedChip(user: UserResult, onClick: () -> Unit) {
    Row(
        Modifier
            .clip(CircleShape)
            .background(theme.fill)
            .clickable(onClick = onClick)
            .padding(start = WZ.Space.space2, end = WZ.Space.space4, top = WZ.Space.space2, bottom = WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        Avatar(user.displayName ?: user.userId, user.avatarUrl, WZ.SizeAvatar.xs, id = user.userId)
        Text(user.displayName ?: user.userId, style = wizardFont(WZ.FontSize.md, FontWeight.Medium), color = theme.textPrimary)
        PhIcon("x", PhWeight.bold, size = WZ.SizeIcon.xs, tint = theme.textPrimary)
    }
}

internal object RecentPeople {
    const val LIMIT = 20
    private val serializer = ListSerializer(UserResult.serializer())

    private fun prefs(context: Context) = context.getSharedPreferences("recent_people", Context.MODE_PRIVATE)

    private fun stored(context: Context, session: MatrixSession): List<UserResult> =
        prefs(context).getString(session.userId ?: "", null)
            ?.let { runCatching { Json.decodeFromString(serializer, it) }.getOrNull() }
            ?: emptyList()

    fun record(context: Context, session: MatrixSession, users: List<UserResult>) {
        if (users.isEmpty()) return
        val ids = users.map { it.userId }.toSet()
        val list = (users + stored(context, session).filter { it.userId !in ids }).take(LIMIT)
        prefs(context).edit().putString(session.userId ?: "", Json.encodeToString(serializer, list)).apply()
    }

    fun suggestions(context: Context, session: MatrixSession): List<UserResult> {
        val dms = (session.roomList?.joinedRooms ?: emptyList())
            .filter { it.dmUserId != null }
            .sortedByDescending { it.lastActivity ?: 0L }
            .map { UserResult(it.dmUserId!!, it.dmUserName ?: it.name, it.dmUserAvatar ?: it.avatarUrl) }
        return (stored(context, session) + dms).distinctBy { it.userId }
    }
}

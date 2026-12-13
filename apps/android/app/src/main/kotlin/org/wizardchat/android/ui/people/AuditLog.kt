package org.wizardchat.android.ui.people

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MatrixSession
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.AuditCategory
import org.wizardchat.core.AuditItem
import org.wizardchat.core.AuditLine
import org.wizardchat.core.AuditPerson
import org.wizardchat.tokens.WZ

private const val FILL_COUNT = 30
private val tagPattern = Regex("<(actor|target|b|room)>(.*?)</\\1>")

@Composable
internal fun AuditLogScreen(roomId: String, onBack: () -> Unit) {
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf(listOf<AuditItem>()) }
    var people by remember { mutableStateOf(mapOf<String, AuditPerson>()) }
    var members by remember { mutableStateOf(mapOf<String, Pair<String, String?>>()) }
    var next by remember { mutableStateOf<String?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var filter by remember { mutableStateOf<AuditCategory?>(null) }
    var filterOpen by remember { mutableStateOf(false) }

    val shown = filter?.let { category -> items.filter { it.category == category } } ?: items

    suspend fun load(from: String?) {
        val client = session.client ?: return
        loading = true
        try {
            val page = client.auditLog(roomId, from)
            items = items + page.items
            people = page.people.associateBy { it.userId } + people
            next = page.next
            error = null
        } catch (e: Exception) {
            error = L10n.format("room.settings.audit.loadFailed", errorText(e))
            next = null
        } finally {
            loading = false
            loaded = true
        }
    }

    suspend fun fill() {
        while ((filter?.let { c -> items.count { it.category == c } } ?: items.size) < FILL_COUNT && next != null && error == null && !loading) {
            load(next)
        }
    }

    LaunchedEffect(roomId) {
        val client = session.client ?: return@LaunchedEffect
        members = runCatching { client.members(roomId) }.getOrDefault(emptyList())
            .mapNotNull { m -> m.displayName?.let { m.userId to (it to m.avatarUrl) } }
            .toMap()
        load(null)
        fill()
    }

    fun person(userId: String): Pair<String, String?> =
        members[userId] ?: people[userId]?.let { it.displayName to it.avatarUrl } ?: (userId to null)

    val filterLabel = { category: AuditCategory? ->
        L10n.format(
            when (category) {
                null -> "room.settings.audit.filters.all"
                AuditCategory.moderation -> "room.settings.audit.filters.moderation"
                AuditCategory.members -> "room.settings.audit.filters.members"
                AuditCategory.settings -> "room.settings.audit.filters.settings"
            },
        )
    }

    SheetPage {
        WizardTopBar(tr("room.settings.audit.title"), onBack = onBack) {
            Box {
                BarButton(
                    "funnel-simple",
                    tr("room.settings.audit.filterLabel"),
                    { filterOpen = true },
                    weight = if (filter == null) PhWeight.regular else PhWeight.fill,
                )
                PickMenu(
                    filterOpen,
                    { filterOpen = false },
                    listOf(null, AuditCategory.moderation, AuditCategory.members, AuditCategory.settings).map { category ->
                        PickItem(filterLabel(category), checked = filter == category) {
                            filter = category
                            scope.launch { fill() }
                        }
                    },
                )
            }
        }
        FormList(Modifier.weight(1f)) {
            item {
                GroupedSection {
                    error?.let {
                        Text(it, Modifier.padding(WZ.Space.space5), style = wizardFont(WZ.FontSize.md), color = theme.error)
                    }
                    if (loaded && error == null && shown.isEmpty() && next == null) {
                        Text(tr("room.settings.audit.empty"), Modifier.padding(WZ.Space.space5), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                    }
                    shown.forEachIndexed { index, item ->
                        if (index > 0) RowDivider()
                        AuditRow(item, session, ::person)
                        if (item.id == shown.last().id) LaunchedEffect(item.id) { if (next != null && !loading) load(next) }
                    }
                    if (!loaded || loading) {
                        Box(Modifier.fillMaxWidth().padding(WZ.Space.space5), contentAlignment = Alignment.Center) { Spinner() }
                    }
                }
            }
        }
    }
}

@Composable
private fun AuditRow(item: AuditItem, session: MatrixSession, person: (String) -> Pair<String, String?>) {
    val context = LocalContext.current
    val (actorName, actorAvatar) = person(item.actorId)
    Row(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        Avatar(actorName, actorAvatar, WZ.SizeAvatar.sm, id = item.actorId)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            item.lines.forEach { line ->
                Text(sentence(line, actorName, session, person), style = wizardFont(WZ.FontSize.md), color = theme.textSecondary)
            }
            item.reason?.let {
                Text(L10n.format("room.settings.audit.reason", it), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
            item.detail?.let {
                Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
            Text(
                DateUtils.formatDateTime(context, item.ts, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_MONTH),
                style = wizardFont(WZ.FontSize.xs),
                color = theme.textMuted,
            )
        }
    }
}

private fun sentence(line: AuditLine, actor: String, session: MatrixSession, person: (String) -> Pair<String, String?>): AnnotatedString {
    val args = buildList<Any> {
        add(actor)
        line.targetId?.let { add(person(it).first) }
        line.value?.let { add(display(line.key, it, session)) }
        if (line.fromLevel != null && line.toLevel != null) {
            add(roleName(line.fromLevel!!))
            add(roleName(line.toLevel!!))
        }
    }
    val text = L10n.format("room.settings.audit.actions.${line.key}", *args.toTypedArray())
    return buildAnnotatedString {
        var last = 0
        tagPattern.findAll(text).forEach { match ->
            append(text.substring(last, match.range.first))
            withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(match.groupValues[2]) }
            last = match.range.last + 1
        }
        append(text.substring(last))
    }
}

private fun display(key: String, value: String, session: MatrixSession): String = when (key) {
    "joinRuleChanged" -> L10n.format(
        when (value) {
            "public" -> "room.settings.security.accessPublic"
            "knock" -> "room.settings.security.accessKnock"
            "restricted", "knock_restricted" -> "room.settings.security.accessSpaceMembers"
            else -> "room.settings.security.accessInvite"
        },
    )
    "historyChanged" -> L10n.format(
        when (value) {
            "world_readable" -> "room.settings.security.historyAnyone"
            "invited" -> "room.settings.security.historyInvited"
            "joined" -> "room.settings.security.historyMembersSinceJoin"
            else -> "room.settings.security.historyShared"
        },
    )
    "childAdded", "childRemoved", "parentAdded", "parentRemoved" ->
        session.roomList?.room(value)?.name
            ?: session.roomList?.allSpaces?.firstOrNull { it.id == value }?.name
            ?: value
    else -> value
}

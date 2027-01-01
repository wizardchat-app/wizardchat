package org.wizardchat.android.ui.room

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.em
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.matrix.MessageLayout
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.MemberSummary
import org.wizardchat.tokens.WZ

private const val KEY = "timeline.memberSummary"

private fun joinList(items: List<String>): String = when (items.size) {
    0 -> ""
    1 -> items[0]
    else -> L10n.format("$KEY.pair", items.dropLast(1).joinToString(", "), items.last())
}

fun memberSummaryText(summary: MemberSummary): String =
    summary.parts.joinToString(", ") { part ->
        val names = part.users.map { it.name ?: it.userId }
        val who = when (names.size) {
            0 -> ""
            1 -> names[0]
            2 -> L10n.format("$KEY.pair", names[0], names[1])
            else -> L10n.plural("$KEY.others", names.size - 1, names[0], names.size - 1)
        }
        val form = if (part.users.size == 1) "one" else "many"
        val changes = joinList(part.changes.map { L10n.plural("$KEY.$form.${it.kind.name}", it.count.toInt(), it.count.toInt()) })
        L10n.format("$KEY.part", who, changes)
    }

@Composable
fun systemRowStart(): Dp =
    if (LocalPrefs.current.messageLayout == MessageLayout.modern) WZ.Space.space6 + WZ.SizeAvatar.md + WZ.Space.space5 else WZ.Space.space6

/** In Classic, what the app reports sits in the middle; what people send doesn't */
@Composable
fun centersSystemRows(): Boolean = LocalPrefs.current.messageLayout == MessageLayout.classic

data class InlineAvatar(val name: String, val avatarUrl: String?, val userId: String)

private const val AVATARS_ID = "memberAvatars"
private const val TRAILING_ID = "memberTrailing"
private const val AVATAR_EM = 1.25f
private const val AVATAR_STEP = 0.75f

@Composable
fun InlineAvatarText(
    text: AnnotatedString,
    people: List<InlineAvatar>,
    modifier: Modifier = Modifier,
    onAvatarClick: ((String) -> Unit)? = null,
    trailing: (@Composable (Dp) -> Unit)? = null,
) {
    val ring = theme.bgPrimary
    val content = buildAnnotatedString {
        if (people.isNotEmpty()) {
            appendInlineContent(AVATARS_ID, " ")
            append(" ")
        }
        append(text)
        if (trailing != null) {
            if (text.isNotEmpty()) append(" ")
            appendInlineContent(TRAILING_ID, " ")
        }
    }
    val inline = buildMap {
        if (people.isNotEmpty()) {
            val width = (AVATAR_EM * (1 + AVATAR_STEP * (people.size - 1))).em
            put(AVATARS_ID, InlineTextContent(Placeholder(width, AVATAR_EM.em, PlaceholderVerticalAlign.TextCenter)) {
                BoxWithConstraints(Modifier.fillMaxSize()) {
                    val size = maxHeight
                    people.forEachIndexed { index, person ->
                        Box(
                            Modifier
                                .offset(x = size * AVATAR_STEP * index)
                                .size(size)
                                .border(WZ.BorderWidth.thin, ring, CircleShape)
                                .then(if (onAvatarClick != null) Modifier.clickable { onAvatarClick(person.userId) } else Modifier),
                        ) {
                            Avatar(person.name, person.avatarUrl, size, id = person.userId)
                        }
                    }
                }
            })
        }
        if (trailing != null) {
            put(TRAILING_ID, InlineTextContent(Placeholder(AVATAR_EM.em, AVATAR_EM.em, PlaceholderVerticalAlign.TextCenter)) {
                BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { trailing(maxHeight) }
            })
        }
    }
    Text(
        content,
        modifier,
        style = wizardFont(WZ.FontSize.sm),
        color = theme.textMuted,
        textAlign = if (centersSystemRows()) TextAlign.Center else null,
        inlineContent = inline,
    )
}

@Composable
fun MemberSummaryRow(summary: MemberSummary, expanded: Boolean, onToggle: () -> Unit) {
    val text = remember(summary) { memberSummaryText(summary) }
    val people = remember(summary) {
        summary.parts.flatMap { it.users }.distinctBy { it.userId }.take(5).map { InlineAvatar(it.name ?: it.userId, it.avatarUrl, it.userId) }
    }
    val turn by animateFloatAsState(if (expanded) 180f else 0f, label = "memberSummaryCaret")
    val centered = centersSystemRows()
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(
                onClickLabel = tr(if (expanded) "common.collapse" else "common.expand"),
                role = Role.Button,
                onClick = onToggle,
            )
            .padding(start = systemRowStart(), end = WZ.Space.space6, top = WZ.Space.space2, bottom = WZ.Space.space2),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3, if (centered) Alignment.CenterHorizontally else Alignment.Start),
    ) {
        InlineAvatarText(
            AnnotatedString(if (expanded) tr("common.collapse") else text),
            if (expanded) emptyList() else people,
            Modifier.weight(1f, fill = !centered).alignByBaseline(),
        )
        InlineAvatarText(AnnotatedString(""), emptyList(), Modifier.alignByBaseline()) { size ->
            PhIcon(
                "caret-down",
                size = size,
                tint = theme.textMuted,
                modifier = Modifier.rotate(turn),
            )
        }
    }
}

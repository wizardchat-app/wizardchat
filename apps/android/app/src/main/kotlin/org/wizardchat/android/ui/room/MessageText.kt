package org.wizardchat.android.ui.room

import android.icu.lang.UCharacter
import android.icu.lang.UProperty
import android.net.Uri
import android.os.Build
import android.text.SpannableString
import android.text.format.DateFormat
import android.text.format.Formatter
import android.text.style.URLSpan
import android.text.util.Linkify
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.MessageMention
import org.wizardchat.android.matrix.TimeFormat
import org.wizardchat.android.matrix.RoomMention

/** Pills for mentions: [own] for you and whole-room mentions, [other] for everyone else */
data class MentionColors(val own: Color, val other: Color) {
    fun pill(isOwn: Boolean): SpanStyle {
        val color = if (isOwn) own else other
        return SpanStyle(color = color, background = color.copy(alpha = 0.18f), fontWeight = FontWeight.Bold)
    }
}

/** Links, mentions and spoilers in message text */
object MessageText {
    fun isEmojiOnly(text: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
        val points = text.codePoints().toArray()
        var found = false
        points.forEachIndexed { index, point ->
            val next = points.getOrNull(index + 1)
            val allowed = when {
                Character.isWhitespace(point) -> true
                point == 0x200D || point == 0xFE0F || point == 0x20E3 || point in 0xE0020..0xE007F -> true
                UCharacter.hasBinaryProperty(point, UProperty.EMOJI_PRESENTATION) ||
                    UCharacter.hasBinaryProperty(point, UProperty.EMOJI_MODIFIER) -> true.also { found = true }
                UCharacter.hasBinaryProperty(point, UProperty.EMOJI) && (next == 0xFE0F || next == 0x20E3) -> true.also { found = true }
                else -> false
            }
            if (!allowed) return false
        }
        return found
    }

    private data class Match(val start: Int, val end: Int, val url: String)

    private val fence = Regex("^ {0,3}(`{3,}|~{3,})(.*)$")
    private val inlineCode = Regex("(?<!`)(`+)(?!`)[\\s\\S]*?[^`]\\1(?!`)")
    private val typedWebLink = Regex("^https?://", RegexOption.IGNORE_CASE)

    private fun codeRanges(text: String): List<IntRange> {
        val ranges = mutableListOf<IntRange>()
        var offset = 0
        var open: Triple<Int, Char, Int>? = null
        for (line in text.split('\n')) {
            val groups = fence.matchEntire(line)?.groupValues
            val marker = groups?.get(1)
            val info = groups?.get(2).orEmpty()
            if (open != null) {
                if (marker != null && marker[0] == open.second && marker.length >= open.third && info.isBlank()) {
                    ranges += open.first until offset + line.length
                    open = null
                }
            } else if (marker != null && !(marker[0] == '`' && '`' in info)) {
                open = Triple(offset, marker[0], marker.length)
            }
            offset += line.length + 1
        }
        open?.let { ranges += it.first until text.length }
        val unfenced = StringBuilder(text)
        for (range in ranges) for (i in range) unfenced[i] = ' '
        return ranges + inlineCode.findAll(unfenced).map { it.range }
    }

    private fun links(text: String): List<Match> {
        val code = codeRanges(text)
        val uris = RoomLinks.matrixUriPattern.findAll(text).mapNotNull { m ->
            RoomLinks.matrixTo(m.value)?.let { Match(m.range.first, m.range.last + 1, it) }
        }.toList()
        val spannable = SpannableString(text)
        val web = if (Linkify.addLinks(spannable, Linkify.WEB_URLS)) {
            spannable.getSpans(0, spannable.length, URLSpan::class.java)
                .map { span ->
                    val start = spannable.getSpanStart(span)
                    val end = spannable.getSpanEnd(span)
                    Match(start, end, text.substring(start, end))
                }
                .filter { typedWebLink.containsMatchIn(it.url) && uris.none { uri -> it.start < uri.end && uri.start < it.end } }
        } else {
            emptyList()
        }
        return (web + uris)
            .filter { link -> code.none { link.start <= it.last && it.first < link.end } }
            .sortedBy { it.start }
    }

    /**
     * The text with tappable links (shortened to their host when [prettifyLinks] is on), [mentions] and
     * whole-room mentions as pills when [mentionColors] is set (tapping one calls [onMention], else opens matrix.to),
     * and [spoilers] covered by [cover] (their links removed).
     */
    fun attributed(
        text: String,
        prettifyLinks: Boolean,
        linkColor: Color,
        spoilers: List<String> = emptyList(),
        cover: Color = Color.Unspecified,
        mentions: List<MessageMention> = emptyList(),
        mentionColors: MentionColors? = null,
        onMention: ((String) -> Unit)? = null,
        underlineLinks: Boolean = false,
        onRoomLink: ((String) -> Unit)? = null,
        roomName: ((link: String, text: String) -> String?)? = null,
    ): AnnotatedString {
        val parts = mutableListOf<Pair<String, String?>>()
        val pills = mutableSetOf<Int>()
        val users = mutableMapOf<Int, String>()
        var cursor = 0
        for (match in links(text)) {
            if (match.start > cursor) parts += text.substring(cursor, match.start) to null
            val original = text.substring(match.start, match.end)
            val user = RoomLinks.userId(match.url)?.takeIf { mentionColors != null && RoomLinks.isBare(match.url, original) }
            if (user != null) users[parts.size] = user
            val pill = if (user != null) user else if (roomName != null) RoomLinks.pillLabel(match.url, original, roomName(match.url, original)) else null
            if (pill != null) pills += parts.size
            parts += (pill ?: if (prettifyLinks) prettified(match.url) ?: original else original) to match.url
            cursor = match.end
        }
        if (cursor < text.length) parts += text.substring(cursor) to null
        val shown = parts.joinToString("") { it.first }
        val hidden = spoilerRanges(shown, spoilers)
        val linked = mutableListOf<IntRange>()
        return buildAnnotatedString {
            var offset = 0
            for ((index, part) in parts.withIndex()) {
                val (segment, url) = part
                val range = offset until offset + segment.length
                if (url != null && hidden.none { it.overlaps(range) }) {
                    val styles = if (index in pills && mentionColors != null) {
                        TextLinkStyles(mentionColors.pill(isOwn = false))
                    } else {
                        TextLinkStyles(SpanStyle(color = linkColor, textDecoration = if (underlineLinks) TextDecoration.Underline else null))
                    }
                    val user = users[index]
                    pushLink(
                        if (user != null && onMention != null) {
                            LinkAnnotation.Clickable(user, styles) { onMention(user) }
                        } else if (onRoomLink != null && RoomLinks.permalink(url) != null) {
                            LinkAnnotation.Clickable(url, styles) { onRoomLink(url) }
                        } else {
                            LinkAnnotation.Url(url, styles)
                        },
                    )
                    append(segment)
                    pop()
                    linked += range
                } else {
                    append(segment)
                }
                offset += segment.length
            }
            if (mentionColors != null) {
                for ((range, mention) in mentionRanges(shown, mentions)) {
                    if ((hidden + linked).any { it.overlaps(range) }) continue
                    val pill = mentionColors.pill(mention?.isOwn != false)
                    if (mention == null) {
                        addStyle(pill, range.first, range.last + 1)
                        continue
                    }
                    val styles = TextLinkStyles(pill)
                    if (onMention != null) {
                        addLink(LinkAnnotation.Clickable(mention.userId, styles) { onMention(mention.userId) }, range.first, range.last + 1)
                    } else {
                        addLink(LinkAnnotation.Url("https://matrix.to/#/${mention.userId}", styles), range.first, range.last + 1)
                    }
                }
            }
            for (range in hidden) {
                addStyle(SpanStyle(color = Color.Transparent, background = cover), range.first, range.last + 1)
            }
        }
    }

    /** Each mention's label in order, then every @room, @everyone or @all (with no mention) */
    private fun mentionRanges(text: String, mentions: List<MessageMention>): List<Pair<IntRange, MessageMention?>> {
        val result = mutableListOf<Pair<IntRange, MessageMention?>>()
        var cursor = 0
        for (mention in mentions) {
            val start = text.indexOf(mention.label, cursor)
            if (start < 0) continue
            result += (start until start + mention.label.length) to mention
            cursor = start + mention.label.length
        }
        for (range in RoomMention.ranges(text)) {
            if (result.none { it.first.overlaps(range) }) result += range to null
        }
        return result
    }

    private fun IntRange.overlaps(other: IntRange) = first <= other.last && other.first <= last

    private fun spoilerRanges(text: String, spoilers: List<String>): List<IntRange> {
        val ranges = mutableListOf<IntRange>()
        for (spoiler in spoilers) {
            if (spoiler.isEmpty()) continue
            var start = text.indexOf(spoiler)
            while (start >= 0) {
                ranges += start until start + spoiler.length
                start = text.indexOf(spoiler, start + spoiler.length)
            }
        }
        return ranges
    }

    private fun prettified(url: String): String? {
        val uri = Uri.parse(url)
        if (uri.scheme != "http" && uri.scheme != "https") return null
        return uri.host?.removePrefix("www.")
    }

    fun prettifiedLink(text: String, link: String): String? = if (bare(text) == bare(link)) prettified(link) else null

    private fun bare(link: String): String =
        link.trim().lowercase().let { text -> text.substringAfter("://", text) }.trimEnd('/')

    /** The first http(s) link that isn't a matrix.to link, for the link preview */
    fun firstPreviewURL(text: String): String? = links(text).map { it.url }.firstOrNull { url ->
        val uri = Uri.parse(url)
        (uri.scheme?.lowercase() == "http" || uri.scheme?.lowercase() == "https") && uri.host?.lowercase() != "matrix.to"
    }

    /** The first web link as typed, for attaching its preview (MSC4095 matches it in the body) */
    fun firstTypedLink(text: String): String? = links(text).map { text.substring(it.start, it.end) }.firstOrNull { typed ->
        val uri = Uri.parse(typed)
        (uri.scheme?.lowercase() == "http" || uri.scheme?.lowercase() == "https") && uri.host?.lowercase() != "matrix.to"
    }

    fun allWebURLs(text: String): List<String> = links(text).map { it.url }.filter {
        val scheme = Uri.parse(it).scheme?.lowercase()
        scheme == "http" || scheme == "https"
    }
}

/** Long-pressing anything inside a message opens its menu; media taps use it so they don't swallow it */
internal val LocalMessageLongPress = compositionLocalOf<(() -> Unit)?> { null }

/** Plays GIFs in previews regardless of the autoplay setting */
internal val LocalAnimatesMedia = compositionLocalOf { false }

internal object Formats {
    private val zone get() = ZoneId.systemDefault()
    private val locale get() = Locale.getDefault()

    private val patterns = ConcurrentHashMap<String, DateTimeFormatter>()

    private fun hourSkeleton(): String {
        val app = WizardApplication.instance
        return when (app.prefs.timeFormat) {
            TimeFormat.automatic -> if (DateFormat.is24HourFormat(app)) "H" else "h"
            TimeFormat.twelveHour -> "h"
            TimeFormat.twentyFourHour -> "H"
        }
    }

    private fun format(instant: Instant, skeleton: String): String {
        val locale = locale
        val formatter = patterns.getOrPut("$locale|$skeleton") {
            DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, skeleton), locale)
        }
        return formatter.format(instant.atZone(zone))
    }

    fun time(instant: Instant): String = format(instant, hourSkeleton() + "m")

    fun abbreviatedDate(instant: Instant): String =
        DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(instant.atZone(zone))

    fun abbreviatedDateTime(instant: Instant): String = format(instant, "yMMMd" + hourSkeleton() + "m")

    fun monthYear(instant: Instant): String = format(instant, "yMMMM")

    /** "October 31, 2026" */
    fun longDate(instant: Instant): String =
        DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, "MMMMdy"), locale).format(instant.atZone(zone))

    fun isToday(instant: Instant): Boolean = instant.atZone(zone).toLocalDate() == LocalDate.now(zone)

    fun isYesterday(instant: Instant): Boolean = instant.atZone(zone).toLocalDate() == LocalDate.now(zone).minusDays(1)

    /** "1:05" */
    fun duration(seconds: Double): String {
        val total = seconds.toLong()
        val hours = total / 3600
        val minutes = (total % 3600) / 60
        val secs = total % 60
        return if (hours > 0) String.format(locale, "%d:%02d:%02d", hours, minutes, secs) else String.format(locale, "%d:%02d", minutes, secs)
    }

    fun fileSize(bytes: Long): String = Formatter.formatShortFileSize(WizardApplication.instance, bytes)
}

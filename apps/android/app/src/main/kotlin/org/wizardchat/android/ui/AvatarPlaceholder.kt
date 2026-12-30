package org.wizardchat.android.ui

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import java.text.BreakIterator
import org.wizardchat.android.matrix.AppPreferences
import org.wizardchat.android.matrix.AvatarPlaceholderStyle
import org.wizardchat.android.ui.theme.WizardTheme
import org.wizardchat.core.RoomSummary

fun avatarColorIndex(key: String): Int {
    var hash = 0x811c9dc5.toInt()
    for (char in key) {
        hash = hash xor char.code
        hash *= 0x01000193
    }
    return (hash.toUInt() % 8u).toInt()
}

fun WizardTheme.avatarColor(id: String?, name: String): Color =
    avatarColors[avatarColorIndex(id?.takeIf { it.isNotEmpty() } ?: name.ifEmpty { "?" })]

/** A DM with a name of its own looks like a room */
val RoomSummary.showsPerson: Boolean get() = isDirect && !hasOwnName

val RoomSummary.avatarId: String
    get() = if (showsPerson) dmUserId ?: id else id

private fun firstGrapheme(text: String): String? {
    if (text.isEmpty()) return null
    val iterator = BreakIterator.getCharacterInstance()
    iterator.setText(text)
    val end = iterator.next()
    return text.substring(0, if (end == BreakIterator.DONE) text.length else end)
}

fun avatarLetter(name: String): String {
    val first = firstGrapheme(name.trimStart { it.isWhitespace() || it in "@#!+" }) ?: return "?"
    val upper = first.uppercase()
    return if (firstGrapheme(upper) == upper) upper else first
}

fun placeholderTheme(context: Context, prefs: AppPreferences): WizardTheme {
    val systemDark = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    return prefs.theme(prefs.themeMode.isDark(systemDark))
}

fun placeholderBitmap(theme: WizardTheme, style: AvatarPlaceholderStyle, id: String?, name: String, size: Int): Bitmap {
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val radius = size / 2f
    canvas.drawCircle(radius, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.avatarColor(id, name).toArgb() })
    if (style == AvatarPlaceholderStyle.hat) {
        val mark = size * 0.58f
        val scale = mark / 400f
        val inset = (size - mark) / 2
        val path = android.graphics.Path().apply {
            moveTo(inset + logoOutline[0].x * scale, inset + logoOutline[0].y * scale)
            logoOutline.drop(1).forEach { lineTo(inset + it.x * scale, inset + it.y * scale) }
            close()
        }
        canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.WHITE })
    } else {
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            textSize = size * 0.4f
            typeface = if (Build.VERSION.SDK_INT >= 28) Typeface.create(Typeface.DEFAULT, 600, false) else Typeface.DEFAULT_BOLD
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(avatarLetter(name), radius, radius - (text.descent() + text.ascent()) / 2, text)
    }
    return bitmap
}

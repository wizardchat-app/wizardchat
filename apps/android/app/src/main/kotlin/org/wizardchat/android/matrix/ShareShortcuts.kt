package org.wizardchat.android.matrix

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.Person
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.wizardchat.android.ui.theme.hueColor
import org.wizardchat.core.RoomSummary

object ShareShortcuts {
    private const val CATEGORY = "org.wizardchat.android.category.SHARE_TARGET"
    private const val MAX = 8
    private const val ICON_SIZE = 192
    private var published: List<String>? = null

    suspend fun publish(context: Context, userId: String, rooms: List<RoomSummary>, media: MediaLoader?) {
        val top = rooms.take(minOf(MAX, ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)))
        val key = top.map { "${it.id}|${it.displayName}|${it.avatarUrl}" }
        if (key == published) return
        val shortcuts = top.map { room ->
            val avatar = room.avatarUrl?.let { media?.thumbnail(it) }
            val icon = IconCompat.createWithBitmap(withContext(Dispatchers.Default) { icon(room.displayName, avatar) })
            ShortcutInfoCompat.Builder(context, room.id)
                .setShortLabel(room.displayName)
                .setIcon(icon)
                .setLongLived(true)
                .setCategories(setOf(CATEGORY))
                .setPerson(Person.Builder().setName(room.displayName).setKey(room.id).setIcon(icon).build())
                .setIntent(
                    Intent(context, NotifierActivity::class.java)
                        .setAction(Intent.ACTION_VIEW)
                        .putExtra(MessageNotifier.EXTRA_ROOM, room.id)
                        .putExtra(MessageNotifier.EXTRA_USER, userId),
                )
                .build()
        }
        if (runCatching { ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts) }.getOrDefault(false)) published = key
    }

    fun clear(context: Context) {
        ShortcutManagerCompat.removeAllDynamicShortcuts(context)
        published = null
    }

    private fun icon(name: String, avatar: Bitmap?): Bitmap {
        val bitmap = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val radius = ICON_SIZE / 2f
        if (avatar != null) {
            val scale = ICON_SIZE / minOf(avatar.width, avatar.height).toFloat()
            val shader = BitmapShader(avatar, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                setLocalMatrix(Matrix().apply {
                    setScale(scale, scale)
                    postTranslate((ICON_SIZE - avatar.width * scale) / 2, (ICON_SIZE - avatar.height * scale) / 2)
                })
            }
            canvas.drawCircle(radius, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.shader = shader })
        } else {
            canvas.drawCircle(radius, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = hueColor(name).toArgb() })
            val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = android.graphics.Color.WHITE
                textSize = ICON_SIZE * 0.4f
                typeface = Typeface.DEFAULT_BOLD
                textAlign = Paint.Align.CENTER
            }
            val letter = name.firstOrNull()?.uppercase() ?: "?"
            canvas.drawText(letter, radius, radius - (text.descent() + text.ascent()) / 2, text)
        }
        return bitmap
    }
}

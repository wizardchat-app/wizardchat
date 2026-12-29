package org.wizardchat.android.matrix

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.Person
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.ui.avatarColor
import org.wizardchat.android.ui.avatarId
import org.wizardchat.android.ui.placeholderBitmap
import org.wizardchat.android.ui.placeholderTheme
import org.wizardchat.core.RoomSummary

object ShareShortcuts {
    private const val CATEGORY = "org.wizardchat.android.category.SHARE_TARGET"
    private const val MAX = 8
    private const val ICON_SIZE = 192
    private var published: List<String>? = null

    suspend fun publish(context: Context, userId: String, rooms: List<RoomSummary>, media: MediaLoader?) {
        val top = rooms.take(minOf(MAX, ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)))
        val prefs = WizardApplication.instance.prefs
        val theme = placeholderTheme(context, prefs)
        val style = prefs.avatarPlaceholder
        val key = top.map { "${it.id}|${it.displayName}|${it.avatarUrl}|${it.canSendMessages}|$style|${theme.avatarColor(it.id, it.displayName).toArgb()}" }
        if (key == published) return
        val shortcuts = top.map { room ->
            val avatar = room.avatarUrl?.let { media?.thumbnail(it) }
            val icon = IconCompat.createWithBitmap(withContext(Dispatchers.Default) { icon(avatar) ?: placeholderBitmap(theme, style, room.avatarId, room.displayName, ICON_SIZE) })
            ShortcutInfoCompat.Builder(context, room.id)
                .setShortLabel(room.displayName)
                .setIcon(icon)
                .setLongLived(true)
                .setCategories(if (room.canSendMessages) setOf(CATEGORY) else emptySet())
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

    private fun icon(avatar: Bitmap?): Bitmap? {
        avatar ?: return null
        val bitmap = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888)
        val radius = ICON_SIZE / 2f
        val scale = ICON_SIZE / minOf(avatar.width, avatar.height).toFloat()
        val shader = BitmapShader(avatar, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(Matrix().apply {
                setScale(scale, scale)
                postTranslate((ICON_SIZE - avatar.width * scale) / 2, (ICON_SIZE - avatar.height * scale) / 2)
            })
        }
        Canvas(bitmap).drawCircle(radius, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.shader = shader })
        return bitmap
    }
}

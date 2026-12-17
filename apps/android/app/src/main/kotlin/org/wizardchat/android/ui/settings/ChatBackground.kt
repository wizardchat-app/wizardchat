package org.wizardchat.android.ui.settings

import android.graphics.Bitmap
import android.graphics.Rect
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.matrix.ChatBackgroundStyle
import org.wizardchat.android.matrix.MediaMetadata
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.SheetTopBar
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.logoOutline
import org.wizardchat.android.ui.people.rememberImagePicker
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@Composable
fun ChatBackground(modifier: Modifier = Modifier) {
    val prefs = LocalPrefs.current
    ChatBackgroundFill(prefs.chatBackground, prefs.chatBackgroundImage, prefs.chatBackgroundDim, prefs.chatBackgroundPattern, modifier)
}

@Composable
internal fun ChatBackgroundThumbnail(modifier: Modifier = Modifier) {
    Box(modifier) {
        ChatBackground(Modifier.matchParentSize())
        Column(
            Modifier.fillMaxSize().padding(WZ.Space.space3),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space2, Alignment.CenterVertically),
        ) {
            Box(Modifier.size(22.dp, 7.dp).clip(CircleShape).background(theme.msgOtherBg))
            Box(Modifier.align(Alignment.End).size(18.dp, 7.dp).clip(CircleShape).background(theme.accent))
            Box(Modifier.size(26.dp, 7.dp).clip(CircleShape).background(theme.msgOtherBg))
        }
    }
}

@Composable
internal fun ChatBackgroundFill(
    style: ChatBackgroundStyle,
    image: ImageBitmap?,
    dim: Float,
    pattern: Float,
    modifier: Modifier = Modifier,
    hatScale: Float = 1f,
) {
    Box(modifier.background(theme.bgSecondary)) {
        when (style) {
            ChatBackgroundStyle.default -> Unit
            ChatBackgroundStyle.hats -> HatPattern(theme.textMuted.copy(alpha = pattern), hatScale, Modifier.fillMaxSize())
            ChatBackgroundStyle.photo -> if (image != null) {
                Image(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                Box(Modifier.fillMaxSize().background(theme.bgSecondary.copy(alpha = dim)))
            }
        }
    }
}

@Composable
private fun HatPattern(color: Color, scale: Float, modifier: Modifier = Modifier) {
    val density = LocalDensity.current
    Canvas(modifier) {
        val unit = with(density) { 1.dp.toPx() } * scale
        val hat = 32 * unit
        val alongX = 40 * unit
        val alongY = 22 * unit
        val lineGap = 70 * unit
        val outline = hatPath(hat)
        val columns = (size.width / alongX).toInt() + 2
        for (column in -1..columns) {
            val x = column * alongX
            val rise = column * alongY
            val first = floor((rise - hat) / lineGap).toInt()
            val last = ceil((size.height + rise) / lineGap).toInt()
            for (line in first..last) {
                translate(x, line * lineGap - rise) { drawPath(outline, color) }
            }
        }
    }
}

private fun hatPath(size: Float): Path {
    val scale = size / 400f
    return Path().apply {
        moveTo(logoOutline[0].x * scale, logoOutline[0].y * scale)
        logoOutline.drop(1).forEach { lineTo(it.x * scale, it.y * scale) }
        close()
    }
}

private class PreviewSource(val style: ChatBackgroundStyle, val image: Bitmap?, val isNew: Boolean)

@Composable
internal fun ChatBackgroundSection() {
    val prefs = LocalPrefs.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var previewing by remember { mutableStateOf<PreviewSource?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val pick = rememberImagePicker { uri ->
        scope.launch {
            val data = readBytes(context, uri) ?: return@launch
            val image = withContext(Dispatchers.Default) { MediaMetadata.decodeImage(data, 3000) } ?: return@launch
            previewing = PreviewSource(ChatBackgroundStyle.photo, image, isNew = true)
        }
    }
    val adjust: (ChatBackgroundStyle) -> Unit = { style ->
        if (style != ChatBackgroundStyle.default) {
            val image = if (style == ChatBackgroundStyle.photo) prefs.chatBackgroundImage?.asAndroidBitmap() else null
            previewing = PreviewSource(style, image, isNew = false)
        }
    }
    val open: (ChatBackgroundStyle) -> Unit = { style ->
        if (style == ChatBackgroundStyle.photo && prefs.chatBackgroundImage == null) {
            pick()
        } else if (style != prefs.chatBackground) {
            prefs.chatBackground = style
        } else {
            adjust(style)
        }
    }

    SettingsSection(tr("settings.appearance.chatBackground")) {
        SettingsItem {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5, Alignment.CenterHorizontally)) {
                BackgroundTile(ChatBackgroundStyle.default, tr("settings.appearance.chatBackgroundDefault"), open)
                BackgroundTile(ChatBackgroundStyle.hats, tr("settings.appearance.chatBackgroundHats"), open)
                BackgroundTile(ChatBackgroundStyle.photo, tr("settings.appearance.chatBackgroundPhoto"), open)
            }
        }
        if (prefs.chatBackground != ChatBackgroundStyle.default) {
            SettingsDivider()
            ActionRow(tr("settings.appearance.chatBackgroundAdjust"), "sliders") { adjust(prefs.chatBackground) }
        }
        if (prefs.chatBackground == ChatBackgroundStyle.photo && prefs.chatBackgroundImage != null) {
            SettingsDivider()
            ActionRow(tr("settings.appearance.chatBackgroundChoosePhoto"), "image", onClick = pick)
            SettingsDivider()
            ActionRow(tr("settings.appearance.chatBackgroundRemovePhoto"), "trash", destructive = true) { prefs.removeChatBackgroundPhoto() }
        }
    }
    error?.let { StatusText(it) }

    previewing?.let { source ->
        ChatBackgroundPreview(source, prefs.chatBackgroundDim, prefs.chatBackgroundPattern, onCancel = { previewing = null }) { image, dim, pattern ->
            previewing = null
            scope.launch {
                runCatching { if (image != null) withContext(Dispatchers.IO) { prefs.setChatBackgroundPhoto(image) } }
                    .onSuccess {
                        if (source.style == ChatBackgroundStyle.photo) prefs.chatBackgroundDim = dim
                        if (source.style == ChatBackgroundStyle.hats) prefs.chatBackgroundPattern = pattern
                        prefs.chatBackground = source.style
                        error = null
                    }
                    .onFailure { error = L10n.format("settings.appearance.chatBackgroundSaveFailed", it.text) }
            }
        }
    }
}

@Composable
private fun BackgroundTile(style: ChatBackgroundStyle, label: String, open: (ChatBackgroundStyle) -> Unit) {
    val prefs = LocalPrefs.current
    val selected = prefs.chatBackground == style
    val shape = RoundedCornerShape(WZ.Radius.lg)
    Column(
        Modifier
            .clip(RoundedCornerShape(WZ.Radius.md))
            .clickable(role = Role.RadioButton) { open(style) }
            .semantics { this.selected = selected }
            .padding(WZ.Space.space1),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        Box(
            Modifier
                .size(72.dp, 120.dp)
                .clip(shape)
                .border(if (selected) 2.5.dp else 1.dp, if (selected) theme.accent else theme.border, shape),
            contentAlignment = Alignment.Center,
        ) {
            ChatBackgroundFill(
                style, prefs.chatBackgroundImage, prefs.chatBackgroundDim, prefs.chatBackgroundPattern, Modifier.fillMaxSize(), hatScale = 0.45f,
            )
            if (style == ChatBackgroundStyle.photo && prefs.chatBackgroundImage == null) {
                PhIcon("image", size = WZ.SizeIcon.lg, tint = theme.textMuted)
            }
        }
        Text(
            label,
            style = wizardFont(WZ.FontSize.sm, if (selected) FontWeight.SemiBold else FontWeight.Normal),
            color = if (selected) theme.textPrimary else theme.textMuted,
        )
    }
}

private const val MAX_DIM = 0.8f

@Composable
private fun ChatBackgroundPreview(
    source: PreviewSource,
    initialDim: Float,
    initialPattern: Float,
    onCancel: () -> Unit,
    onDone: (Bitmap?, Float, Float) -> Unit,
) {
    var dim by remember { mutableFloatStateOf(initialDim) }
    var pattern by remember { mutableFloatStateOf(initialPattern) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    val image = remember(source) { source.image?.asImageBitmap() }
    Dialog(
        onCancel,
        DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        BoxWithConstraints(Modifier.fillMaxSize().background(theme.bgSecondary)) {
            val density = LocalDensity.current
            val screen = with(density) { Size(maxWidth.toPx(), maxHeight.toPx()) }
            val bitmap = source.image
            val base = if (bitmap != null) max(screen.width / bitmap.width, screen.height / bitmap.height) else 1f

            fun clamp(proposed: Offset, scale: Float): Offset {
                if (bitmap == null) return Offset.Zero
                val maxX = (bitmap.width * base * scale - screen.width) / 2
                val maxY = (bitmap.height * base * scale - screen.height) / 2
                return Offset(proposed.x.coerceIn(-maxX, maxX), proposed.y.coerceIn(-maxY, maxY))
            }

            if (image != null && bitmap != null) {
                Canvas(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(source) {
                            detectTransformGestures { _, pan, gestureZoom, _ ->
                                zoom = (zoom * gestureZoom).coerceIn(1f, 6f)
                                offset = clamp(offset + pan, zoom)
                            }
                        },
                ) {
                    val shown = Size(bitmap.width * base * zoom, bitmap.height * base * zoom)
                    drawImage(
                        image,
                        dstOffset = IntOffset(
                            ((size.width - shown.width) / 2 + offset.x).roundToInt(),
                            ((size.height - shown.height) / 2 + offset.y).roundToInt(),
                        ),
                        dstSize = IntSize(shown.width.roundToInt(), shown.height.roundToInt()),
                    )
                }
                Box(Modifier.fillMaxSize().background(theme.bgSecondary.copy(alpha = dim)))
            } else if (source.style == ChatBackgroundStyle.hats) {
                HatPattern(theme.textMuted.copy(alpha = pattern), 1f, Modifier.fillMaxSize())
            }

            Column(Modifier.fillMaxSize()) {
                SheetTopBar(
                    tr("settings.appearance.chatBackgroundPreview"),
                    leading = { CloseButton(onCancel) },
                    trailing = {
                        BarButton("check", tr("common.done"), {
                            val changed = bitmap != null && (source.isNew || zoom != 1f || offset != Offset.Zero)
                            onDone(if (changed) render(bitmap!!, screen, base * zoom, offset) else null, dim, pattern)
                        })
                    },
                    statusBarPadding = true,
                )
                Box(Modifier.padding(top = WZ.Space.space4)) { ChatPreview() }
                Spacer(Modifier.weight(1f))
                if (source.style != ChatBackgroundStyle.default) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(WZ.Space.space5),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                    ) {
                        if (bitmap != null) Text(
                            tr("settings.appearance.chatBackgroundHint"),
                            Modifier
                                .clip(CircleShape)
                                .background(theme.bgPrimary.copy(alpha = 0.8f))
                                .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space3),
                            style = wizardFont(WZ.FontSize.sm, FontWeight.Medium),
                            color = theme.textPrimary,
                        )
                        if (bitmap != null) {
                            SliderCard(
                                tr("settings.appearance.chatBackgroundDim"),
                                MAX_DIM - dim,
                                0f..MAX_DIM,
                                { dim = MAX_DIM - it },
                                { PhIcon("sun", size = WZ.SizeIcon.sm, tint = theme.textMuted) },
                                { PhIcon("sun", size = WZ.SizeIcon.lg, tint = theme.textPrimary) },
                            )
                        } else {
                            SliderCard(
                                tr("settings.appearance.chatBackgroundPattern"),
                                pattern,
                                0.04f..0.3f,
                                { pattern = it },
                                { HatIcon(20.dp, theme.textPrimary.copy(alpha = 0.3f)) },
                                { HatIcon(20.dp, theme.textPrimary) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SliderCard(
    label: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    onChange: (Float) -> Unit,
    low: @Composable () -> Unit,
    high: @Composable () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(WZ.Radius.xl))
            .background(theme.bgPrimary.copy(alpha = 0.92f))
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        low()
        Slider(
            value = value,
            onValueChange = onChange,
            valueRange = range,
            modifier = Modifier.weight(1f).semantics { contentDescription = label },
            colors = SliderDefaults.colors(thumbColor = theme.accent, activeTrackColor = theme.accent, inactiveTrackColor = theme.fill),
        )
        high()
    }
}

@Composable
private fun HatIcon(size: Dp, color: Color) {
    Canvas(Modifier.size(size)) { drawPath(hatPath(this.size.width), color) }
}

private fun render(source: Bitmap, screen: Size, scale: Float, offset: Offset): Bitmap {
    val shown = Size(source.width * scale, source.height * scale)
    val left = (shown.width / 2 - screen.width / 2 - offset.x) / scale
    val top = (shown.height / 2 - screen.height / 2 - offset.y) / scale
    val crop = Rect(
        left.roundToInt().coerceAtLeast(0),
        top.roundToInt().coerceAtLeast(0),
        min(source.width, (left + screen.width / scale).roundToInt()),
        min(source.height, (top + screen.height / scale).roundToInt()),
    )
    val outputHeight = min(screen.height, 2400f).roundToInt()
    val outputWidth = (outputHeight * screen.width / screen.height).roundToInt()
    val output = Bitmap.createBitmap(outputWidth, outputHeight, Bitmap.Config.ARGB_8888)
    android.graphics.Canvas(output).drawBitmap(source, crop, Rect(0, 0, outputWidth, outputHeight), android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
    return output
}

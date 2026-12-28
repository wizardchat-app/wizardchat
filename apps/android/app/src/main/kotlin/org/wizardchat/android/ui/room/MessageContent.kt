package org.wizardchat.android.ui.room

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.Animatable
import android.graphics.drawable.Drawable
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.widget.ImageView
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.core.content.FileProvider
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.MediaFailure
import org.wizardchat.android.matrix.MediaMetadata
import org.wizardchat.android.matrix.MediaVisibility
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.matrix.avatar
import org.wizardchat.android.matrix.colorId
import org.wizardchat.android.matrix.memberProfile
import org.wizardchat.android.ui.Avatar
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.UnreadDot
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.composer.GifStar
import org.wizardchat.android.ui.composer.PackThumb
import org.wizardchat.android.ui.theme.SenderName
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.trPlural
import org.wizardchat.core.MediaSource
import org.wizardchat.core.PersonaView
import org.wizardchat.core.ThreadSummaryView
import org.wizardchat.core.ThreadUnread
import org.wizardchat.tokens.WZ

/** Whether media should start covered: spoilers always, otherwise by the "Show media" setting */
@Composable
internal fun mediaHidden(revealed: Boolean, spoiler: String?, isPrivateRoom: Boolean): Boolean {
    if (revealed) return false
    if (spoiler != null) return true
    return when (LocalPrefs.current.mediaVisibility) {
        MediaVisibility.always -> false
        MediaVisibility.private -> !isPrivateRoom
        MediaVisibility.never -> true
    }
}

/** A frosted cover over hidden media */
@Composable
internal fun BoxScope.MaterialCover() {
    Box(Modifier.matchParentSize().background(theme.bgSecondary.copy(alpha = 0.82f)))
}

/** Taps that leave long presses to the message menu */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Modifier.messageTap(
    interactionSource: MutableInteractionSource? = null,
    onClick: () -> Unit,
): Modifier = combinedClickable(
    interactionSource = interactionSource,
    indication = null,
    onLongClick = LocalMessageLongPress.current,
    onClick = onClick,
)

/** A full-screen page over everything */
@Composable
internal fun FullScreenDialog(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            // The rail's settings are such a dialog, and an inherited policy wouldn't follow the toggle while it's open
            securePolicy = if (LocalPrefs.current.blockCapture) SecureFlagPolicy.SecureOn else SecureFlagPolicy.SecureOff,
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
        content = content,
    )
}

/** A `content://` URI other apps can read */
internal fun shareableUri(context: Context, file: File): Uri =
    FileProvider.getUriForFile(context, "${context.packageName}.files", file)

/** Opens a downloaded file in another app */
internal fun openFile(context: Context, file: File, mimetype: String?) {
    try {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(shareableUri(context, file), mimetype ?: "*/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(Intent.createChooser(intent, file.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Exception) {
        CopyToast.show(L10n.format("common.somethingWentWrong"))
    }
}

internal fun shareFile(context: Context, file: File, mimetype: String) {
    try {
        val intent = Intent(Intent.ACTION_SEND)
            .setType(mimetype)
            .putExtra(Intent.EXTRA_STREAM, shareableUri(context, file))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.startActivity(Intent.createChooser(intent, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Exception) {
        CopyToast.show(L10n.format("common.somethingWentWrong"))
    }
}

internal suspend fun saveToPhotos(context: Context, file: File, mimetype: String) {
    val isVideo = mimetype.startsWith("video/")
    val collection = if (isVideo) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    val saved = withContext(Dispatchers.IO) {
        runCatching {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
                put(MediaStore.MediaColumns.MIME_TYPE, mimetype)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val dir = if (isVideo) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "$dir/WizardChat")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(collection, values) ?: error("insert failed")
            resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            }
        }.isSuccess
    }
    if (!saved) CopyToast.show(L10n.format("common.somethingWentWrong"))
}

/** Shows a playing GIF/WebP drawable */
@Composable
internal fun AnimatedDrawable(drawable: Drawable, fit: Boolean, modifier: Modifier = Modifier) {
    AndroidView(
        factory = { context ->
            ImageView(context).apply {
                addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
                    override fun onViewAttachedToWindow(view: View) {
                        (this@apply.drawable as? Animatable)?.start()
                    }

                    override fun onViewDetachedFromWindow(view: View) = Unit
                })
            }
        },
        modifier = modifier,
        update = { view ->
            view.scaleType = if (fit) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_CROP
            if (view.drawable !== drawable) view.setImageDrawable(drawable)
            (drawable as? Animatable)?.takeIf { !it.isRunning }?.start()
        },
    )
}

/** The upload's percent once it has taken long enough to be worth showing */
@Composable
internal fun slowUpload(upload: Int?): Int? {
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(upload != null) {
        slow = false
        if (upload != null) {
            delay(500)
            slow = true
        }
    }
    return upload.takeIf { slow }
}

@Composable
internal fun UploadRing(percent: Int, color: Color, size: Dp = WZ.SizeIcon.lg) {
    val progress by animateFloatAsState(percent / 100f, label = "upload")
    if (percent >= 100 && progress >= 1f) {
        CircularProgressIndicator(Modifier.size(size), color, strokeWidth = 3.dp, trackColor = color.copy(alpha = 0.3f))
        return
    }
    CircularProgressIndicator(
        progress = { progress },
        modifier = Modifier.size(size),
        color = color,
        strokeWidth = 3.dp,
        trackColor = color.copy(alpha = 0.3f),
    )
}

@Composable
internal fun downloadPercent(source: MediaSource): Int? {
    val loader = LocalMedia.current
    val percent by remember(loader, source) { derivedStateOf { loader?.downloadPercent(source) } }
    return percent
}

@Composable
internal fun DownloadRing(source: MediaSource, color: Color, size: Dp = WZ.SizeIcon.lg, fallback: @Composable () -> Unit) {
    val percent = downloadPercent(source)
    if (percent != null) UploadRing(percent, color, size) else fallback()
}

@Composable
internal fun BoxScope.UploadOverlay(upload: Int?, covered: Boolean = false) {
    val percent = slowUpload(upload) ?: return
    RingDisc(
        percent,
        Modifier
            .align(if (covered) Alignment.BottomStart else Alignment.Center)
            .padding(WZ.Space.space3),
    )
}

@Composable
private fun RingDisc(percent: Int, modifier: Modifier = Modifier) {
    Box(modifier.background(theme.overlay, CircleShape).padding(WZ.Space.space4)) {
        UploadRing(percent, theme.textOnAccent)
    }
}

@Composable
fun ImageMessageView(
    media: ChatEntry.MediaContent,
    entry: ChatEntry? = null,
    isSticker: Boolean = false,
    isPrivateRoom: Boolean = true,
    spoiler: String? = null,
) {
    val prefs = LocalPrefs.current
    val loader = LocalMedia.current
    val animatesMedia = LocalAnimatesMedia.current
    val viewerActions = LocalMediaViewerActions.current
    val mediaTimeline = LocalMediaTimeline.current
    var revealed by remember { mutableStateOf(false) }
    var showViewer by remember { mutableStateOf(false) }
    val interaction = remember { MutableInteractionSource() }
    val holding by interaction.collectIsPressedAsState()
    val hidden = mediaHidden(revealed, spoiler, isPrivateRoom)
    val canAnimate = media.isAnimated || isSticker || media.mimetype in listOf("image/gif", "image/webp", "image/apng")
    val animate = canAnimate && (prefs.autoplayGifs || holding || animatesMedia)

    val preview = media.thumbnail.takeIf { !canAnimate }
    var image by remember { mutableStateOf<Bitmap?>(null) }
    var imageSource by remember { mutableStateOf<MediaSource?>(null) }
    var failure by remember(media.source) { mutableStateOf<MediaFailure?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var full by remember(media.source) { mutableStateOf<Bitmap?>(null) }
    var animated by remember(media.source) { mutableStateOf<Drawable?>(null) }
    var viewerAnimated by remember(media.source) { mutableStateOf<Drawable?>(null) }
    LaunchedEffect(media.source, preview, animate, showViewer, hidden, loader, attempt) {
        if (hidden || loader == null) return@LaunchedEffect
        if (animate && animated == null) animated = loader.animated(media.source)
        if (showViewer && canAnimate && viewerAnimated == null) viewerAnimated = loader.animated(media.source)
        val wanted = preview ?: media.source
        if (imageSource != wanted) {
            loader.loadImage(wanted, 800, serverThumbnail = preview == null)
                .onSuccess {
                    image = it
                    imageSource = wanted
                    failure = null
                }
                .onFailure { if (image == null) failure = MediaFailure.of(it) }
        }
        if (showViewer && !canAnimate && full == null) full = loader.image(media.source, null)
    }

    val maxWidth = if (isSticker) 160f else 260f
    val maxHeight = if (isSticker) 160f else 320f
    val width = media.width ?: maxWidth
    val height = media.height ?: (maxWidth * 0.75f)
    val scale = minOf(maxWidth / maxOf(width, 1f), maxHeight / maxOf(height, 1f), 1f)
    val shape = RoundedCornerShape(if (isSticker) 0.dp else 14.dp)

    Box(
        Modifier
            .size(maxOf(width * scale, 60f).dp, maxOf(height * scale, 60f).dp)
            .clip(shape)
            .messageTap(interaction) {
                when {
                    hidden -> revealed = true
                    image == null && failure != null -> {
                        failure = null
                        attempt++
                    }
                    else -> showViewer = true
                }
            }
            .semantics { contentDescription = media.body },
        contentAlignment = Alignment.Center,
    ) {
        val bitmap = image
        val drawable = animated
        val blur = if (hidden) Modifier.blur(24.dp) else Modifier
        when {
            animate && drawable != null && !hidden -> AnimatedDrawable(drawable, fit = isSticker, modifier = Modifier.fillMaxSize())
            bitmap != null -> Image(
                bitmap.asImageBitmap(),
                null,
                Modifier.fillMaxSize().then(blur),
                contentScale = if (isSticker) ContentScale.Fit else ContentScale.Crop,
            )
            else -> {
                val failed = failure
                if (failed != null && !hidden) {
                    Box(Modifier.matchParentSize().background(theme.fill))
                    MediaFailed(failed) {
                        failure = null
                        attempt++
                    }
                } else {
                    BlurhashPlaceholder(media.blurhash.takeIf { !hidden })
                    if (!hidden) {
                        val percent = slowUpload(downloadPercent(preview ?: media.source))
                        if (percent != null) RingDisc(percent) else Spinner(color = theme.textMuted)
                    }
                }
            }
        }
        if (hidden) {
            MaterialCover()
            if (spoiler != null) {
                SpoilerCover(spoiler)
            } else {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                    PhIcon("eye", tint = theme.textPrimary, size = WZ.SizeIcon.sm)
                    Text(tr("timeline.showMedia"), style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary)
                }
            }
        } else if (media.isAnimated && !animate) {
            Text(
                tr("composer.gif"),
                Modifier
                    .align(Alignment.TopStart)
                    .padding(WZ.Space.space3)
                    .background(theme.overlay, RoundedCornerShape(WZ.Radius.md))
                    .padding(horizontal = WZ.Space.space3, vertical = WZ.Space.space1),
                style = wizardFont(WZ.FontSize.xs, FontWeight.Bold),
                color = theme.textOnAccent,
            )
        }
        if (!hidden && (bitmap != null || drawable != null)) media.gif?.let { GifStar(it) }
        if (hidden || bitmap != null || drawable != null) {
            UploadOverlay(entry?.upload ?: downloadPercent(media.source).takeIf { !hidden }, covered = hidden)
        }
    }
    if (showViewer) {
        RoomMediaViewer(
            mediaTimeline.takeIf { !isSticker && entry != null },
            MediaViewerItem(media, entry, placeholder = full ?: image, placeholderAnimated = viewerAnimated.takeIf { canAnimate }, spoiler = spoiler),
            viewerActions.takeIf { !isSticker },
        ) {
            showViewer = false
            viewerAnimated = null
        }
    }
}

@Composable
fun MediaFailed(failure: MediaFailure, compact: Boolean = false, onRetry: (() -> Unit)? = null) {
    Column(
        Modifier.padding(WZ.Space.space3),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        PhIcon(if (failure == MediaFailure.Decrypt) "lock" else "warning", tint = theme.textMuted, size = WZ.SizeIcon.md)
        if (!compact) {
            Text(
                tr(if (failure == MediaFailure.Decrypt) "timeline.mediaDecryptFailed" else "timeline.mediaLoadFailed"),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                textAlign = TextAlign.Center,
            )
            if (onRetry != null) {
                Text(
                    tr("common.retry"),
                    Modifier.clickable(onClick = onRetry).padding(WZ.Space.space1),
                    style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                    color = theme.accent,
                )
            }
        }
    }
}

private const val MAX_ZOOM = 5f
private const val DOUBLE_TAP_ZOOM = 2.5f

@Composable
internal fun ZoomableBox(
    modifier: Modifier = Modifier,
    onDismissDrag: ((Offset) -> Unit)? = null,
    onDismissRelease: ((Offset) -> Unit)? = null,
    dismissOffset: () -> Offset = { Offset.Zero },
    onTap: (() -> Unit)? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val tapHandler by rememberUpdatedState(onTap)
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    fun clamp(value: Offset, zoom: Float): Offset {
        val maxX = size.width * (zoom - 1) / 2
        val maxY = size.height * (zoom - 1) / 2
        return Offset(value.x.coerceIn(-maxX, maxX), value.y.coerceIn(-maxY, maxY))
    }
    Box(
        modifier
            .clipToBounds()
            .onSizeChanged { size = it }
            .pointerInput(Unit) {
                detectTapGestures(onTap = { tapHandler?.invoke() }, onDoubleTap = { tap ->
                    if (scale > 1f) {
                        scale = 1f
                        offset = Offset.Zero
                    } else {
                        val center = Offset(size.width / 2f, size.height / 2f)
                        scale = DOUBLE_TAP_ZOOM
                        offset = clamp((center - tap) * (DOUBLE_TAP_ZOOM - 1), DOUBLE_TAP_ZOOM)
                    }
                })
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val start = down.position + dismissOffset()
                    var drag = Offset.Zero
                    var dismissing = false
                    do {
                        val event = awaitPointerEvent()
                        if (onDismissDrag != null && scale <= 1f && event.changes.size == 1) {
                            val change = event.changes[0]
                            drag = change.position + dismissOffset() - start
                            if (!dismissing && drag.y > viewConfiguration.touchSlop && drag.y > kotlin.math.abs(drag.x)) dismissing = true
                            if (dismissing) {
                                onDismissDrag(drag)
                                event.changes.forEach { if (it.positionChanged()) it.consume() }
                            }
                        } else if (event.changes.size > 1 || scale > 1f) {
                            val zoom = (scale * event.calculateZoom()).coerceIn(1f, MAX_ZOOM)
                            offset = clamp(offset + event.calculatePan(), zoom)
                            scale = zoom
                            event.changes.forEach { if (it.positionChanged()) it.consume() }
                        }
                    } while (event.changes.any { it.pressed })
                    if (dismissing) onDismissRelease?.invoke(drag)
                    if (scale < 1.05f) {
                        scale = 1f
                        offset = Offset.Zero
                    }
                }
            }
            .graphicsLayer(scaleX = scale, scaleY = scale, translationX = offset.x, translationY = offset.y),
        contentAlignment = Alignment.Center,
        content = content,
    )
}

@Composable
private fun BlurhashPlaceholder(hash: String?) {
    val image by produceState<Bitmap?>(null, hash) { value = hash?.let { MediaMetadata.blurhashImage(it) } }
    Box(Modifier.fillMaxSize().background(theme.fill)) {
        image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds) }
    }
}

@Composable
fun VideoMessageView(media: ChatEntry.MediaContent, spoiler: String? = null, entry: ChatEntry? = null) {
    val loader = LocalMedia.current
    val viewerActions = LocalMediaViewerActions.current
    val mediaTimeline = LocalMediaTimeline.current
    var revealed by remember { mutableStateOf(false) }
    var thumbnail by remember { mutableStateOf<Bitmap?>(null) }
    var showViewer by remember { mutableStateOf(false) }
    val width = 260f
    val ratio = (media.height ?: 9f) / maxOf(media.width ?: 16f, 1f)
    LaunchedEffect(media.thumbnail, loader) {
        val source = media.thumbnail ?: return@LaunchedEffect
        loader?.image(source, 600, serverThumbnail = false)?.let { thumbnail = it }
    }
    val description = tr("media.video")
    Box(
        Modifier
            .size(width.dp, minOf(width * ratio, 340f).dp)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.fill)
            .messageTap {
                if (spoiler != null && !revealed) revealed = true else showViewer = true
            }
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        val covered = spoiler != null && !revealed
        if (thumbnail == null) BlurhashPlaceholder(media.blurhash.takeIf { !covered })
        thumbnail?.let {
            Image(it.asImageBitmap(), null, Modifier.fillMaxSize().then(if (covered) Modifier.blur(24.dp) else Modifier), contentScale = ContentScale.Crop)
        }
        when {
            covered -> {
                MaterialCover()
                SpoilerCover(spoiler ?: "")
            }
            else -> Box(
                Modifier.size(WZ.Space.space11).background(theme.overlay, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                val percent = slowUpload(entry?.upload ?: downloadPercent(media.source))
                if (percent != null) {
                    UploadRing(percent, theme.textOnAccent)
                } else {
                    PhIcon("play", PhWeight.fill, size = WZ.SizeIcon.lg, tint = theme.textOnAccent)
                }
            }
        }
        if (covered) UploadOverlay(entry?.upload, covered = true)
        media.duration?.let { duration ->
            Text(
                Formats.duration(duration),
                Modifier.align(Alignment.BottomEnd).padding(WZ.Space.space4)
                    .background(theme.overlay, CircleShape)
                    .padding(horizontal = WZ.Space.space3, vertical = WZ.Space.space1),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.textOnAccent,
            )
        }
    }
    if (showViewer) {
        RoomMediaViewer(
            mediaTimeline.takeIf { entry != null },
            MediaViewerItem(media, entry, isVideo = true, placeholder = thumbnail, spoiler = spoiler),
            viewerActions,
            autoplay = true,
        ) { showViewer = false }
    }
}

@Composable
internal fun InlineVideo(file: File, active: Boolean, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val player = remember(file) {
        AudioPlayback.pauseCurrent()
        ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
            prepare()
            playWhenReady = true
        }
    }
    DisposableEffect(player) { onDispose { player.release() } }
    LaunchedEffect(player, active) { if (!active) player.pause() }
    AndroidView(
        factory = { PlayerView(it).apply { this.player = player } },
        modifier = modifier,
    )
}

@Composable
fun FileMessageView(media: ChatEntry.MediaContent, upload: Int? = null) {
    val loader = LocalMedia.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(false) }
    val kind = remember(media.filename, media.mimetype) { previewKind(media.filename, media.mimetype) }
    var previewing by remember { mutableStateOf(false) }
    if (previewing && kind != null) FilePreview(media, kind) { previewing = false }
    Row(
        Modifier
            .widthIn(max = WZ.Size.sidebar)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.fill)
            .messageTap {
                if (kind != null) {
                    previewing = true
                    return@messageTap
                }
                if (loader == null || loading) return@messageTap
                scope.launch {
                    loading = true
                    val file = runCatching { loader.file(media.source, media.filename) }.getOrNull()
                    loading = false
                    if (file != null) openFile(context, file, media.mimetype)
                }
            }
            .padding(WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        Box(
            Modifier.size(WZ.Space.space10).background(theme.accent.copy(alpha = 0.14f), RoundedCornerShape(WZ.Radius.lg)),
            contentAlignment = Alignment.Center,
        ) {
            val percent = slowUpload(upload)
            when {
                percent != null -> UploadRing(percent, theme.accent)
                loading -> DownloadRing(media.source, theme.accent) { Spinner(size = WZ.SizeIcon.md) }
                else -> PhIcon("file", size = WZ.SizeIcon.lg, tint = theme.accent)
            }
        }
        Column(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(
                media.filename,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            media.size?.let {
                Text(Formats.fileSize(it), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
            }
        }
        Spacer(Modifier.weight(0.001f))
    }
}

/** Plays one audio file */
class AudioPlayback(private val scope: CoroutineScope) {
    var isPlaying by mutableStateOf(false)
        private set
    var isLoading by mutableStateOf(false)
        private set
    var progress by mutableFloatStateOf(0f)
        private set
    private var player: MediaPlayer? = null
    private var file: File? = null
    private var loading: Job? = null

    fun toggle(load: suspend () -> File?) {
        if (isPlaying) {
            pause()
            return
        }
        if (isLoading) return
        if (current !== this) pauseCurrent()
        current = this
        file?.let { return play(it) }
        isLoading = true
        loading = scope.launch {
            val loaded = load()
            ensureActive()
            isLoading = false
            file = loaded
            loaded?.let { play(it) }
        }
    }

    private fun play(file: File) {
        val player = player ?: runCatching {
            MediaPlayer().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                setDataSource(file.path)
                prepare()
                setOnCompletionListener {
                    progress = 0f
                    this@AudioPlayback.release()
                }
            }
        }.getOrNull()?.also { player = it } ?: return
        player.start()
        isPlaying = true
    }

    fun pause() {
        player?.pause()
        isPlaying = false
        loading?.cancel()
        isLoading = false
    }

    /** Called while playing to move the waveform along */
    fun tick() {
        val player = player ?: return
        if (isPlaying && player.duration > 0) progress = player.currentPosition.toFloat() / player.duration
    }

    fun release() {
        pause()
        player?.release()
        player = null
        if (current === this) current = null
    }

    companion object {
        private var current: AudioPlayback? = null

        fun pauseCurrent() {
            current?.pause()
            current = null
        }
    }
}

/** The audio of an open room. It lives here because the lazy timeline drops rows that scroll away. */
class AudioPlaybacks(private val scope: CoroutineScope) {
    private val playbacks = mutableMapOf<String, AudioPlayback>()

    fun of(entry: ChatEntry): AudioPlayback {
        val galleryIndex = entry.id.indexOf('#').let { if (it < 0) "" else entry.id.substring(it) }
        val key = entry.eventId?.plus(galleryIndex) ?: entry.id
        // While it was still sending, the message had no event ID
        return playbacks.getOrPut(key) { playbacks.remove(entry.id) ?: AudioPlayback(scope) }
    }

    fun stopDeleted(entries: List<ChatEntry>) {
        if (playbacks.isEmpty()) return
        val deleted = entries.mapNotNullTo(HashSet()) { e -> e.eventId.takeIf { e.kind is ChatEntry.Kind.Redacted } }
        playbacks.keys.filter { it.substringBefore('#') in deleted }.forEach { playbacks.remove(it)?.release() }
    }

    fun release() {
        playbacks.values.forEach { it.release() }
        playbacks.clear()
    }
}

internal val LocalAudioPlaybacks = compositionLocalOf<AudioPlaybacks?> { null }

@Composable
internal fun rememberAudioPlaybacks(timeline: TimelineModel): AudioPlaybacks {
    val scope = rememberCoroutineScope()
    val playbacks = remember(timeline) { AudioPlaybacks(scope) }
    DisposableEffect(playbacks) { onDispose { playbacks.release() } }
    LaunchedEffect(playbacks, timeline.entries) { playbacks.stopDeleted(timeline.entries) }
    return playbacks
}

@Composable
fun AudioMessageView(entry: ChatEntry, media: ChatEntry.MediaContent, isVoice: Boolean, waveform: List<Float>) {
    val loader = LocalMedia.current
    val scope = rememberCoroutineScope()
    val own = remember { AudioPlayback(scope) }
    val playback = LocalAudioPlaybacks.current?.of(entry) ?: own
    DisposableEffect(own) { onDispose { own.release() } }
    LaunchedEffect(playback, playback.isPlaying) {
        while (playback.isPlaying && isActive) {
            playback.tick()
            delay(50)
        }
    }
    Row(
        Modifier.background(theme.fill, CircleShape).padding(WZ.Space.space4).padding(end = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        val label = if (playback.isPlaying) tr("common.pause") else tr("common.play")
        Box(
            Modifier.size(WZ.Space.space10).clip(CircleShape).background(theme.accent)
                .messageTap {
                    playback.toggle { runCatching { loader?.file(media.source, media.filename) }.getOrNull() }
                }
                .semantics { contentDescription = label },
            contentAlignment = Alignment.Center,
        ) {
            val percent = slowUpload(entry.upload)
            if (percent != null && !playback.isPlaying) {
                UploadRing(percent, theme.textOnAccent, WZ.SizeIcon.md)
            } else if (playback.isLoading) {
                DownloadRing(media.source, theme.textOnAccent, WZ.SizeIcon.md) { Spinner(size = WZ.SizeIcon.sm, color = theme.textOnAccent) }
            } else {
                PhIcon(if (playback.isPlaying) "pause" else "play", PhWeight.fill, size = WZ.SizeIcon.sm, tint = theme.textOnAccent)
            }
        }
        if (isVoice || waveform.isNotEmpty()) {
            WaveformView(
                if (waveform.isEmpty()) List(32) { 0.3f } else waveform,
                playback.progress,
                Modifier.size(WZ.SizeAvatar.xxl, WZ.Space.space8),
            )
        } else {
            Text(
                media.filename,
                Modifier.widthIn(max = WZ.SizeAvatar.xxl),
                style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        media.duration?.let {
            Text(Formats.duration(it), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
    }
}

/** Loudness bars of a voice message, filled up to [progress] */
@Composable
fun WaveformView(samples: List<Float>, progress: Float = 0f, modifier: Modifier = Modifier) {
    val played = theme.accent
    val rest = theme.textMuted.copy(alpha = 0.6f)
    androidx.compose.foundation.Canvas(modifier) {
        val barWidth = WZ.Space.space1.toPx()
        val step = 4.dp.toPx()
        val count = maxOf((size.width / step).toInt(), 1)
        val bars = resample(samples, count)
        bars.forEachIndexed { index, value ->
            val height = maxOf(3.dp.toPx(), value * size.height)
            drawRoundRect(
                color = if (index.toFloat() / bars.size < progress) played else rest,
                topLeft = Offset(index * step, (size.height - height) / 2),
                size = Size(barWidth, height),
                cornerRadius = CornerRadius(barWidth / 2),
            )
        }
    }
}

internal fun resample(samples: List<Float>, count: Int): List<Float> {
    if (samples.isEmpty()) return List(count) { 0.1f }
    return (0 until count).map { index ->
        val start = index * samples.size / count
        val end = maxOf(start + 1, (index + 1) * samples.size / count)
        minOf(1f, samples.subList(start, minOf(end, samples.size)).maxOrNull() ?: 0f)
    }
}

/**
 * A shared location. Android has no built-in map view, so it shows a pin card that opens the
 * location in the user's maps app.
 */
@Composable
fun LocationMessageView(geoUri: String, description: String?) {
    val context = LocalContext.current
    val parts = geoUri.removePrefix("geo:").split(';').firstOrNull()?.split(',')?.mapNotNull { it.toDoubleOrNull() }.orEmpty()
    if (parts.size < 2) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
            PhIcon("map-pin", tint = theme.textPrimary)
            Text(description ?: geoUri, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary)
        }
        return
    }
    val (lat, lon) = parts
    Column(
        Modifier
            .width(WZ.Size.sidebar)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .messageTap {
                val label = Uri.encode(description ?: "")
                val uri = Uri.parse("geo:$lat,$lon?q=$lat,$lon${if (label.isEmpty()) "" else "($label)"}")
                try {
                    context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: ActivityNotFoundException) {
                    context.startActivity(
                        Intent(Intent.ACTION_VIEW, Uri.parse("https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=16/$lat/$lon"))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            },
    ) {
        Box(
            Modifier.fillMaxWidth().height(WZ.SizeAvatar.xxl).background(theme.accent.copy(alpha = 0.10f)),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                PhIcon("map-pin", PhWeight.fill, size = WZ.SizeIcon.xl, tint = theme.accent)
                Text(
                    String.format(java.util.Locale.ROOT, "%.5f, %.5f", lat, lon),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().background(theme.fill).padding(WZ.Space.space4),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            PhIcon("map-pin", tint = theme.textPrimary)
            Text(
                description ?: tr("media.location"),
                Modifier.weight(1f),
                style = wizardFont(WZ.FontSize.md, FontWeight.Medium),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            PhIcon("arrow-square-out", tint = theme.textMuted)
        }
    }
}

@Composable
fun PollMessageView(poll: ChatEntry.PollContent, isOwn: Boolean, onVote: (String) -> Unit, onEnd: () -> Unit) {
    val hasVoted = poll.answers.any { it.votedByMe }
    val showsResults = poll.hasEnded || (poll.isDisclosed && hasVoted)
    Column(
        Modifier.widthIn(max = WZ.Size.panel).background(theme.fill, RoundedCornerShape(WZ.Radius.xl)).padding(WZ.Space.space5),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
            PhIcon("chart-bar-horizontal", tint = theme.textPrimary)
            Text(poll.question, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = theme.textPrimary)
        }
        poll.answers.forEach { answer ->
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(WZ.Radius.lg))
                    .background(theme.fill.copy(alpha = theme.fill.alpha * 0.6f))
                    .then(if (poll.hasEnded) Modifier else Modifier.messageTap { onVote(answer.id) })
                    .padding(WZ.Space.space4),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                    PhIcon(
                        if (answer.votedByMe) "check-circle" else "circle",
                        if (answer.votedByMe) PhWeight.fill else PhWeight.regular,
                        tint = if (answer.votedByMe) theme.accent else theme.textMuted,
                    )
                    Text(answer.text, Modifier.weight(1f), style = wizardFont(WZ.FontSize.md), color = theme.textPrimary)
                    if (showsResults) {
                        Text("${answer.votes}", style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textMuted)
                    }
                }
                if (showsResults) {
                    Box(Modifier.fillMaxWidth().height(WZ.Space.space3).clip(CircleShape).background(theme.fill)) {
                        Box(
                            Modifier.fillMaxHeight()
                                .fillMaxWidth(answer.votes.toFloat() / maxOf(poll.totalVotes, 1))
                                .clip(CircleShape)
                                .background(theme.accent),
                        )
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                when {
                    poll.hasEnded -> trPlural("timeline.finalResultsVotes", poll.totalVotes.toInt(), poll.totalVotes.toInt())
                    showsResults || hasVoted -> trPlural("timeline.poll.vote", poll.totalVotes.toInt(), poll.totalVotes.toInt())
                    else -> tr("timeline.poll.tapToVote")
                },
                Modifier.weight(1f),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
            )
            if (isOwn && !poll.hasEnded) {
                Text(
                    tr("timeline.poll.end"),
                    Modifier.messageTap(onClick = onEnd),
                    style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                    color = theme.control,
                )
            }
        }
    }
}

@Composable
fun ForwardedFrame(forwarded: Boolean, content: @Composable () -> Unit) {
    if (!forwarded) return content()
    Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        Box(Modifier.width(WZ.Space.space1).fillMaxHeight().background(theme.accent, CircleShape))
        Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            ForwardedLabel()
            content()
        }
    }
}

@Composable
fun ForwardedLabel() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
        PhIcon("arrow-bend-up-right", tint = theme.textMuted, size = WZ.SizeIcon.xs)
        Text(tr("timeline.forwarded"), style = wizardFont(WZ.FontSize.sm).copy(fontStyle = FontStyle.Italic), color = theme.textMuted)
    }
}

@Composable
fun ReplyQuoteView(quote: ChatEntry.ReplyQuote, isPrivateRoom: Boolean = true, modifier: Modifier = Modifier) {
    val kind = quote.mediaKind
    val media = quote.media
    val hidden = mediaHidden(false, if (quote.spoiler) "" else null, isPrivateRoom)
    val text = when {
        quote.undecryptable -> tr("timeline.couldNotDecrypt")
        else -> quote.text.ifEmpty { tr("timeline.originalMessage") }
    }
    Row(
        modifier.height(IntrinsicSize.Min).padding(bottom = WZ.Space.space2),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(WZ.Space.space1).fillMaxHeight().background(theme.accent, CircleShape))
        if (kind != null && media != null) ReplyMediaTile(kind, media, hidden)
        Column {
            SenderName(quote.senderName, quote.sender, wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), icon = false)
            EmojiText(
                text,
                quote.emotes,
                wizardFont(WZ.FontSize.sm).copy(fontStyle = if (quote.undecryptable) FontStyle.Italic else FontStyle.Normal),
                theme.textMuted,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun ReplyMediaTile(kind: ChatEntry.ReplyQuote.MediaKind, media: ChatEntry.MediaContent, hidden: Boolean) {
    val loader = LocalMedia.current
    val sticker = kind == ChatEntry.ReplyQuote.MediaKind.sticker
    val source = when {
        hidden -> null
        kind == ChatEntry.ReplyQuote.MediaKind.image || sticker -> media.source
        kind == ChatEntry.ReplyQuote.MediaKind.video -> media.thumbnail
        else -> null
    }
    var thumb by remember(source) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(source, loader) {
        if (source != null && loader != null) thumb = runCatching { loader.image(source, 96) }.getOrNull()
    }
    val shape = RoundedCornerShape(if (sticker) 0.dp else 4.dp)
    Box(Modifier.size(36.dp).clip(shape), contentAlignment = Alignment.Center) {
        val bitmap = thumb
        if (bitmap != null) {
            Image(bitmap.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = if (sticker) ContentScale.Fit else ContentScale.Crop)
        } else {
            Box(Modifier.fillMaxSize().background(theme.fill, shape))
            val icon = when {
                hidden -> "eye-slash"
                kind == ChatEntry.ReplyQuote.MediaKind.video -> "video-camera"
                kind == ChatEntry.ReplyQuote.MediaKind.audio -> "music-note"
                kind == ChatEntry.ReplyQuote.MediaKind.voice -> "microphone"
                kind == ChatEntry.ReplyQuote.MediaKind.file -> "file-text"
                else -> "image"
            }
            PhIcon(icon, tint = theme.textMuted, size = WZ.SizeIcon.sm)
        }
    }
}

@Composable
fun ReactionGlyph(key: String, size: Dp = WZ.SizeIcon.sm) {
    if (key.startsWith("mxc://")) {
        PackThumb(key, Modifier.size(size * 1.2f))
    } else {
        Text(key, fontSize = size.value.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReactionsBar(reactions: List<ChatEntry.ReactionGroup>, onTap: (String) -> Unit) {
    FlowRow(
        Modifier.padding(top = WZ.Space.space2),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        reactions.forEach { reaction ->
            val mine = reaction.reactedByMe
            Row(
                Modifier
                    .height(WZ.Space.space8)
                    .clip(CircleShape)
                    .background(if (mine) theme.accent.copy(alpha = 0.18f) else theme.fill)
                    .border(WZ.BorderWidth.thin, if (mine) theme.accent else Color.Transparent, CircleShape)
                    .messageTap { onTap(reaction.key) }
                    .padding(horizontal = WZ.Space.space4)
                    .semantics { contentDescription = "${reaction.key} ${reaction.count}" },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                ReactionGlyph(reaction.key)
                if (reaction.count > 1) {
                    Text(
                        "${reaction.count}",
                        style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                        color = if (mine) theme.accent else theme.textMuted,
                    )
                }
            }
        }
    }
}

@Composable
fun ReactionDetailsSheet(
    reactions: List<ChatEntry.ReactionGroup>,
    roomId: String,
    canReact: Boolean,
    onToggle: (String) -> Unit,
    onAdd: () -> Unit,
    onDismiss: () -> Unit,
) {
    val me = LocalSession.current.userId
    val total = reactions.sumOf { it.count }
    val reactors = reactions
        .flatMap { group -> group.senders.map { it to group.key } }
        .sortedBy { (userId, _) -> if (userId == me) 0 else 1 }
    WizardSheet(onDismiss) {
        Text(
            trPlural("timeline.reactionCount", total, total),
            Modifier.padding(horizontal = WZ.Space.space6).padding(bottom = WZ.Space.space5),
            style = wizardFont(WZ.FontSize.xl, FontWeight.Bold),
            color = theme.textPrimary,
        )
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = WZ.Space.space6),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            if (canReact) {
                ReactionPill(false, tr("timeline.addReaction"), true, onAdd) {
                    Box {
                        PhIcon("smiley", tint = theme.textMuted, size = WZ.SizeIcon.md)
                        PhIcon(
                            "plus",
                            PhWeight.bold,
                            size = WZ.SizeIcon.xs * 0.7f,
                            tint = theme.textMuted,
                            modifier = Modifier.align(Alignment.TopEnd).offset(x = WZ.Space.space2, y = -WZ.Space.space1),
                        )
                    }
                }
            }
            reactions.forEach { group ->
                ReactionPill(group.reactedByMe, "${group.key} ${group.count}", canReact, { onToggle(group.key) }) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2)) {
                        ReactionGlyph(group.key, WZ.SizeIcon.md)
                        Text("${group.count}", style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold))
                    }
                }
            }
        }
        LazyColumn(
            Modifier.fillMaxWidth().heightIn(max = 560.dp).navigationBarsPadding().padding(top = WZ.Space.space4),
        ) {
            items(reactors, key = { (userId, key) -> "$userId\u0000$key" }) { (userId, key) ->
                ReactorRow(roomId, userId, key, isMe = userId == me) { onToggle(key) }
            }
        }
    }
}

@Composable
private fun ReactionPill(selected: Boolean, label: String, enabled: Boolean, onClick: () -> Unit, content: @Composable () -> Unit) {
    Box(
        Modifier
            .defaultMinSize(minWidth = WZ.Space.space12, minHeight = WZ.Space.space10)
            .clip(CircleShape)
            .background(if (selected) theme.accent.copy(alpha = 0.18f) else theme.fill)
            .border(WZ.BorderWidth.thin, if (selected) theme.accent else theme.border, CircleShape)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = WZ.Space.space5)
            .semantics {
                contentDescription = label
                this.selected = selected
            },
        contentAlignment = Alignment.Center,
    ) {
        CompositionLocalProvider(LocalContentColor provides if (selected) theme.accent else theme.textPrimary) {
            content()
        }
    }
}

@Composable
private fun ReactorRow(roomId: String, userId: String, key: String, isMe: Boolean, onRemove: () -> Unit) {
    val session = LocalSession.current
    var name by remember(userId) { mutableStateOf<String?>(null) }
    LaunchedEffect(userId) { if (!isMe) name = session.memberProfile(userId, roomId).name }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = isMe, onClick = onRemove)
            .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        ReceiptAvatar(roomId, userId, WZ.SizeAvatar.md)
        Column(Modifier.weight(1f)) {
            Text(
                if (isMe) tr("nav.you") else name ?: userId,
                style = wizardFont(WZ.FontSize.lg, FontWeight.Medium),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (isMe) {
                Text(tr("timeline.reactionTapToRemove"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1)
            }
        }
        ReactionGlyph(key, WZ.SizeIcon.lg)
    }
}

@Composable
fun ReadReceiptsView(roomId: String, userIds: List<String>, readAt: Map<String, java.time.Instant> = emptyMap(), modifier: Modifier = Modifier) {
    var showList by remember { mutableStateOf(false) }
    val label = L10n.format("timeline.seenBy", userIds.size)
    val visible = userIds.take(if (userIds.size > 4) 3 else 4)
    val overflow = userIds.size - visible.size
    Row(
        modifier
            .clickable { showList = true }
            .padding(vertical = WZ.Space.space1)
            .semantics { contentDescription = label },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(-WZ.Space.space2),
    ) {
        visible.forEach { userId ->
            Box(Modifier.border(WZ.BorderWidth.thin, theme.bgPrimary, CircleShape)) {
                ReceiptAvatar(roomId, userId, 16.dp)
            }
        }
        if (overflow > 0) {
            Text(
                "+$overflow",
                Modifier.padding(start = WZ.Space.space4),
                style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold),
                color = theme.textMuted,
            )
        }
    }
    if (showList) {
        WizardSheet({ showList = false }) {
            Text(
                tr("timeline.seenByTitle"),
                Modifier.fillMaxWidth().padding(bottom = WZ.Space.space4),
                style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
            )
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 560.dp).navigationBarsPadding()) {
                items(userIds, key = { it }) { userId ->
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                    ) {
                        ReceiptAvatar(roomId, userId, 32.dp)
                        ReceiptName(roomId, userId, Modifier.weight(1f))
                        readAt[userId]?.let { date ->
                            Text(
                                if (Formats.isToday(date)) Formats.time(date) else Formats.abbreviatedDateTime(date),
                                style = wizardFont(WZ.FontSize.sm),
                                color = theme.textMuted,
                            )
                        }
                    }
                }
            }
        }
    }
}

val LocalThreadUnreads = compositionLocalOf { emptyMap<String, ThreadUnread>() }

@Composable
fun ThreadSummaryBadge(thread: ThreadSummaryView, roomId: String, rootId: String?, onOpen: () -> Unit) {
    val unread = rootId?.let { LocalThreadUnreads.current[it] }
    val latest = thread.latestSummary?.lineSequence()?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }
    val preview = when {
        thread.latestRedacted -> tr("timeline.messageDeleted")
        latest != null -> thread.latestSenderName?.let { "$it: $latest" } ?: latest
        thread.latestUndecryptable -> tr("timeline.couldNotDecrypt")
        else -> null
    }
    val hint = tr("timeline.openThread")
    Row(
        Modifier
            .padding(top = WZ.Space.space2)
            .widthIn(max = WZ.Size.panel)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.fill)
            .messageTap(onClick = onOpen)
            .semantics { onClick(label = hint) { onOpen(); true } }
            .padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        thread.latestSender?.let {
            Box {
                ReceiptAvatar(roomId, it, WZ.SizeAvatar.xs, thread.latestPersona)
                if (unread != null) {
                    UnreadDot(
                        unread.mentions > 0,
                        Modifier
                            .align(Alignment.BottomEnd)
                            .offset(x = WZ.Space.space1, y = WZ.Space.space1)
                            .border(WZ.BorderWidth.thick, theme.fill, CircleShape),
                    )
                }
            }
        }
        Text(
            trPlural("timeline.threadReplies", thread.replies.toInt(), thread.replies.toInt()),
            style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
            color = theme.accent,
        )
        preview?.let {
            Text(
                it,
                Modifier.weight(1f, fill = false),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        PhIcon("caret-right", size = WZ.SizeIcon.xs, tint = theme.textMuted, weight = PhWeight.bold)
    }
}

@Composable
private fun ReceiptAvatar(roomId: String, userId: String, size: Dp, persona: PersonaView? = null) {
    val session = LocalSession.current
    var name by remember(userId) { mutableStateOf<String?>(null) }
    var url by remember(userId) { mutableStateOf<String?>(null) }
    LaunchedEffect(userId) {
        val profile = session.memberProfile(userId, roomId)
        name = profile.name
        url = profile.avatarUrl
    }
    Avatar(persona?.displayName ?: name ?: userId, persona.avatar(url), size, id = persona.colorId(userId))
}

@Composable
private fun ReceiptName(roomId: String, userId: String, modifier: Modifier = Modifier) {
    val session = LocalSession.current
    var name by remember(userId) { mutableStateOf<String?>(null) }
    LaunchedEffect(userId) { name = session.memberProfile(userId, roomId).name }
    Column(modifier) {
        Text(name ?: userId, style = wizardFont(WZ.FontSize.lg, FontWeight.Medium), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (name != null) {
            Text(userId, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

internal fun Modifier.dismissDrag(
    offset: () -> Offset,
    onDrag: (Offset) -> Unit,
    onRelease: (Offset) -> Unit,
): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val start = down.position + offset()
        var drag = Offset.Zero
        var dismissing = false
        do {
            val event = awaitPointerEvent()
            val change = event.changes.firstOrNull() ?: break
            drag = change.position + offset() - start
            if (!dismissing && drag.y > viewConfiguration.touchSlop && drag.y > kotlin.math.abs(drag.x)) dismissing = true
            if (dismissing) {
                onDrag(drag)
                event.changes.forEach { if (it.positionChanged()) it.consume() }
            }
        } while (event.changes.any { it.pressed })
        if (dismissing) onRelease(drag)
    }
}

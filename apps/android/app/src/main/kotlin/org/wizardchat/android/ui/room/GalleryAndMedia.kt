package org.wizardchat.android.ui.room

import org.wizardchat.android.ui.WizardActionSheet
import android.graphics.Bitmap
import android.graphics.drawable.Drawable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.flow.first
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.geometry.Offset
import androidx.compose.animation.core.VectorConverter
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBarsIgnoringVisibility
import androidx.compose.foundation.layout.navigationBarsIgnoringVisibility
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.matrix.Emoji
import org.wizardchat.android.matrix.MediaFailure
import org.wizardchat.android.matrix.PacksStore
import org.wizardchat.android.matrix.RecentEmoji
import org.wizardchat.android.matrix.TimelineModel
import org.wizardchat.android.matrix.canSendEvent
import org.wizardchat.android.matrix.canSendMessage
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.composer.MediaPicker
import org.wizardchat.android.ui.composer.MediaPickerTab
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.LocalBottomBarInset
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardMenu
import org.wizardchat.android.ui.WizardTopBar
import org.wizardchat.android.ui.copyToClipboard
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.RoomSummary
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

@Composable
fun SpoilerCover(reason: String) {
    val hint = tr("timeline.tapToReveal")
    Column(
        Modifier.padding(WZ.Space.space4).semantics { contentDescription = "$reason $hint" },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
    ) {
        if (reason.isNotEmpty()) {
            Text(
                reason,
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Row(
            Modifier.background(theme.overlay, CircleShape).padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
        ) {
            PhIcon("eye-slash", size = WZ.SizeIcon.sm, tint = theme.textOnAccent)
            Text(tr("timeline.spoilerMedia"), style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textOnAccent)
        }
    }
}

/** Several pictures sent in a row, as one grid */
@Composable
fun GalleryGridView(items: List<ChatEntry>, isPrivateRoom: Boolean = true) {
    var openIndex by remember { mutableStateOf<Int?>(null) }
    val galleryLongPress = LocalGalleryLongPress.current
    val viewerActions = LocalMediaViewerActions.current
    val mediaTimeline = LocalMediaTimeline.current
    val all = items.mapNotNull { entry -> (entry.kind as? ChatEntry.Kind.Image)?.let { entry to it.media } }
    val visible = all.take(MAX_VISIBLE)
    val extra = all.size - visible.size
    val columns = if (visible.size <= 2) visible.size else if (visible.size == 4) 2 else 3
    val width = 260.dp
    val spacing = 3.dp
    val tile = (width - spacing * (columns - 1)) / maxOf(columns, 1)
    Column(
        Modifier
            .width(width)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .semantics { contentDescription = L10n.format("timeline.photos", all.size) },
        verticalArrangement = Arrangement.spacedBy(spacing),
    ) {
        visible.chunked(maxOf(columns, 1)).forEachIndexed { row, chunk ->
            Row(horizontalArrangement = Arrangement.spacedBy(spacing)) {
                chunk.forEachIndexed { column, (entry, media) ->
                    val index = row * columns + column
                    key(entry.id) {
                        val longPress = galleryLongPress?.let { { it(entry) } } ?: LocalMessageLongPress.current
                        CompositionLocalProvider(LocalMessageLongPress provides longPress) {
                            val waiting = entry.isSending && !entry.sendFailed && entry.upload == null && items.any { it.upload != null }
                            Box(Modifier.size(tile).alpha(if (waiting) 0.5f else 1f)) {
                                GalleryTile(
                                    media,
                                    entry.upload,
                                    entry.mediaSpoiler,
                                    isPrivateRoom,
                                    moreCount = if (index == visible.size - 1 && extra > 0) extra else 0,
                                ) { openIndex = index }
                            }
                        }
                    }
                }
            }
        }
    }
    openIndex?.let { start ->
        val viewerItems = all.map { MediaViewerItem(it.second, it.first) }
        viewerItems.getOrNull(start)?.let { item ->
            RoomMediaViewer(mediaTimeline, item, viewerActions, viewerItems) { openIndex = null }
        }
    }
}

private const val MAX_VISIBLE = 8

internal val LocalGalleryLongPress = compositionLocalOf<((ChatEntry) -> Unit)?> { null }

@Composable
private fun GalleryTile(media: ChatEntry.MediaContent, upload: Int?, spoiler: String?, isPrivateRoom: Boolean, moreCount: Int, onOpen: () -> Unit) {
    val loader = LocalMedia.current
    var image by remember { mutableStateOf<Bitmap?>(null) }
    var failure by remember(media.source) { mutableStateOf<MediaFailure?>(null) }
    var revealed by remember { mutableStateOf(false) }
    val hidden = mediaHidden(revealed, spoiler, isPrivateRoom)
    LaunchedEffect(media.source, media.thumbnail, hidden, loader) {
        if (hidden || loader == null) return@LaunchedEffect
        loader.loadImage(media.thumbnail ?: media.source, 400, serverThumbnail = media.thumbnail == null)
            .onSuccess {
                image = it
                failure = null
            }
            .onFailure { failure = MediaFailure.of(it) }
    }
    Box(
        Modifier.fillMaxSize().background(theme.fill).clipToBounds().messageTap { if (hidden) revealed = true else onOpen() },
        contentAlignment = Alignment.Center,
    ) {
        image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
        val failed = failure
        if (image == null && failed != null && !hidden && moreCount == 0) MediaFailed(failed, compact = true)
        if (hidden) {
            MaterialCover()
            PhIcon(if (spoiler != null) "eye-slash" else "eye", tint = theme.textPrimary)
        } else if (moreCount > 0) {
            Box(Modifier.matchParentSize().background(theme.overlay))
            Text("+$moreCount", style = wizardFont(WZ.FontSize.xxl, FontWeight.Bold), color = theme.textOnAccent)
        }
        if (moreCount == 0 || hidden) UploadOverlay(upload ?: downloadPercent(media.source).takeIf { !hidden }, covered = hidden)
    }
}

/** Swipes through pictures (and videos) full screen */
data class MediaViewerItem(
    val media: ChatEntry.MediaContent,
    val entry: ChatEntry? = null,
    val isVideo: Boolean = false,
    val placeholder: Bitmap? = null,
    val placeholderAnimated: Drawable? = null,
    val spoiler: String? = entry?.mediaSpoiler,
    val id: String = entry?.id ?: media.filename,
)

/** Every picture and video of the entries, oldest first, with galleries taken apart */
internal fun roomMedia(entries: List<ChatEntry>): List<MediaViewerItem> {
    val result = mutableListOf<MediaViewerItem>()
    fun collect(entry: ChatEntry) {
        when (val kind = entry.kind) {
            is ChatEntry.Kind.Image -> if (entry.galleryItems.size >= 2) entry.galleryItems.forEach(::collect) else result += MediaViewerItem(kind.media, entry)
            is ChatEntry.Kind.Video -> result += MediaViewerItem(kind.media, entry, isVideo = true)
            is ChatEntry.Kind.Gallery -> kind.items.forEach(::collect)
            else -> {}
        }
    }
    entries.forEach(::collect)
    return result
}

class MediaViewerActions(
    val reply: ((ChatEntry) -> Unit)?,
    val react: ((String, ChatEntry) -> Unit)?,
    val moreReactions: ((ChatEntry) -> Unit)?,
    val forward: ((ChatEntry) -> Unit)?,
    val showInChat: ((ChatEntry) -> Unit)?,
    val openAllMedia: (() -> Unit)?,
)

internal val LocalMediaViewerActions = compositionLocalOf<MediaViewerActions?> { null }

internal val LocalMediaTimeline = compositionLocalOf<TimelineModel?> { null }

/** Opens [start] among all pictures and videos of the timeline, or among [fallback] when it isn't in there */
@Composable
fun RoomMediaViewer(
    model: TimelineModel?,
    start: MediaViewerItem,
    actions: MediaViewerActions?,
    fallback: List<MediaViewerItem> = listOf(start),
    autoplay: Boolean = false,
    onDismiss: () -> Unit,
) {
    if (model != null) {
        DisposableEffect(model) {
            model.showsMediaViewer = true
            onDispose { model.showsMediaViewer = false }
        }
    }
    val entries = model?.entries
    val all = remember(entries) { entries?.let(::roomMedia).orEmpty() }
    val found = all.any { it.id == start.id }
    val items = remember(all, found, start, fallback) {
        if (!found) {
            fallback
        } else {
            all.map { if (it.id == start.id) it.copy(placeholder = start.placeholder, placeholderAnimated = start.placeholderAnimated) else it }
        }
    }
    val loadOlder: (suspend () -> Unit)? = if (found && model != null && !model.reachedStart) ({ model.paginateBackwards() }) else null
    MediaViewer(items, start.id, actions, loadOlder, autoplay, onDismiss)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MediaViewer(
    items: List<MediaViewerItem>,
    startId: String?,
    actions: MediaViewerActions? = null,
    onLoadOlder: (suspend () -> Unit)? = null,
    autoplay: Boolean = false,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val loader = LocalMedia.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val startIndex = remember { items.indexOfFirst { it.id == startId }.coerceAtLeast(0) }
    val latestItems by rememberUpdatedState(items)
    val pager = rememberPagerState(initialPage = startIndex) { latestItems.size }
    var currentId by remember { mutableStateOf(items.getOrNull(startIndex)?.id) }
    val revealed = remember { mutableStateMapOf<String, Boolean>().apply { startId?.let { put(it, true) } } }
    var autoplayId by remember { mutableStateOf(startId.takeIf { autoplay }) }
    var chrome by remember { mutableStateOf(true) }
    var menu by remember { mutableStateOf(false) }
    var reacting by remember { mutableStateOf(false) }
    var drag by remember { mutableStateOf(Offset.Zero) }
    var topHeight by remember { mutableIntStateOf(0) }
    var bottomHeight by remember { mutableIntStateOf(0) }
    val dismissDistance = with(density) { 120.dp.toPx() }
    val progress = (drag.y / (dismissDistance * 3)).coerceIn(0f, 1f)
    val chromeAlpha = (1f - progress * 4).coerceIn(0f, 1f)
    val item = items.getOrNull(pager.currentPage)
    val entry = item?.entry
    val bar = Color(0xFF1C1C1E).copy(alpha = 0.88f)
    val strip = rememberLazyListState(initialFirstVisibleItemIndex = startIndex)
    LaunchedEffect(pager) {
        snapshotFlow { pager.currentPage }.collect { page -> latestItems.getOrNull(page)?.let { currentId = it.id } }
    }
    LaunchedEffect(items) {
        val index = items.indexOfFirst { it.id == currentId }
        if (index >= 0 && index != pager.currentPage) pager.scrollToPage(index)
    }
    if (onLoadOlder != null) {
        val loadOlder by rememberUpdatedState(onLoadOlder)
        val nearOldest by remember { derivedStateOf { pager.currentPage <= OLDER_THRESHOLD || strip.firstVisibleItemIndex <= OLDER_THRESHOLD } }
        LaunchedEffect(nearOldest, items.size) {
            if (!nearOldest) return@LaunchedEffect
            val before = items.size
            while (isActive && latestItems.size == before) {
                loadOlder()
                delay(150)
            }
        }
    }
    fun close(then: () -> Unit) {
        onDismiss()
        then()
    }
    FullScreenDialog(onDismiss) {
        val view = LocalView.current
        LaunchedEffect(chrome) {
            val window = (view.parent as? DialogWindowProvider)?.window ?: return@LaunchedEffect
            WindowCompat.getInsetsController(window, view).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (chrome) show(WindowInsetsCompat.Type.systemBars()) else hide(WindowInsetsCompat.Type.systemBars())
            }
        }
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 1f - progress))) {
            val padding = with(density) { PaddingValues(top = topHeight.toDp(), bottom = bottomHeight.toDp()) }
            HorizontalPager(
                pager,
                Modifier.fillMaxSize().graphicsLayer {
                    translationX = drag.x
                    translationY = drag.y
                    scaleX = 1f - 0.3f * progress
                    scaleY = 1f - 0.3f * progress
                },
                key = { latestItems.getOrNull(it)?.id ?: it },
            ) { page ->
                val pageItem = latestItems.getOrNull(page) ?: return@HorizontalPager
                MediaPage(
                    pageItem,
                    active = page == pager.currentPage,
                    hidden = pageItem.spoiler != null && revealed[pageItem.id] != true,
                    autoplay = autoplayId == pageItem.id,
                    videoPadding = padding,
                    onReveal = { revealed[pageItem.id] = true },
                    onAutoplayed = { autoplayId = null },
                    onTap = { chrome = !chrome },
                    dismissOffset = { drag },
                    onDismissDrag = { drag = it },
                    onDismissRelease = { total ->
                        if (total.y > dismissDistance) {
                            onDismiss()
                        } else {
                            scope.launch { Animatable(total, Offset.VectorConverter).animateTo(Offset.Zero) { drag = value } }
                        }
                    },
                )
            }
            AnimatedVisibility(chrome, Modifier.align(Alignment.TopCenter), enter = fadeIn(), exit = fadeOut()) {
                Row(
                    Modifier.fillMaxWidth().onSizeChanged { topHeight = it.height }.graphicsLayer { alpha = chromeAlpha }.background(bar)
                        .windowInsetsPadding(WindowInsets.statusBarsIgnoringVisibility).height(WZ.Space.space11).padding(horizontal = WZ.Space.space3),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BarButton("x", tr("common.close"), onDismiss, tint = Color.White)
                    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        val page = if (items.size > 1) tr("timeline.pageIndicator", "${pager.currentPage + 1}", items.size) else null
                        if (entry != null) {
                            Text(entry.senderName, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                listOfNotNull(Formats.abbreviatedDateTime(entry.timestamp), page).joinToString(" · "),
                                style = wizardFont(WZ.FontSize.xs),
                                color = Color.White.copy(alpha = 0.7f),
                                maxLines = 1,
                            )
                        } else if (page != null) {
                            Text(page, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = Color.White)
                        }
                    }
                    val menuItems = buildList {
                        val eventEntry = entry?.takeIf { it.eventId != null }
                        val forward = actions?.forward
                        val showInChat = actions?.showInChat
                        val openAllMedia = actions?.openAllMedia
                        if (eventEntry != null && forward != null) add(MenuItem(tr("timeline.forward"), "arrow-bend-up-right") { close { forward(eventEntry) } })
                        if (eventEntry != null && showInChat != null) add(MenuItem(tr("settings.appearance.showInChat"), "chat-circle") { close { showInChat(eventEntry) } })
                        if (openAllMedia != null) add(MenuItem(tr("timeline.allMedia"), "images") { close(openAllMedia) })
                    }
                    if (menuItems.isNotEmpty()) {
                        Box {
                            BarButton("dots-three-vertical", tr("common.moreOptions"), { menu = true }, weight = PhWeight.bold, tint = Color.White)
                            WizardMenu(menu, { menu = false }, menuItems)
                        }
                    } else {
                        Spacer(Modifier.size(WZ.Space.space11))
                    }
                }
            }
            AnimatedVisibility(chrome, Modifier.align(Alignment.BottomCenter), enter = fadeIn(), exit = fadeOut()) {
                Column(Modifier.fillMaxWidth().onSizeChanged { bottomHeight = it.height }.graphicsLayer { alpha = chromeAlpha }.background(bar)) {
                    if (items.size > 1) {
                        ThumbnailStrip(items, currentId, strip, onLoadOlder != null, revealed) { index ->
                            scope.launch { pager.animateScrollToPage(index) }
                        }
                    }
                    Box(
                        Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBarsIgnoringVisibility).height(WZ.Space.space12).padding(horizontal = WZ.Space.space3),
                    ) {
                        Row(Modifier.align(Alignment.CenterStart), horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
                            val react = actions?.react
                            if (entry != null && entry.itemKey != null && react != null) {
                                Box {
                                    BarButton("smiley", tr("timeline.react"), { reacting = true }, tint = Color.White)
                                    DropdownMenu(reacting, { reacting = false }, containerColor = theme.bgTertiary) {
                                        Row(
                                            Modifier.padding(horizontal = WZ.Space.space3),
                                            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1),
                                        ) {
                                            val recentEmoji = RecentEmoji.shared
                                            recentEmoji.quickReactions.forEach { emoji ->
                                                val label = Emoji.labelOf(emoji)
                                                Box(
                                                    Modifier.size(WZ.Space.space10).clip(CircleShape)
                                                        .clickable {
                                                            reacting = false
                                                            recentEmoji.use(emoji, label)
                                                            react(emoji, entry)
                                                        }
                                                        .semantics { contentDescription = label },
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    Text(emoji, fontSize = WZ.SizeIcon.xl.value.sp)
                                                }
                                            }
                                        }
                                        val moreReactions = actions.moreReactions
                                        if (moreReactions != null) {
                                            DropdownMenuItem(
                                                text = { Text(tr("timeline.addReaction"), style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
                                                leadingIcon = { PhIcon("smiley", tint = theme.textPrimary) },
                                                onClick = {
                                                    reacting = false
                                                    close { moreReactions(entry) }
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                            val reply = actions?.reply
                            if (entry != null && entry.canBeRepliedTo && reply != null) {
                                BarButton("arrow-bend-up-left", tr("timeline.reply"), { close { reply(entry) } }, tint = Color.White)
                            }
                        }
                        if (item != null && loader != null) {
                            Row(Modifier.align(Alignment.CenterEnd)) {
                                val media = item.media
                                BarButton("download-simple", tr("common.saveToPhotos"), {
                                    scope.launch {
                                        val file = runCatching { loader.file(media.source, media.filename) }.getOrNull() ?: return@launch
                                        saveToPhotos(context, file, media.mimetype ?: if (item.isVideo) "video/mp4" else "image/png")
                                    }
                                }, tint = Color.White)
                                BarButton("export", tr("desktopPicker.share"), {
                                    scope.launch {
                                        val file = runCatching { loader.file(media.source, media.filename) }.getOrNull() ?: return@launch
                                        shareFile(context, file, media.mimetype ?: if (item.isVideo) "video/*" else "image/*")
                                    }
                                }, tint = Color.White)
                            }
                        }
                    }
                }
            }
        }
    }
}

private const val OLDER_THRESHOLD = 3

@Composable
private fun ThumbnailStrip(
    items: List<MediaViewerItem>,
    currentId: String?,
    state: LazyListState,
    loadingOlder: Boolean,
    revealed: Map<String, Boolean>,
    onSelect: (Int) -> Unit,
) {
    val thumb = WZ.Space.space10
    val leading = if (loadingOlder) 1 else 0
    var centeredId by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(currentId, items, leading) {
        val index = items.indexOfFirst { it.id == currentId }
        if (index < 0) return@LaunchedEffect
        snapshotFlow { state.layoutInfo.viewportSize.width }.first { it > 0 }
        if (centeredId == null || centeredId == currentId) state.scrollToItem(index + leading) else state.animateScrollToItem(index + leading)
        centeredId = currentId
    }
    BoxWithConstraints(Modifier.fillMaxWidth().padding(vertical = WZ.Space.space3)) {
        val side = ((maxWidth - thumb) / 2).coerceAtLeast(0.dp)
        LazyRow(
            Modifier.fillMaxWidth().height(thumb),
            state = state,
            contentPadding = PaddingValues(horizontal = side),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (loadingOlder) {
                item(key = "loading") {
                    Box(Modifier.size(thumb), contentAlignment = Alignment.Center) {
                        Spinner(size = WZ.SizeIcon.sm, color = Color.White)
                    }
                }
            }
            itemsIndexed(items, key = { _, it -> it.id }) { index, item ->
                StripThumb(item, item.id == currentId, item.spoiler != null && revealed[item.id] != true, thumb) { onSelect(index) }
            }
        }
    }
}

@Composable
private fun StripThumb(item: MediaViewerItem, selected: Boolean, hidden: Boolean, size: Dp, onClick: () -> Unit) {
    val loader = LocalMedia.current
    var image by remember(item.id) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(item.id, loader, hidden) {
        if (hidden) return@LaunchedEffect
        val media = item.media
        val source = if (item.isVideo) media.thumbnail else media.thumbnail ?: media.source
        if (loader != null && source != null) image = loader.image(source, 300)
    }
    val label = if (item.isVideo) tr("media.video") else tr("media.image")
    val shape = RoundedCornerShape(WZ.Radius.sm)
    Box(
        Modifier
            .size(size)
            .graphicsLayer { alpha = if (selected) 1f else 0.6f }
            .clip(shape)
            .background(Color.White.copy(alpha = 0.12f))
            .then(if (selected) Modifier.border(2.dp, Color.White, shape) else Modifier)
            .clickable(onClick = onClick)
            .semantics {
                contentDescription = label
                this.selected = selected
            },
        contentAlignment = Alignment.Center,
    ) {
        if (!hidden) image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
        if (hidden) {
            PhIcon("eye-slash", size = WZ.SizeIcon.sm, tint = Color.White)
        } else if (item.isVideo) {
            PhIcon("play", PhWeight.fill, size = WZ.SizeIcon.xs, tint = Color.White, modifier = Modifier.align(Alignment.BottomStart).padding(WZ.Space.space1))
        }
    }
}

@Composable
private fun MediaPage(
    item: MediaViewerItem,
    active: Boolean,
    hidden: Boolean,
    autoplay: Boolean,
    videoPadding: PaddingValues,
    onReveal: () -> Unit,
    onAutoplayed: () -> Unit,
    onTap: () -> Unit,
    dismissOffset: () -> Offset,
    onDismissDrag: (Offset) -> Unit,
    onDismissRelease: (Offset) -> Unit,
) {
    val media = item.media
    val isVideo = item.isVideo
    val loader = LocalMedia.current
    val scope = rememberCoroutineScope()
    var image by remember(media.source) { mutableStateOf<Bitmap?>(null) }
    var animated by remember(media.source) { mutableStateOf<Drawable?>(null) }
    var failure by remember(media.source) { mutableStateOf<MediaFailure?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var loadingVideo by remember { mutableStateOf(false) }
    var playing by remember { mutableStateOf<java.io.File?>(null) }
    fun play() {
        if (loadingVideo || loader == null) return
        scope.launch {
            loadingVideo = true
            playing = runCatching { loader.file(media.source, media.filename) }.getOrNull()
            loadingVideo = false
        }
    }
    LaunchedEffect(autoplay) {
        if (!autoplay) return@LaunchedEffect
        if (isVideo && !hidden) play()
        onAutoplayed()
    }
    LaunchedEffect(media.source, loader, attempt) {
        loader ?: return@LaunchedEffect
        if (isVideo) {
            media.thumbnail?.let { thumbnail ->
                loader.loadImage(thumbnail, 800, serverThumbnail = false)
                    .onSuccess { image = it }
                    .onFailure { failure = MediaFailure.of(it) }
            }
        } else {
            if (media.isAnimated) animated = loader.animated(media.source)
            loader.loadImage(media.source, null)
                .onSuccess { image = it }
                .onFailure { if (animated == null) failure = MediaFailure.of(it) }
        }
    }
    val file = playing
    Box(
        Modifier.fillMaxSize().background(theme.overlay)
            .then(if (isVideo) Modifier.dismissDrag(dismissOffset, onDismissDrag, onDismissRelease) else Modifier)
            .then(if (file == null) Modifier.clickable(interactionSource = null, indication = null, onClick = onTap) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        val drawable = animated ?: item.placeholderAnimated
        val bitmap = image ?: item.placeholder
        val failed = failure.takeIf { bitmap == null && drawable == null }
        when {
            hidden -> {
                bitmap?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize().blur(24.dp), contentScale = ContentScale.Fit) }
                Box(Modifier.fillMaxSize().clickable(interactionSource = null, indication = null, onClick = onReveal), contentAlignment = Alignment.Center) {
                    MaterialCover()
                    SpoilerCover(item.spoiler.orEmpty())
                }
            }
            isVideo && file != null -> InlineVideo(file, active, Modifier.fillMaxSize().padding(videoPadding))
            drawable != null -> ZoomableBox(Modifier.fillMaxSize(), onDismissDrag.takeUnless { isVideo }, onDismissRelease, dismissOffset, onTap) {
                AnimatedDrawable(drawable, fit = true, modifier = Modifier.fillMaxSize())
            }
            bitmap != null -> ZoomableBox(Modifier.fillMaxSize(), onDismissDrag.takeUnless { isVideo }, onDismissRelease, dismissOffset, onTap) {
                Image(bitmap.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
            }
            failed != null && !isVideo -> MediaFailed(failed) {
                failure = null
                attempt++
            }
            failed == null && !isVideo -> DownloadRing(media.source, theme.textOnAccent) { Spinner(color = theme.textOnAccent) }
            failed == null && media.thumbnail != null -> Spinner(color = theme.textOnAccent)
        }
        if (!isVideo && !hidden && image == null && (bitmap != null || drawable != null)) UploadOverlay(downloadPercent(media.source))
        if (isVideo && !hidden && file == null) {
            val label = tr("timeline.playVideo")
            Box(
                Modifier.size(WZ.SizeAvatar.xl).clip(CircleShape).background(theme.overlay)
                    .clickable { play() }
                    .semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) {
                DownloadRing(media.source, theme.textOnAccent) {
                    PhIcon(if (loadingVideo) "hourglass" else "play", if (loadingVideo) PhWeight.regular else PhWeight.fill, size = WZ.SizeIcon.lg, tint = theme.textOnAccent)
                }
            }
        }
    }
}

private enum class MediaSection(val title: String) {
    media("timeline.mediaTabMedia"),
    docs("timeline.mediaTabDocs"),
    links("timeline.mediaTabLinks"),
}

/** A room's pictures, videos, files and links */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoomMediaScreen(
    room: RoomSummary,
    client: WizardClient,
    onReply: ((ChatEntry) -> Unit)? = null,
    onShowInChat: ((ChatEntry) -> Unit)? = null,
    onBack: () -> Unit,
) {
    var section by remember { mutableStateOf(MediaSection.media) }
    val mediaModel = remember(room.id) {
        TimelineModel(client, room.id, onlyTypes = setOf(ChatEntry.ContentType.image, ChatEntry.ContentType.video))
    }
    val docsModel = remember(room.id) {
        TimelineModel(client, room.id, onlyTypes = setOf(ChatEntry.ContentType.file, ChatEntry.ContentType.audio))
    }
    val linksModel = remember(room.id) {
        TimelineModel(client, room.id, onlyTypes = setOf(ChatEntry.ContentType.text, ChatEntry.ContentType.notice, ChatEntry.ContentType.emote))
    }
    DisposableEffect(room.id) {
        onDispose {
            mediaModel.close()
            docsModel.close()
            linksModel.close()
        }
    }
    val model = when (section) {
        MediaSection.media -> mediaModel
        MediaSection.docs -> docsModel
        MediaSection.links -> linksModel
    }
    LaunchedEffect(section) { model.start() }
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val reactionPacks = remember { PacksStore() }
    var reactingTo by remember { mutableStateOf<Pair<TimelineModel, ChatEntry>?>(null) }
    var forwarding by remember { mutableStateOf<ChatEntry?>(null) }
    var canReply by remember { mutableStateOf(false) }
    var canReact by remember { mutableStateOf(false) }
    LaunchedEffect(room.id) {
        canReply = session.canSendMessage(room.id)
        canReact = session.canSendEvent(room.id, "m.reaction")
    }
    fun actions(model: TimelineModel) = MediaViewerActions(
        reply = onReply.takeIf { canReply },
        react = if (canReact) { key, entry -> scope.launch { model.toggleReaction(key, entry) } } else null,
        moreReactions = if (canReact) { entry -> reactingTo = model to entry } else null,
        forward = { entry -> if (entry.eventId != null) forwarding = entry },
        showInChat = onShowInChat,
        openAllMedia = null,
    )
    Column(Modifier.fillMaxSize().background(theme.bgSecondary)) {
        WizardTopBar(tr("timeline.mediaLinksAndDocs"), onBack = onBack)
        SegmentedPicker(
            MediaSection.entries.map { it to tr(it.title) },
            section,
            { section = it },
            Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space4),
        )
        when (section) {
            MediaSection.media -> MediaGrid(mediaModel, actions(mediaModel))
            MediaSection.docs -> DocsList(docsModel, actions(docsModel))
            MediaSection.links -> LinksList(linksModel, actions(linksModel))
        }
    }
    forwarding?.let { entry -> ForwardSheet(room.id, entry.eventId.orEmpty(), entry.summary) { forwarding = null } }
    reactingTo?.let { (model, entry) ->
        LaunchedEffect(entry.id) { reactionPacks.load(session, room.id) }
        MediaPicker(
            tab = MediaPickerTab.emoji,
            store = reactionPacks,
            onEmoji = { emoji, image -> scope.launch { model.toggleReaction(image?.url ?: emoji, entry) } },
            onSticker = {},
            onGif = {},
            onDismiss = { reactingTo = null },
            emojiOnly = true,
        )
    }
}

@Composable
private fun entryMenuItems(
    entry: ChatEntry,
    actions: MediaViewerActions,
    media: ChatEntry.MediaContent? = null,
    url: String? = null,
): List<MenuItem> {
    val context = LocalContext.current
    val loader = LocalMedia.current
    val scope = rememberCoroutineScope()
    fun withFile(media: ChatEntry.MediaContent, use: suspend (java.io.File) -> Unit) {
        val loader = loader ?: return
        scope.launch {
            val file = runCatching { loader.file(media.source, media.filename) }.getOrNull()
            if (file == null) CopyToast.show(L10n.format("common.somethingWentWrong")) else use(file)
        }
    }
    return buildList {
        val showInChat = actions.showInChat
        if (showInChat != null && entry.eventId != null) add(MenuItem(tr("settings.appearance.showInChat"), "chat-circle") { showInChat(entry) })
        if (url != null) {
            add(MenuItem(tr("desktopPicker.share"), "export") { shareText(context, url) })
        }
        if (media != null && loader != null) {
            add(MenuItem(tr("desktopPicker.share"), "export") {
                withFile(media) { shareFile(context, it, media.mimetype ?: "*/*") }
            })
            if (canSaveToDownloads || media.mimetype.orEmpty().startsWith("image/")) {
                add(MenuItem(tr("common.download"), "download-simple") { withFile(media) { downloadMedia(context, media, it) } })
            }
        }
    }
}

private fun shareText(context: android.content.Context, text: String) {
    val intent = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
        .putExtra(android.content.Intent.EXTRA_TEXT, text)
    context.startActivity(android.content.Intent.createChooser(intent, null).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
}

@OptIn(ExperimentalFoundationApi::class)
private fun <T> LazyListScope.monthSections(items: List<T>, timestamp: (T) -> java.time.Instant, key: (T) -> Any, content: @Composable (T) -> Unit) {
    items.groupBy { Formats.monthYear(timestamp(it)) }.forEach { (month, group) ->
        stickyHeader(key = "month:$month") { MonthHeader(month) }
        items(group, key = key) { content(it) }
    }
}

@Composable
private fun MonthHeader(month: String) {
    Text(
        month,
        Modifier.fillMaxWidth().background(theme.bgSecondary).padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space2),
        style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
        color = theme.textMuted,
    )
}

@Composable
private fun LoadMoreFooter(model: TimelineModel, isEmpty: Boolean, emptyText: String, emptyIcon: String) {
    if (!model.reachedStart) {
        Box(Modifier.fillMaxWidth().padding(WZ.Space.space8), contentAlignment = Alignment.Center) {
            Spinner(color = theme.textMuted)
        }
        LaunchedEffect(model) {
            while (isActive && !model.reachedStart) {
                model.paginateBackwards()
                delay(150)
            }
        }
    } else if (isEmpty) {
        EmptyState(tr(emptyText), emptyIcon, Modifier.padding(top = WZ.Space.space10))
    }
}

/** An icon, a title and an optional description in the middle of an empty page */
@Composable
internal fun EmptyState(title: String, icon: String, modifier: Modifier = Modifier, description: String? = null) {
    Column(
        modifier.fillMaxWidth().padding(horizontal = WZ.Space.space8),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        PhIcon(icon, size = WZ.SizeIcon.xxl, tint = theme.textMuted)
        Text(title, style = wizardFont(WZ.FontSize.xl, FontWeight.Bold), color = theme.textPrimary, textAlign = TextAlign.Center)
        if (description != null) {
            Text(description, style = wizardFont(WZ.FontSize.md), color = theme.textMuted, textAlign = TextAlign.Center)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MediaGrid(model: TimelineModel, actions: MediaViewerActions) {
    var openId by remember { mutableStateOf<String?>(null) }
    val media = remember(model.entries) { roomMedia(model.entries) }
    val items = media.asReversed().mapNotNull { item -> item.entry?.let { item to it } }
    val sections = items.indices.groupBy { Formats.monthYear(items[it].second.timestamp) }
    LazyVerticalGrid(
        GridCells.Fixed(3),
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = LocalBottomBarInset.current),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space1),
    ) {
        sections.forEach { (month, indices) ->
            item(key = "month:$month", span = { GridItemSpan(maxLineSpan) }) { MonthHeader(month) }
            items(indices, key = { items[it].first.id }) { index ->
                val (item, entry) = items[index]
                var menu by remember { mutableStateOf(false) }
                Box(Modifier.aspectRatio(1f).combinedClickable(onLongClick = { menu = true }) { openId = item.id }) {
                    MediaThumb(item.media, item.isVideo)
                    if (menu) WizardActionSheet({ menu = false }, entryMenuItems(entry, actions, item.media))
                }
            }
        }
        item(span = { GridItemSpan(maxLineSpan) }) {
            LoadMoreFooter(model, items.isEmpty(), "timeline.noPhotosOrVideos", "images")
        }
    }
    openId?.let { id ->
        media.firstOrNull { it.id == id }?.let { start -> RoomMediaViewer(model, start, actions) { openId = null } }
    }
}

@Composable
private fun MediaThumb(media: ChatEntry.MediaContent, isVideo: Boolean) {
    val loader = LocalMedia.current
    var image by remember(media.source) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(media.source, loader) {
        val source = if (isVideo) media.thumbnail else media.thumbnail ?: media.source
        if (loader != null && source != null) image = loader.image(source, 300)
    }
    val label = if (isVideo) tr("media.video") else tr("media.image")
    Box(Modifier.fillMaxSize().background(theme.fill).clipToBounds().semantics { contentDescription = label }) {
        image?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
        if (isVideo) {
            Row(
                Modifier.align(Alignment.BottomStart).padding(WZ.Space.space2),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space1),
            ) {
                PhIcon("video-camera", PhWeight.regular, size = WZ.SizeIcon.xs, tint = theme.textOnAccent)
                media.duration?.let {
                    Text(Formats.duration(it), style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold), color = theme.textOnAccent)
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DocsList(model: TimelineModel, actions: MediaViewerActions) {
    val items = model.entries.asReversed().flatMap { entry ->
        (entry.kind as? ChatEntry.Kind.Gallery)?.items?.asReversed() ?: listOf(entry)
    }.mapNotNull { entry ->
        when (val kind = entry.kind) {
            is ChatEntry.Kind.File -> entry to kind.media
            is ChatEntry.Kind.Audio -> if (!kind.isVoice) entry to kind.media else null
            else -> null
        }
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBarInset.current)) {
        monthSections(items, { it.first.timestamp }, { it.first.id }) { (entry, media) ->
            DocRow(entry, media, actions)
        }
        item { LoadMoreFooter(model, items.isEmpty(), "timeline.noDocuments", "file") }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DocRow(entry: ChatEntry, media: ChatEntry.MediaContent, actions: MediaViewerActions) {
    val context = LocalContext.current
    val loader = LocalMedia.current
    val scope = rememberCoroutineScope()
    val kind = remember(media.filename, media.mimetype) { previewKind(media.filename, media.mimetype) }
    var menu by remember { mutableStateOf(false) }
    var previewing by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    if (previewing && kind != null) FilePreview(media, kind) { previewing = false }
    val extension = media.filename.substringAfterLast('.', "").lowercase()
    val icon = when {
        media.mimetype.orEmpty().startsWith("audio/") -> "music-note"
        kind != null -> "file-text"
        else -> "file"
    }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(onLongClick = { menu = true }) {
                    if (kind != null) {
                        previewing = true
                    } else if (loader != null && !loading) {
                        scope.launch {
                            loading = true
                            val file = runCatching { loader.file(media.source, media.filename) }.getOrNull()
                            loading = false
                            if (file != null) openFile(context, file, media.mimetype)
                        }
                    }
                }
                .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
        ) {
            Box(
                Modifier.size(WZ.Space.space12).background(theme.fill, RoundedCornerShape(WZ.Radius.lg)),
                contentAlignment = Alignment.Center,
            ) {
                if (loading) {
                    DownloadRing(media.source, theme.accent) { Spinner(size = WZ.SizeIcon.md) }
                } else {
                    PhIcon(icon, size = WZ.SizeIcon.lg, tint = theme.accent)
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
                Text(
                    media.filename,
                    style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                    color = theme.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.MiddleEllipsis,
                )
                Text(
                    listOfNotNull(media.size?.let { Formats.fileSize(it) }, extension.ifEmpty { null }).joinToString(" · "),
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textMuted,
                    maxLines = 1,
                )
                Text(
                    "${entry.senderName} · ${Formats.abbreviatedDate(entry.timestamp)}",
                    style = wizardFont(WZ.FontSize.xs),
                    color = theme.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (menu) WizardActionSheet({ menu = false }, entryMenuItems(entry, actions, media))
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun LinksList(model: TimelineModel, actions: MediaViewerActions) {
    val uriHandler = LocalUriHandler.current
    val seen = HashSet<String>()
    val items = model.entries.asReversed().flatMap { entry ->
        val body = (entry.kind as? ChatEntry.Kind.Message)?.body ?: return@flatMap emptyList()
        MessageText.allWebURLs(entry.masked ?: body).mapNotNull { url ->
            val id = "${entry.id}|$url"
            if (seen.add(id)) Triple(id, url, entry) else null
        }
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBarInset.current)) {
        monthSections(items, { it.third.timestamp }, { it.first }) { (_, url, entry) ->
            var menu by remember { mutableStateOf(false) }
            Box {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .combinedClickable(onLongClick = { menu = true }) { runCatching { uriHandler.openUri(url) } }
                        .padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space3),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
                ) {
                    Box(
                        Modifier.size(WZ.Space.space12).background(theme.fill, RoundedCornerShape(WZ.Radius.lg)),
                        contentAlignment = Alignment.Center,
                    ) {
                        PhIcon("link-simple", PhWeight.regular, size = WZ.SizeIcon.lg, tint = theme.accent)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
                        Text(
                            android.net.Uri.parse(url).host?.removePrefix("www.") ?: url,
                            style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                            color = theme.textPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(url, style = wizardFont(WZ.FontSize.sm), color = theme.linkColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            "${entry.senderName} · ${Formats.abbreviatedDate(entry.timestamp)}",
                            style = wizardFont(WZ.FontSize.xs),
                            color = theme.textMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (menu) WizardActionSheet({ menu = false }, entryMenuItems(entry, actions, url = url))
            }
        }
        item { LoadMoreFooter(model, items.isEmpty(), "timeline.noLinks", "link-simple") }
    }
}

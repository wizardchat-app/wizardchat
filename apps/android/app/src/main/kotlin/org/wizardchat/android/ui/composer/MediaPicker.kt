package org.wizardchat.android.ui.composer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.drawable.Drawable
import androidx.compose.foundation.Image
import kotlinx.coroutines.delay
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.Role
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.DisposableEffect
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.wizardchat.android.ui.WizardSearchField
import org.wizardchat.android.ui.home.RoomSwipe
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.Emoji
import org.wizardchat.android.matrix.ImagePack
import org.wizardchat.android.matrix.PacksStore
import org.wizardchat.android.matrix.RecentEmoji
import org.wizardchat.android.matrix.text
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.SegmentedPicker
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.home.claimsHorizontalSwipe
import org.wizardchat.android.ui.room.AnimatedDrawable
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.core.GifFavourite
import org.wizardchat.core.PackImage
import org.wizardchat.tokens.WZ

enum class MediaPickerTab { emoji, stickers, gif }

/** Settings the composer keeps on the device (drafts, recent emoji, GIF favourites) */
internal val composerDefaults
    get() = WizardApplication.instance.getSharedPreferences("composer", Context.MODE_PRIVATE)

internal var lastPickerTab: MediaPickerTab
    get() = MediaPickerTab.entries.find { it.name == composerDefaults.getString("pickerTab", null) } ?: MediaPickerTab.stickers
    set(tab) = composerDefaults.edit().putString("pickerTab", tab.name).apply()

/** The floating "liquid glass" background of the composer's bubbles */
internal fun Modifier.floatingGlass(shape: Shape, color: androidx.compose.ui.graphics.Color) =
    clip(shape).background(color)

/**
 * The emoji/sticker/GIF sheet. With [emojiOnly] (reactions) only the emoji tab is shown and picking
 * one closes the sheet.
 */
@Composable
fun MediaPicker(
    tab: MediaPickerTab,
    store: PacksStore,
    onEmoji: (String, PackImage?) -> Unit,
    onSticker: (PackImage) -> Unit,
    onGif: suspend (GifFavourite) -> Unit,
    onDismiss: () -> Unit,
    emojiOnly: Boolean = false,
) {
    var current by remember { mutableStateOf(tab) }
    WizardSheet(onDismiss) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(0.9f)) {
            Box(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
                if (!emojiOnly) {
                    val tabs = listOf(
                        MediaPickerTab.emoji to tr("common.emoji"),
                        MediaPickerTab.stickers to tr("room.settings.widgets.stickers"),
                        MediaPickerTab.gif to tr("composer.gif"),
                    )
                    SegmentedPicker(
                        tabs,
                        current,
                        { current = it },
                        Modifier.width(WZ.Size.sidebar).align(Alignment.Center),
                        selectedColor = theme.bgPrimary,
                    )
                }
                Box(Modifier.align(Alignment.CenterStart)) {
                    CloseButton(onDismiss)
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when (current) {
                    MediaPickerTab.emoji -> EmojiGrid(store.packs) { emoji, image ->
                        onEmoji(emoji, image)
                        if (emojiOnly) onDismiss()
                    }
                    MediaPickerTab.stickers -> StickerGrid(store.packs, store.isLoading) { sticker ->
                        onSticker(sticker)
                        onDismiss()
                    }
                    MediaPickerTab.gif -> GifPicker { gif ->
                        onGif(gif)
                        onDismiss()
                    }
                }
            }
        }
    }
}

@Composable
fun MediaPickerPanel(
    tab: MediaPickerTab,
    onTabChange: (MediaPickerTab) -> Unit,
    store: PacksStore,
    onEmoji: (String, PackImage?) -> Unit,
    onSticker: (PackImage) -> Unit,
    onGif: suspend (GifFavourite) -> Unit,
    searching: Boolean,
    onSearchingChange: (Boolean) -> Unit,
    onBackspace: () -> Unit,
    onManage: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var search by remember(tab) { mutableStateOf("") }
    val searchFocus = remember { FocusRequester() }
    DisposableEffect(Unit) {
        RoomSwipe.paused = true
        onDispose { RoomSwipe.paused = false }
    }

    fun stopSearching() {
        search = ""
        onSearchingChange(false)
    }

    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(top = WZ.Space.space2).height(56.dp).padding(horizontal = WZ.Space.space3),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (searching) {
                WizardSearchField(
                    search,
                    { search = it },
                    when (tab) {
                        MediaPickerTab.emoji -> tr("composer.searchEmoji")
                        MediaPickerTab.stickers -> tr("composer.searchStickers")
                        MediaPickerTab.gif -> tr("composer.searchGifs")
                    },
                    Modifier.weight(1f).focusRequester(searchFocus),
                    clearable = false,
                )
                LaunchedEffect(Unit) { runCatching { searchFocus.requestFocus() } }
                PickerBarButton(tr("common.close"), false, ::stopSearching) { tint -> PhIcon("x", size = WZ.SizeIcon.md, tint = tint) }
            } else {
                PickerBarButton(tr("settings.emojisStickers.title"), false, onManage) { tint -> PhIcon("pencil-simple", size = WZ.SizeIcon.md, tint = tint) }
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    IconSegmentedPicker(
                        listOf(
                            Triple(MediaPickerTab.emoji, "smiley", tr("common.emoji")),
                            Triple(MediaPickerTab.stickers, "sticker", tr("room.settings.widgets.stickers")),
                            Triple(MediaPickerTab.gif, "gif", tr("composer.gif")),
                        ),
                        tab,
                        onTabChange,
                    )
                }
                PickerBarButton(tr("common.search"), false, { onSearchingChange(true) }) { tint -> PhIcon("magnifying-glass", size = WZ.SizeIcon.md, tint = tint) }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (tab) {
                MediaPickerTab.emoji -> EmojiGrid(store.packs, search = search, onBackspace = onBackspace, onPick = onEmoji)
                MediaPickerTab.stickers -> StickerGrid(store.packs, store.isLoading, search, onSticker)
                MediaPickerTab.gif -> GifPicker(search, onGif)
            }
        }
    }
}

@Composable
private fun <T> IconSegmentedPicker(options: List<Triple<T, String, String>>, selected: T, onSelect: (T) -> Unit) {
    SingleChoiceSegmentedButtonRow {
        options.forEachIndexed { index, (value, icon, label) ->
            SegmentedButton(
                selected = selected == value,
                onClick = { onSelect(value) },
                shape = SegmentedButtonDefaults.itemShape(index, options.size),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = theme.bgPrimary,
                    activeContentColor = theme.accent,
                    inactiveContainerColor = theme.fill,
                    inactiveContentColor = theme.textPrimary,
                    activeBorderColor = theme.accent,
                    inactiveBorderColor = theme.border,
                ),
                icon = {},
                modifier = Modifier.semantics { contentDescription = label },
            ) {
                PhIcon(icon, size = WZ.SizeIcon.md, tint = if (selected == value) theme.accent else theme.textPrimary, modifier = Modifier.padding(horizontal = WZ.Space.space4))
            }
        }
    }
}

@Composable
internal fun EmojiGrid(
    packs: List<ImagePack>,
    unicodeOnly: Boolean = false,
    search: String? = null,
    onBackspace: (() -> Unit)? = null,
    onPick: (String, PackImage?) -> Unit,
) {
    var ownSearch by remember { mutableStateOf("") }
    val panel = search != null
    val query = search ?: ownSearch
    val recentEmoji = RecentEmoji.shared
    val recent = recentEmoji.entries.filter { !unicodeOnly || it.url == null }
    val emojiPacks = packs.mapNotNull { pack -> pack.images.filter { it.emoticon }.takeIf { it.isNotEmpty() }?.let { pack.name to it } }
    val customEmoji = emojiPacks.flatMap { it.second }
    val gridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val groups = remember { Emoji.groups }
    val all = remember { Emoji.all }

    fun rememberRecent(emoji: String) = recentEmoji.use(emoji, Emoji.labelOf(emoji))
    fun rememberRecent(image: PackImage) = recentEmoji.use(":${image.shortcode}:", image.shortcode, image.url)

    val recentTitle = tr("composer.recentEmoji")
    val customTitle = tr("composer.customEmoji")
    val nav = ArrayList<PickerNavItem>()
    val headerIndex = HashMap<String, Int>()
    if (query.isEmpty()) {
        var index = 0
        if (recent.isNotEmpty()) {
            nav += PickerNavItem("recent", recentTitle, icon = "clock")
            headerIndex["recent"] = index
            index += 1 + recent.size
        }
        if (panel) {
            emojiPacks.forEachIndexed { i, (name, images) ->
                nav += PickerNavItem("p$i", name, thumb = images.first().url)
                headerIndex["p$i"] = index
                index += 1 + images.size
            }
        } else if (customEmoji.isNotEmpty()) {
            index += 1 + customEmoji.size
        }
        groups.forEach { group ->
            nav += PickerNavItem("g${group.index}", group.name, icon = group.icon)
            headerIndex["g${group.index}"] = index
            index += 1 + all.count { it.g == group.index }
        }
    }

    Column(Modifier.fillMaxSize()) {
        if (!panel) SearchBar(ownSearch, { ownSearch = it }, tr("composer.searchEmoji"))
        Box(Modifier.weight(1f).fillMaxWidth()) {
            LazyVerticalGrid(
                GridCells.Adaptive(44.dp),
                Modifier.fillMaxSize(),
                state = gridState,
                contentPadding = PaddingValues(
                    start = WZ.Space.space4,
                    end = WZ.Space.space4,
                    bottom = if (panel) WZ.Space.space3 else WZ.Space.space7 + if (query.isEmpty()) WZ.Space.space11 else 0.dp,
                ),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                if (query.isEmpty()) {
                    if (recent.isNotEmpty()) {
                        sectionHeader(recentTitle)
                        items(recent, key = { "r${it.emoji}" }) { entry ->
                            val url = entry.url
                            if (url != null) {
                                val image = PackImage(shortcode = entry.label ?: entry.emoji.trim(':'), url = url, emoticon = true, sticker = false)
                                CustomCell(image) { rememberRecent(image); onPick(":${image.shortcode}:", image) }
                            } else {
                                EmojiCell(entry.emoji) { rememberRecent(entry.emoji); onPick(entry.emoji, null) }
                            }
                        }
                    }
                    if (panel) {
                        emojiPacks.forEach { (name, images) ->
                            sectionHeader(name)
                            items(images) { image -> CustomCell(image) { rememberRecent(image); onPick(":${image.shortcode}:", image) } }
                        }
                    } else if (customEmoji.isNotEmpty()) {
                        sectionHeader(customTitle)
                        items(customEmoji) { image -> CustomCell(image) { rememberRecent(image); onPick(":${image.shortcode}:", image) } }
                    }
                    groups.forEach { group ->
                        sectionHeader(group.name)
                        items(all.filter { it.g == group.index }, key = { "e${it.e}" }) { emoji ->
                            EmojiCell(emoji.e) { rememberRecent(emoji.e); onPick(emoji.e, null) }
                        }
                    }
                } else {
                    val custom = customEmoji.filter { it.shortcode.contains(query, ignoreCase = true) }
                    val results = all.filter { it.matches(query) }
                    items(custom) { image -> CustomCell(image) { rememberRecent(image); onPick(":${image.shortcode}:", image) } }
                    items(results, key = { "e${it.e}" }) { emoji -> EmojiCell(emoji.e) { rememberRecent(emoji.e); onPick(emoji.e, null) } }
                    if (custom.isEmpty() && results.isEmpty()) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Text(
                                tr("composer.noEmojiFound"),
                                Modifier.padding(top = WZ.Space.space8),
                                color = theme.textMuted,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
            }
            if (!panel && query.isEmpty()) {
                Row(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(horizontal = WZ.Space.space5)
                        .padding(bottom = WZ.Space.space2)
                        .fillMaxWidth()
                        .floatingGlass(CircleShape, theme.bgTertiary)
                        .padding(horizontal = WZ.Space.space4),
                ) {
                    groups.forEach { group ->
                        Box(
                            Modifier
                                .weight(1f)
                                .heightIn(min = WZ.Space.space9)
                                .clickable { headerIndex["g${group.index}"]?.let { scope.launch { gridState.jumpTo(it) } } },
                            contentAlignment = Alignment.Center,
                        ) {
                            PhIcon(group.icon, size = WZ.SizeIcon.md, tint = theme.textMuted, contentDescription = group.name)
                        }
                    }
                }
            }
        }
        if (panel && query.isEmpty()) PickerNavBar(nav, gridState, headerIndex, onBackspace)
    }
}

private suspend fun LazyGridState.jumpTo(index: Int) {
    val near = 40
    when {
        index > firstVisibleItemIndex + near -> scrollToItem(index - near)
        index < firstVisibleItemIndex - near -> scrollToItem(index + near)
    }
    animateScrollToItem(index)
}

internal class PickerNavItem(val id: String, val label: String, val icon: String? = null, val thumb: String? = null)

@Composable
private fun PickerNavBar(
    items: List<PickerNavItem>,
    gridState: LazyGridState,
    headerIndex: Map<String, Int>,
    onBackspace: (() -> Unit)? = null,
) {
    if (items.isEmpty() && onBackspace == null) return
    val scope = rememberCoroutineScope()
    val first by remember { derivedStateOf { gridState.firstVisibleItemIndex } }
    val active = items.lastOrNull { (headerIndex[it.id] ?: Int.MAX_VALUE) <= first }?.id ?: items.firstOrNull()?.id
    PickerBar(
        trailing = onBackspace?.let {
            {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.padding(end = WZ.Space.space2).width(1.dp).height(WZ.Space.space6).background(theme.border))
                    BackspaceButton(it)
                }
            }
        },
    ) {
        items.forEach { item ->
            PickerBarButton(item.label, item.id == active, { headerIndex[item.id]?.let { scope.launch { gridState.jumpTo(it) } } }) { tint ->
                val thumb = item.thumb
                if (thumb != null) PackThumb(thumb, Modifier.size(WZ.Space.space7)) else PhIcon(item.icon ?: "smiley", size = WZ.SizeIcon.md, tint = tint)
            }
        }
    }
}

@Composable
internal fun PickerBar(trailing: (@Composable () -> Unit)? = null, content: @Composable RowScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().claimsHorizontalSwipe()) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(theme.border))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space2),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                verticalAlignment = Alignment.CenterVertically,
                content = content,
            )
            if (trailing != null) {
                Box(Modifier.padding(end = WZ.Space.space4)) { trailing() }
            }
        }
    }
}

@Composable
private fun BackspaceButton(onBackspace: () -> Unit) {
    val scope = rememberCoroutineScope()
    val current by rememberUpdatedState(onBackspace)
    val label = tr("common.delete")
    Box(
        Modifier
            .size(WZ.Space.space10)
            .clip(CircleShape)
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown()
                    current()
                    val repeat = scope.launch {
                        delay(400)
                        while (true) {
                            current()
                            delay(60)
                        }
                    }
                    waitForUpOrCancellation()
                    repeat.cancel()
                }
            }
            .semantics {
                contentDescription = label
                role = Role.Button
                onClick { current(); true }
            },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon("backspace", size = WZ.SizeIcon.md, tint = theme.textMuted)
    }
}

@Composable
internal fun PickerBarButton(label: String, selected: Boolean, onClick: () -> Unit, content: @Composable (Color) -> Unit) {
    Box(
        Modifier
            .size(WZ.Space.space10)
            .clip(CircleShape)
            .background(if (selected) theme.bgActive else Color.Transparent)
            .clickable(onClick = onClick)
            .semantics {
                contentDescription = label
                this.selected = selected
            },
        contentAlignment = Alignment.Center,
    ) {
        content(if (selected) theme.textPrimary else theme.textMuted)
    }
}

private fun LazyGridScope.sectionHeader(title: String) {
    item(span = { GridItemSpan(maxLineSpan) }, contentType = "header") {
        Text(
            title,
            Modifier.fillMaxWidth().background(theme.bgSecondary).padding(vertical = WZ.Space.space3),
            style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
            color = theme.textMuted,
        )
    }
}

@Composable
private fun EmojiCell(emoji: String, onClick: () -> Unit) {
    Box(Modifier.size(WZ.Space.space10).clip(RoundedCornerShape(WZ.Radius.md)).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Text(emoji, fontSize = WZ.SizeIcon.xl.value.sp)
    }
}

@Composable
private fun CustomCell(image: PackImage, onClick: () -> Unit) {
    Box(
        Modifier
            .size(WZ.Space.space10)
            .clip(RoundedCornerShape(WZ.Radius.md))
            .clickable(onClick = onClick)
            .semantics { contentDescription = image.shortcode },
        contentAlignment = Alignment.Center,
    ) {
        PackThumb(image.url, Modifier.size(WZ.Space.space9))
    }
}

@Composable
private fun StickerGrid(packs: List<ImagePack>, loading: Boolean, search: String? = null, onPick: (PackImage) -> Unit) {
    var ownSearch by remember { mutableStateOf("") }
    val panel = search != null
    val query = search ?: ownSearch
    val gridState = rememberLazyGridState()
    val stickerPacks = packs.mapNotNull { pack ->
        val images = pack.images.filter {
            it.sticker && (query.isEmpty() || it.shortcode.contains(query, ignoreCase = true) ||
                it.text.contains(query, ignoreCase = true))
        }
        if (images.isEmpty()) null else pack.copy(images = images)
    }
    val nav = ArrayList<PickerNavItem>()
    val headerIndex = HashMap<String, Int>()
    var index = 0
    stickerPacks.forEachIndexed { i, pack ->
        nav += PickerNavItem("s$i", pack.name, thumb = pack.images.first().url)
        headerIndex["s$i"] = index
        index += 1 + pack.images.size
    }
    Column(Modifier.fillMaxSize()) {
        if (!panel) SearchBar(ownSearch, { ownSearch = it }, tr("composer.searchStickers"))
        if (stickerPacks.isEmpty() && loading) {
            Column(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Spinner()
                Text(tr("composer.loadingStickers"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
            }
        } else if (stickerPacks.isEmpty() && packs.any { pack -> pack.images.any { it.sticker } }) {
            Text(
                tr("composer.noResults"),
                Modifier.fillMaxSize().padding(top = WZ.Space.space8),
                color = theme.textMuted,
                textAlign = TextAlign.Center,
            )
        } else if (stickerPacks.isEmpty()) {
            Column(
                Modifier.fillMaxSize().padding(WZ.Space.space8),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space3, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                PhIcon("smiley", size = WZ.SizeIcon.xxl, tint = theme.textMuted)
                Text(tr("composer.noStickers"), style = wizardFont(WZ.FontSize.xl, FontWeight.Bold), color = theme.textPrimary)
                Text(
                    tr("composer.noPackImagesHint"),
                    style = wizardFont(WZ.FontSize.md),
                    color = theme.textMuted,
                    textAlign = TextAlign.Center,
                )
            }
        } else {
            LazyVerticalGrid(
                GridCells.Adaptive(84.dp),
                Modifier.weight(1f).fillMaxWidth(),
                state = gridState,
                contentPadding = PaddingValues(horizontal = WZ.Space.space5),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
            ) {
                stickerPacks.forEach { pack ->
                    sectionHeader(pack.name)
                    items(pack.images) { sticker ->
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(WZ.Radius.md))
                                .clickable { onPick(sticker) }
                                .semantics { contentDescription = sticker.text },
                            contentAlignment = Alignment.Center,
                        ) {
                            PackThumb(sticker.url, Modifier.size(WZ.SizeAvatar.xl), animated = true)
                        }
                    }
                }
            }
            if (panel && query.isEmpty()) PickerNavBar(nav, gridState, headerIndex)
        }
    }
}

/** An emoji/sticker image from a pack */
@Composable
fun PackThumb(url: String, modifier: Modifier = Modifier, animated: Boolean = false, rounded: Boolean = true) {
    val media = LocalMedia.current
    val animates = animated || LocalPrefs.current.autoplayGifs
    var image by remember(url) { mutableStateOf(media?.cachedThumbnail(url)) }
    var playing by remember(url) { mutableStateOf<Drawable?>(null) }
    LaunchedEffect(url, media, animates) {
        image = media?.thumbnail(url, 160)
        playing = if (animates) media?.animated(JsonObject(mapOf("url" to JsonPrimitive(url))), 320) else null
    }
    Box(if (rounded) modifier.clip(RoundedCornerShape(WZ.Radius.md)) else modifier) {
        val bitmap = image
        val drawable = playing
        if (drawable != null) {
            AnimatedDrawable(drawable, fit = true, modifier = Modifier.fillMaxSize())
        } else if (bitmap != null) {
            Image(bitmap.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
        } else {
            Box(Modifier.fillMaxSize().background(theme.fill))
        }
    }
}

/** The search field at the top of the pickers */
@Composable
internal fun SearchBar(text: String, onChange: (String) -> Unit, prompt: String, modifier: Modifier = Modifier) {
    WizardSearchField(text, onChange, prompt, modifier.padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4))
}

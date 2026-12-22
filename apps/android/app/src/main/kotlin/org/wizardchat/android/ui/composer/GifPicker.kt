package org.wizardchat.android.ui.composer

import org.wizardchat.android.LocalSession
import org.wizardchat.android.matrix.MediaMetadata
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.util.LruCache
import android.widget.ImageView
import androidx.compose.foundation.background
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.PrimaryButton
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

@Serializable
data class GiphyGif(
    val id: String,
    val title: String,
    val url: String,
    val previewUrl: String,
    val width: Int,
    val height: Int,
)

private const val GIF_API = "https://gifs.wizardchat.org/v1/gifs"
private val favouritesSerializer = ListSerializer(GiphyGif.serializer())

/** Downloads a URL's bytes (GIFs from Giphy) */
internal suspend fun download(url: String): ByteArray? = withContext(Dispatchers.IO) {
    runCatching {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            if (connection.responseCode !in 200..299) null else connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }.getOrNull()
}

/** Trending and searched GIFs from Giphy (after consent), with favourites */
@Composable
fun GifPicker(search: String? = null, onPick: suspend (GiphyGif) -> Unit) {
    var consented by remember { mutableStateOf(composerDefaults.getBoolean("gifConsent", false)) }
    val client = LocalSession.current.client
    var knownRaw by remember { mutableStateOf(composerDefaults.getString("gifFavourites", null)) }
    var favouriteUrls by remember { mutableStateOf(listOf<String>()) }
    var ownSearch by remember { mutableStateOf("") }
    val panel = search != null
    val query = search ?: ownSearch
    var showFavourites by remember { mutableStateOf(false) }
    var results by remember { mutableStateOf(listOf<GiphyGif>()) }
    var loading by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    val known = knownRaw?.let { runCatching { Json.decodeFromString(favouritesSerializer, it) }.getOrNull() }.orEmpty()
    val gifTitle = tr("composer.gif")
    val favourites = favouriteUrls.map { url ->
        known.firstOrNull { it.url == url } ?: GiphyGif(url, gifTitle, url, url, 200, 200)
    }

    DisposableEffect(client) {
        if (client == null) return@DisposableEffect onDispose {}
        val subscription = client.watchGifFavourites { favouriteUrls = it }
        onDispose { subscription.cancel() }
    }

    fun toggleFavourite(gif: GiphyGif) {
        val favourite = gif.url !in favouriteUrls
        if (favourite) {
            knownRaw = Json.encodeToString(favouritesSerializer, (listOf(gif) + known.filter { it.url != gif.url }).take(100))
            composerDefaults.edit().putString("gifFavourites", knownRaw).apply()
        }
        scope.launch { runCatching { client?.setGifFavourites(listOf(gif.url), favourite) } }
    }

    if (!consented) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = WZ.Space.space8, vertical = WZ.Space.space6),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space4, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            PhIcon("images", size = if (panel) WZ.SizeIcon.xl else WZ.SizeIcon.xxl, tint = theme.accent)
            Text(
                tr("composer.gifConsentTitle"),
                style = wizardFont(if (panel) WZ.FontSize.lg else WZ.FontSize.xl, FontWeight.Bold),
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
            )
            Text(
                tr("composer.gifConsentBody"),
                style = wizardFont(WZ.FontSize.md),
                color = theme.textMuted,
                textAlign = TextAlign.Center,
            )
            PrimaryButton(tr("composer.gifConsentEnable"), {
                consented = true
                composerDefaults.edit().putBoolean("gifConsent", true).apply()
            }, Modifier.widthIn(max = WZ.Size.sidebar))
        }
        return
    }

    LaunchedEffect(query) {
        if (query.isNotEmpty()) {
            showFavourites = false
            delay(350)
        }
        loading = true
        loadGifs(query.trim())?.let { results = it }
        loading = false
    }

    Column(Modifier.fillMaxSize()) {
        if (!panel) Row(verticalAlignment = Alignment.CenterVertically) {
            SearchBar(ownSearch, { ownSearch = it }, tr("composer.searchGifs"), Modifier.weight(1f))
            Box(
                Modifier
                    .padding(end = WZ.Space.space3)
                    .size(WZ.Space.space10)
                    .clip(CircleShape)
                    .clickable { showFavourites = !showFavourites },
                contentAlignment = Alignment.Center,
            ) {
                PhIcon(
                    "star",
                    if (showFavourites) PhWeight.fill else PhWeight.regular,
                    tint = if (showFavourites) theme.accent else theme.textMuted,
                    contentDescription = tr("nav.favourites"),
                )
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            val gifs = if (showFavourites) favourites else results
            LazyVerticalGrid(
                GridCells.Fixed(2),
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = WZ.Space.space5),
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            ) {
                items(gifs, key = { it.id }) { gif ->
                    val isFavourite = gif.url in favouriteUrls
                    Box(Modifier.semantics { contentDescription = gif.title }) {
                        RemoteAnimatedImage(
                            gif.previewUrl,
                            Modifier
                                .fillMaxWidth()
                                .aspectRatio(gif.width.toFloat() / gif.height.coerceAtLeast(1))
                                .clip(RoundedCornerShape(WZ.Radius.lg))
                                .clickable {
                                    if (!sending) {
                                        scope.launch {
                                            sending = true
                                            onPick(gif)
                                            sending = false
                                        }
                                    }
                                },
                        )
                        Box(
                            Modifier
                                .align(Alignment.TopEnd)
                                .size(WZ.Space.space12)
                                .clickable(interactionSource = null, indication = null) { toggleFavourite(gif) }
                                .padding(WZ.Space.space2),
                            contentAlignment = Alignment.TopEnd,
                        ) {
                            Box(
                                Modifier.size(WZ.Space.space10).clip(CircleShape).background(theme.overlay),
                                contentAlignment = Alignment.Center,
                            ) {
                            PhIcon(
                                "star",
                                if (isFavourite) PhWeight.fill else PhWeight.regular,
                                size = WZ.SizeIcon.sm,
                                tint = if (isFavourite) theme.warningColor else theme.textOnAccent,
                                contentDescription = if (isFavourite) tr("room.removeFavourite") else tr("room.addFavourite"),
                            )
                            }
                        }
                    }
                }
            }
            if (showFavourites && favourites.isEmpty()) {
                Text(
                    tr("composer.noFavourites"),
                    Modifier.padding(WZ.Space.space9),
                    style = wizardFont(WZ.FontSize.md),
                    color = theme.textMuted,
                    textAlign = TextAlign.Center,
                )
            } else if (loading && results.isEmpty()) {
                Spinner()
            }
            if (sending) {
                Column(
                    Modifier
                        .clip(RoundedCornerShape(WZ.Radius.xl))
                        .background(theme.bgTertiary)
                        .padding(WZ.Space.space7),
                    verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Spinner(color = theme.textMuted)
                    Text(tr("composer.sendingGif"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
                }
            }
        }
        if (panel) {
            PickerBar(scrollable = false) {
                GifBarButton(tr("composer.trending"), "trend-up", !showFavourites, Modifier.weight(1f)) { showFavourites = false }
                GifBarButton(tr("nav.favourites"), "star", showFavourites, Modifier.weight(1f)) { showFavourites = true }
            }
        }
        Text(
            tr("composer.poweredByGiphy"),
            Modifier.align(Alignment.CenterHorizontally).padding(vertical = WZ.Space.space3),
            style = wizardFont(WZ.FontSize.xs, FontWeight.SemiBold),
            color = theme.textMuted,
        )
    }
}

@Composable
private fun GifBarButton(label: String, icon: String, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val tint = if (selected) theme.textPrimary else theme.textMuted
    Row(
        modifier
            .height(WZ.Space.space10)
            .clip(CircleShape)
            .background(if (selected) theme.bgActive else Color.Transparent)
            .selectable(selected, role = Role.Tab, onClick = onClick),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(icon, if (selected && icon == "star") PhWeight.fill else PhWeight.regular, size = WZ.SizeIcon.md, tint = tint)
        Text(label, style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = tint)
    }
}

private suspend fun loadGifs(query: String): List<GiphyGif>? {
    val endpoint = if (query.isEmpty()) {
        "$GIF_API/trending?limit=30"
    } else {
        "$GIF_API/search?q=${URLEncoder.encode(query, "UTF-8")}&limit=30"
    }
    val data = download(endpoint) ?: return null
    val json = runCatching { Json.parseToJsonElement(data.decodeToString()) as? JsonObject }.getOrNull() ?: return null
    val items = json["data"] as? JsonArray ?: return null
    fun JsonObject?.string(key: String) = (this?.get(key))?.jsonPrimitive?.contentOrNull
    return items.mapNotNull { element ->
        val item = element as? JsonObject ?: return@mapNotNull null
        val id = item.string("id") ?: return@mapNotNull null
        val images = item["images"] as? JsonObject ?: return@mapNotNull null
        val full = (images["downsized"] ?: images["original"]) as? JsonObject
        val preview = (images["fixed_width"] as? JsonObject) ?: full
        val url = full.string("url") ?: return@mapNotNull null
        val previewUrl = preview.string("url") ?: return@mapNotNull null
        GiphyGif(
            id = id,
            title = item.string("title") ?: L10n.format("composer.gif"),
            url = url,
            previewUrl = previewUrl,
            width = full.string("width")?.toIntOrNull() ?: 200,
            height = full.string("height")?.toIntOrNull() ?: 200,
        )
    }
}

private val gifBytes = object : LruCache<String, ByteArray>(24 * 1024 * 1024) {
    override fun sizeOf(key: String, value: ByteArray) = value.size
}

/** A playing GIF from the web */
@Composable
fun RemoteAnimatedImage(url: String, modifier: Modifier = Modifier) {
    var drawable by remember(url) { mutableStateOf<Drawable?>(null) }
    LaunchedEffect(url) {
        val data = gifBytes.get(url) ?: download(url)?.also { gifBytes.put(url, it) } ?: return@LaunchedEffect
        drawable = withContext(Dispatchers.Default) { decodeAnimated(data) }
    }
    Box(modifier.background(theme.fill)) {
        val current = drawable
        if (current != null) {
            AndroidView(
                factory = { context -> ImageView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP } },
                modifier = Modifier.fillMaxSize(),
                update = { view ->
                    if (view.drawable !== current) {
                        view.setImageDrawable(current)
                        (current as? AnimatedImageDrawable)?.start()
                    }
                },
            )
        }
    }
}

private fun decodeAnimated(data: ByteArray): Drawable? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        return MediaMetadata.decodeDrawable(data)
    }
    val bitmap = MediaMetadata.decodeImage(data, 400) ?: return null
    return BitmapDrawable(org.wizardchat.android.WizardApplication.instance.resources, bitmap)
}

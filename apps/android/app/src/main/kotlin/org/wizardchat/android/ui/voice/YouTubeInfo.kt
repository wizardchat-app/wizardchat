package org.wizardchat.android.ui.voice

import org.wizardchat.android.matrix.MediaMetadata
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.wizardchat.android.matrix.rtc.WatchTogether
import org.wizardchat.android.ui.composer.download
import org.wizardchat.android.ui.theme.theme

internal data class VideoInfo(val title: String, val author: String)

internal data class TrackInfo(val title: String, val artist: String, val music: Boolean)

private val videoInfos = ConcurrentHashMap<String, VideoInfo>()
private val thumbnails = LruCache<String, ImageBitmap>(120)

private val topicSuffix = Regex(" - Topic$")
private val titleNoise = Regex(
    """\s*[(\[](?:[^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|mv|hd|4k|remaster(?:ed)?)\b[^)\]]*)[)\]]""",
    RegexOption.IGNORE_CASE,
)
private val artistSplit = Regex("""^(.+?)\s+[-–—]\s+(.+)$""")
private val vevoSuffix = Regex("""\s*VEVO$""")

internal fun trackInfo(title: String, author: String): TrackInfo {
    if (topicSuffix.containsMatchIn(author)) {
        val artist = author.replace(topicSuffix, "")
        return TrackInfo(title, if (artist == "Release") "" else artist, music = true)
    }
    val clean = title.replace(titleNoise, "").trim().ifEmpty { title }
    val musicVideo = clean != title || author.endsWith("VEVO")
    val split = if (musicVideo) artistSplit.find(clean) else null
    if (split != null) return TrackInfo(split.groupValues[2], split.groupValues[1], music = false)
    return TrackInfo(clean, author.replace(vevoSuffix, ""), music = false)
}

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private suspend fun fetchVideoInfo(videoId: String): VideoInfo? {
    videoInfos[videoId]?.let { return it }
    val watch = URLEncoder.encode(WatchTogether.watchUrl(videoId), "UTF-8")
    val data = download("https://www.youtube.com/oembed?url=$watch&format=json") ?: return null
    val info = withContext(Dispatchers.Default) {
        runCatching { Json.parseToJsonElement(data.decodeToString()).jsonObject }.getOrNull()?.let { json ->
            json.text("title")?.let { VideoInfo(it, json.text("author_name").orEmpty()) }
        }
    } ?: return null
    videoInfos[videoId] = info
    return info
}

@Composable
internal fun rememberVideoInfo(videoId: String): VideoInfo? {
    var info by remember(videoId) { mutableStateOf(videoInfos[videoId]) }
    LaunchedEffect(videoId) {
        if (info == null) info = fetchVideoInfo(videoId) ?: fetchVideoInfo(videoId)
    }
    return info
}

@Composable
internal fun rememberVideoTitle(videoId: String): String? = rememberVideoInfo(videoId)?.title

@Composable
internal fun rememberTrack(videoId: String): TrackInfo? {
    val info = rememberVideoInfo(videoId) ?: return null
    return remember(info) { trackInfo(info.title, info.author) }
}

@Composable
internal fun VideoThumbnail(videoId: String, modifier: Modifier = Modifier, large: Boolean = false) {
    val key = if (large) "$videoId:hq" else videoId
    var image by remember(key) { mutableStateOf(thumbnails.get(key)) }
    LaunchedEffect(key) {
        if (image != null) return@LaunchedEffect
        val url = if (large) "https://i.ytimg.com/vi/$videoId/hqdefault.jpg" else WatchTogether.thumbnailUrl(videoId)
        val data = download(url) ?: return@LaunchedEffect
        val bitmap = withContext(Dispatchers.Default) {
            MediaMetadata.decodeImage(data, 640)?.asImageBitmap()
        } ?: return@LaunchedEffect
        thumbnails.put(key, bitmap)
        image = bitmap
    }
    Box(modifier.background(if (large) Color.Black else theme.fill)) {
        image?.let { Image(it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) }
    }
}

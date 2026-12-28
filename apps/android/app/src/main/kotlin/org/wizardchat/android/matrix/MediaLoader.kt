package org.wizardchat.android.matrix

import android.graphics.Bitmap
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.util.LruCache
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import java.net.URLEncoder
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.wizardchat.android.WizardApplication
import org.wizardchat.core.MediaSource
import org.wizardchat.core.WizardClient

enum class MediaFailure {
    Load, Decrypt;

    companion object {
        private val decryptError = Regex("decrypt|missing a hash|encrypted attachment|encryption info", RegexOption.IGNORE_CASE)

        fun of(error: Throwable): MediaFailure =
            (error as? MediaLoadException)?.failure
                ?: if (decryptError.containsMatchIn(error.message ?: error.toString())) Decrypt else Load
    }
}

class MediaLoadException(val failure: MediaFailure) : Exception(failure.name)

/** Downloads (and decrypts) media through the core and keeps decoded images in memory */
class MediaLoader(val client: WizardClient) {
    private val cache = object : LruCache<String, Bitmap>(64 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val animatedData = object : LruCache<String, ByteArray>(32 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray) = value.size
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val inFlight = HashMap<String, Deferred<Result<Bitmap>>>()
    private val stillImages = HashSet<String>()
    private val files = File(WizardApplication.instance.cacheDir, "media")

    private var downloads by mutableStateOf(emptyMap<String, Int>())
    private val subscription = client.watchMediaDownloads { running ->
        downloads = running.associate { it.url to it.percent.toInt() }
    }

    fun close() = subscription.cancel()

    fun downloadPercent(source: MediaSource): Int? = downloads[key(source)]

    fun cachedThumbnail(key: String): Bitmap? = cache.get(key)

    fun store(image: Bitmap, key: String) {
        cache.put(key, image)
    }

    private val thumbnailSizes = HashMap<String, Int>()

    suspend fun thumbnail(url: String, size: Int = 96): Bitmap? {
        val pixels = standardSize(size)
        val cached = cache.get(url)
        if (cached != null && (thumbnailSizes[url] ?: 0) >= pixels) return cached
        val image = load("$url|$pixels", pixels) { it.thumbnail(url, pixels.toLong(), pixels.toLong(), if (pixels == 96) true else null) }.getOrNull()
        if (image != null && (thumbnailSizes[url] ?: 0) < pixels) {
            cache.remove("$url|$pixels")
            store(image, url)
            thumbnailSizes[url] = pixels
        }
        return image ?: cache.get(url)
    }

    suspend fun image(source: MediaSource, size: Int?, serverThumbnail: Boolean = true): Bitmap? =
        loadImage(source, size, serverThumbnail).getOrNull()

    suspend fun loadImage(source: MediaSource, size: Int?, serverThumbnail: Boolean = true): Result<Bitmap> {
        val pending = pending("${key(source)}|${size ?: 0}", size) {
            val thumbnail = size?.takeIf { serverThumbnail }?.toLong()
            it.media(source, thumbnail, thumbnail)
        }
        while (true) {
            val percent = downloadPercent(source)
            withTimeoutOrNull(STALLED_AFTER_MS) { pending.await() }?.let { return it }
            if (downloadPercent(source) == percent) return Result.failure(MediaLoadException(MediaFailure.Load))
        }
    }

    /** A playing GIF/WebP (Android 9+); null if the image isn't animated */
    suspend fun animated(source: MediaSource, size: Int? = null): Drawable? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
        val key = key(source)
        if (key in stillImages) return null
        val data = animatedData.get(key) ?: runCatching { client.media(source) }.getOrNull() ?: return null
        // Each view gets its own drawable: one shared instance only animates in the view that took it last
        val drawable = withContext(Dispatchers.Default) {
            MediaMetadata.decodeDrawable(data, size)
        } ?: return null
        if (drawable !is AnimatedImageDrawable) {
            stillImages.add(key)
            return null
        }
        animatedData.put(key, data)
        return drawable
    }

    /** The decrypted file on disk, e.g. to share or open in another app */
    suspend fun file(source: MediaSource, filename: String): File {
        val folder = File(files, URLEncoder.encode(key(source), "UTF-8"))
        val file = File(folder, filename.replace('/', '-').trim().ifEmpty { "file" })
        if (file.exists()) return file
        val data = client.media(source)
        withContext(Dispatchers.IO) {
            folder.mkdirs()
            file.writeBytes(data)
        }
        return file
    }

    private suspend fun load(key: String, size: Int?, fetch: suspend (WizardClient) -> ByteArray): Result<Bitmap> =
        pending(key, size, fetch).await()

    private fun pending(key: String, size: Int?, fetch: suspend (WizardClient) -> ByteArray): Deferred<Result<Bitmap>> {
        cache.get(key)?.let { return CompletableDeferred(Result.success(it)) }
        return inFlight.getOrPut(key) {
            scope.async(start = CoroutineStart.LAZY) {
                try {
                    runCatching { fetch(client) }
                        .mapCatching { data ->
                            withContext(Dispatchers.Default) { MediaMetadata.decodeImage(data, size) }
                                ?: throw MediaLoadException(MediaFailure.Load)
                        }
                        .onSuccess { store(it, key) }
                } finally {
                    inFlight.remove(key)
                }
            }
        }
    }

    companion object {
        private const val STALLED_AFTER_MS = 30_000L

        fun standardSize(size: Int): Int = listOf(96, 320, 640, 800).firstOrNull { it >= size } ?: 800

        fun key(source: MediaSource): String {
            val obj = source as? JsonObject ?: return source.toString()
            return obj["url"]?.jsonPrimitive?.content
                ?: (obj["file"] as? JsonObject)?.get("url")?.jsonPrimitive?.content
                ?: source.toString()
        }
    }
}

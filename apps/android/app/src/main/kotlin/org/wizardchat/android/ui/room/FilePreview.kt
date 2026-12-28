package org.wizardchat.android.ui.room

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.matrix.ChatEntry
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.CopyToast
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ
import java.io.File

enum class PreviewKind { text, markdown, pdf }

private const val MAX_TEXT_BYTES = 2 * 1024 * 1024

private val textExtensions = (
    "txt log csv tsv json jsonc xml yaml yml toml ini cfg conf env sql sh bash zsh " +
        "ps1 bat js mjs cjs ts tsx jsx css scss html htm py rb rs go java kt kts swift " +
        "c h cpp hpp cs php lua diff patch srt vtt gradle properties"
    ).split(" ").toSet()

private val textMimetypes = setOf(
    "application/json", "application/xml", "application/x-yaml", "application/yaml",
    "application/toml", "application/x-sh", "application/javascript", "application/sql",
)

fun previewKind(filename: String, mimetype: String?): PreviewKind? {
    val extension = filename.substringAfterLast('.', "").lowercase()
    val type = mimetype.orEmpty().lowercase().substringBefore(';').trim()
    return when {
        type == "application/pdf" || extension == "pdf" -> PreviewKind.pdf
        type == "text/markdown" || type == "text/x-markdown" || extension in setOf("md", "markdown") -> PreviewKind.markdown
        type.startsWith("text/") || type in textMimetypes || extension in textExtensions -> PreviewKind.text
        else -> null
    }
}

val canSaveToDownloads get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

internal suspend fun saveToDownloads(context: Context, file: File, mimetype: String?) {
    val saved = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && withContext(Dispatchers.IO) {
        runCatching {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, mimetype ?: "application/octet-stream")
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/WizardChat")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("insert failed")
            resolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
            resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        }.isSuccess
    }
    if (!saved) CopyToast.show(L10n.format("common.somethingWentWrong"))
}

internal suspend fun downloadMedia(context: Context, media: ChatEntry.MediaContent, file: File) {
    val type = media.mimetype.orEmpty()
    if (type.startsWith("image/")) saveToPhotos(context, file, type) else saveToDownloads(context, file, media.mimetype)
}

private sealed interface PreviewState {
    data object Loading : PreviewState
    data object Failed : PreviewState
    data class Text(val text: String, val truncated: Boolean) : PreviewState
    class Pdf(val document: PdfDocument) : PreviewState
}

@Composable
fun FilePreview(media: ChatEntry.MediaContent, kind: PreviewKind, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val loader = LocalMedia.current
    val scope = rememberCoroutineScope()
    var file by remember { mutableStateOf<File?>(null) }
    var state by remember { mutableStateOf<PreviewState>(PreviewState.Loading) }
    val width = context.resources.displayMetrics.widthPixels
    LaunchedEffect(media.source, loader) {
        loader ?: return@LaunchedEffect
        val loaded = runCatching { loader.file(media.source, media.filename) }.getOrNull()
        file = loaded
        state = if (loaded == null) PreviewState.Failed else withContext(Dispatchers.IO) {
            runCatching {
                when (kind) {
                    PreviewKind.pdf -> PreviewState.Pdf(PdfDocument(loaded))
                    else -> {
                        val bytes = loaded.inputStream().use { it.readNBytesCompat(MAX_TEXT_BYTES + 1) }
                        val truncated = bytes.size > MAX_TEXT_BYTES
                        PreviewState.Text(String(bytes, 0, minOf(bytes.size, MAX_TEXT_BYTES)), truncated)
                    }
                }
            }.getOrDefault(PreviewState.Failed)
        }
    }
    val pdf = (state as? PreviewState.Pdf)?.document
    DisposableEffect(pdf) {
        onDispose { pdf?.close() }
    }
    FullScreenDialog(onDismiss) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        val lightBars = !theme.isDark
        LaunchedEffect(window, lightBars) {
            window?.let { WindowCompat.getInsetsController(it, it.decorView).isAppearanceLightStatusBars = lightBars }
        }
        Column(Modifier.fillMaxSize().background(theme.bgSecondary)) {
            Row(
                Modifier.fillMaxWidth().background(theme.bgPrimary).statusBarsPadding().height(WZ.Space.space11)
                    .padding(horizontal = WZ.Space.space3),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BarButton("x", tr("common.close"), onDismiss)
                Text(
                    media.filename,
                    Modifier.weight(1f).padding(horizontal = WZ.Space.space2),
                    style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                    color = theme.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val loaded = file
                if (loaded != null) {
                    if (canSaveToDownloads) {
                        BarButton("download-simple", tr("common.download"), { scope.launch { saveToDownloads(context, loaded, media.mimetype) } })
                    }
                    BarButton("export", tr("desktopPicker.share"), { shareFile(context, loaded, media.mimetype ?: "*/*") })
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth().navigationBarsPadding()) {
                when (val current = state) {
                    PreviewState.Loading -> Box(Modifier.align(Alignment.Center)) {
                        DownloadRing(media.source, theme.textMuted) { Spinner(color = theme.textMuted) }
                    }
                    PreviewState.Failed -> Text(
                        tr("timeline.previewFailed"),
                        Modifier.align(Alignment.Center).padding(WZ.Space.space8),
                        style = wizardFont(WZ.FontSize.md),
                        color = theme.textMuted,
                    )
                    is PreviewState.Pdf -> LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(WZ.Space.space4),
                        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
                    ) {
                        items(current.document.pageRatios.size) { index ->
                            var page by remember { mutableStateOf<Bitmap?>(null) }
                            LaunchedEffect(index) { page = current.document.render(index, width) }
                            Box(
                                Modifier.fillMaxWidth().aspectRatio(current.document.pageRatios[index])
                                    .background(androidx.compose.ui.graphics.Color.White),
                            ) {
                                page?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
                            }
                        }
                    }
                    is PreviewState.Text -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                        if (current.truncated) {
                            Text(
                                tr("timeline.previewTruncated", android.text.format.Formatter.formatShortFileSize(context, MAX_TEXT_BYTES.toLong())),
                                Modifier.padding(horizontal = WZ.Space.space4, vertical = WZ.Space.space2),
                                style = wizardFont(WZ.FontSize.sm),
                                color = theme.textMuted,
                            )
                        }
                        SelectionContainer {
                            Text(
                                current.text,
                                Modifier.horizontalScroll(rememberScrollState()).padding(WZ.Space.space4),
                                style = wizardFont(WZ.FontSize.sm).copy(fontFamily = FontFamily.Monospace),
                                color = theme.textPrimary,
                                softWrap = kind == PreviewKind.markdown,
                            )
                        }
                    }
                }
            }
        }
    }
}

class PdfDocument(file: File) {
    private val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    private val renderer = PdfRenderer(descriptor)
    private val lock = Mutex()
    private var closed = false
    val pageRatios: List<Float> = (0 until renderer.pageCount).map { index ->
        renderer.openPage(index).use { it.width.toFloat() / it.height.coerceAtLeast(1) }
    }

    suspend fun render(index: Int, width: Int): Bitmap? = withContext(Dispatchers.IO) {
        lock.withLock {
            if (closed) return@withLock null
            runCatching {
                renderer.openPage(index).use { page ->
                    val height = (width.toFloat() * page.height / page.width).toInt().coerceAtLeast(1)
                    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { bitmap ->
                        bitmap.eraseColor(AndroidColor.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    }
                }
            }.getOrNull()
        }
    }

    fun close() {
        kotlinx.coroutines.runBlocking {
            lock.withLock {
                closed = true
                renderer.close()
                descriptor.close()
            }
        }
    }
}

private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(64 * 1024)
    while (out.size() < limit) {
        val read = read(buffer, 0, minOf(buffer.size, limit - out.size()))
        if (read < 0) break
        out.write(buffer, 0, read)
    }
    return out.toByteArray()
}

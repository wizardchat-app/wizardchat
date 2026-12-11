package org.wizardchat.android.ui.room

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.CompletableDeferred
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.matrix.LinkPreviews
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.core.MediaSource
import org.wizardchat.core.UrlPreview
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

data class LinkPreviewData(
    val url: String,
    val title: String,
    val description: String?,
    val siteName: String,
    val imageUrl: String?,
    val imageSource: MediaSource?,
) {
    companion object {
        fun of(preview: UrlPreview, url: String): LinkPreviewData? {
            val title = preview.title?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            val host = (Uri.parse(preview.url).host ?: Uri.parse(url).host ?: "").removePrefix("www.")
            return LinkPreviewData(url, title, preview.description?.trim(), preview.siteName ?: host, preview.imageUrl, preview.imageSource)
        }
    }
}

/**
 * Fetches and caches link previews from the homeserver through the core. Only used in unencrypted
 * rooms, so the server never sees links from encrypted chats.
 */
class LinkPreviewLoader(val client: WizardClient) {
    /** Call from the main thread */
    suspend fun preview(url: String): LinkPreviewData? {
        if (cache.containsKey(url)) return cache[url]
        inFlight[url]?.let { return it.await() }
        val deferred = CompletableDeferred<LinkPreviewData?>()
        inFlight[url] = deferred
        val result = runCatching { client.urlPreview(url) }.getOrNull()?.let { LinkPreviewData.of(it, url) }
        inFlight.remove(url)
        cache[url] = result
        deferred.complete(result)
        return result
    }

    private companion object {
        val cache = HashMap<String, LinkPreviewData?>()
        val inFlight = HashMap<String, CompletableDeferred<LinkPreviewData?>>()
    }
}

sealed interface LinkPreviewPick {
    val url: String

    data class Attached(val data: LinkPreviewData) : LinkPreviewPick {
        override val url get() = data.url
    }

    data class Fetch(override val url: String) : LinkPreviewPick

    companion object {
        /** Attached previews cost no privacy, so they show in every room; the homeserver is only asked where [canFetch] (unencrypted rooms) */
        fun pick(setting: LinkPreviews, canFetch: Boolean, attached: List<UrlPreview>?, body: String): LinkPreviewPick? {
            if (setting == LinkPreviews.off) return null
            if (attached != null) {
                attached.firstNotNullOfOrNull { preview -> preview.title?.let { LinkPreviewData.of(preview, preview.url) } }
                    ?.let { return Attached(it) }
                val asked = attached.firstOrNull()
                return if (canFetch && asked != null) Fetch(asked.url) else null
            }
            if (!canFetch) return null
            return MessageText.firstPreviewURL(body)?.let(::Fetch)
        }

        /** Whether messages sent with [setting] carry previews, once the room's encryption is known */
        fun attaches(setting: LinkPreviews, isEncrypted: Boolean?): Boolean {
            if (setting == LinkPreviews.off || isEncrypted == null) return false
            return !isEncrypted || setting == LinkPreviews.all
        }
    }
}

@Composable
fun LinkPreviewCard(pick: LinkPreviewPick, loader: LinkPreviewLoader?, onRemove: (() -> Unit)? = null) {
    val media = LocalMedia.current
    val uriHandler = LocalUriHandler.current
    var data by remember(pick.url) { mutableStateOf<LinkPreviewData?>(null) }
    var image by remember(pick.url) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(pick) {
        data = when (pick) {
            is LinkPreviewPick.Attached -> pick.data
            is LinkPreviewPick.Fetch -> loader?.preview(pick.url)
        }
        val source = data?.imageSource
        val imageUrl = data?.imageUrl
        image = when {
            source != null -> media?.image(source, 400)
            imageUrl != null && imageUrl.startsWith("mxc://") -> media?.thumbnail(imageUrl, 400)
            else -> null
        }
    }
    val preview = data ?: return
    if (onRemove != null) {
        ComposerLinkPreview(preview, image, onRemove)
        return
    }
    val video = remember(preview, image != null) { if (image != null) YouTubeVideo.of(preview.url, preview.title) else null }
    var asking by remember { mutableStateOf(false) }
    var playing by remember { mutableStateOf<YouTubeVideo?>(null) }
    if (asking && video != null) {
        YouTubeConsentDialog(
            onPlay = {
                youtubeConsent = true
                asking = false
                playing = video
            },
            onDismiss = { asking = false },
        )
    }
    playing?.let { YouTubeEmbedSheet(it) { playing = null } }
    val hint = tr(if (video != null) "timeline.playVideo" else "timeline.opensTheLink")
    Row(
        Modifier
            .padding(top = WZ.Space.space2)
            .widthIn(max = WZ.Size.panel)
            .height(IntrinsicSize.Min)
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.fill)
            .clickable {
                when {
                    video == null -> runCatching { uriHandler.openUri(preview.url) }
                    youtubeConsent -> playing = video
                    else -> asking = true
                }
            }
            .semantics { contentDescription = "${preview.siteName} ${preview.title} $hint" }
            .padding(WZ.Space.space4),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Box(Modifier.width(WZ.Space.space1).fillMaxHeight().background(theme.linkColor, RoundedCornerShape(WZ.Radius.xs)))
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(preview.siteName, style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), color = theme.textMuted)
            Text(
                preview.title,
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.linkColor,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            preview.description?.takeIf { it.isNotEmpty() }?.let {
                Text(it, style = wizardFont(WZ.FontSize.sm), color = theme.textSecondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            image?.let {
                Box(Modifier.padding(top = WZ.Space.space2), contentAlignment = Alignment.Center) {
                    Image(
                        it.asImageBitmap(),
                        null,
                        Modifier
                            .widthIn(max = WZ.Size.sidebar)
                            .heightIn(max = WZ.SizeAvatar.xxl)
                            .clip(RoundedCornerShape(WZ.Radius.md)),
                        contentScale = ContentScale.Crop,
                    )
                    if (video != null) {
                        Box(
                            Modifier.size(WZ.SizeAvatar.md).background(Color.Black.copy(alpha = 0.6f), CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            PhIcon("play", PhWeight.fill, size = WZ.SizeIcon.md, tint = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ComposerLinkPreview(preview: LinkPreviewData, image: Bitmap?, onRemove: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(WZ.Radius.lg))
            .background(theme.fill)
            .padding(WZ.Space.space3),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        image?.let {
            Image(
                it.asImageBitmap(),
                null,
                Modifier.size(WZ.SizeAvatar.md).clip(RoundedCornerShape(WZ.Radius.md)),
                contentScale = ContentScale.Crop,
            )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(
                preview.title,
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(preview.siteName, style = wizardFont(WZ.FontSize.xs), color = theme.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconButton(onClick = onRemove) {
            PhIcon("x", size = WZ.SizeIcon.sm, tint = theme.textMuted, contentDescription = tr("composer.removeLinkPreview"))
        }
    }
}

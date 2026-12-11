package org.wizardchat.android.ui.room

import android.annotation.SuppressLint
import android.content.Context
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.viewinterop.AndroidView
import java.net.URI
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.rtc.WatchTogether
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

data class YouTubeVideo(val videoId: String, val start: Int, val title: String) {
    companion object {
        fun of(url: String, title: String): YouTubeVideo? {
            val videoId = WatchTogether.parseVideoId(url) ?: return null
            return YouTubeVideo(videoId, startSeconds(url), title)
        }

        fun startSeconds(url: String): Int {
            val query = runCatching { URI(url).rawQuery }.getOrNull() ?: return 0
            val value = query.split('&')
                .map { it.split('=', limit = 2) }
                .firstOrNull { it[0] == "t" || it[0] == "start" }
                ?.getOrNull(1) ?: return 0
            value.toIntOrNull()?.let { return it }
            val match = Regex("^(?:(\\d+)h)?(?:(\\d+)m)?(?:(\\d+)s)?$").matchEntire(value) ?: return 0
            val (h, m, s) = match.destructured
            return (h.toIntOrNull() ?: 0) * 3600 + (m.toIntOrNull() ?: 0) * 60 + (s.toIntOrNull() ?: 0)
        }
    }
}

private val consentPrefs get() = WizardApplication.instance.getSharedPreferences("calls", Context.MODE_PRIVATE)

var youtubeConsent: Boolean
    get() = consentPrefs.getBoolean("youtubeConsent", false)
    set(value) = consentPrefs.edit().putBoolean("youtubeConsent", value).apply()

@Composable
fun YouTubeConsentDialog(onPlay: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgTertiary,
        title = {
            Text(tr("call.watchTogether.consentTitle"), style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary)
        },
        text = { Text(tr("call.watchTogether.consentBody"), style = wizardFont(WZ.FontSize.md), color = theme.textMuted) },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(tr("common.cancel"), color = theme.control, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold))
            }
        },
        confirmButton = {
            TextButton(onClick = onPlay) {
                Text(tr("timeline.playVideo"), color = theme.control, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold))
            }
        },
    )
}

@Composable
fun YouTubeEmbedSheet(video: YouTubeVideo, onDismiss: () -> Unit) {
    val uriHandler = LocalUriHandler.current
    var loading by remember { mutableStateOf(true) }
    WizardSheet(onDismiss, containerColor = Color.Black) {
        Row(
            Modifier.fillMaxWidth().padding(start = WZ.Space.space4, end = WZ.Space.space2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        ) {
            Text(
                video.title,
                Modifier.weight(1f),
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = Color.White,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            IconButton(onClick = onDismiss) {
                PhIcon("x", size = WZ.SizeIcon.md, tint = Color.White, contentDescription = tr("common.close"))
            }
        }
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).padding(top = WZ.Space.space2), contentAlignment = Alignment.Center) {
            AndroidView(
                factory = { embedView(it, video) { loading = false } },
                modifier = Modifier.matchParentSize(),
                onRelease = { it.destroy() },
            )
            if (loading) Spinner(color = Color.White)
        }
        TextButton(
            onClick = { runCatching { uriHandler.openUri(WatchTogether.watchUrl(video.videoId, video.start.toDouble())) } },
            modifier = Modifier.align(Alignment.CenterHorizontally).padding(vertical = WZ.Space.space4),
        ) {
            Text(tr("call.watchTogether.openOnYouTube"), color = Color.White.copy(alpha = 0.8f), style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold))
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
private fun embedView(context: Context, video: YouTubeVideo, onLoaded: () -> Unit): WebView = WebView(context).apply {
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    settings.javaScriptEnabled = true
    settings.mediaPlaybackRequiresUserGesture = false
    settings.domStorageEnabled = true
    webChromeClient = WebChromeClient()
    webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) = onLoaded()
    }
    setBackgroundColor(android.graphics.Color.BLACK)
    loadDataWithBaseURL(
        "https://app.wizardchat.org/",
        """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
        </head><body>
        <iframe src="https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&playsinline=1&rel=0&start=${video.start}"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
        </body></html>
        """.trimIndent(),
        "text/html",
        "utf-8",
        null,
    )
}

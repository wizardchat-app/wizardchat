package org.wizardchat.android.ui.voice

import android.annotation.SuppressLint
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.matrix.rtc.WatchState
import org.wizardchat.android.matrix.rtc.WatchTogether
import org.wizardchat.android.matrix.rtc.CallTelecom
import org.wizardchat.android.ui.BarTextButton
import org.wizardchat.android.ui.CloseButton
import org.wizardchat.android.ui.ConfirmDialog
import org.wizardchat.android.ui.GroupedRow
import org.wizardchat.android.ui.GroupedSection
import org.wizardchat.android.ui.L10n
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.PhWeight
import org.wizardchat.android.ui.RowDivider
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.WizardSheet
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.android.ui.trPlural
import org.wizardchat.core.RoomSummary
import org.wizardchat.tokens.WZ
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import org.wizardchat.android.WizardApplication
import kotlin.math.roundToInt

internal val YouTubeRed = Color(0xFFFF3D3D)
internal val WatchMiniWidth = 356.dp
internal val WatchMiniVideoHeight = 200.dp
internal val WatchMiniBarHeight = 36.dp

private val TileBackground = Color(0xFF0B0B0F)
private val MiniBarBackground = Color(0xFF17171D)
private val MinVideoHeight = 200.dp
private val ControlsHeight = 44.dp
private const val RESTART_THRESHOLD = 3.0
private const val POSITION_TICK_MS = 250L

/** The one YouTube player, moved between the focused tile, the mini player and picture-in-picture */
internal object WatchPlayback {
    var duration by mutableDoubleStateOf(0.0)
        private set
    private const val VOLUME_KEY = "watch.volume"
    private val prefs get() = WizardApplication.instance.getSharedPreferences("calls", Context.MODE_PRIVATE)

    var volume by mutableFloatStateOf(prefs.getFloat(VOLUME_KEY, 1f))
        private set
    var failedVideoId by mutableStateOf<String?>(null)
        private set

    private var coordinator: YouTubeCoordinator? = null
    private var slots = 0
    private var ticker: Job? = null
    private val scope = MainScope()
    private val main = Handler(Looper.getMainLooper())

    fun changeVolume(value: Float) {
        volume = value
        coordinator?.volume(value)
    }

    fun saveVolume() {
        prefs.edit().putFloat(VOLUME_KEY, volume).apply()
    }

    fun reported(videoId: String?, duration: Double?) {
        if (videoId == null || duration == null || videoId != coordinator?.state?.videoId) return
        this.duration = duration
    }

    fun failed(videoId: String?) {
        failedVideoId = videoId
    }

    fun sync(watch: WatchTogether, state: WatchState) {
        val current = coordinator ?: return
        if (current.watch !== watch || current.state == state) return
        if (current.state?.videoId != state.videoId) duration = 0.0
        current.state = state
        current.apply()
    }

    fun acquire(context: Context, watch: WatchTogether, state: WatchState): WebView {
        slots++
        var current = coordinator
        if (current != null && current.watch !== watch) {
            destroy()
            current = null
        }
        if (current == null) {
            CallTelecom.release()
            current = YouTubeCoordinator(watch)
            current.state = state
            coordinator = current
            ticker = scope.launch {
                while (isActive) {
                    delay(TICK_MS)
                    coordinator?.tick()
                }
            }
        }
        current.webView?.let { view ->
            (view.parent as? ViewGroup)?.removeView(view)
            return view
        }
        return current.makeView(context, state)
    }

    fun release() {
        slots = max(0, slots - 1)
        if (slots == 0) main.post { if (slots == 0) destroy() }
    }

    private fun destroy() {
        ticker?.cancel()
        ticker = null
        coordinator?.webView?.let { view ->
            (view.parent as? ViewGroup)?.removeView(view)
            view.removeJavascriptInterface("ytAndroid")
            view.destroy()
        }
        if (coordinator != null) CallTelecom.restore()
        coordinator?.webView = null
        coordinator = null
        duration = 0.0
        failedVideoId = null
    }
}

@Composable
private fun YouTubeSyncPlayer(watch: WatchTogether, state: WatchState, modifier: Modifier = Modifier) {
    SideEffect { WatchPlayback.sync(watch, state) }
    AndroidView(
        factory = { context -> WatchPlayback.acquire(context, watch, state) },
        onRelease = { WatchPlayback.release() },
        modifier = modifier,
    )
}

private const val TICK_MS = 500L

/** Mirrors the web player: holds everyone while you buffer, nudges the speed to catch up, seeks only when far off */
private class YouTubeCoordinator(val watch: WatchTogether) {
    private enum class YT(val raw: Int) {
        unstarted(-1), ended(0), playing(1), paused(2), buffering(3), cued(5);

        companion object {
            fun of(raw: Int?): YT? = entries.firstOrNull { it.raw == raw }
        }
    }

    private data class Sample(val time: Double, val at: Long, val playing: Boolean)
    private data class Command(val playing: Boolean, val seekTo: Double?, val until: Long)

    var webView: WebView? = null
    var state: WatchState? = null
    private var ready = false
    private var lastState = YT.unstarted
    private var time = 0.0
    private var duration = 0.0
    private var rate = 1.0
    private var reportsRate = false
    private var loaded: Double? = null
    private var playerState = YT.unstarted
    private var videoId: String? = null
    private var command: Command? = null
    private var steady: Sample? = null
    private var inSync = false
    private var requestedRate = 1.0
    private var bufferingSince: Long? = null
    private var holdCooldownUntil = 0L
    private val main = Handler(Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled")
    fun makeView(context: Context, state: WatchState): WebView = WebView(context).apply {
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        settings.javaScriptEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.domStorageEnabled = true
        setBackgroundColor(android.graphics.Color.BLACK)
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        addJavascriptInterface(Bridge(), "ytAndroid")
        webView = this
        loadDataWithBaseURL(
            "https://app.wizardchat.org/",
            html(state.videoId, state.playing, state.expectedPosition()),
            "text/html",
            "utf-8",
            null,
        )
    }

    private inner class Bridge {
        @JavascriptInterface
        fun postMessage(json: String) {
            val message = runCatching { Json.parseToJsonElement(json).jsonObject }.getOrNull() ?: return
            main.post { received(message) }
        }
    }

    private fun run(command: String) {
        webView?.evaluateJavascript("window.wz && wz.$command", null)
    }

    fun volume(value: Float) {
        if (ready) run("volume(${(value * 100).roundToInt()})")
    }

    private fun command(playing: Boolean, seekTo: Double?) {
        command = Command(playing, seekTo, System.currentTimeMillis() + COMMAND_TIMEOUT_MS)
        steady = null
    }

    private fun pending(now: Long = System.currentTimeMillis()): Command? = command?.takeIf { now < it.until }

    private fun setRate(next: Double) {
        if (requestedRate == next) return
        requestedRate = next
        run("rate($next)")
    }

    private fun seek(seconds: Double) {
        time = seconds
        run("seek($seconds)")
    }

    fun apply() {
        val s = state ?: return
        if (!ready) return
        val target = s.expectedPosition()
        val current = videoId
        if (current != null && current != s.videoId) {
            command(s.playing, target)
            videoId = s.videoId
            time = target
            run(if (s.playing) "load('${s.videoId}', $target)" else "cue('${s.videoId}', $target)")
            return
        }
        val running = playerState == YT.playing || playerState == YT.buffering
        val seekTo = if (abs(time - target) > SEEK_FALLBACK) target else null
        if (seekTo != null || s.playing != running) command(s.playing, seekTo)
        if (seekTo != null) seek(seekTo)
        if (s.playing && !running) run("play()")
        if (!s.playing && running) run("pause()")
        setRate(s.rate)
    }

    private fun received(message: JsonObject) {
        when (message.text("type")) {
            "ready" -> {
                ready = true
                volume(WatchPlayback.volume)
                apply()
            }
            "status" -> {
                time = message.number("time") ?: time
                duration = message.number("duration") ?: duration
                playerState = YT.of(message.number("state")?.toInt()) ?: playerState
                videoId = message.text("videoId") ?: videoId
                message.number("rate")?.let {
                    rate = it
                    reportsRate = true
                }
                loaded = message.number("loaded") ?: loaded
                WatchPlayback.reported(message.text("videoId"), message.number("duration")?.takeIf { it > 0 })
            }
            "state" -> {
                val newState = YT.of((message["state"] as? JsonPrimitive)?.intOrNull) ?: YT.unstarted
                val eventVideoId = message.text("videoId")
                if (eventVideoId == null || eventVideoId == state?.videoId) message.number("time")?.let { time = it }
                playerState = newState
                handle(newState, eventVideoId)
            }
            "rate" -> message.number("rate")?.let { rateChanged(it) }
            "error" -> WatchPlayback.failed(state?.videoId)
        }
    }

    /** Your own play/pause in the player becomes the shared state (unless it's us applying someone else's change) */
    private fun handle(newState: YT, eventVideoId: String?) {
        val previous = lastState
        lastState = newState
        val s = state ?: return
        if (eventVideoId != null && eventVideoId != s.videoId) return
        if (newState == YT.buffering) {
            if (bufferingSince == null) bufferingSince = System.currentTimeMillis()
            return
        }
        bufferingSince = null
        val pending = pending()
        when (newState) {
            YT.playing -> {
                if (pending?.playing == true) command = null
                val firstStart = previous == YT.unstarted || previous == YT.cued
                if (firstStart && abs(time - s.expectedPosition()) > SEEK_FALLBACK) {
                    command(s.playing, s.expectedPosition())
                    seek(s.expectedPosition())
                    if (!s.playing) run("pause()")
                    return
                }
                if (!s.playing && pending == null) watch.update(true, time)
            }
            YT.paused -> {
                if (pending != null && !pending.playing) command = null
                if (s.playing && pending == null) watch.update(false, time)
            }
            YT.ended -> {
                if (watch.advance(s.videoId)) return
                if (s.playing) watch.update(false, duration)
            }
            else -> {}
        }
    }

    private fun rateChanged(next: Double) {
        rate = next
        val s = state ?: return
        if (next == requestedRate || requestedRate != s.rate) return
        requestedRate = next
        watch.updateRate(next, time)
    }

    fun tick() {
        val s = state ?: return
        if (!ready) return
        val now = System.currentTimeMillis()
        val myId = watch.ownId
        val pending = pending(now)

        val bufferingFor = bufferingSince?.let { now - it } ?: 0L
        if (s.playing && s.waitingFor == null && bufferingFor > BUFFER_WAIT_MS && now > holdCooldownUntil) {
            holdCooldownUntil = now + HOLD_COOLDOWN_MS
            watch.update(false, time, waitingFor = myId)
            return
        }
        if (!s.playing && s.waitingFor == myId && playerState != YT.buffering) {
            val fraction = loaded
            val isReady = fraction == null || duration <= 0 || fraction >= 0.99 || fraction * duration >= s.position + BUFFER_AHEAD
            if (isReady) {
                holdCooldownUntil = now + HOLD_COOLDOWN_MS
                watch.update(true, s.position)
            }
            return
        }

        val isSteady = playerState == YT.playing || playerState == YT.paused
        if (pending != null && isSteady && pending.playing == (playerState == YT.playing) &&
            (pending.seekTo == null || abs(time - pending.seekTo) <= SEEK_FALLBACK)
        ) {
            command = null
        }
        if (command != null) {
            steady = null
            return
        }
        if (!isSteady) return

        val target = s.expectedPosition()
        val offBy = time - target
        val base = steady
        steady = Sample(time, now, playerState == YT.playing)
        if (base != null && inSync) {
            val maxAdvance = if (base.playing) (now - base.at) / 1000.0 * rate else 0.0
            if (time < base.time - SEEK_JUMP || time > base.time + maxAdvance + SEEK_JUMP) {
                inSync = true
                watch.update(playerState == YT.playing, time)
                return
            }
        }
        inSync = abs(offBy) <= SEEK_FALLBACK

        if (s.playing && playerState == YT.playing) {
            val canNudge = reportsRate && s.rate == 1.0
            when {
                abs(offBy) <= IN_SYNC -> setRate(s.rate)
                canNudge && abs(offBy) <= NUDGE_MAX -> setRate(if (offBy < 0) 1 + NUDGE_FACTOR else 1 - NUDGE_FACTOR)
                abs(offBy) > (if (canNudge) NUDGE_MAX else SEEK_FALLBACK) -> {
                    setRate(s.rate)
                    command(true, target)
                    seek(target)
                }
            }
        } else if (!s.playing && playerState == YT.paused && abs(offBy) > IN_SYNC) {
            command(false, target)
            seek(target)
        }
    }

    companion object {
        private const val IN_SYNC = 0.3
        private const val NUDGE_MAX = 3.0
        private const val SEEK_FALLBACK = 1.5
        private const val NUDGE_FACTOR = 0.25
        private const val SEEK_JUMP = 1.5
        private const val COMMAND_TIMEOUT_MS = 8000L
        private const val BUFFER_WAIT_MS = 2000L
        private const val BUFFER_AHEAD = 4.0
        private const val HOLD_COOLDOWN_MS = 8000L

        fun html(videoId: String, autoplay: Boolean, start: Double): String = """
            <!doctype html><html><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
            <meta name="referrer" content="strict-origin-when-cross-origin">
            <style>html,body,#player{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style>
            </head><body><div id="player"></div><script>
            (function(){
              var player=null, ready=false;
              function post(m){ try{ window.ytAndroid.postMessage(JSON.stringify(m)); }catch(e){} }
              function status(){ if(!ready) return; var d=player.getVideoData?player.getVideoData():{};
                post({type:'status',time:player.getCurrentTime(),state:player.getPlayerState(),
                      duration:player.getDuration(),videoId:d&&d.video_id,
                      rate:player.getPlaybackRate?player.getPlaybackRate():1,
                      loaded:player.getVideoLoadedFraction?player.getVideoLoadedFraction():null,
                      muted:player.isMuted?player.isMuted():null}); }
              window.wz={
                play:function(){ player.playVideo(); },
                pause:function(){ player.pauseVideo(); },
                seek:function(s){ player.seekTo(s,true); },
                rate:function(r){ player.setPlaybackRate(r); },
                load:function(id,s){ player.loadVideoById({videoId:id,startSeconds:s}); },
                cue:function(id,s){ player.cueVideoById({videoId:id,startSeconds:s}); },
                volume:function(v){ player.setVolume(v); if(v>0) player.unMute(); else player.mute(); status(); }
              };
              var ccOff=null; function captionsOff(){ var d=player.getVideoData?player.getVideoData():null, id=d&&d.video_id; if(!id||id===ccOff) return; ccOff=id; try{ player.unloadModule('captions'); player.unloadModule('cc'); }catch(e){} }
              window.onYouTubeIframeAPIReady=function(){
                player=new YT.Player('player',{host:'https://www.youtube-nocookie.com',width:'100%',height:'100%',
                  videoId:'$videoId',
                  playerVars:{autoplay:${if (autoplay) 1 else 0},start:${start.toInt()},playsinline:1,controls:0,disablekb:1,iv_load_policy:3,fs:0,rel:0,cc_load_policy:0},
                  events:{
                    onReady:function(){ ready=true; status(); post({type:'ready'}); },
                    onStateChange:function(e){ if(e.data===1) captionsOff(); var d=player.getVideoData?player.getVideoData():null; post({type:'state',state:e.data,time:player.getCurrentTime(),videoId:d&&d.video_id}); status(); },
                    onPlaybackRateChange:function(e){ status(); post({type:'rate',rate:e.data}); },
                    onError:function(e){ post({type:'error',code:e.data}); }
                  }});
              };
              var s=document.createElement('script'); s.src='https://www.youtube.com/iframe_api';
              s.onerror=function(){ post({type:'error',code:-1}); };
              document.head.appendChild(s);
              setInterval(status,250);
            })();
            </script></body></html>
        """.trimIndent()
    }
}

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.number(key: String): Double? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull

@Composable
internal fun rememberReducedMotion(): Boolean {
    val prefs = LocalPrefs.current
    val resolver = LocalContext.current.contentResolver
    val systemOff = remember(resolver) { Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    return prefs.reducesMotion(systemOff)
}

/** One line of text that scrolls when it doesn't fit, and stays put with reduced motion */
@Composable
internal fun Marquee(text: String, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    if (rememberReducedMotion()) {
        Text(text, modifier, style = style, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis)
    } else {
        Text(
            text,
            modifier.basicMarquee(iterations = Int.MAX_VALUE, repeatDelayMillis = 2000, initialDelayMillis = 2000, velocity = 30.dp),
            style = style,
            color = color,
            maxLines = 1,
        )
    }
}

private val StaticBars = listOf(0.55f, 1f, 0.75f)

@Composable
internal fun Equalizer(playing: Boolean, color: Color, modifier: Modifier = Modifier) {
    val animate = playing && !rememberReducedMotion()
    val phase = if (animate) {
        val transition = rememberInfiniteTransition(label = "equalizer")
        transition.animateFloat(0f, 1f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "bars").value
    } else {
        0f
    }
    Row(
        modifier.height(10.dp).clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        repeat(3) { bar ->
            val height = when {
                animate -> {
                    val p = (phase + bar / 3f) % 1f
                    0.3f + 0.7f * (0.5f - 0.5f * cos(2 * PI * p).toFloat())
                }
                playing -> StaticBars[bar]
                else -> 0.3f
            }
            Box(Modifier.width(3.dp).fillMaxHeight(height).clip(RoundedCornerShape(1.dp)).background(color))
        }
    }
}

internal fun formatPlaybackTime(seconds: Double): String {
    if (!seconds.isFinite() || seconds < 0) return "0:00"
    val total = seconds.toLong()
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = (total % 60).toString().padStart(2, '0')
    return if (h > 0) "$h:${m.toString().padStart(2, '0')}:$s" else "$m:$s"
}

@Composable
private fun rememberPosition(state: WatchState): Double {
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(state.playing) {
        if (!state.playing) return@LaunchedEffect
        while (isActive) {
            delay(POSITION_TICK_MS)
            tick++
        }
    }
    return tick.let { state.expectedPosition() }
}

/** The player itself; nothing is ever drawn over the video */
@Composable
internal fun WatchVideo(watch: WatchTogether, state: WatchState, modifier: Modifier = Modifier, show: Boolean = !LocalInPip.current, compact: Boolean = false) {
    val failed = WatchPlayback.failedVideoId == state.videoId
    Box(modifier.background(Color.Black), contentAlignment = Alignment.Center) {
        if (show) YouTubeSyncPlayer(watch, state, Modifier.fillMaxSize())
        if (failed) {
            Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
                Text(
                    tr("call.watchTogether.videoUnplayable"),
                    Modifier.padding(WZ.Space.space6),
                    style = wizardFont(if (compact) WZ.FontSize.xs else WZ.FontSize.md, FontWeight.SemiBold),
                    color = Color.White,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** Watch Together in focus: the invitation, or the video with its header and controls around it */
@Composable
internal fun WatchStageTile(watch: WatchTogether, room: RoomSummary, modifier: Modifier = Modifier) {
    val state = watch.state ?: return
    if (watch.watchingVideoId != state.videoId) {
        val starterName = rememberMemberProfile(state.startedBy, room.id).name ?: state.startedBy
        Box(modifier.clip(RoundedCornerShape(WZ.Radius.xl))) {
            WatchInvite(watch, state, starterName, compact = false)
            WatchViewers(watch, room.id, onDark = false, modifier = Modifier.align(Alignment.TopStart).padding(WZ.Space.space4))
            WatchIconButton(
                "minus",
                tr("call.watchTogether.hide"),
                Modifier.align(Alignment.TopEnd).padding(WZ.Space.space4),
                weight = PhWeight.bold,
                background = theme.fill,
                tint = theme.textPrimary,
            ) { watch.inviteHidden = true }
        }
        return
    }
    BoxWithConstraints(modifier.clip(RoundedCornerShape(WZ.Radius.xl)).background(TileBackground)) {
        WatchBackdrop(state.videoId)
        val wide = maxWidth >= 420.dp
        Column(Modifier.fillMaxSize()) {
            WatchHeader(watch, state, room.id, showLabel = wide)
            val waitingFor = state.waitingFor?.takeIf { it != watch.ownId }
            BoxWithConstraints(
                Modifier.weight(1f).fillMaxWidth().padding(start = WZ.Space.space4, end = WZ.Space.space4, bottom = WZ.Space.space4),
                contentAlignment = Alignment.Center,
            ) {
                val gap = WZ.Space.space4
                val controls = ControlsHeight + if (waitingFor != null) 20.dp else 0.dp
                val fitted = minOf(maxWidth, (maxHeight - controls - gap) * 16f / 9f)
                val videoWidth = if (fitted * 9f / 16f < MinVideoHeight) maxWidth else fitted
                val videoHeight = maxOf(MinVideoHeight, videoWidth * 9f / 16f)
                val tight = videoHeight + gap + controls > maxHeight
                Column(
                    Modifier.width(videoWidth).then(if (tight) Modifier.fillMaxHeight().verticalScroll(rememberScrollState()) else Modifier),
                    verticalArrangement = Arrangement.spacedBy(gap),
                ) {
                    WatchVideo(watch, state, Modifier.fillMaxWidth().height(videoHeight).clip(RoundedCornerShape(WZ.Radius.md)))
                    WatchControls(watch, state, room.id, waitingFor)
                }
            }
        }
    }
}

@Composable
private fun WatchBackdrop(videoId: String) {
    VideoThumbnail(videoId, Modifier.fillMaxSize().scale(1.15f).blur(56.dp), large = true)
    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.55f), Color.Black.copy(alpha = 0.75f)))),
    )
}

@Composable
private fun WatchHeader(watch: WatchTogether, state: WatchState, roomId: String, showLabel: Boolean) {
    val name = tr("call.watchTogether.name")
    Row(
        Modifier.fillMaxWidth().height(48.dp).padding(start = WZ.Space.space4, end = WZ.Space.space3),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .height(24.dp)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.14f))
                .padding(horizontal = if (showLabel) 10.dp else 7.dp)
                .clearAndSetSemantics { contentDescription = name },
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon("youtube-logo", PhWeight.fill, size = 14.dp, tint = YouTubeRed)
            if (showLabel) Text(name, style = wizardFont(WZ.FontSize.xs, FontWeight.Bold), color = Color.White, maxLines = 1)
        }
        WatchViewers(watch, roomId, onDark = true)
        Box(Modifier.weight(1f)) {
            Marquee(rememberVideoTitle(state.videoId).orEmpty(), wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), Color.White)
        }
        QueueButton(state.queue.size)
        WatchMenu(watch, state)
    }
}

@Composable
private fun QueueButton(count: Int) {
    Box {
        WatchIconButton("queue", tr("call.watchTogether.queue.title")) { WatchQueueUi.open = true }
        if (count > 0) {
            Text(
                "$count",
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 6.dp, y = (-4).dp)
                    .widthIn(min = 16.dp)
                    .clip(CircleShape)
                    .background(theme.accent)
                    .padding(horizontal = 4.dp)
                    .clearAndSetSemantics {},
                style = wizardFont(WZ.FontSize.xs, FontWeight.Bold),
                color = theme.textOnAccent,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun WatchMenu(watch: WatchTogether, state: WatchState) {
    var open by remember { mutableStateOf(false) }
    var confirmStop by remember { mutableStateOf(false) }
    val uriHandler = LocalUriHandler.current
    Box {
        WatchIconButton("dots-three-vertical", tr("common.moreOptions"), weight = PhWeight.bold) { open = true }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = theme.bgTertiary) {
            MenuRow(tr("call.watchTogether.openOnYouTube"), "arrow-square-out") {
                open = false
                runCatching { uriHandler.openUri(WatchTogether.watchUrl(state.videoId, state.expectedPosition())) }
            }
            MenuRow(tr("call.watchTogether.stopWatching"), "eye-slash") {
                open = false
                watch.watchingVideoId = null
            }
            MenuRow(tr("call.watchTogether.stopForEveryone"), "stop", PhWeight.fill, color = theme.danger) {
                open = false
                confirmStop = true
            }
        }
    }
    if (confirmStop) {
        ConfirmDialog(
            title = tr("call.watchTogether.stopConfirm"),
            confirmLabel = tr("call.watchTogether.stopForEveryone"),
            onConfirm = { watch.stop() },
            onDismiss = { confirmStop = false },
            message = tr("call.watchTogether.stopMessage"),
        )
    }
}

@Composable
private fun WatchIconButton(
    icon: String,
    label: String,
    modifier: Modifier = Modifier,
    weight: PhWeight = PhWeight.regular,
    size: Dp = 32.dp,
    iconSize: Dp = 16.dp,
    background: Color = Color.White.copy(alpha = 0.1f),
    tint: Color = Color.White,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(background)
            .alpha(if (enabled) 1f else 0.35f)
            .clickable(enabled = enabled, onClickLabel = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, weight, size = iconSize, tint = tint)
    }
}

/** Previous, play/pause, next, the position and mute: below the video, never on it */
@Composable
private fun WatchControls(watch: WatchTogether, state: WatchState, roomId: String, waitingFor: String?) {
    val position = rememberPosition(state)
    val duration = WatchPlayback.duration
    var drag by remember(state.videoId) { mutableStateOf<Double?>(null) }
    val known = duration > 0
    val shown = drag ?: if (known) minOf(position, duration) else position
    val waitingName = rememberMemberProfile(waitingFor, roomId).name ?: waitingFor
    val shape = if (waitingName != null) RoundedCornerShape(22.dp) else CircleShape
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Color.Black.copy(alpha = 0.32f))
            .border(1.dp, Color.White.copy(alpha = 0.08f), shape)
            .padding(horizontal = 6.dp),
    ) {
        if (waitingName != null) {
            Text(
                tr("call.watchTogether.waitingFor", waitingName),
                Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, top = 6.dp),
                style = wizardFont(WZ.FontSize.xs),
                color = Color.White.copy(alpha = 0.75f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Row(
            Modifier.fillMaxWidth().height(ControlsHeight),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            WatchIconButton("skip-back", tr("call.watchTogether.previous"), weight = PhWeight.fill, size = 34.dp, iconSize = 18.dp, background = Color.Transparent) {
                val previous = state.history.firstOrNull()
                if (state.expectedPosition() > RESTART_THRESHOLD || previous == null) watch.update(state.playing, 0.0) else watch.playNow(previous)
            }
            PlayPauseButton(watch, state, size = 34.dp, iconSize = 18.dp, background = Color.White, tint = Color(0xFF111111))
            WatchIconButton(
                "skip-forward",
                tr("call.watchTogether.next"),
                weight = PhWeight.fill,
                size = 34.dp,
                iconSize = 18.dp,
                background = Color.Transparent,
                enabled = state.queue.isNotEmpty(),
            ) { watch.skip() }
            SeekBar(
                fraction = if (known) (shown / duration).coerceIn(0.0, 1.0).toFloat() else 0f,
                duration = duration,
                valueText = "${formatPlaybackTime(shown)} / ${formatPlaybackTime(duration)}",
                onDrag = { drag = it },
                onCommit = { value ->
                    drag = null
                    watch.update(state.playing, value)
                },
                modifier = Modifier.weight(1f).padding(horizontal = 6.dp),
            )
            Text(
                buildAnnotatedString {
                    append(formatPlaybackTime(shown))
                    if (known) withStyle(SpanStyle(color = Color.White.copy(alpha = 0.6f))) { append(" / ${formatPlaybackTime(duration)}") }
                },
                Modifier.padding(end = 2.dp).clearAndSetSemantics {},
                style = wizardFont(WZ.FontSize.xs).copy(fontFeatureSettings = "tnum"),
                color = Color.White,
                maxLines = 1,
            )
            VolumeButton()
        }
    }
}

@Composable
private fun VolumeButton() {
    var open by remember { mutableStateOf(false) }
    val label = tr("call.watchTogether.volume")
    Box {
        WatchIconButton(
            if (WatchPlayback.volume > 0f) "speaker-high" else "speaker-x",
            label,
            size = 34.dp,
            iconSize = 18.dp,
            background = Color.Transparent,
        ) { open = true }
        DropdownMenu(
            expanded = open,
            onDismissRequest = { open = false },
            shape = RoundedCornerShape(WZ.Radius.lg),
            containerColor = theme.bgTertiary,
        ) {
            Column(
                Modifier.width(240.dp).padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space3),
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space2),
            ) {
                Text(label, style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3)) {
                    PhIcon("speaker-none", tint = theme.textMuted)
                    Slider(
                        value = WatchPlayback.volume,
                        onValueChange = { WatchPlayback.changeVolume(it) },
                        onValueChangeFinished = { WatchPlayback.saveVolume() },
                        modifier = Modifier.weight(1f),
                        colors = SliderDefaults.colors(
                            thumbColor = theme.accent,
                            activeTrackColor = theme.accent,
                            inactiveTrackColor = theme.fill,
                        ),
                    )
                    PhIcon("speaker-high", PhWeight.regular, tint = theme.textMuted)
                }
            }
        }
    }
}

@Composable
private fun PlayPauseButton(watch: WatchTogether, state: WatchState, size: Dp, iconSize: Dp, background: Color, tint: Color) {
    WatchIconButton(
        if (state.playing) "pause" else "play",
        tr(if (state.playing) "call.watchTogether.pause" else "call.watchTogether.play"),
        weight = PhWeight.fill,
        size = size,
        iconSize = iconSize,
        background = background,
        tint = tint,
    ) { watch.update(!state.playing, state.expectedPosition()) }
}

/** Only sends the new position when the finger lifts */
@Composable
private fun SeekBar(
    fraction: Float,
    duration: Double,
    valueText: String,
    onDrag: (Double?) -> Unit,
    onCommit: (Double) -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = tr("call.watchTogether.seek")
    val enabled = duration > 0
    var width by remember { mutableIntStateOf(1) }
    var dragged by remember { mutableStateOf<Double?>(null) }
    fun at(x: Float): Double = (x / width).coerceIn(0f, 1f) * duration
    Box(
        modifier
            .height(32.dp)
            .onSizeChanged { width = max(1, it.width) }
            .then(
                if (enabled) {
                    Modifier
                        .pointerInput(duration) { detectTapGestures { onCommit(at(it.x)) } }
                        .pointerInput(duration) {
                            detectHorizontalDragGestures(
                                onDragStart = {
                                    dragged = at(it.x)
                                    dragged?.let(onDrag)
                                },
                                onDragEnd = {
                                    dragged?.let(onCommit)
                                    dragged = null
                                },
                                onDragCancel = {
                                    dragged = null
                                    onDrag(null)
                                },
                            ) { change, _ ->
                                change.consume()
                                dragged = at(change.position.x)
                                dragged?.let(onDrag)
                            }
                        }
                } else {
                    Modifier
                },
            )
            .semantics {
                contentDescription = label
                stateDescription = valueText
                progressBarRangeInfo = ProgressBarRangeInfo((fraction * duration).toFloat(), 0f..max(duration, 1.0).toFloat())
                if (enabled) {
                    setProgress { value ->
                        onCommit(value.toDouble().coerceIn(0.0, duration))
                        true
                    }
                } else {
                    disabled()
                }
            }
            .drawBehind {
                val track = 4.dp.toPx()
                val y = size.height / 2
                val radius = CornerRadius(track / 2)
                drawRoundRect(Color.White.copy(alpha = 0.25f), Offset(0f, y - track / 2), Size(size.width, track), radius)
                drawRoundRect(Color.White, Offset(0f, y - track / 2), Size(size.width * fraction, track), radius)
                if (enabled) drawCircle(Color.White, 6.dp.toPx(), Offset(size.width * fraction, y))
            },
    )
}

/** Watch Together floating over the call while something else is in focus */
@Composable
internal fun WatchMini(watch: WatchTogether, room: RoomSummary, dragHandle: Modifier, onFocus: () -> Unit) {
    val state = watch.state ?: return
    val watching = watch.watchingVideoId == state.videoId
    val focusLabel = tr("call.watchTogether.focus")
    Column(Modifier.fillMaxSize().background(TileBackground)) {
        Row(
            dragHandle
                .fillMaxWidth()
                .height(WatchMiniBarHeight)
                .background(MiniBarBackground)
                .clickable(onClickLabel = focusLabel, onClick = onFocus)
                .padding(start = 10.dp, end = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon("youtube-logo", PhWeight.fill, size = 14.dp, tint = YouTubeRed)
            Box(Modifier.weight(1f)) {
                Marquee(rememberVideoTitle(state.videoId).orEmpty(), wizardFont(WZ.FontSize.sm, FontWeight.SemiBold), Color.White)
            }
            if (watching) {
                PlayPauseButton(watch, state, size = 28.dp, iconSize = 14.dp, background = Color.Transparent, tint = Color.White)
            } else {
                WatchIconButton("minus", tr("call.watchTogether.hide"), weight = PhWeight.bold, size = 28.dp, iconSize = 14.dp, background = Color.Transparent) {
                    watch.inviteHidden = true
                }
            }
            WatchIconButton("arrows-out-simple", focusLabel, weight = PhWeight.bold, size = 28.dp, iconSize = 14.dp, background = Color.Transparent, onClick = onFocus)
        }
        Box(Modifier.fillMaxWidth().weight(1f)) {
            if (watching) {
                WatchVideo(watch, state, Modifier.fillMaxSize(), compact = true)
            } else {
                val starterName = rememberMemberProfile(state.startedBy, room.id).name ?: state.startedBy
                WatchInvite(watch, state, starterName, compact = true)
            }
        }
    }
}

@Composable
private fun WatchInvite(watch: WatchTogether, state: WatchState, starterName: String, compact: Boolean) {
    Column(
        Modifier
            .fillMaxSize()
            .background(theme.bgTertiary)
            .padding(if (compact) WZ.Space.space3 else WZ.Space.space6),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(if (compact) WZ.Space.space3 else WZ.Space.space5, Alignment.CenterVertically),
    ) {
        PhIcon("youtube-logo", PhWeight.fill, size = if (compact) WZ.SizeIcon.lg else WZ.SizeIcon.xxl, tint = YouTubeRed)
        if (!compact) {
            Text(
                tr("call.watchTogether.isWatching", starterName),
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textPrimary,
                textAlign = TextAlign.Center,
            )
            if (!watch.consent) {
                Text(tr("call.watchTogether.consentNote"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted, textAlign = TextAlign.Center)
            }
        }
        Row(
            Modifier
                .clip(CircleShape)
                .background(theme.accent)
                .clickable {
                    watch.consent = true
                    watch.watchingVideoId = state.videoId
                }
                .padding(
                    horizontal = if (compact) WZ.Space.space4 else WZ.Space.space6,
                    vertical = if (compact) WZ.Space.space2 else WZ.Space.space4,
                ),
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon("youtube-logo", PhWeight.fill, size = WZ.SizeIcon.sm, tint = theme.textOnAccent)
            Text(
                tr("call.watchTogether.name"),
                style = wizardFont(if (compact) WZ.FontSize.xs else WZ.FontSize.md, FontWeight.SemiBold),
                color = theme.textOnAccent,
            )
        }
    }
}

@Composable
private fun WatchViewers(watch: WatchTogether, roomId: String, onDark: Boolean, modifier: Modifier = Modifier) {
    val viewers = watch.viewers
    if (viewers.isEmpty()) return
    var open by remember { mutableStateOf(false) }
    val label = trPlural("call.streamViewers", viewers.size, viewers.size)
    val content = if (onDark) Color.White else theme.textPrimary
    Box(modifier) {
        Row(
            Modifier
                .height(24.dp)
                .clip(CircleShape)
                .background(if (onDark) Color.White.copy(alpha = 0.14f) else theme.fill)
                .clickable { open = true }
                .padding(horizontal = WZ.Space.space3)
                .clearAndSetSemantics { contentDescription = label },
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon("eye", PhWeight.bold, size = 13.dp, tint = content)
            Text("${viewers.size}", style = wizardFont(WZ.FontSize.xs, FontWeight.Bold).copy(fontFeatureSettings = "tnum"), color = content)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = theme.bgTertiary) {
            viewers.forEach { userId ->
                val name = rememberMemberProfile(userId, roomId).name ?: userId
                DropdownMenuItem(
                    text = { Text(name, style = wizardFont(WZ.FontSize.lg), color = theme.textPrimary) },
                    leadingIcon = { PhIcon("eye", tint = theme.textMuted) },
                    onClick = { open = false },
                )
            }
        }
    }
}

/** Asks for a YouTube link to watch together */
@Composable
internal fun WatchTogetherStartSheet(watch: WatchTogether, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var link by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val clipboard = remember { context.getSystemService(ClipboardManager::class.java) }
    val canPaste = clipboard?.hasPrimaryClip() == true

    fun begin(videoIds: List<String>) {
        if (videoIds.isEmpty()) return
        watch.start(videoIds.take(WatchTogether.QUEUE_LIMIT + 1))
        onDismiss()
        WatchQueueUi.open = true
    }

    fun start() {
        if (loading) return
        val parsed = WatchTogether.parseLink(link)
        if (parsed == null) {
            error = L10n.format("call.watchTogether.invalidLink")
            return
        }
        val videoId = parsed.videoId
        if (parsed.listId == null) {
            if (videoId != null) begin(listOf(videoId))
            return
        }
        loading = true
        scope.launch {
            try {
                begin(loadYouTubePlaylist(context, parsed))
            } catch (_: PlaylistUnavailable) {
                if (videoId != null) begin(listOf(videoId)) else error = L10n.format("call.watchTogether.queue.playlistFailed")
            } finally {
                loading = false
            }
        }
    }

    WizardSheet(onDismiss) {
        Box(Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3)) {
            Box(Modifier.align(Alignment.CenterStart)) { CloseButton(onDismiss) }
            Text(
                tr("call.watchTogether.name"),
                Modifier.align(Alignment.CenterStart).padding(start = WZ.Space.space11 + WZ.Space.space2),
                style = wizardFont(WZ.FontSize.xl),
                color = theme.textPrimary,
            )
            Box(Modifier.align(Alignment.CenterEnd)) {
                if (loading) {
                    Spinner(Modifier.padding(horizontal = WZ.Space.space6), size = WZ.SizeIcon.md)
                } else {
                    BarTextButton(tr("call.watchTogether.start"), ::start, enabled = link.isNotBlank(), bold = true)
                }
            }
        }
        Column(Modifier.fillMaxWidth().background(theme.groupedBackground).imePadding().navigationBarsPadding().padding(bottom = WZ.Space.space8)) {
            GroupedSection(header = tr("call.watchTogether.linkLabel")) {
                TextField(
                    value = link,
                    onValueChange = {
                        link = it
                        error = null
                    },
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("https://www.youtube.com/watch?v=...", color = theme.textMuted, style = wizardFont(WZ.FontSize.lg)) },
                    textStyle = wizardFont(WZ.FontSize.lg).copy(color = theme.textPrimary),
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { start() }),
                    colors = TextFieldDefaults.colors(
                        focusedContainerColor = Color.Transparent,
                        unfocusedContainerColor = Color.Transparent,
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                        cursorColor = theme.control,
                    ),
                )
                if (canPaste) {
                    RowDivider()
                    GroupedRow(
                        tr("call.watchTogether.pasteLink"),
                        icon = "clipboard-text",
                        iconTint = theme.control,
                        titleColor = theme.control,
                        onClick = {
                            clipboard?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.let {
                                link = it
                                error = null
                            }
                        },
                    )
                }
            }
            Text(
                error ?: tr("call.watchTogether.joinNote"),
                Modifier.padding(start = WZ.Space.space6 + WZ.Space.space5, end = WZ.Space.space6 + WZ.Space.space5, top = WZ.Space.space3),
                style = wizardFont(WZ.FontSize.sm),
                color = if (error != null) theme.error else theme.textMuted,
            )
        }
    }
}

package org.wizardchat.android.ui.composer

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import java.io.File
import java.util.UUID
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.wizardchat.android.ui.room.AudioPlayback
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.tokens.WZ

/** Records a voice message (AAC in MP4) with a live loudness waveform */
class VoiceRecorder(private val context: Context, private val scope: CoroutineScope) {
    enum class State { idle, requesting, recording, recorded, denied, failed }

    data class Recording(val file: File, val duration: Double, val waveform: List<Float>)

    var state by mutableStateOf(State.idle)
    var elapsed by mutableStateOf(0.0)
        private set
    var samples by mutableStateOf(listOf<Float>())
        private set

    var recording by mutableStateOf<Recording?>(null)
        private set
    var playback = AudioPlayback(scope)
        private set

    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var ticker: Job? = null
    private var startedAt = 0L

    /** Starts recording; the caller has already been granted RECORD_AUDIO */
    fun start() {
        val file = File(context.cacheDir, "voice-${UUID.randomUUID()}.m4a")
        try {
            @Suppress("DEPRECATION")
            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else MediaRecorder()
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            recorder.setAudioSamplingRate(48_000)
            recorder.setAudioChannels(1)
            recorder.setAudioEncodingBitRate(96_000)
            recorder.setOutputFile(file.absolutePath)
            recorder.prepare()
            AudioPlayback.pauseCurrent()
            recorder.start()
            this.recorder = recorder
            this.file = file
            samples = emptyList()
            elapsed = 0.0
            startedAt = System.currentTimeMillis()
            state = State.recording
            ticker = scope.launch {
                while (isActive) {
                    delay(100)
                    tick()
                }
            }
        } catch (e: Exception) {
            file.delete()
            releaseRecorder()
            state = State.failed
        }
    }

    fun stop() {
        val recorder = recorder ?: return
        val file = file ?: return
        val duration = (System.currentTimeMillis() - startedAt) / 1000.0
        val stopped = runCatching { recorder.stop() }.isSuccess
        releaseRecorder()
        if (!stopped) {
            file.delete()
            state = State.idle
            return
        }
        playback = AudioPlayback(scope)
        recording = Recording(file, duration, resample(samples, 100))
        state = State.recorded
    }

    /** Hands over the recording to send; the file is the caller's from then on */
    fun take(): Recording? {
        val taken = recording ?: return null
        playback.release()
        recording = null
        state = State.idle
        return taken
    }

    fun cancel() {
        if (recorder != null) {
            runCatching { recorder?.stop() }
            file?.delete()
            releaseRecorder()
        } else {
            take()?.file?.delete()
        }
        state = State.idle
    }

    private fun releaseRecorder() {
        ticker?.cancel()
        ticker = null
        recorder?.release()
        recorder = null
        file = null
    }

    private fun tick() {
        val recorder = recorder ?: return
        // The square root is the curve iOS gets from 10^(dB/40), so waveforms look the same in both apps
        val amplitude = runCatching { recorder.maxAmplitude }.getOrDefault(0) / 32767f
        samples = samples + max(0.05f, min(1f, sqrt(amplitude)))
        elapsed = (System.currentTimeMillis() - startedAt) / 1000.0
    }

    companion object {
        /** The loudest sample per bucket */
        fun resample(samples: List<Float>, count: Int): List<Float> {
            if (samples.isEmpty()) return List(count) { 0.1f }
            return (0 until count).map { index ->
                val start = index * samples.size / count
                val end = max(start + 1, (index + 1) * samples.size / count)
                min(1f, samples.subList(start, min(end, samples.size)).maxOrNull() ?: 0f)
            }
        }
    }
}

/** Loudness bars, all played: the recording so far */
@Composable
internal fun RecordingWaveform(samples: List<Float>, modifier: Modifier = Modifier) {
    val color = theme.accent
    Canvas(modifier) {
        val bar = WZ.Space.space1.toPx()
        val count = max((size.width / (bar * 2)).toInt(), 1)
        val bars = VoiceRecorder.resample(samples, count)
        bars.forEachIndexed { index, value ->
            val height = max(3f, value * size.height)
            drawRoundRect(
                color,
                topLeft = Offset(index * bar * 2, (size.height - height) / 2),
                size = Size(bar, height),
                cornerRadius = CornerRadius(bar / 2),
            )
        }
    }
}

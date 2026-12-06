package org.wizardchat.android.matrix.rtc

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.ParcelUuid
import android.telecom.DisconnectCause
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallEndpointCompat
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallsManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import org.wizardchat.android.WizardApplication

object CallTelecom {
    private const val TAG = "WZCALL"
    private val ROUTE_ORDER = listOf(
        CallEndpointCompat.TYPE_BLUETOOTH,
        CallEndpointCompat.TYPE_WIRED_HEADSET,
        CallEndpointCompat.TYPE_SPEAKER,
        CallEndpointCompat.TYPE_EARPIECE,
    )
    private val HEADSETS = setOf(CallEndpointCompat.TYPE_BLUETOOTH, CallEndpointCompat.TYPE_WIRED_HEADSET)
    private val context get() = WizardApplication.instance
    private val scope = MainScope() + CoroutineExceptionHandler { _, error -> Log.w(TAG, "telecom failed", error) }
    private val manager by lazy { CallsManager(context) }
    private var registered = false
    private class Call(
        var key: String,
        val roomId: String,
        val name: String,
        val video: Boolean,
        var onDisconnect: () -> Unit,
    ) {
        var control: CallControlScope? = null
        var job: Job? = null
        var active = false
        var endpoints: List<CallEndpointCompat> = emptyList()
        var chosen: ParcelUuid? = null
    }

    private var call: Call? = null
    private var released: Call? = null

    var endpoints by mutableStateOf<List<CallEndpointCompat>>(emptyList())
        private set
    var currentEndpoint by mutableStateOf<CallEndpointCompat?>(null)
        private set

    fun isCall(key: String): Boolean = call?.key == key || released?.key == key

    fun release() {
        val current = call?.takeIf { it.active } ?: return
        end(current.key)
        released = current
    }

    fun restore() {
        val previous = released ?: return
        released = null
        add(
            previous.key,
            previous.roomId,
            previous.name,
            CallAttributesCompat.DIRECTION_OUTGOING,
            previous.video,
            {},
            previous.onDisconnect,
            active = true,
        )
    }

    fun incoming(key: String, roomId: String, name: String, video: Boolean, onAnswer: () -> Unit, onReject: () -> Unit) =
        add(key, roomId, name, CallAttributesCompat.DIRECTION_INCOMING, video, onAnswer, onReject)

    fun outgoing(key: String, roomId: String, name: String, video: Boolean, onEnd: () -> Unit) =
        add(key, roomId, name, CallAttributesCompat.DIRECTION_OUTGOING, video, {}, onEnd)

    /** A newer ring of the same call replaced [from] */
    fun rekey(from: String, to: String) {
        call?.takeIf { it.key == from }?.key = to
    }

    /** The ring [ringKey] was answered in the app: it becomes the joined call [joinedKey] */
    fun answered(ringKey: String, joinedKey: String, video: Boolean, onEnd: () -> Unit) {
        val call = call?.takeIf { it.key == ringKey } ?: return
        call.key = joinedKey
        call.onDisconnect = onEnd
        val control = call.control ?: return
        scope.launch { control.answer(callType(video)) }
    }

    fun active(key: String) {
        val call = call?.takeIf { it.key == key } ?: return
        val control = call.control ?: return
        call.active = true
        scope.launch { control.setActive() }
        route(call)
    }

    fun reroute() {
        call?.takeIf { it.active }?.let(::route)
    }

    fun select(endpoint: CallEndpointCompat): Boolean {
        val call = call?.takeIf { it.active } ?: return false
        val control = call.control ?: return false
        call.chosen = endpoint.identifier
        scope.launch { control.requestEndpointChange(endpoint) }
        return true
    }

    private fun route(call: Call) {
        val control = call.control ?: return
        call.endpoints.firstOrNull { it.identifier == call.chosen }?.let { chosen ->
            scope.launch { control.requestEndpointChange(chosen) }
            return
        }
        val order = pickedEndpointType().let { picked -> if (picked == null) ROUTE_ORDER else listOf(picked) + (ROUTE_ORDER - picked) }
        val wanted = order.firstNotNullOfOrNull { type -> call.endpoints.firstOrNull { it.type == type } } ?: return
        scope.launch { control.requestEndpointChange(wanted) }
    }

    private fun pickedEndpointType(): Int? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        val id = context.getSharedPreferences("calls", Context.MODE_PRIVATE).getInt("voice.outputDevice", -1)
        if (id == -1) return null
        val device = context.getSystemService(AudioManager::class.java)?.availableCommunicationDevices?.firstOrNull { it.id == id }
        return when (device?.type) {
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> CallEndpointCompat.TYPE_EARPIECE
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> CallEndpointCompat.TYPE_SPEAKER
            AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET ->
                CallEndpointCompat.TYPE_WIRED_HEADSET
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET -> CallEndpointCompat.TYPE_BLUETOOTH
            else -> null
        }
    }

    fun end(key: String? = null, cause: Int = DisconnectCause.LOCAL) {
        if (key == null || released?.key == key) released = null
        val call = call ?: return
        if (key != null && call.key != key) return
        this.call = null
        clearEndpoints()
        val control = call.control
        if (control != null) {
            scope.launch {
                runCatching { control.disconnect(DisconnectCause(cause)) }
                call.job?.cancel()
            }
        } else {
            call.job?.cancel()
        }
    }

    @SuppressLint("MissingPermission")
    private fun register(): Boolean {
        if (registered) return true
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.MANAGE_OWN_CALLS) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        registered = runCatching {
            manager.registerAppWithTelecom(CallsManager.CAPABILITY_BASELINE or CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING)
        }.onFailure { Log.w(TAG, "couldn't register with telecom", it) }.isSuccess
        return registered
    }

    private fun callType(video: Boolean) =
        if (video) CallAttributesCompat.CALL_TYPE_VIDEO_CALL else CallAttributesCompat.CALL_TYPE_AUDIO_CALL

    @SuppressLint("MissingPermission")
    private fun add(
        key: String,
        roomId: String,
        name: String,
        direction: Int,
        video: Boolean,
        onAnswer: () -> Unit,
        onDisconnect: () -> Unit,
        active: Boolean = false,
    ) {
        if (!register()) return
        end()
        val call = Call(key, roomId, name, video, onDisconnect)
        call.active = active
        this.call = call
        // Android 8 and 9 only take sip: addresses
        val attributes = CallAttributesCompat(name, Uri.fromParts("sip", roomId, null), direction, callType(video))
        call.job = scope.launch {
            try {
                manager.addCall(
                    attributes,
                    onAnswer = { if (this@CallTelecom.call === call) onAnswer() },
                    onDisconnect = {
                        if (this@CallTelecom.call === call) {
                            this@CallTelecom.call = null
                            clearEndpoints()
                            call.onDisconnect()
                        }
                    },
                    onSetActive = {},
                    onSetInactive = {},
                ) {
                    call.control = this
                    if (call.active) {
                        launch { setActive() }
                        route(call)
                    }
                    launch {
                        availableEndpoints.collect { endpoints ->
                            val headsetAdded = call.endpoints.isNotEmpty() && endpoints.any { endpoint ->
                                endpoint.type in HEADSETS && call.endpoints.none { it.identifier == endpoint.identifier }
                            }
                            if (headsetAdded) call.chosen = null
                            call.endpoints = endpoints
                            if (this@CallTelecom.call === call) this@CallTelecom.endpoints = endpoints
                            if (call.active) route(call)
                        }
                    }
                    launch {
                        currentCallEndpoint.collect { if (this@CallTelecom.call === call) currentEndpoint = it }
                    }
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                Log.w(TAG, "telecom refused the call", error)
                if (this@CallTelecom.call === call) {
                    this@CallTelecom.call = null
                    clearEndpoints()
                }
            }
        }
    }

    private fun clearEndpoints() {
        endpoints = emptyList()
        currentEndpoint = null
    }
}

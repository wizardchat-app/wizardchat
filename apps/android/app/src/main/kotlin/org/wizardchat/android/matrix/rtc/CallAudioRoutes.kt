package org.wizardchat.android.matrix.rtc

import android.content.pm.PackageManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.core.telecom.CallEndpointCompat
import org.wizardchat.android.WizardApplication

object CallAudioRoutes {
    enum class Kind { earpiece, speaker, wired, bluetooth }

    data class Route(val key: String, val kind: Kind, val name: String?)

    private val context get() = WizardApplication.instance
    private val audio: AudioManager? get() = context.getSystemService(AudioManager::class.java)
    private var devicesChanged by mutableIntStateOf(0)

    val routes: List<Route>
        get() {
            val endpoints = CallTelecom.endpoints
            if (endpoints.isNotEmpty()) return endpoints.mapNotNull(::route)
            devicesChanged
            return deviceRoutes()
        }

    val current: Route?
        get() {
            if (CallTelecom.endpoints.isNotEmpty()) return CallTelecom.currentEndpoint?.let(::route)
            devicesChanged
            val manager = audio ?: return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return manager.communicationDevice?.let(::route)
            @Suppress("DEPRECATION")
            return legacyRoutes().firstOrNull { (it.kind == Kind.speaker) == manager.isSpeakerphoneOn }
        }

    fun select(route: Route) {
        CallTelecom.endpoints.firstOrNull { it.identifier.toString() == route.key }?.let { endpoint ->
            if (CallTelecom.select(endpoint)) return
        }
        val manager = audio ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            manager.availableCommunicationDevices.firstOrNull { "device:${it.id}" == route.key }?.let(manager::setCommunicationDevice)
        } else {
            @Suppress("DEPRECATION")
            manager.isSpeakerphoneOn = route.kind == Kind.speaker
        }
        devicesChanged++
    }

    fun observe(): AutoCloseable {
        val manager = audio ?: return AutoCloseable {}
        val handler = Handler(Looper.getMainLooper())
        val callback = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
                devicesChanged++
            }

            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
                devicesChanged++
            }
        }
        manager.registerAudioDeviceCallback(callback, handler)
        val listener = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioManager.OnCommunicationDeviceChangedListener { devicesChanged++ }.also {
                manager.addOnCommunicationDeviceChangedListener(context.mainExecutor, it)
            }
        } else {
            null
        }
        return AutoCloseable {
            manager.unregisterAudioDeviceCallback(callback)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && listener != null) {
                manager.removeOnCommunicationDeviceChangedListener(listener)
            }
        }
    }

    private fun route(endpoint: CallEndpointCompat): Route? {
        val kind = when (endpoint.type) {
            CallEndpointCompat.TYPE_EARPIECE -> Kind.earpiece
            CallEndpointCompat.TYPE_SPEAKER -> Kind.speaker
            CallEndpointCompat.TYPE_WIRED_HEADSET -> Kind.wired
            CallEndpointCompat.TYPE_BLUETOOTH -> Kind.bluetooth
            else -> return null
        }
        return Route(endpoint.identifier.toString(), kind, endpoint.name.toString().takeIf { kind == Kind.bluetooth })
    }

    private fun route(device: AudioDeviceInfo): Route? {
        val kind = when (device.type) {
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> Kind.earpiece
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> Kind.speaker
            AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> Kind.wired
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID -> Kind.bluetooth
            else -> return null
        }
        return Route("device:${device.id}", kind, device.productName.toString().takeIf { kind == Kind.bluetooth })
    }

    private fun deviceRoutes(): List<Route> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return legacyRoutes()
        val manager = audio ?: return emptyList()
        return manager.availableCommunicationDevices
            .mapNotNull(::route)
            .distinctBy { if (it.kind == Kind.bluetooth) it.key else it.kind.name }
    }

    private fun legacyRoutes(): List<Route> = listOfNotNull(
        Route("earpiece", Kind.earpiece, null).takeIf { context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) },
        Route("speaker", Kind.speaker, null),
    )
}

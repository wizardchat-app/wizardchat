package org.wizardchat.android.ui.voice

import androidx.compose.material3.DropdownMenu
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import org.wizardchat.android.matrix.rtc.CallAudioRoutes
import org.wizardchat.android.matrix.rtc.CallAudioRoutes.Kind
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.tr

@Composable
internal fun rememberAudioRoutes(): List<CallAudioRoutes.Route> {
    DisposableEffect(Unit) {
        val observer = CallAudioRoutes.observe()
        onDispose { observer.close() }
    }
    return CallAudioRoutes.routes
}

@Composable
internal fun AudioRouteMenu(routes: List<CallAudioRoutes.Route>, expanded: Boolean, onDismiss: () -> Unit) {
    val current = CallAudioRoutes.current
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss, containerColor = theme.bgTertiary) {
        routes.forEach { route ->
            MenuRow(
                label(route),
                icon(route.kind),
                trailing = if (route == current) {
                    { PhIcon("check", tint = theme.accent) }
                } else {
                    null
                },
            ) {
                onDismiss()
                CallAudioRoutes.select(route)
            }
        }
    }
}

private fun icon(kind: Kind) = when (kind) {
    Kind.earpiece -> "device-mobile-speaker"
    Kind.speaker -> "speaker-simple-high"
    Kind.wired -> "headphones"
    Kind.bluetooth -> "bluetooth"
}

@Composable
private fun label(route: CallAudioRoutes.Route): String = when (route.kind) {
    Kind.earpiece -> tr("call.audioRoute.earpiece")
    Kind.speaker -> tr("call.audioRoute.speaker")
    Kind.wired -> tr("call.audioRoute.headphones")
    Kind.bluetooth -> route.name?.takeIf { it.isNotBlank() } ?: tr("call.audioRoute.bluetooth")
}

package org.wizardchat.android.ui.voice

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import org.wizardchat.android.matrix.rtc.CallAudioRoutes
import org.wizardchat.android.matrix.rtc.CallAudioRoutes.Kind
import org.wizardchat.android.ui.ActionSheetHeader
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.WizardActionSheet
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
    if (!expanded) return
    val current = CallAudioRoutes.current
    WizardActionSheet(
        onDismiss,
        routes.map { route ->
            MenuItem(label(route), icon(route.kind), checked = route == current) { CallAudioRoutes.select(route) }
        },
    ) { ActionSheetHeader(tr("call.audioRoute.title")) }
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

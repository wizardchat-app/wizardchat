package org.wizardchat.android.ui

import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.wizardchat.android.WizardApplication

fun ComponentActivity.followBlockCapture() {
    val prefs = WizardApplication.instance.prefs
    setBlockCapture(prefs.blockCapture)
    lifecycleScope.launch { snapshotFlow { prefs.blockCapture }.collect(::setBlockCapture) }
}

private fun ComponentActivity.setBlockCapture(on: Boolean) =
    window.setFlags(if (on) WindowManager.LayoutParams.FLAG_SECURE else 0, WindowManager.LayoutParams.FLAG_SECURE)

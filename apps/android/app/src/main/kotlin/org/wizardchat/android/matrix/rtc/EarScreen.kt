package org.wizardchat.android.matrix.rtc

import android.os.PowerManager
import org.wizardchat.android.WizardApplication

/** Turns the screen off while the phone is held to the ear */
object EarScreen {
    private val lock: PowerManager.WakeLock? by lazy {
        WizardApplication.instance.getSystemService(PowerManager::class.java)
            ?.takeIf { it.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK) }
            ?.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "wizardchat:call")
            ?.apply { setReferenceCounted(false) }
    }

    fun follow(on: Boolean) {
        val lock = lock ?: return
        if (on == lock.isHeld) return
        if (on) lock.acquire() else lock.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
    }
}

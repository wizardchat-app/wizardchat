package org.wizardchat.android.matrix

import android.content.Context
import org.wizardchat.android.WizardApplication

/** How far a newly signed-in account is with its setup; none once it's done */
enum class SetupStage {
    /** Just signed in */
    start,

    /** A recovery key is being made and isn't saved yet */
    key,

    /** Encryption is set up, the settings are being chosen */
    settings;

    companion object {
        private val store get() = WizardApplication.instance.getSharedPreferences("setupStage", Context.MODE_PRIVATE)

        fun read(userId: String): SetupStage? =
            store.getString(userId, null)?.let { name -> entries.firstOrNull { it.name == name } }

        fun write(stage: SetupStage?, userId: String) = store.edit().putString(userId, stage?.name).apply()
    }
}

/** What the user chose instead of confirming this device, per account. Signing in again makes a new device and asks again */
enum class ConfirmChoice {
    skipped,
    bannerDismissed;

    fun read(userId: String, deviceId: String): Boolean {
        val device = store.getString(key(userId), null)
            // Older versions remembered one device for all accounts
            ?: WizardApplication.instance.prefs.oldSkippedDevice.takeIf { this == skipped }
        return device == deviceId
    }

    fun write(userId: String, deviceId: String) = store.edit().putString(key(userId), deviceId).apply()

    private fun key(userId: String) = "$name::$userId"

    companion object {
        private val store get() = WizardApplication.instance.getSharedPreferences("confirmChoice", Context.MODE_PRIVATE)

        fun forget(userId: String) = store.edit().apply { entries.forEach { remove(it.key(userId)) } }.apply()
    }
}

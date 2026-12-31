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

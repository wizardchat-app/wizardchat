package org.wizardchat.android.ui.settings

import android.content.Context
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.wizardchat.android.ui.room.shareFile
import org.wizardchat.core.CoreInit

/** Shares a copy of the core's log file, as other apps can only read the cache folder */
internal suspend fun shareLogs(context: Context) {
    val copy = withContext(Dispatchers.IO) {
        val log = File(CoreInit.logDirectory(context), "wizardchat.log")
        File(context.cacheDir, "wizardchat.log").also { copy ->
            if (log.exists()) log.copyTo(copy, overwrite = true) else copy.writeText("")
        }
    }
    shareFile(context, copy, "text/plain")
}

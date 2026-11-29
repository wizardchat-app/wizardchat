package org.wizardchat.android.matrix.rtc

import io.livekit.android.e2ee.BaseKeyProvider
import io.livekit.android.e2ee.KeyProvider
import java.util.concurrent.ConcurrentHashMap

class CallKeyProvider(private val base: BaseKeyProvider) : KeyProvider by base {
    private val latest = ConcurrentHashMap<String, Int>()

    fun setRawKey(participantId: String, index: Int, key: ByteArray) {
        base.rtcKeyProvider.setKey(participantId, index, key)
        latest[participantId] = index
    }

    override fun getLatestKeyIndex(participantId: String): Int = latest[participantId] ?: 0
}

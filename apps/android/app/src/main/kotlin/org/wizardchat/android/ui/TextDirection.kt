package org.wizardchat.android.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection

/** Whether [text] reads right to left, from its first strong character (null if it has none) */
fun firstStrongIsRtl(text: CharSequence): Boolean? {
    var i = 0
    while (i < text.length) {
        val codePoint = Character.codePointAt(text, i)
        when (Character.getDirectionality(codePoint)) {
            Character.DIRECTIONALITY_LEFT_TO_RIGHT -> return false
            Character.DIRECTIONALITY_RIGHT_TO_LEFT, Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC -> return true
        }
        i += Character.charCount(codePoint)
    }
    return null
}

/** Whether a paragraph of [text] reads the other way than the layout */
@Composable
@ReadOnlyComposable
fun readsAgainstLayout(text: CharSequence): Boolean {
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    return text.split('\n').any { paragraph -> firstStrongIsRtl(paragraph)?.let { it != rtl } == true }
}

package org.wizardchat.android.ui.home

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import org.wizardchat.tokens.WZ

private val TriggerDistance = 56.dp
private val TriggerVelocity = 125.dp

class SwipeAction(val color: Color, val onTrigger: () -> Unit, val label: @Composable RowScope.() -> Unit)

// Material's SwipeToDismissBox takes slanted swipes too, which blocks scrolling the list.
@Composable
fun SwipeActionRow(
    modifier: Modifier = Modifier,
    start: SwipeAction? = null,
    end: SwipeAction? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val scope = rememberCoroutineScope()
    val offset = remember { Animatable(0f) }
    val side by remember { derivedStateOf { offset.value.compareTo(0f) } }
    val distance = with(LocalDensity.current) { TriggerDistance.toPx() }
    val fling = with(LocalDensity.current) { TriggerVelocity.toPx() }
    fun actionAt(x: Float) = if (x > 0) start else if (x < 0) end else null

    Box(
        modifier.railPan(
            // Even without an action, so that a sideways swipe doesn't count as a tap
            canBegin = { true },
            onStart = {},
            onDrag = { delta ->
                val target = (offset.value + delta).let { if (actionAt(it) == null) 0f else it }
                scope.launch(start = CoroutineStart.UNDISPATCHED) { offset.snapTo(target) }
            },
            onEnd = { velocity ->
                val x = offset.value
                val flungBack = velocity * x < 0 && abs(velocity) > fling
                val flungOut = velocity * x > 0 && abs(velocity) > fling
                if (!flungBack && (flungOut || abs(x) > distance)) actionAt(x)?.onTrigger?.invoke()
                scope.launch { offset.animateTo(0f) }
            },
        ),
    ) {
        actionAt(side.toFloat())?.let { action ->
            Row(
                Modifier.matchParentSize().background(action.color).padding(horizontal = WZ.Space.space8),
                horizontalArrangement = if (side > 0) Arrangement.Start else Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
                content = action.label,
            )
        }
        Box(Modifier.offset { IntOffset(offset.value.roundToInt(), 0) }, content = content)
    }
}

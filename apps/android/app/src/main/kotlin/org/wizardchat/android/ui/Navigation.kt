package org.wizardchat.android.ui
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.util.lerp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedContentScope
import androidx.compose.animation.core.SeekableTransitionState
import androidx.compose.animation.core.rememberTransition
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.material3.Surface
import androidx.compose.material3.MenuDefaults
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.width
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.runtime.remember
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.tokens.WZ
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeOut
import androidx.compose.animation.fadeIn
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.expandVertically
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.material3.FloatingActionButton

/** Room the floating tab bar (and call bar) takes at the bottom */
val LocalBottomBarInset = compositionLocalOf { 0.dp }

/** A screen's title bar: a back button, the title (large on top-level screens) and trailing actions */
@Composable
fun WizardTopBar(
    title: String,
    modifier: Modifier = Modifier,
    large: Boolean = false,
    collapsed: Boolean = false,
    onBack: (() -> Unit)? = null,
    backLabel: String? = null,
    background: Color = LocalSheetColor.current ?: theme.bgPrimary,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Column(modifier.fillMaxWidth().background(background).statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                BarButton("arrow-left", tr("common.back"), onBack, tint = theme.textPrimary)
            }
            val smallTitleAlpha by animateFloatAsState(if (!large || collapsed) 1f else 0f, label = "smallTitle")
            Text(
                title,
                Modifier.weight(1f).padding(horizontal = WZ.Space.space3).graphicsLayer { alpha = smallTitleAlpha },
                style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(verticalAlignment = Alignment.CenterVertically, content = actions)
        }
        AnimatedVisibility(large && !collapsed, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            Text(
                title,
                Modifier.padding(horizontal = WZ.Space.space6).padding(bottom = WZ.Space.space3),
                style = wizardFont(WZ.FontSize.display, FontWeight.Bold),
                color = theme.textPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun NewFab(label: String, scroll: ScrollableState, onClick: () -> Unit) {
    val expanded by remember(scroll) {
        // Hitting the end of a list also counts as scrolling back.
        derivedStateOf { !scroll.canScrollBackward || (!scroll.lastScrolledForward && scroll.canScrollForward) }
    }
    val spread by animateFloatAsState(if (expanded) 1f else 0f, spring(stiffness = Spring.StiffnessMediumLow))
    FloatingActionButton(
        onClick = onClick,
        modifier = Modifier.semantics { contentDescription = label },
        containerColor = theme.accent,
        contentColor = theme.textOnAccent,
    ) {
        Layout({
            PhIcon("plus", PhWeight.bold, size = WZ.SizeIcon.md)
            Text(
                label,
                Modifier.clearAndSetSemantics {}.graphicsLayer { alpha = spread },
                style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold),
                maxLines = 1,
            )
        }) { (iconItem, textItem), _ ->
            val icon = iconItem.measure(Constraints())
            val text = textItem.measure(Constraints())
            val small = 56.dp.roundToPx()
            val start = 16.dp.roundToPx()
            val textStart = start + icon.width + 12.dp.roundToPx()
            layout(lerp(small, textStart + text.width + 20.dp.roundToPx(), spread), small) {
                val iconStart = lerp((small - icon.width) / 2, start, spread)
                icon.placeRelative(iconStart, (small - icon.height) / 2)
                text.placeRelative(textStart + iconStart - start, (small - text.height) / 2)
            }
        }
    }
}

/** An icon button for top bars and toolbars */
@Composable
fun BarButton(
    icon: String,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    weight: PhWeight = PhWeight.regular,
    tint: Color = theme.control,
    size: Dp = WZ.SizeIcon.lg,
    enabled: Boolean = true,
    badge: @Composable (() -> Unit)? = null,
) {
    Box(
        modifier
            .size(WZ.Space.space11)
            .clip(CircleShape)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, weight, size = size, tint = if (enabled) tint else tint.copy(alpha = 0.4f), contentDescription = label)
        if (badge != null) {
            Box(Modifier.align(Alignment.TopEnd).padding(top = WZ.Space.space5, end = WZ.Space.space5)) { badge() }
        }
    }
}

/** A text button for top bars ("Done", "Cancel", "Save") */
@Composable
fun BarTextButton(text: String, onClick: () -> Unit, enabled: Boolean = true, bold: Boolean = false) {
    TextButton(onClick = onClick, enabled = enabled) {
        Text(
            text,
            style = wizardFont(WZ.FontSize.lg, if (bold) FontWeight.SemiBold else FontWeight.Normal),
            color = if (enabled) theme.control else theme.textMuted,
        )
    }
}

/** A sheet's own title bar: close or back at the start, the title, then actions. Full-screen pages pass `statusBarPadding`. */
@Composable
fun SheetTopBar(
    title: String,
    leading: @Composable RowScope.() -> Unit = {},
    trailing: @Composable RowScope.() -> Unit = {},
    titleContent: (@Composable () -> Unit)? = null,
    statusBarPadding: Boolean = false,
    color: Color = LocalSheetColor.current ?: theme.bgPrimary,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(color)
            .then(if (statusBarPadding) Modifier.statusBarsPadding() else Modifier)
            .heightIn(min = WZ.Space.space11)
            .padding(horizontal = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, content = leading)
        Box(Modifier.weight(1f).padding(horizontal = WZ.Space.space3)) {
            if (titleContent != null) {
                titleContent()
            } else {
                Text(
                    title,
                    style = wizardFont(WZ.FontSize.xl, FontWeight.Normal),
                    color = theme.textPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, content = trailing)
    }
}

/** Closes a sheet or full-screen dialog */
@Composable
fun CloseButton(onClick: () -> Unit) = BarButton("x", tr("common.close"), onClick, tint = theme.textPrimary)

val LocalSheetColor = compositionLocalOf<Color?> { null }

/** A page that slides up over the current screen. Every sheet shares one background; title bars inside pick it up. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WizardSheet(onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) =
    SheetFrame(onDismiss, theme.groupedBackground, null, content)

@ExperimentalMaterial3Api
@Composable
fun WizardSheet(onDismiss: () -> Unit, state: SheetState, content: @Composable ColumnScope.() -> Unit) =
    SheetFrame(onDismiss, theme.groupedBackground, state, content)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VideoSheet(onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) =
    SheetFrame(onDismiss, Color.Black, null, content)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SheetFrame(onDismiss: () -> Unit, color: Color, state: SheetState?, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state ?: rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = color,
        contentColor = theme.textPrimary,
    ) {
        CompositionLocalProvider(LocalSheetColor provides color) {
            Column(Modifier.fillMaxWidth().nestedScroll(KeepFlingInSheet), content = content)
        }
    }
}

private object KeepFlingInSheet : NestedScrollConnection {
    override suspend fun onPostFling(consumed: Velocity, available: Velocity) =
        if (available.y < 0) available else Velocity.Zero
}

/** An item in a menu (long-press menus, "+" menus) */
data class MenuItem(
    val label: String,
    val icon: String? = null,
    val destructive: Boolean = false,
    val divider: Boolean = false,
    val checked: Boolean = false,
    val onClick: () -> Unit,
)

@Composable
fun WizardActionSheet(onDismiss: () -> Unit, items: List<MenuItem>, header: (@Composable () -> Unit)? = null) {
    WizardSheet(onDismiss) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = WZ.Space.space6)) {
            header?.invoke()
            items.forEach { item ->
                if (item.divider) ActionSheetDivider()
                ActionSheetRow(item.label, item.icon, item.destructive, item.checked) {
                    onDismiss()
                    item.onClick()
                }
            }
        }
    }
}

@Composable
fun ActionSheetRow(label: String, icon: String?, destructive: Boolean = false, checked: Boolean = false, onClick: () -> Unit) {
    val color = if (destructive) theme.danger else theme.textPrimary
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11 + WZ.Space.space2)
            .clickable(onClick = onClick)
            .padding(horizontal = WZ.Space.space7),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space6),
    ) {
        if (icon != null) PhIcon(icon, size = WZ.SizeIcon.lg, tint = if (destructive) theme.danger else theme.textSecondary)
        Text(label, Modifier.weight(1f), style = wizardFont(WZ.FontSize.lg), color = color)
        if (checked) PhIcon("check", PhWeight.bold, tint = theme.accent)
    }
}

@Composable
fun ActionSheetHeader(title: String, subtitle: String? = null, leading: (@Composable () -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        leading?.invoke()
        Column(Modifier.weight(1f)) {
            Text(title, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = theme.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle != null) Text(subtitle, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
    }
    ActionSheetDivider()
}

@Composable
fun ActionSheetDivider() = HorizontalDivider(Modifier.padding(vertical = WZ.Space.space3), color = theme.border)

@Composable
fun WizardMenu(expanded: Boolean, onDismiss: () -> Unit, items: List<MenuItem>, above: Boolean = false) {
    if (above) {
        if (!expanded) return
        val gap = with(LocalDensity.current) { WZ.Space.space3.roundToPx() }
        Popup(
            popupPositionProvider = remember(gap) { AboveAnchor(gap) },
            onDismissRequest = onDismiss,
            properties = PopupProperties(focusable = true),
        ) {
            Surface(
                shape = MenuDefaults.shape,
                color = theme.bgTertiary,
                shadowElevation = MenuDefaults.ShadowElevation,
                tonalElevation = MenuDefaults.TonalElevation,
            ) {
                Column(Modifier.width(IntrinsicSize.Max).padding(vertical = WZ.Space.space3)) { MenuItems(items, onDismiss) }
            }
        }
        return
    }
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss, containerColor = theme.bgTertiary) {
        MenuItems(items, onDismiss)
    }
}

@Composable
private fun MenuItems(items: List<MenuItem>, onDismiss: () -> Unit) {
    items.forEach { item ->
        if (item.divider) HorizontalDivider(color = theme.border)
        val color = if (item.destructive) theme.danger else theme.textPrimary
        DropdownMenuItem(
            text = { Text(item.label, style = wizardFont(WZ.FontSize.lg), color = color) },
            leadingIcon = item.icon?.let { { PhIcon(it, tint = color) } },
            trailingIcon = if (item.checked) ({ PhIcon("check", PhWeight.bold, tint = theme.control) }) else null,
            onClick = {
                onDismiss()
                item.onClick()
            },
        )
    }
}

// The dropdown keeps a large margin when it flips above its anchor; this sits right on top of it
private class AboveAnchor(private val gap: Int) : PopupPositionProvider {
    override fun calculatePosition(
        anchorBounds: IntRect,
        windowSize: IntSize,
        layoutDirection: LayoutDirection,
        popupContentSize: IntSize,
    ): IntOffset {
        val x = anchorBounds.left.coerceIn(0, maxOf(0, windowSize.width - popupContentSize.width))
        val y = maxOf(0, anchorBounds.top - gap - popupContentSize.height)
        return IntOffset(x, y)
    }
}

/** Asks before something destructive */
@Composable
fun ConfirmDialog(
    title: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    message: String? = null,
    destructive: Boolean = true,
    cancellable: Boolean = true,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = theme.bgTertiary,
        title = { Text(title, style = wizardFont(WZ.FontSize.xl, FontWeight.SemiBold), color = theme.textPrimary) },
        text = message?.let { { Text(it, style = wizardFont(WZ.FontSize.md), color = theme.textMuted) } },
        confirmButton = {
            TextButton(onClick = {
                onDismiss()
                onConfirm()
            }) {
                Text(confirmLabel, color = if (destructive) theme.danger else theme.accent, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold))
            }
        },
        dismissButton = {
            if (cancellable) TextButton(onClick = onDismiss) {
                Text(tr("common.cancel"), color = theme.accent, style = wizardFont(WZ.FontSize.lg))
            }
        },
    )
}

/** A push/pop page stack whose pop follows the system back gesture as it's dragged */
@Composable
fun <T> PredictiveBackStack(
    stack: List<T>,
    onPop: () -> Unit,
    label: String,
    enabled: Boolean = true,
    content: @Composable AnimatedContentScope.(List<T>) -> Unit,
) {
    val state = remember { SeekableTransitionState(stack) }
    val scope = rememberCoroutineScope()
    var dragging by remember { mutableStateOf(false) }
    LaunchedEffect(stack) { state.animateTo(stack) }
    PredictiveBackHandler(enabled = enabled && stack.isNotEmpty()) { progress ->
        val previous = stack.dropLast(1)
        dragging = true
        try {
            progress.collect { state.seekTo(it.progress, previous) }
            onPop()
        } catch (e: CancellationException) {
            scope.launch { state.animateTo(stack) }
            throw e
        } finally {
            dragging = false
        }
    }
    rememberTransition(state, label).AnimatedContent(
        transitionSpec = {
            // Seeking a spring runs ahead of the finger, so a drag gets a linear slide
            val spec = if (dragging) tween<IntOffset>(300, easing = LinearEasing) else spring(visibilityThreshold = IntOffset.VisibilityThreshold)
            if (targetState.size >= initialState.size) {
                slideInHorizontally(spec) { it } togetherWith slideOutHorizontally(spec) { -it / 3 }
            } else {
                // The page underneath stays below the one sliding away
                (slideInHorizontally(spec) { -it / 3 } togetherWith slideOutHorizontally(spec) { it }).apply { targetContentZIndex = -1f }
            }
        },
        contentKey = { it.size to it.lastOrNull() },
        content = content,
    )
}

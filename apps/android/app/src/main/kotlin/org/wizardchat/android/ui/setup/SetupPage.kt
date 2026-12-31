package org.wizardchat.android.ui.setup

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import org.wizardchat.android.ui.BarButton
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.Spinner
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.android.ui.tr
import org.wizardchat.tokens.WZ

private val STEPS = listOf("setup.stepAccount", "setup.stepSecure", "setup.stepSettings")

/** Setting up encryption again over an open app, which has no settings step */
val LocalSetupOverApp = staticCompositionLocalOf { false }

/** One page of signing in and setting up: a title, the content, and the buttons at the bottom */
@Composable
internal fun SetupPage(
    step: Int,
    title: String,
    text: String? = null,
    icon: String? = null,
    onBack: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {},
    actions: @Composable ColumnScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit = {},
) {
    Column(
        Modifier.fillMaxSize().background(theme.bgPrimary).safeDrawingPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(
            Modifier.fillMaxWidth().height(WZ.Space.space11).padding(horizontal = WZ.Space.space3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) BarButton("arrow-left", tr("common.back"), onBack, tint = theme.textPrimary)
            SetupProgress(step, Modifier.weight(1f).padding(horizontal = WZ.Space.space5))
            trailing()
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .widthIn(max = WZ.SizeDialog.md)
                .fillMaxWidth()
                .padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space6),
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space7),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
                if (icon != null) {
                    Box(
                        Modifier.padding(bottom = WZ.Space.space2).size(WZ.SizeAvatar.xl).background(theme.fill, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        PhIcon(icon, size = WZ.SizeIcon.xl, tint = theme.control)
                    }
                }
                Text(
                    title,
                    Modifier.semantics { heading() },
                    style = wizardFont(WZ.FontSize.display, FontWeight.Bold),
                    color = theme.textPrimary,
                )
                if (text != null) Text(text, style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
            }
            content()
        }
        Column(
            Modifier
                .widthIn(max = WZ.SizeDialog.md)
                .fillMaxWidth()
                .padding(horizontal = WZ.Space.space7, vertical = WZ.Space.space5),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
            content = actions,
        )
    }
}

@Composable
private fun SetupProgress(step: Int, modifier: Modifier = Modifier) {
    val steps = if (LocalSetupOverApp.current) STEPS.dropLast(1) else STEPS
    val label = tr(steps[step])
    Row(
        modifier.clearAndSetSemantics {
            contentDescription = label
            stateDescription = "${step + 1}/${steps.size}"
        },
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
    ) {
        steps.indices.forEach { index ->
            Box(
                Modifier
                    .weight(1f)
                    .height(WZ.Space.space2)
                    .clip(CircleShape)
                    .background(if (index <= step) theme.accent else theme.bgActive),
            )
        }
    }
}

/** A big row that leads to one way of doing the step */
@Composable
internal fun SetupOption(icon: String, title: String, hint: String, modifier: Modifier = Modifier, selected: Boolean = false, onClick: () -> Unit) {
    val shape = RoundedCornerShape(WZ.Radius.xl)
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(theme.fill)
            .then(if (selected) Modifier.border(WZ.BorderWidth.thick, theme.accent, shape) else Modifier)
            .clickable(onClick = onClick)
            .padding(WZ.Space.space6),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        PhIcon(icon, size = WZ.SizeIcon.lg, tint = theme.control)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(title, style = wizardFont(WZ.FontSize.lg, FontWeight.Medium), color = theme.textPrimary)
            Text(hint, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
    }
}

@Composable
internal fun SetupWaiting(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        Spinner(size = WZ.SizeIcon.md)
        Text(text, style = wizardFont(WZ.FontSize.md), color = theme.textMuted)
    }
}

@Composable
internal fun SetupError(text: String) {
    Text(text, style = wizardFont(WZ.FontSize.sm), color = theme.error)
}

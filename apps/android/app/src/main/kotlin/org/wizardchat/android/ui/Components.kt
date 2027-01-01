package org.wizardchat.android.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.TextField
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Switch
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.wizardchat.android.LocalMedia
import org.wizardchat.android.LocalPrefs
import org.wizardchat.android.LocalSession
import org.wizardchat.android.WizardApplication
import org.wizardchat.android.matrix.ConfirmChoice
import org.wizardchat.android.ui.theme.WizardTheme
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.tokens.WZ
import org.wizardchat.android.matrix.UnreadState
import org.wizardchat.android.matrix.AvatarPlaceholderStyle

@Composable
fun Avatar(
    name: String,
    url: String?,
    size: Dp = WZ.SizeAvatar.md,
    cornerRadius: Dp? = null,
    modifier: Modifier = Modifier,
    fallback: Bitmap? = null,
    initial: Boolean = false,
    presenceOf: String? = null,
    presenceRing: Color? = null,
    presenceSize: Dp? = null,
    id: String? = null,
) {
    if (presenceOf == null) {
        AvatarImage(name, id, url, size, cornerRadius, modifier, fallback, initial)
        return
    }
    Box(modifier.size(size)) {
        AvatarImage(name, id, url, size, cornerRadius, Modifier, fallback, initial)
        PresenceBadge(presenceOf, presenceSize ?: size, presenceRing, Modifier.align(Alignment.BottomEnd))
    }
}

@Composable
private fun AvatarImage(
    name: String,
    id: String?,
    url: String?,
    size: Dp,
    cornerRadius: Dp?,
    modifier: Modifier,
    fallback: Bitmap?,
    initial: Boolean,
) {
    val media = LocalMedia.current
    var image by remember(url, fallback) { mutableStateOf(url?.let { media?.cachedThumbnail(it) } ?: fallback) }
    LaunchedEffect(url, media) {
        if (url == null || media == null) {
            image = fallback
            return@LaunchedEffect
        }
        media.thumbnail(url, (size.value * 3).toInt())?.let { image = it }
    }
    val shape: Shape = if (cornerRadius == null) CircleShape else RoundedCornerShape(cornerRadius)
    Box(
        modifier
            .size(size)
            .clip(shape)
            // The colour is only for the placeholder; transparent pictures show what's behind them
            .background(if (image == null) theme.avatarColor(id, name) else Color.Transparent),
        contentAlignment = Alignment.Center,
    ) {
        val bitmap = image
        if (bitmap != null) {
            Image(bitmap.asImageBitmap(), null, Modifier.size(size), contentScale = ContentScale.Crop)
        } else if (initial || LocalPrefs.current.avatarPlaceholder == AvatarPlaceholderStyle.letter) {
            Text(
                avatarLetter(name),
                color = Color.White,
                style = wizardFont((size.value * 0.4f).sp, FontWeight.SemiBold),
            )
        } else {
            WizardMark(Color.White, Modifier.size(size * 0.58f))
        }
    }
}

@Composable
fun WizardMark(color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val scale = minOf(this.size.width, this.size.height) / 400f
        val path = Path().apply {
            moveTo(logoOutline[0].x * scale, logoOutline[0].y * scale)
            logoOutline.drop(1).forEach { lineTo(it.x * scale, it.y * scale) }
            close()
        }
        drawPath(path, color)
    }
}

// The polygons' outline as one path, so a single-colour mark has no seams between them
internal val logoOutline = listOf(
    0 to 280, 100 to 230, 200 to 70, 300 to 0, 260 to 75, 300 to 230, 400 to 280, 300 to 320, 100 to 320,
).map { (x, y) -> Offset(x.toFloat(), y + 40f) }

private val logoPolygons = listOf(
    listOf(0 to 280, 100 to 320, 200 to 270, 100 to 230),
    listOf(100 to 320, 300 to 320, 200 to 270),
    listOf(400 to 280, 300 to 320, 200 to 270, 300 to 230),
    listOf(100 to 230, 200 to 270, 230 to 80, 200 to 70),
    listOf(200 to 270, 300 to 230, 260 to 75, 230 to 80),
    listOf(200 to 70, 230 to 80, 260 to 75, 300 to 0),
).map { points -> points.map { (x, y) -> Offset(x.toFloat(), y + 40f) } }

@Composable
fun WizardLogo(size: Dp = WZ.SizeAvatar.xl, modifier: Modifier = Modifier) {
    val prefs = LocalPrefs.current
    // Theme colours only when the themed app icon is on, so it matches the launcher icon
    val colors = if (prefs.themedAppIcon) theme.logo else WizardTheme.baseLogo
    val label = "WizardChat"
    Canvas(modifier.size(size).semantics { contentDescription = label }) {
        val scale = this.size.width / 400f
        logoPolygons.forEachIndexed { index, points ->
            val path = Path().apply {
                moveTo(points[0].x * scale, points[0].y * scale)
                points.drop(1).forEach { lineTo(it.x * scale, it.y * scale) }
                close()
            }
            drawPath(path, colors[index])
        }
    }
}

/** A filled capsule button */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = theme.accent,
    loading: Boolean = false,
) {
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .alpha(if (enabled || loading) 1f else 0.4f)
            .clip(CircleShape)
            .background(color)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2), verticalAlignment = Alignment.CenterVertically) {
            if (loading) Spinner(size = WZ.SizeIcon.sm, color = theme.textOnAccent)
            Text(text, style = wizardFont(WZ.FontSize.lg, FontWeight.SemiBold), color = theme.textOnAccent)
        }
    }
}

/** A neutral capsule button */
@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    destructive: Boolean = false,
) {
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .alpha(if (enabled) 1f else 0.4f)
            .clip(CircleShape)
            .background(theme.fill)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = wizardFont(WZ.FontSize.lg, FontWeight.Medium), color = if (destructive) theme.error else theme.control)
    }
}

/** A rounded filled text field */
@Composable
fun WizardTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    password: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
    enabled: Boolean = true,
    label: String? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    onSubmit: (() -> Unit)? = null,
) {
    TextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth().heightIn(min = WZ.Space.space11),
        label = label?.let { { Text(it, style = wizardFont(WZ.FontSize.sm)) } },
        placeholder = { Text(placeholder, color = theme.textMuted, style = wizardFont(WZ.FontSize.lg)) },
        trailingIcon = trailingIcon,
        textStyle = wizardFont(WZ.FontSize.lg).copy(color = theme.textPrimary),
        singleLine = singleLine,
        enabled = enabled,
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (password) KeyboardType.Password else keyboardType,
            autoCorrectEnabled = !password && keyboardType == KeyboardType.Text,
            imeAction = if (onSubmit != null) ImeAction.Done else if (singleLine) ImeAction.Next else ImeAction.Default,
        ),
        keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke() }, onGo = { onSubmit?.invoke() }),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = theme.fill,
            unfocusedContainerColor = theme.fill,
            disabledContainerColor = theme.fill,
            focusedIndicatorColor = theme.control,
            unfocusedIndicatorColor = theme.textMuted,
            disabledIndicatorColor = theme.textMuted.copy(alpha = 0.38f),
            focusedLabelColor = theme.control,
            unfocusedLabelColor = theme.textMuted,
            disabledLabelColor = theme.textMuted.copy(alpha = 0.38f),
            cursorColor = theme.control,
        ),
    )
}

/** The radio button of a single-choice row (the row handles the tap) */
@Composable
fun RadioMark(selected: Boolean) {
    RadioButton(selected, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = theme.accent, unselectedColor = theme.textMuted))
}

/** A Material search bar: a full pill with the search icon and a clear button */
@Composable
fun WizardSearchField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    keyboardType: KeyboardType = KeyboardType.Text,
    onSearch: (() -> Unit)? = null,
    clearable: Boolean = true,
    loading: Boolean = false,
) {
    TextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth().heightIn(min = 56.dp),
        placeholder = { Text(placeholder, color = theme.textMuted, style = wizardFont(WZ.FontSize.lg), maxLines = 1) },
        leadingIcon = {
            if (loading) {
                Spinner(size = WZ.SizeIcon.md, color = theme.textSecondary)
            } else {
                PhIcon("magnifying-glass", tint = theme.textSecondary)
            }
        },
        trailingIcon = if (clearable && value.isNotEmpty()) ({
            Box(Modifier.clip(CircleShape).clickable { onValueChange("") }.padding(WZ.Space.space3)) {
                PhIcon("x", tint = theme.textSecondary, contentDescription = tr("common.clear"))
            }
        }) else null,
        textStyle = wizardFont(WZ.FontSize.lg).copy(color = theme.textPrimary),
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = ImeAction.Search, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onSearch = { onSearch?.invoke() }),
        shape = CircleShape,
        colors = TextFieldDefaults.colors(
            focusedContainerColor = theme.fill,
            unfocusedContainerColor = theme.fill,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
            cursorColor = theme.control,
        ),
    )
}

@Composable
fun LineDivider(text: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4)) {
        HorizontalDivider(Modifier.weight(1f), color = theme.border)
        Text(text, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        HorizontalDivider(Modifier.weight(1f), color = theme.border)
    }
}

@Composable
fun MentionBadge(count: Int, modifier: Modifier = Modifier) = CountBadge(count, theme.danger, modifier)

@Composable
fun CountBadge(count: Int, color: Color, modifier: Modifier = Modifier) {
    Box(
        modifier
            .heightIn(min = WZ.Space.space7)
            .widthIn(min = WZ.Space.space7)
            .clip(CircleShape)
            .background(color)
            .padding(horizontal = if (count > 9) WZ.Space.space2 else 0.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (count > 99) "99+" else "$count", style = wizardFont(WZ.FontSize.xs, FontWeight.Bold), color = Color.White)
    }
}

@Composable
fun UnreadDot(mention: Boolean = false, modifier: Modifier = Modifier) {
    Box(modifier.size(WZ.Space.space4).clip(CircleShape).background(if (mention) theme.danger else theme.accent))
}

/** An icon with the unread dot at its bottom end, and a gap around the dot that shows whatever is behind */
@Composable
fun IconWithDot(
    icon: String,
    size: Dp,
    tint: Color,
    unread: UnreadState,
    weight: PhWeight = PhWeight.regular,
    contentDescription: String? = null,
) {
    val dot = WZ.Space.space4
    val overhang = WZ.Space.space1
    val gap = Modifier
        .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
        .drawWithContent {
            drawContent()
            val inset = (dot / 2 - overhang).toPx()
            val x = if (layoutDirection == LayoutDirection.Rtl) inset else this.size.width - inset
            drawCircle(
                Color.Black,
                (dot / 2 + WZ.BorderWidth.thick).toPx(),
                Offset(x, this.size.height - inset),
                blendMode = BlendMode.Clear,
            )
        }
    Box {
        PhIcon(icon, weight, size, tint, contentDescription, if (unread.unread) gap else Modifier)
        if (unread.unread) UnreadDot(unread.mention, Modifier.align(Alignment.BottomEnd).offset(overhang, overhang))
    }
}

@Composable
fun UnreadIndicator(unread: UnreadState, modifier: Modifier = Modifier) {
    when {
        unread.mention -> MentionBadge(unread.mentions, modifier)
        unread.unread -> UnreadDot(modifier = modifier)
    }
}

@Composable
fun SkeletonRow() {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(0.5f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "pulse")
    Row(
        Modifier.padding(vertical = WZ.Space.space3).alpha(alpha),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        Box(Modifier.size(WZ.Space.space10).clip(CircleShape).background(theme.fill))
        Box(Modifier.size(WZ.SizeAvatar.xxl, WZ.Space.space5).clip(CircleShape).background(theme.fill))
    }
}

@Composable
fun SkeletonTile() {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(0.5f, 1f, infiniteRepeatable(tween(800), RepeatMode.Reverse), label = "pulse")
    Column(
        Modifier.fillMaxWidth().alpha(alpha),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space4),
    ) {
        Box(Modifier.size(WZ.SizeAvatar.xl).clip(RoundedCornerShape(WZ.Radius.xl)).background(theme.fill))
        Box(Modifier.size(WZ.SizeAvatar.lg, WZ.Space.space4).clip(CircleShape).background(theme.fill))
    }
}

@Composable
fun Spinner(modifier: Modifier = Modifier, size: Dp = WZ.SizeIcon.lg, color: Color = theme.accent) {
    CircularProgressIndicator(modifier.size(size), color = color, strokeWidth = 2.dp)
}

/** Muted centred text for empty states and notes */
@Composable
fun Note(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier.fillMaxWidth(),
        style = wizardFont(WZ.FontSize.sm),
        color = theme.textMuted,
        textAlign = TextAlign.Center,
    )
}

object CopyToast {
    var message by mutableStateOf<String?>(null)
        private set
    internal var timesShown by mutableIntStateOf(0)
        private set

    fun show(text: String) {
        message = text
        timesShown++
    }

    internal fun hide() {
        message = null
    }
}

fun copyToClipboard(text: String, message: String = L10n.format("common.copied")) {
    val clipboard = WizardApplication.instance.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(null, text))
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.TIRAMISU) CopyToast.show(message)
}

@Composable
fun CopyToastView(modifier: Modifier = Modifier) {
    val message = CopyToast.message
    LaunchedEffect(CopyToast.timesShown) {
        delay(1600)
        CopyToast.hide()
    }
    AnimatedVisibility(message != null, modifier, enter = slideInVertically() + fadeIn(), exit = slideOutVertically() + fadeOut()) {
        Surface(shape = CircleShape, color = theme.bgTertiary, shadowElevation = 6.dp) {
            Row(
                Modifier.padding(horizontal = WZ.Space.space6, vertical = WZ.Space.space4),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            ) {
                PhIcon("check-circle", PhWeight.fill, tint = theme.success)
                Text(message ?: "", style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary)
            }
        }
    }
}

@Composable
fun ConnectionBanner(modifier: Modifier = Modifier, visible: Boolean = true) {
    val session = LocalSession.current
    AnimatedVisibility(session.connectionLost && visible, modifier, enter = slideInVertically() + fadeIn(), exit = slideOutVertically() + fadeOut()) {
        Row(
            Modifier
                .clip(CircleShape)
                .background(theme.warningColor)
                .heightIn(min = WZ.Space.space11)
                .padding(horizontal = WZ.Space.space6),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(WZ.Space.space4),
        ) {
            Spinner(size = 14.dp, color = theme.textOnAccent)
            Text(tr("banner.offline"), style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textOnAccent)
        }
    }
}

/** A row in grouped settings-style lists */
@Composable
fun GroupedSection(
    header: String? = null,
    footer: String? = null,
    modifier: Modifier = Modifier,
    headerContent: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    Column(modifier.fillMaxWidth().padding(horizontal = WZ.Space.space6)) {
        if (headerContent != null) {
            Row(
                Modifier.padding(start = WZ.Space.space5, end = WZ.Space.space5, bottom = WZ.Space.space3, top = WZ.Space.space6),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
                content = headerContent,
            )
        } else if (header != null) {
            Text(
                header,
                Modifier.padding(start = WZ.Space.space5, bottom = WZ.Space.space3, top = WZ.Space.space6),
                style = wizardFont(WZ.FontSize.sm, FontWeight.SemiBold),
                color = theme.accent,
            )
        } else {
            Spacer(Modifier.height(WZ.Space.space6))
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(WZ.Radius.xl)).background(theme.groupedRow)) {
            CompositionLocalProvider(LocalInGroupedSection provides true, content = content)
        }
        if (footer != null) {
            Text(
                footer,
                Modifier.padding(start = WZ.Space.space5, end = WZ.Space.space5, top = WZ.Space.space3),
                style = wizardFont(WZ.FontSize.sm),
                color = theme.textMuted,
            )
        }
    }
}

/** A tappable row inside a GroupedSection: optional icon, title, trailing content */
@Composable
fun GroupedRow(
    title: String,
    modifier: Modifier = Modifier,
    icon: String? = null,
    iconTint: Color? = null,
    subtitle: String? = null,
    titleColor: Color? = null,
    onClick: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = WZ.Space.space11)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = WZ.Space.space5, vertical = WZ.Space.space4),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        if (icon != null) PhIcon(icon, tint = iconTint ?: theme.textMuted, size = WZ.SizeIcon.lg)
        Column(Modifier.weight(1f)) {
            Text(title, style = wizardFont(WZ.FontSize.lg), color = titleColor ?: theme.textPrimary)
            if (subtitle != null) Text(subtitle, style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
        trailing()
    }
}

@Composable
fun RowDivider() {
    if (LocalInGroupedSection.current) {
        Spacer(Modifier.fillMaxWidth().height(WZ.Space.space1).background(theme.groupedBackground))
    } else {
        HorizontalDivider(Modifier.padding(start = WZ.Space.space5), color = theme.border.copy(alpha = 0.5f))
    }
}

internal val LocalInGroupedSection = staticCompositionLocalOf { false }

@Composable
fun WizardSwitch(checked: Boolean, onCheckedChange: (Boolean) -> Unit, enabled: Boolean = true, color: Color = theme.accent) {
    Switch(
        checked = checked,
        onCheckedChange = onCheckedChange,
        enabled = enabled,
        thumbContent = if (checked) {
            { PhIcon("check", PhWeight.bold, size = SwitchDefaults.IconSize, tint = color) }
        } else {
            null
        },
        colors = SwitchDefaults.colors(
            checkedTrackColor = color,
            checkedThumbColor = theme.textOnAccent,
            checkedIconColor = color,
            checkedBorderColor = Color.Transparent,
            uncheckedTrackColor = theme.fill,
            uncheckedThumbColor = theme.textMuted,
            uncheckedBorderColor = theme.textMuted,
            disabledCheckedTrackColor = color.copy(alpha = 0.38f),
            disabledCheckedThumbColor = theme.textOnAccent.copy(alpha = 0.8f),
            disabledCheckedBorderColor = Color.Transparent,
            disabledUncheckedTrackColor = theme.fill,
            disabledUncheckedThumbColor = theme.textMuted.copy(alpha = 0.38f),
            disabledUncheckedBorderColor = theme.textMuted.copy(alpha = 0.38f),
        ),
    )
}

/** The verification nudge at the top of the room list */
@Composable
fun VerificationBanner(onVerify: () -> Unit) {
    val session = LocalSession.current
    if (session.encryption?.deviceVerified != false || ConfirmChoice.bannerDismissed in session.confirmChoices) return
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(WZ.Radius.xl))
            .background(theme.fill)
            .clickable(onClick = onVerify)
            .padding(WZ.Space.space5),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        PhIcon("shield-warning", size = WZ.SizeIcon.lg, tint = theme.danger)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(WZ.Space.space1)) {
            Text(tr("verification.thisDevice.title"), style = wizardFont(WZ.FontSize.md, FontWeight.SemiBold), color = theme.textPrimary)
            Text(tr("verification.unlockHint"), style = wizardFont(WZ.FontSize.sm), color = theme.textMuted)
        }
        Box(
            Modifier.size(WZ.Space.space9).clip(CircleShape).clickable { session.choose(ConfirmChoice.bannerDismissed) },
            contentAlignment = Alignment.Center,
        ) {
            PhIcon("x", size = WZ.SizeIcon.xs, tint = theme.textMuted, contentDescription = tr("common.dismiss"))
        }
    }
}

/** A segmented control, like iOS's segmented picker */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> SegmentedPicker(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    selectedColor: Color = theme.accent.copy(alpha = 0.16f),
) {
    SingleChoiceSegmentedButtonRow(modifier) {
        options.forEachIndexed { index, (value, label) ->
            SegmentedButton(
                selected = selected == value,
                onClick = { onSelect(value) },
                shape = SegmentedButtonDefaults.itemShape(index, options.size),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = selectedColor,
                    activeContentColor = theme.accent,
                    inactiveContainerColor = theme.fill,
                    inactiveContentColor = theme.textPrimary,
                    activeBorderColor = theme.accent,
                    inactiveBorderColor = theme.border,
                ),
            ) {
                Text(
                    label,
                    style = wizardFont(WZ.FontSize.sm, if (selected == value) FontWeight.SemiBold else FontWeight.Medium),
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
fun Chip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(text, style = wizardFont(WZ.FontSize.sm, FontWeight.Medium)) },
        modifier = modifier,
        leadingIcon = if (selected) ({ PhIcon("check", PhWeight.bold, FilterChipDefaults.IconSize, tint = theme.accent) }) else null,
        colors = FilterChipDefaults.filterChipColors(
            containerColor = Color.Transparent,
            labelColor = theme.textPrimary,
            selectedContainerColor = theme.accent.copy(alpha = 0.14f),
            selectedLabelColor = theme.accent,
        ),
        border = FilterChipDefaults.filterChipBorder(
            enabled = true,
            selected = selected,
            borderColor = theme.border,
            selectedBorderColor = theme.accent,
            selectedBorderWidth = 1.dp,
        ),
    )
}

@Composable
fun TypeBadge(icon: String, weight: PhWeight = PhWeight.bold, active: Boolean = false, avatar: @Composable () -> Unit) {
    Box {
        avatar()
        Box(
            Modifier
                .align(Alignment.BottomEnd)
                .offset(WZ.Space.space2, WZ.Space.space2)
                .size(WZ.Space.space7)
                .clip(CircleShape)
                .background(theme.bgPrimary)
                .border(WZ.BorderWidth.thin, if (active) theme.success else theme.border, CircleShape),
            contentAlignment = Alignment.Center,
        ) { PhIcon(icon, weight, size = WZ.SizeIcon.xs, tint = if (active) theme.success else theme.textMuted) }
    }
}

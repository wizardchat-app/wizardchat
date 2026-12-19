package org.wizardchat.android.ui.composer

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.wizardchat.android.ui.MenuItem
import org.wizardchat.android.ui.PhIcon
import org.wizardchat.android.ui.home.RoomSwipe
import org.wizardchat.android.ui.theme.theme
import org.wizardchat.android.ui.theme.wizardFont
import org.wizardchat.tokens.WZ

@Composable
fun AttachPanel(items: List<MenuItem>, modifier: Modifier = Modifier) {
    DisposableEffect(Unit) {
        RoomSwipe.paused = true
        onDispose { RoomSwipe.paused = false }
    }
    LazyVerticalGrid(
        GridCells.Fixed(4),
        modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = WZ.Space.space4, vertical = WZ.Space.space6),
        horizontalArrangement = Arrangement.spacedBy(WZ.Space.space2),
        verticalArrangement = Arrangement.spacedBy(WZ.Space.space5),
    ) {
        items(items, key = { it.label }) { item ->
            Column(
                Modifier
                    .clip(RoundedCornerShape(WZ.Radius.lg))
                    .clickable(onClick = item.onClick)
                    .padding(vertical = WZ.Space.space2),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(WZ.Space.space3),
            ) {
                Box(
                    Modifier.size(56.dp).clip(CircleShape).background(theme.accent.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center,
                ) {
                    PhIcon(item.icon ?: "plus", size = WZ.SizeIcon.lg, tint = theme.accent)
                }
                Text(
                    item.label,
                    style = wizardFont(WZ.FontSize.sm),
                    color = theme.textPrimary,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

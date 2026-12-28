package org.wizardchat.android.matrix

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.os.LocaleListCompat
import java.io.File
import org.wizardchat.android.R
import org.wizardchat.android.ui.theme.ThemeMode
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.wizardchat.android.ui.theme.CustomTheme
import org.wizardchat.android.ui.theme.ThemeChoice
import org.wizardchat.android.ui.theme.WizardTheme
import org.wizardchat.android.ui.theme.fallbackTheme
import org.wizardchat.core.Presence
import org.wizardchat.core.Subscription
import org.wizardchat.core.SyncedSettings
import org.wizardchat.core.WizardClient
import org.wizardchat.tokens.WZ

enum class MessageLayout { modern, classic, compact }
enum class Density { compact, default, spacious }
enum class NavigationStyle { tabs, sidebar }
enum class ReducedMotion { system, on, off }
enum class MediaVisibility { always, private, never }
enum class LinkPreviews { off, unencrypted, all }
enum class PresenceOverride { auto, online, unavailable, offline }
enum class TimeFormat { automatic, twelveHour, twentyFourHour }
enum class RoleColorMode { names, dot, user, off }
enum class AvatarPlaceholderStyle { hat, letter }
enum class ChatBackgroundStyle { default, hats, photo }
enum class ThreadSort { activity, newest }

private const val MAX_RECENT_SEARCHES = 8

/** Settings on this device, and the ones synced through account data */
class AppPreferences(context: Context) {
    private val defaults = context.getSharedPreferences("preferences", Context.MODE_PRIVATE)
    private val filesDir = context.filesDir
    private var chatBackgroundAccount: String? = null
    val languages: List<String> = context.resources.getStringArray(R.array.app_languages).toList()

    // Per device like the system's light and dark mode
    var themeMode by pref(enumPref("themeMode", ThemeMode.system)) {
        putString("themeMode", it.name)
    }
    var lightTheme by pref(themeSlot("theme.light", dark = false), synced = true) { putString("theme.light", it.rawValue) }
    var darkTheme by pref(themeSlot("theme.dark", dark = true), synced = true) { putString("theme.dark", it.rawValue) }
    var customThemes by pref(
        runCatching { Json.decodeFromString<List<CustomTheme>>(defaults.getString("customThemes", null) ?: "[]") }.getOrDefault(emptyList()),
    ) { putString("customThemes", Json.encodeToString(it)) }
        private set
    var messageLayout by pref(enumPref("messageLayout", MessageLayout.modern), synced = true) { putString("messageLayout", it.name) }
    var timeFormat by pref(enumPref("timeFormat", TimeFormat.automatic), synced = true) { putString("timeFormat", it.name) }
    var alignOwnRight by pref(defaults.getBoolean("alignOwnRight", false), synced = true) { putBoolean("alignOwnRight", it) }
    var chatFontSize by pref(defaults.getFloat("chatFontSize", DEFAULT_CHAT_FONT_SIZE), synced = true) { putFloat("chatFontSize", it) }
    var chatDensity by pref(enumPref("chatDensity", Density.default), synced = true) { putString("chatDensity", it.name) }
    var uiDensity by pref(enumPref("uiDensity", Density.default), synced = true) { putString("uiDensity", it.name) }
    var groupImages by pref(defaults.getBoolean("groupImages", true), synced = true) { putBoolean("groupImages", it) }
    var roleColors by pref(enumPref("roleColors", RoleColorMode.names), synced = true) { putString("roleColors", it.name) }
    var largeEmoji by pref(defaults.getBoolean("largeEmoji", true), synced = true) { putBoolean("largeEmoji", it) }
    var emoticonsToEmoji by pref(defaults.getBoolean("emoticonsToEmoji", false), synced = true) { putBoolean("emoticonsToEmoji", it) }
    var showJoinLeave by pref(defaults.getBoolean("showJoinLeave", true), synced = true) { putBoolean("showJoinLeave", it) }
    var showProfileChanges by pref(defaults.getBoolean("showProfileChanges", false), synced = true) { putBoolean("showProfileChanges", it) }
    var prettifyLinks by pref(defaults.getBoolean("prettifyLinks", false), synced = true) { putBoolean("prettifyLinks", it) }
    var themedAppIcon by pref(defaults.getBoolean("themedAppIcon", false), synced = true) { putBoolean("themedAppIcon", it) }
    var showRoomAvatars by pref(defaults.getBoolean("showRoomAvatars", true), synced = true) { putBoolean("showRoomAvatars", it) }
    var showSpaceAvatars by pref(defaults.getBoolean("showSpaceAvatars", false), synced = true) { putBoolean("showSpaceAvatars", it) }
    var avatarPlaceholder by pref(enumPref("avatarPlaceholder", AvatarPlaceholderStyle.hat), synced = true) {
        putString("avatarPlaceholder", it.name)
    }
    var showLastMessage by pref(defaults.getBoolean("showLastMessage", false), synced = true) { putBoolean("showLastMessage", it) }
    var mergeHomeAndDms by pref(defaults.getBoolean("mergeHomeAndDms", false), synced = true) { putBoolean("mergeHomeAndDms", it) }
    var sortRoomsByActivity by pref(defaults.getBoolean("sortRoomsByActivity", false), synced = true) { putBoolean("sortRoomsByActivity", it) }
    var keepSectionsByActivity by pref(defaults.getBoolean("keepSectionsByActivity", false), synced = true) {
        putBoolean("keepSectionsByActivity", it)
    }
    var navigation by pref(enumPref("navigation", NavigationStyle.tabs), synced = true) { putString("navigation", it.name) }
    private var openLastChat by pref(
        if (defaults.contains("openLastChat")) defaults.getBoolean("openLastChat", false) else null,
    ) { value -> value?.let { putBoolean("openLastChat", it) } }
    var opensLastChat: Boolean
        get() = openLastChat ?: (navigation == NavigationStyle.sidebar)
        set(value) {
            openLastChat = value
        }
    var reducedMotion by pref(enumPref("reducedMotion", ReducedMotion.system), synced = true) { putString("reducedMotion", it.name) }
    var autoplayGifs by pref(defaults.getBoolean("autoplayGifs", true)) { putBoolean("autoplayGifs", it) }
    var sendAsGallery by pref(defaults.getBoolean("sendAsGallery", false)) { putBoolean("sendAsGallery", it) }
    var typingIndicators by pref(defaults.getBoolean("typingIndicators", true), synced = true) { putBoolean("typingIndicators", it) }
    var sendReadReceipts by pref(defaults.getBoolean("sendReadReceipts", true), synced = true) { putBoolean("sendReadReceipts", it) }
    var mediaVisibility by pref(enumPref("mediaVisibility", MediaVisibility.always), synced = true) { putString("mediaVisibility", it.name) }
    var linkPreviews by pref(enumPref("linkPreviews", LinkPreviews.unencrypted), synced = true) { putString("linkPreviews", it.name) }
    var presenceOverride by pref(enumPref("presenceOverride", PresenceOverride.auto)) { putString("presenceOverride", it.name) }
    var threadSort by pref(enumPref("threadSort", ThreadSort.activity)) { putString("threadSort", it.name) }
    var showPresenceDots by pref(defaults.getBoolean("showPresenceDots", true), synced = true) { putBoolean("showPresenceDots", it) }
    var notificationSounds by pref(defaults.getBoolean("notificationSounds", true)) { putBoolean("notificationSounds", it) }
    var notificationBanners by pref(defaults.getBoolean("notificationBanners", true)) { putBoolean("notificationBanners", it) }
    var language by pref(defaults.getString("language", "") ?: "", synced = true) {
        putString("language", it)
        applyLanguage(it)
    }
    var mirrorRtl by pref(defaults.getBoolean("mirrorRtl", true)) { putBoolean("mirrorRtl", it) }
    var developerMode by pref(defaults.getBoolean("developerMode", false)) { putBoolean("developerMode", it) }
    var blockCapture by pref(defaults.getBoolean("blockCapture", true)) { putBoolean("blockCapture", it) }
    var pushToTalk by pref(defaults.getBoolean("pushToTalk", false)) { putBoolean("pushToTalk", it) }
    var chatBackground by pref(ChatBackgroundStyle.default) { style ->
        chatBackgroundAccount?.let { putString("chatBackground.$it", style.name) }
    }
    var chatBackgroundDim by pref(0.4f) { dim -> chatBackgroundAccount?.let { putFloat("chatBackgroundDim.$it", dim) } }
    var chatBackgroundPattern by pref(0.12f) { alpha -> chatBackgroundAccount?.let { putFloat("chatBackgroundPattern.$it", alpha) } }
    var chatBackgroundImage by mutableStateOf<ImageBitmap?>(null)
        private set

    fun loadChatBackground(userId: String?) {
        if (userId == chatBackgroundAccount) return
        chatBackgroundAccount = null
        chatBackground = userId?.let { id ->
            ChatBackgroundStyle.entries.firstOrNull { it.name == defaults.getString("chatBackground.$id", null) }
        } ?: ChatBackgroundStyle.default
        chatBackgroundDim = userId?.let { defaults.getFloat("chatBackgroundDim.$it", 0.4f) } ?: 0.4f
        chatBackgroundPattern = userId?.let { defaults.getFloat("chatBackgroundPattern.$it", 0.12f) } ?: 0.12f
        chatBackgroundImage = userId?.let { chatBackgroundFile(it) }?.takeIf { it.exists() }
            ?.let { runCatching { BitmapFactory.decodeFile(it.path)?.asImageBitmap() }.getOrNull() }
        chatBackgroundAccount = userId
    }

    fun forgetChatBackground(userId: String) {
        defaults.edit().remove("chatBackground.$userId").remove("chatBackgroundDim.$userId").remove("chatBackgroundPattern.$userId").apply()
        chatBackgroundFile(userId).delete()
    }

    fun recentSearches(userId: String?): List<String> = userId?.let { defaults.getString("recentSearches.$it", null) }
        ?.let { runCatching { Json.decodeFromString<List<String>>(it) }.getOrNull() }
        .orEmpty()

    fun addRecentSearch(userId: String?, query: String) {
        val term = query.trim()
        if (userId == null || term.length < 2) return
        val terms = listOf(term) + recentSearches(userId).filterNot { it.equals(term, ignoreCase = true) }
        defaults.edit().putString("recentSearches.$userId", Json.encodeToString(terms.take(MAX_RECENT_SEARCHES))).apply()
    }

    fun forgetRecentSearches(userId: String) = defaults.edit().remove("recentSearches.$userId").apply()

    fun lastChat(userId: String?): String? = userId?.let { defaults.getString("lastChat.$it", null) }

    fun saveLastChat(userId: String?, roomId: String) {
        if (userId != null) defaults.edit().putString("lastChat.$userId", roomId).apply()
    }

    fun forgetLastChat(userId: String) = defaults.edit().remove("lastChat.$userId").apply()

    private fun chatBackgroundFile(userId: String) =
        File(filesDir, "chat-background-${userId.map { if (it.isLetterOrDigit()) it else '_' }.joinToString("")}.jpg")

    fun setChatBackgroundPhoto(image: Bitmap) {
        val file = chatBackgroundFile(chatBackgroundAccount ?: throw IllegalStateException("No account"))
        val temp = File(filesDir, "chat-background.tmp")
        temp.outputStream().use { image.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        if (!temp.renameTo(file)) throw java.io.IOException("Couldn't move ${temp.name}")
        chatBackgroundImage = image.asImageBitmap()
        chatBackground = ChatBackgroundStyle.photo
    }

    fun removeChatBackgroundPhoto() {
        chatBackgroundAccount?.let { chatBackgroundFile(it).delete() }
        chatBackgroundImage = null
        chatBackground = ChatBackgroundStyle.default
    }
    var verifySkippedDevice by pref(defaults.getString("verifySkippedDevice", "") ?: "") {
        putString("verifySkippedDevice", it)
    }
    var verificationBannerDismissed by pref(defaults.getBoolean("verificationBannerDismissed", false)) {
        putBoolean("verificationBannerDismissed", it)
    }

    init {
        if (!defaults.contains("themeMode")) {
            defaults.edit()
                .putString("themeMode", themeMode.name)
                .putString("theme.light", lightTheme.rawValue)
                .putString("theme.dark", darkTheme.rawValue)
                .apply()
        }
    }

    fun choice(dark: Boolean) = if (dark) darkTheme else lightTheme

    fun setChoice(choice: ThemeChoice, dark: Boolean) {
        if (dark) darkTheme = choice else lightTheme = choice
    }

    fun customThemes(dark: Boolean) = customThemes.filter { it.isDark == dark }

    fun theme(dark: Boolean): WizardTheme = when (val choice = choice(dark)) {
        is ThemeChoice.Builtin -> WizardTheme(choice.theme)
        is ThemeChoice.Custom -> customThemes(dark).firstOrNull { it.id == choice.id }?.let { WizardTheme(it) }
            ?: WizardTheme(fallbackTheme(dark))
    }

    fun watchSynced(client: WizardClient) {
        syncedSubscription?.cancel()
        syncedSubscription = client.watchSyncedSettings { settings ->
            scope.launch { applySynced(settings) }
        }
    }

    fun stopWatchingSynced() {
        syncedSubscription?.cancel()
        syncedSubscription = null
    }

    private fun themeSlot(key: String, dark: Boolean): ThemeChoice =
        ThemeChoice.from(defaults.getString(key, null))
            ?: ThemeChoice.Builtin(fallbackTheme(dark))

    var onSyncedSettingsChange: ((SyncedSettings) -> Unit)? = null
    private var isApplyingRemote = false
    private val scope = MainScope()
    private var syncedSubscription: Subscription? = null

    val chatScale: Float get() = chatFontSize / DEFAULT_CHAT_FONT_SIZE

    val chatSpacing: Float
        get() = when (chatDensity) {
            Density.compact -> 0.35f
            Density.default -> 1f
            Density.spacious -> 1.8f
        }

    val roomAvatarSize: Dp get() = when (uiDensity) { Density.compact -> 32.dp; Density.default -> 44.dp; Density.spacious -> 52.dp }
    val roomRowPadding: Dp get() = when (uiDensity) { Density.compact -> 6.dp; Density.default -> 9.dp; Density.spacious -> 12.dp }

    fun reducesMotion(systemSetting: Boolean) = when (reducedMotion) {
        ReducedMotion.system -> systemSetting
        ReducedMotion.on -> true
        ReducedMotion.off -> false
    }

    fun presenceSupported(userId: String): Boolean? =
        if (defaults.contains("presenceSupported.$userId")) defaults.getBoolean("presenceSupported.$userId", false) else null

    fun setPresenceSupported(userId: String, supported: Boolean) {
        defaults.edit().putBoolean("presenceSupported.$userId", supported).apply()
    }

    fun ownPresence(active: Boolean): Presence = when (presenceOverride) {
        PresenceOverride.auto -> if (active) Presence.online else Presence.unavailable
        PresenceOverride.online -> Presence.online
        PresenceOverride.unavailable -> Presence.unavailable
        PresenceOverride.offline -> Presence.offline
    }

    val syncedSettings: SyncedSettings
        get() = SyncedSettings(
            language = language.ifEmpty { "system" },
            messageLayout = messageLayout.name,
            typingIndicators = typingIndicators,
            sendReadReceipts = sendReadReceipts,
            mediaVisibility = mediaVisibility.name,
            prettifyLinks = prettifyLinks,
            linkPreviews = linkPreviews.name,
            showRoomAvatars = showRoomAvatars,
            showSpaceAvatars = showSpaceAvatars,
            avatarPlaceholder = avatarPlaceholder.name,
            mergeHomeAndDms = mergeHomeAndDms,
            sortRoomsByActivity = sortRoomsByActivity,
            keepSectionsByActivity = keepSectionsByActivity,
            showPresenceDots = showPresenceDots,
            roleColors = roleColors.name,
            groupImages = groupImages,
            largeEmoji = largeEmoji,
            emoticonsToEmoji = emoticonsToEmoji,
            showJoinLeave = showJoinLeave,
            showProfileChanges = showProfileChanges,
            lightTheme = lightTheme.syncedValue,
            darkTheme = darkTheme.syncedValue,
            themedAppIcon = themedAppIcon,
            chatFontSize = chatFontSize.toLong(),
            chatDensity = chatDensity.name,
            alignOwnRight = alignOwnRight,
            timeFormat = SYNCED_TIME_FORMATS.getValue(timeFormat),
            uiDensity = uiDensity.name,
            showLastMessage = showLastMessage,
            navigation = navigation.name,
            reducedMotion = reducedMotion.name,
        )

    private var lastSynced: SyncedSettings? = null

    private fun syncChanges() {
        val current = syncedSettings
        val changes = current.changesSince(lastSynced)
        lastSynced = current
        changes?.let { onSyncedSettingsChange?.invoke(it) }
    }

    fun applySynced(settings: SyncedSettings) {
        isApplyingRemote = true
        try {
            settings.language?.let { value ->
                val language = if (value == "system") "" else value
                if (language != this.language && (language.isEmpty() || language in languages)) this.language = language
            }
            settings.customThemes?.mapNotNull(CustomTheme::from)?.let { if (it != customThemes) customThemes = it }
            settings.messageLayout?.let { enumOf<MessageLayout>(it) }?.let { if (it != messageLayout) messageLayout = it }
            settings.sendReadReceipts?.let { if (it != sendReadReceipts) sendReadReceipts = it }
            settings.typingIndicators?.let { if (it != typingIndicators) typingIndicators = it }
            settings.mediaVisibility?.let { enumOf<MediaVisibility>(it) }?.let { if (it != mediaVisibility) mediaVisibility = it }
            settings.prettifyLinks?.let { if (it != prettifyLinks) prettifyLinks = it }
            settings.linkPreviews?.let { enumOf<LinkPreviews>(it) }?.let { if (it != linkPreviews) linkPreviews = it }
            settings.showRoomAvatars?.let { if (it != showRoomAvatars) showRoomAvatars = it }
            settings.showSpaceAvatars?.let { if (it != showSpaceAvatars) showSpaceAvatars = it }
            settings.avatarPlaceholder?.let { enumOf<AvatarPlaceholderStyle>(it) }?.let { if (it != avatarPlaceholder) avatarPlaceholder = it }
            settings.mergeHomeAndDms?.let { if (it != mergeHomeAndDms) mergeHomeAndDms = it }
            settings.sortRoomsByActivity?.let { if (it != sortRoomsByActivity) sortRoomsByActivity = it }
            settings.keepSectionsByActivity?.let { if (it != keepSectionsByActivity) keepSectionsByActivity = it }
            settings.showPresenceDots?.let { if (it != showPresenceDots) showPresenceDots = it }
            settings.roleColors?.let { enumOf<RoleColorMode>(it) }?.let { if (it != roleColors) roleColors = it }
            settings.groupImages?.let { if (it != groupImages) groupImages = it }
            settings.largeEmoji?.let { if (it != largeEmoji) largeEmoji = it }
            settings.emoticonsToEmoji?.let { if (it != emoticonsToEmoji) emoticonsToEmoji = it }
            settings.showJoinLeave?.let { if (it != showJoinLeave) showJoinLeave = it }
            settings.showProfileChanges?.let { if (it != showProfileChanges) showProfileChanges = it }
            settings.lightTheme?.let(ThemeChoice::fromSynced)?.let { if (it != lightTheme) lightTheme = it }
            settings.darkTheme?.let(ThemeChoice::fromSynced)?.let { if (it != darkTheme) darkTheme = it }
            settings.themedAppIcon?.let { if (it != themedAppIcon) themedAppIcon = it }
            settings.chatFontSize?.toFloat()?.let { if (it != chatFontSize) chatFontSize = it }
            settings.chatDensity?.let { enumOf<Density>(it) }?.let { if (it != chatDensity) chatDensity = it }
            settings.alignOwnRight?.let { if (it != alignOwnRight) alignOwnRight = it }
            settings.timeFormat?.let { synced -> SYNCED_TIME_FORMATS.entries.firstOrNull { it.value == synced }?.key }
                ?.let { if (it != timeFormat) timeFormat = it }
            settings.uiDensity?.let { enumOf<Density>(it) }?.let { if (it != uiDensity) uiDensity = it }
            settings.showLastMessage?.let { if (it != showLastMessage) showLastMessage = it }
            settings.navigation?.let { enumOf<NavigationStyle>(it) }?.let { if (it != navigation) navigation = it }
            settings.reducedMotion?.let { enumOf<ReducedMotion>(it) }?.let { if (it != reducedMotion) reducedMotion = it }
        } finally {
            isApplyingRemote = false
        }
        lastSynced = syncedSettings
    }

    private inline fun <reified E : Enum<E>> enumOf(raw: String): E? = enumValues<E>().firstOrNull { it.name == raw }

    private inline fun <reified E : Enum<E>> enumPref(key: String, fallback: E): E =
        defaults.getString(key, null)?.let { raw -> enumValues<E>().firstOrNull { it.name == raw } } ?: fallback

    /** A Compose-observable setting saved on every change */
    private fun <T> pref(initial: T, synced: Boolean = false, write: android.content.SharedPreferences.Editor.(T) -> Unit) =
        object : kotlin.properties.ReadWriteProperty<Any?, T> {
            private val state = mutableStateOf(initial)
            override fun getValue(thisRef: Any?, property: kotlin.reflect.KProperty<*>) = state.value
            override fun setValue(thisRef: Any?, property: kotlin.reflect.KProperty<*>, value: T) {
                state.value = value
                defaults.edit().apply { write(value) }.apply()
                if (synced && !isApplyingRemote) syncChanges()
            }
        }

    /** Android switches the app's language right away (per-app languages) */
    private fun applyLanguage(language: String) {
        AppCompatDelegate.setApplicationLocales(
            if (language.isEmpty()) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(language),
        )
    }

    companion object {
        val CHAT_FONT_SIZES = listOf(12f, 14f, 15f, 16f, 18f, 20f, 24f)
        const val DEFAULT_CHAT_FONT_SIZE = 15f
        private val SYNCED_TIME_FORMATS = mapOf(
            TimeFormat.automatic to "auto",
            TimeFormat.twelveHour to "12h",
            TimeFormat.twentyFourHour to "24h",
        )
    }
}

private val changesJson = Json { explicitNulls = false }

private fun SyncedSettings.changesSince(old: SyncedSettings?): SyncedSettings? {
    if (old == null) return this
    val before = changesJson.encodeToJsonElement(SyncedSettings.serializer(), old).jsonObject
    val after = changesJson.encodeToJsonElement(SyncedSettings.serializer(), this).jsonObject
    val changed = after.filter { (key, value) -> before[key] != value }
    if (changed.isEmpty()) return null
    return changesJson.decodeFromJsonElement(SyncedSettings.serializer(), JsonObject(changed))
}

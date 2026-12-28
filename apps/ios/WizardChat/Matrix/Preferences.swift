import Foundation
import SwiftUI
import WizardChatCore

enum MessageLayout: String, CaseIterable { case modern, classic, compact }
enum Density: String, CaseIterable { case compact, `default`, spacious }
enum NavigationStyle: String, CaseIterable { case tabs, sidebar }
enum ReducedMotion: String, CaseIterable { case system, on, off }
enum MediaVisibility: String, CaseIterable { case always, `private`, never }
enum LinkPreviews: String, CaseIterable { case off, unencrypted, all }
enum PresenceOverride: String, CaseIterable { case auto, online, unavailable, offline }
enum RoleColorMode: String, CaseIterable { case names, dot, user, off }
enum ChatBackgroundStyle: String, CaseIterable { case `default`, hats, photo }

@MainActor
final class AppPreferences: ObservableObject {
    static let chatFontSizes: [Double] = [12, 14, 15, 16, 18, 20, 24]
    static let defaultChatFontSize: Double = 15
    static let languages: [String] = Bundle.main.localizations
        .filter { $0 != "Base" }
        .sorted { $0 != $1 && ($0 == "en" || ($1 != "en" && $0 < $1)) }

    private let defaults = UserDefaults.standard

    // Per device like the system's light and dark mode
    @Published var themeMode: ThemeMode { didSet { save("themeMode", themeMode.rawValue) } }
    @Published var lightTheme: ThemeChoice { didSet { save("theme.light", lightTheme.rawValue); syncIfNeeded() } }
    @Published var darkTheme: ThemeChoice { didSet { save("theme.dark", darkTheme.rawValue); syncIfNeeded() } }
    @Published private(set) var customThemes: [CustomTheme] {
        didSet { defaults.set(try? JSONEncoder().encode(customThemes), forKey: "customThemes") }
    }
    @Published var messageLayout: MessageLayout { didSet { save("messageLayout", messageLayout.rawValue); syncIfNeeded() } }
    @Published var timeFormat: TimeFormat { didSet { save("timeFormat", timeFormat.rawValue); syncIfNeeded() } }
    @Published var alignOwnRight: Bool { didSet { save("alignOwnRight", alignOwnRight); syncIfNeeded() } }
    @Published var chatFontSize: Double { didSet { save("chatFontSize", chatFontSize); syncIfNeeded() } }
    @Published var chatDensity: Density { didSet { save("chatDensity", chatDensity.rawValue); syncIfNeeded() } }
    @Published var uiDensity: Density { didSet { save("uiDensity", uiDensity.rawValue); syncIfNeeded() } }
    @Published var prettifyLinks: Bool { didSet { save("prettifyLinks", prettifyLinks); syncIfNeeded() } }
    @Published var roleColors: RoleColorMode { didSet { save("roleColors", roleColors.rawValue); syncIfNeeded() } }
    @Published var avatarPlaceholder: PlaceholderAvatar.Style {
        didSet { save(PlaceholderAvatar.defaultsKey, avatarPlaceholder.rawValue); syncIfNeeded() }
    }
    @Published var groupImages: Bool { didSet { save("groupImages", groupImages); syncIfNeeded() } }
    @Published var largeEmoji: Bool { didSet { save("largeEmoji", largeEmoji); syncIfNeeded() } }
    @Published var emoticonsToEmoji: Bool { didSet { save("emoticonsToEmoji", emoticonsToEmoji); syncIfNeeded() } }
    @Published var showJoinLeave: Bool { didSet { save("showJoinLeave", showJoinLeave); syncIfNeeded() } }
    @Published var showProfileChanges: Bool { didSet { save("showProfileChanges", showProfileChanges); syncIfNeeded() } }
    @Published var themedAppIcon: Bool { didSet { save("themedAppIcon", themedAppIcon); syncIfNeeded() } }
    @Published var showRoomAvatars: Bool { didSet { save("showRoomAvatars", showRoomAvatars); syncIfNeeded() } }
    @Published var showSpaceAvatars: Bool { didSet { save("showSpaceAvatars", showSpaceAvatars); syncIfNeeded() } }
    @Published var showLastMessage: Bool { didSet { save("showLastMessage", showLastMessage); syncIfNeeded() } }
    @Published var mergeHomeAndDms: Bool { didSet { save("mergeHomeAndDms", mergeHomeAndDms); syncIfNeeded() } }
    @Published var sortRoomsByActivity: Bool { didSet { save("sortRoomsByActivity", sortRoomsByActivity); syncIfNeeded() } }
    @Published var keepSectionsByActivity: Bool { didSet { save("keepSectionsByActivity", keepSectionsByActivity); syncIfNeeded() } }
    @Published var navigation: NavigationStyle { didSet { save("navigation", navigation.rawValue); syncIfNeeded() } }
    @Published private var openLastChat: Bool?
    @Published var reducedMotion: ReducedMotion { didSet { save("reducedMotion", reducedMotion.rawValue); syncIfNeeded() } }
    @Published var autoplayGifs: Bool { didSet { save("autoplayGifs", autoplayGifs) } }
    @Published var sendAsGallery: Bool { didSet { save("sendAsGallery", sendAsGallery) } }
    @Published var typingIndicators: Bool { didSet { save("typingIndicators", typingIndicators); syncIfNeeded() } }
    @Published var sendReadReceipts: Bool { didSet { save("sendReadReceipts", sendReadReceipts); syncIfNeeded() } }
    @Published var mediaVisibility: MediaVisibility { didSet { save("mediaVisibility", mediaVisibility.rawValue); syncIfNeeded() } }
    @Published var linkPreviews: LinkPreviews { didSet { save("linkPreviews", linkPreviews.rawValue); syncIfNeeded() } }
    @Published var presenceOverride: PresenceOverride { didSet { save("presenceOverride", presenceOverride.rawValue) } }
    @Published var showPresenceDots: Bool { didSet { save("showPresenceDots", showPresenceDots); syncIfNeeded() } }
    @Published var notificationSounds: Bool { didSet { save("notificationSounds", notificationSounds) } }
    @Published var notificationBanners: Bool { didSet { save("notificationBanners", notificationBanners) } }
    @Published var language: String { didSet { save("language", language); applyLanguage(); syncIfNeeded() } }
    @Published var developerMode: Bool { didSet { save("developerMode", developerMode) } }
    @Published var mirrorRtl: Bool { didSet { save("mirrorRtl", mirrorRtl) } }
    @Published var blockCapture: Bool { didSet { save("blockCapture", blockCapture) } }
    @Published var pushToTalk: Bool { didSet { save("pushToTalk", pushToTalk) } }
    @Published var chatBackground: ChatBackgroundStyle = .default {
        didSet { saveChatBackground("chatBackground", chatBackground.rawValue) }
    }
    @Published var chatBackgroundDim: Double = 0.4 { didSet { saveChatBackground("chatBackgroundDim", chatBackgroundDim) } }
    @Published var chatBackgroundPattern: Double = 0.12 {
        didSet { saveChatBackground("chatBackgroundPattern", chatBackgroundPattern) }
    }
    @Published private(set) var chatBackgroundImage: UIImage?
    private var chatBackgroundAccount: String?

    var onSyncedSettingsChange: ((SyncedSettings) -> Void)?
    private var isApplyingRemote = false
    private var lastSynced: SyncedSettings?
    private var syncedSubscription: Subscription?

    init() {
        let d = UserDefaults.standard
        let storedMode = d.string(forKey: "themeMode").flatMap(ThemeMode.init(rawValue:))
        themeMode = storedMode ?? .system
        func slot(_ key: String, _ scheme: ColorScheme) -> ThemeChoice {
            d.string(forKey: key).flatMap(ThemeChoice.init(rawValue:))
                ?? .builtin(.fallback(for: scheme))
        }
        lightTheme = slot("theme.light", .light)
        darkTheme = slot("theme.dark", .dark)
        customThemes = d.data(forKey: "customThemes").flatMap { try? JSONDecoder().decode([CustomTheme].self, from: $0) } ?? []
        messageLayout = MessageLayout(rawValue: d.string(forKey: "messageLayout") ?? "") ?? .modern
        timeFormat = TimeFormat(rawValue: d.string(forKey: "timeFormat") ?? "") ?? .automatic
        alignOwnRight = d.object(forKey: "alignOwnRight") as? Bool ?? false
        chatFontSize = d.object(forKey: "chatFontSize") as? Double ?? Self.defaultChatFontSize
        chatDensity = Density(rawValue: d.string(forKey: "chatDensity") ?? "") ?? .default
        uiDensity = Density(rawValue: d.string(forKey: "uiDensity") ?? "") ?? .default
        prettifyLinks = d.object(forKey: "prettifyLinks") as? Bool ?? false
        roleColors = RoleColorMode(rawValue: d.string(forKey: "roleColors") ?? "") ?? .names
        avatarPlaceholder = PlaceholderAvatar.style(in: d)
        groupImages = d.object(forKey: "groupImages") as? Bool ?? true
        largeEmoji = d.object(forKey: "largeEmoji") as? Bool ?? true
        emoticonsToEmoji = d.object(forKey: "emoticonsToEmoji") as? Bool ?? false
        showJoinLeave = d.object(forKey: "showJoinLeave") as? Bool ?? true
        showProfileChanges = d.object(forKey: "showProfileChanges") as? Bool ?? false
        themedAppIcon = d.bool(forKey: "themedAppIcon")
        showRoomAvatars = d.object(forKey: "showRoomAvatars") as? Bool ?? true
        showSpaceAvatars = d.bool(forKey: "showSpaceAvatars")
        showLastMessage = d.bool(forKey: "showLastMessage")
        mergeHomeAndDms = d.bool(forKey: "mergeHomeAndDms")
        sortRoomsByActivity = d.bool(forKey: "sortRoomsByActivity")
        keepSectionsByActivity = d.bool(forKey: "keepSectionsByActivity")
        navigation = NavigationStyle(rawValue: d.string(forKey: "navigation") ?? "") ?? .tabs
        openLastChat = d.object(forKey: "openLastChat") as? Bool
        reducedMotion = ReducedMotion(rawValue: d.string(forKey: "reducedMotion") ?? "") ?? .system
        autoplayGifs = d.object(forKey: "autoplayGifs") as? Bool ?? true
        sendAsGallery = d.bool(forKey: "sendAsGallery")
        typingIndicators = d.object(forKey: "typingIndicators") as? Bool ?? true
        sendReadReceipts = d.object(forKey: "sendReadReceipts") as? Bool ?? true
        mediaVisibility = MediaVisibility(rawValue: d.string(forKey: "mediaVisibility") ?? "") ?? .always
        linkPreviews = LinkPreviews(rawValue: d.string(forKey: "linkPreviews") ?? "") ?? .unencrypted
        presenceOverride = PresenceOverride(rawValue: d.string(forKey: "presenceOverride") ?? "") ?? .auto
        showPresenceDots = d.object(forKey: "showPresenceDots") as? Bool ?? true
        notificationSounds = d.object(forKey: "notificationSounds") as? Bool ?? true
        notificationBanners = d.object(forKey: "notificationBanners") as? Bool ?? true
        language = d.string(forKey: "language") ?? ""
        blockCapture = d.object(forKey: "blockCapture") as? Bool ?? true
        pushToTalk = d.bool(forKey: "pushToTalk")
        developerMode = d.bool(forKey: "developerMode")
        mirrorRtl = d.object(forKey: "mirrorRtl") as? Bool ?? true
        if storedMode == nil {
            save("themeMode", themeMode.rawValue)
            save("theme.light", lightTheme.rawValue)
            save("theme.dark", darkTheme.rawValue)
        }
    }

    var opensLastChat: Bool {
        get { openLastChat ?? (navigation == .sidebar) }
        set {
            openLastChat = newValue
            save("openLastChat", newValue)
        }
    }

    func lastChat(of userId: String?) -> String? {
        userId.flatMap { defaults.string(forKey: "lastChat.\($0)") }
    }

    func saveLastChat(_ roomId: String, of userId: String?) {
        if let userId { save("lastChat.\(userId)", roomId) }
    }

    static func forgetLastChat(_ userId: String) {
        UserDefaults.standard.removeObject(forKey: "lastChat.\(userId)")
    }

    func loadChatBackground(for userId: String?) {
        guard userId != chatBackgroundAccount else { return }
        chatBackgroundAccount = nil
        chatBackground = userId.flatMap { ChatBackgroundStyle(rawValue: defaults.string(forKey: "chatBackground.\($0)") ?? "") } ?? .default
        chatBackgroundDim = userId.flatMap { defaults.object(forKey: "chatBackgroundDim.\($0)") as? Double } ?? 0.4
        chatBackgroundPattern = userId.flatMap { defaults.object(forKey: "chatBackgroundPattern.\($0)") as? Double } ?? 0.12
        chatBackgroundImage = userId.flatMap(Self.chatBackgroundURL).flatMap { UIImage(contentsOfFile: $0.path) }
        chatBackgroundAccount = userId
    }

    static func forgetChatBackground(_ userId: String) {
        UserDefaults.standard.removeObject(forKey: "chatBackground.\(userId)")
        UserDefaults.standard.removeObject(forKey: "chatBackgroundDim.\(userId)")
        UserDefaults.standard.removeObject(forKey: "chatBackgroundPattern.\(userId)")
        if let url = chatBackgroundURL(userId) { try? FileManager.default.removeItem(at: url) }
    }

    private func saveChatBackground(_ key: String, _ value: Any) {
        guard let account = chatBackgroundAccount else { return }
        save("\(key).\(account)", value)
    }

    private static func chatBackgroundURL(_ userId: String) -> URL? {
        let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: AppGroup.id)
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        let name = String(userId.map { $0.isLetter || $0.isNumber ? $0 : "_" })
        return directory?.appendingPathComponent("chat-background-\(name).jpg")
    }

    func setChatBackgroundPhoto(_ image: UIImage) throws {
        guard let url = chatBackgroundAccount.flatMap(Self.chatBackgroundURL),
              let data = image.jpegData(compressionQuality: 0.85) else {
            throw CocoaError(.fileWriteUnknown)
        }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
        chatBackgroundImage = image
        chatBackground = .photo
    }

    func removeChatBackgroundPhoto() {
        if let url = chatBackgroundAccount.flatMap(Self.chatBackgroundURL) { try? FileManager.default.removeItem(at: url) }
        chatBackgroundImage = nil
        chatBackground = .default
    }

    func choice(for scheme: ColorScheme) -> ThemeChoice { scheme == .light ? lightTheme : darkTheme }

    func setChoice(_ choice: ThemeChoice, for scheme: ColorScheme) {
        if scheme == .light { lightTheme = choice } else { darkTheme = choice }
    }

    func customThemes(for scheme: ColorScheme) -> [CustomTheme] { customThemes.filter { $0.scheme == scheme } }

    func theme(for scheme: ColorScheme) -> WizardTheme {
        switch choice(for: scheme) {
        case .builtin(let theme): return WizardTheme(theme)
        case .custom(let id):
            if let custom = customThemes(for: scheme).first(where: { $0.id == id }) { return WizardTheme(custom: custom) }
            return WizardTheme(.fallback(for: scheme))
        }
    }

    func watchSynced(_ client: WizardClient) {
        syncedSubscription?.cancel()
        syncedSubscription = client.watchSyncedSettings { [weak self] settings in
            MainActor.assumeIsolated { self?.applySynced(settings) }
        }
    }

    func stopWatchingSynced() {
        syncedSubscription?.cancel()
        syncedSubscription = nil
    }

    var chatScale: CGFloat { CGFloat(chatFontSize / Self.defaultChatFontSize) }

    var chatSpacing: CGFloat {
        switch chatDensity {
        case .compact: return 0.35
        case .default: return 1
        case .spacious: return 1.8
        }
    }

    var roomAvatarSize: CGFloat { [Density.compact: 32, .default: 44, .spacious: 52][uiDensity]! }
    var roomRowPadding: CGFloat { [Density.compact: 6, .default: 9, .spacious: 12][uiDensity]! }

    func ownPresence(active: Bool) -> Presence {
        switch presenceOverride {
        case .auto: return active ? .online : .unavailable
        case .online: return .online
        case .unavailable: return .unavailable
        case .offline: return .offline
        }
    }

    func reducesMotion(systemSetting: Bool) -> Bool {
        switch reducedMotion {
        case .system: return systemSetting
        case .on: return true
        case .off: return false
        }
    }

    var syncedSettings: SyncedSettings {
        SyncedSettings(
            language: language.isEmpty ? "system" : language,
            messageLayout: messageLayout.rawValue,
            typingIndicators: typingIndicators,
            sendReadReceipts: sendReadReceipts,
            mediaVisibility: mediaVisibility.rawValue,
            prettifyLinks: prettifyLinks,
            linkPreviews: linkPreviews.rawValue,
            showRoomAvatars: showRoomAvatars,
            showSpaceAvatars: showSpaceAvatars,
            mergeHomeAndDms: mergeHomeAndDms,
            sortRoomsByActivity: sortRoomsByActivity,
            keepSectionsByActivity: keepSectionsByActivity,
            showPresenceDots: showPresenceDots,
            roleColors: roleColors.rawValue,
            avatarPlaceholder: avatarPlaceholder.rawValue,
            groupImages: groupImages,
            largeEmoji: largeEmoji,
            emoticonsToEmoji: emoticonsToEmoji,
            showJoinLeave: showJoinLeave,
            showProfileChanges: showProfileChanges,
            lightTheme: lightTheme.syncedValue,
            darkTheme: darkTheme.syncedValue,
            themedAppIcon: themedAppIcon,
            chatFontSize: Int(chatFontSize),
            chatDensity: chatDensity.rawValue,
            alignOwnRight: alignOwnRight,
            timeFormat: timeFormat == .automatic ? "auto" : timeFormat.rawValue,
            uiDensity: uiDensity.rawValue,
            showLastMessage: showLastMessage,
            navigation: navigation.rawValue,
            reducedMotion: reducedMotion.rawValue
        )
    }

    func applySynced(_ settings: SyncedSettings) {
        isApplyingRemote = true
        defer { isApplyingRemote = false }
        func apply<T: Equatable>(_ value: T?, to keyPath: ReferenceWritableKeyPath<AppPreferences, T>) {
            if let value, self[keyPath: keyPath] != value { self[keyPath: keyPath] = value }
        }
        if let value = settings.language {
            let language = value == "system" ? "" : value
            if language != self.language, language.isEmpty || Self.languages.contains(language) {
                self.language = language
            }
        }
        if let list = settings.customThemes {
            let themes = list.compactMap(CustomTheme.init(json:))
            if themes != customThemes { customThemes = themes }
        }
        apply(settings.messageLayout.flatMap(MessageLayout.init(rawValue:)), to: \.messageLayout)
        apply(settings.sendReadReceipts, to: \.sendReadReceipts)
        apply(settings.typingIndicators, to: \.typingIndicators)
        apply(settings.mediaVisibility.flatMap(MediaVisibility.init(rawValue:)), to: \.mediaVisibility)
        apply(settings.prettifyLinks, to: \.prettifyLinks)
        apply(settings.linkPreviews.flatMap(LinkPreviews.init(rawValue:)), to: \.linkPreviews)
        apply(settings.showRoomAvatars, to: \.showRoomAvatars)
        apply(settings.showSpaceAvatars, to: \.showSpaceAvatars)
        apply(settings.mergeHomeAndDms, to: \.mergeHomeAndDms)
        apply(settings.sortRoomsByActivity, to: \.sortRoomsByActivity)
        apply(settings.keepSectionsByActivity, to: \.keepSectionsByActivity)
        apply(settings.showPresenceDots, to: \.showPresenceDots)
        apply(settings.roleColors.flatMap(RoleColorMode.init(rawValue:)), to: \.roleColors)
        apply(settings.avatarPlaceholder.flatMap(PlaceholderAvatar.Style.init(rawValue:)), to: \.avatarPlaceholder)
        apply(settings.groupImages, to: \.groupImages)
        apply(settings.largeEmoji, to: \.largeEmoji)
        apply(settings.emoticonsToEmoji, to: \.emoticonsToEmoji)
        apply(settings.showJoinLeave, to: \.showJoinLeave)
        apply(settings.showProfileChanges, to: \.showProfileChanges)
        apply(settings.lightTheme.map(ThemeChoice.init(syncedValue:)), to: \.lightTheme)
        apply(settings.darkTheme.map(ThemeChoice.init(syncedValue:)), to: \.darkTheme)
        apply(settings.themedAppIcon, to: \.themedAppIcon)
        apply(settings.chatFontSize.map(Double.init), to: \.chatFontSize)
        apply(settings.chatDensity.flatMap(Density.init(rawValue:)), to: \.chatDensity)
        apply(settings.alignOwnRight, to: \.alignOwnRight)
        apply(settings.timeFormat.flatMap { TimeFormat(rawValue: $0 == "auto" ? "automatic" : $0) }, to: \.timeFormat)
        apply(settings.uiDensity.flatMap(Density.init(rawValue:)), to: \.uiDensity)
        apply(settings.showLastMessage, to: \.showLastMessage)
        apply(settings.navigation.flatMap(NavigationStyle.init(rawValue:)), to: \.navigation)
        apply(settings.reducedMotion.flatMap(ReducedMotion.init(rawValue:)), to: \.reducedMotion)
        lastSynced = syncedSettings
    }

    private func syncIfNeeded() {
        guard !isApplyingRemote else { return }
        let current = syncedSettings
        let changes = current.changes(since: lastSynced)
        lastSynced = current
        if let changes { onSyncedSettingsChange?(changes) }
    }

    private func save(_ key: String, _ value: Any) {
        defaults.set(value, forKey: key)
    }

    /// iOS picks the app language at launch, so a change applies after reopening the app.
    private func applyLanguage() {
        if language.isEmpty {
            defaults.removeObject(forKey: "AppleLanguages")
        } else {
            defaults.set([language], forKey: "AppleLanguages")
        }
    }
}

private extension SyncedSettings {
    func changes(since old: SyncedSettings?) -> SyncedSettings? {
        guard let old else { return self }
        func fields(_ settings: SyncedSettings) -> [String: Any] {
            (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(settings))) as? [String: Any] ?? [:]
        }
        let before = fields(old)
        let changed = fields(self).filter { key, value in
            guard let previous = before[key] else { return true }
            return !(previous as AnyObject).isEqual(value)
        }
        guard !changed.isEmpty, let data = try? JSONSerialization.data(withJSONObject: changed) else { return nil }
        return try? JSONDecoder().decode(SyncedSettings.self, from: data)
    }
}

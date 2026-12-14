import SwiftUI
import UIKit
import WizardChatCore

struct AppearanceSettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var iconError: String?
    var jumpToInterface = false

    private var themeHasIcon: Bool { theme.custom == nil && theme.id.appIcon != nil }

    private static func swatch(for option: WZ.Theme) -> LinearGradient {
        let colors = WizardTheme(option)
        return LinearGradient(stops: [.init(color: colors.bgSecondary, location: 0.5), .init(color: colors.accent, location: 0.5)],
                              startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    private func swatchButton(_ fill: LinearGradient, label: String, selected: Bool,
                              action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Circle()
                .fill(fill)
                .frame(width: WZ.Space.space9, height: WZ.Space.space9)
                .overlay(Circle().stroke(selected ? theme.accent : theme.border, lineWidth: selected ? 2.5 : 1))
                .padding(WZ.Space.space1)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var modeControl: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space3) {
            Text(String(localized: "settings.appearance.themeMode"))
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textPrimary)
            Picker(String(localized: "settings.appearance.themeMode"), selection: $prefs.themeMode) {
                Text(String(localized: "settings.appearance.themeModeSystem")).tag(ThemeMode.system)
                Text(String(localized: "settings.appearance.themeModeLight")).tag(ThemeMode.light)
                Text(String(localized: "settings.appearance.themeModeDark")).tag(ThemeMode.dark)
            }
            .pickerStyle(.segmented)
        }
        .padding(.vertical, WZ.Space.space4)
    }

    private func themePicker(_ label: String.LocalizationValue, scheme: ColorScheme) -> some View {
        let selected = prefs.theme(for: scheme)
        let customs = prefs.customThemes(for: scheme)
        let inUse = theme.colorScheme == scheme
        return VStack(alignment: .leading, spacing: WZ.Space.space4) {
            Text(String(localized: label))
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textPrimary)
                .accessibilityValue(inUse ? String(localized: "settings.appearance.themeInUse") : "")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: WZ.Space.space4) {
                    ForEach(WZ.Theme.options(for: scheme), id: \.self) { option in
                        swatchButton(Self.swatch(for: option), label: option.name,
                                     selected: selected.custom == nil && selected.id == option) {
                            prefs.setChoice(.builtin(option), for: scheme)
                        }
                    }
                    if !customs.isEmpty {
                        Rectangle()
                            .fill(theme.border)
                            .frame(width: 1, height: WZ.Space.space7)
                            .accessibilityHidden(true)
                    }
                    ForEach(customs) { custom in
                        swatchButton(custom.gradient, label: custom.name, selected: selected.custom?.id == custom.id) {
                            prefs.setChoice(.custom(custom.id), for: scheme)
                        }
                    }
                }
            }
        }
        .padding(.vertical, WZ.Space.space4)
        .opacity(inUse ? 1 : 0.55)
    }

    var body: some View {
        ScrollViewReader { proxy in
            page.task {
                guard jumpToInterface else { return }
                try? await Task.sleep(for: .milliseconds(300))
                withAnimation { proxy.scrollTo(Self.interfaceSection, anchor: .top) }
            }
        }
    }

    private static let interfaceSection = "interface"

    private var page: some View {
        SettingsPage(title: "settings.appearance.title") {
            ChatPreview()
                .settingsCard()

            SettingsSection {
                modeControl
                SettingsDivider()
                themePicker("settings.appearance.lightTheme", scheme: .light)
                SettingsDivider()
                themePicker("settings.appearance.darkTheme", scheme: .dark)
                SettingsDivider()
                ToggleRow(label: "settings.appearance.themedAppIcon",
                          isOn: Binding(get: { themeHasIcon && prefs.themedAppIcon },
                                        set: { prefs.themedAppIcon = $0 }),
                          disabled: !themeHasIcon)
            }
            if let iconError { StatusText(text: iconError) }

            SettingsSection(title: "settings.appearance.chat") {
                PickerRow(label: "settings.appearance.messageLayout", selection: $prefs.messageLayout,
                          options: [(.modern, "settings.appearance.modern"), (.classic, "settings.appearance.classic"),
                                    (.compact, "settings.appearance.compact")])
                SettingsDivider()
                if prefs.messageLayout == .classic {
                    ToggleRow(label: "settings.appearance.alignOwnRight", isOn: $prefs.alignOwnRight)
                    SettingsDivider()
                }
                VStack(alignment: .leading, spacing: WZ.Space.space4) {
                    HStack {
                        Text(String(localized: "settings.appearance.textSize"))
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textPrimary)
                        Spacer()
                        Text(L10n.format("settings.appearance.textSizePx", "\(Int(prefs.chatFontSize))"))
                            .font(.wizard(WZ.FontSize.sm, .medium))
                            .foregroundStyle(theme.textMuted)
                    }
                    Slider(
                        value: Binding(
                            get: { Double(AppPreferences.chatFontSizes.firstIndex(of: prefs.chatFontSize) ?? 2) },
                            set: { prefs.chatFontSize = AppPreferences.chatFontSizes[Int($0.rounded())] }
                        ),
                        in: 0...Double(AppPreferences.chatFontSizes.count - 1),
                        step: 1
                    )
                    .tint(theme.accent)
                    .onTapGesture(count: 2) { prefs.chatFontSize = AppPreferences.defaultChatFontSize }
                }
                .padding(.vertical, WZ.Space.space4)
                SettingsDivider()
                PickerRow(label: "settings.appearance.density", selection: $prefs.chatDensity,
                          options: [(.compact, "settings.appearance.densityCompact"), (.default, "settings.appearance.densityDefault"), (.spacious, "settings.appearance.densitySpacious")])
                SettingsDivider()
                PickerRow(label: "settings.appearance.roleColors", selection: $prefs.roleColors,
                          options: [(.names, "settings.appearance.roleColorsNames"), (.dot, "settings.appearance.roleColorsDot"), (.user, "settings.appearance.roleColorsUser"), (.off, "settings.appearance.roleColorsOff")])
                SettingsDivider()
                PickerRow(label: "settings.appearance.avatarPlaceholder", selection: $prefs.avatarPlaceholder,
                          options: [(.hat, "settings.appearance.avatarPlaceholderHat"), (.letter, "settings.appearance.avatarPlaceholderLetter")])
                SettingsDivider()
                ToggleRow(label: "settings.appearance.showJoinLeave", isOn: $prefs.showJoinLeave)
                SettingsDivider()
                ToggleRow(label: "settings.appearance.showProfileChanges", isOn: $prefs.showProfileChanges)
            }

            SettingsSection(note: "settings.appearance.groupImagesNote") {
                ToggleRow(label: "settings.appearance.groupImages", isOn: $prefs.groupImages)
            }

            SettingsSection(note: "settings.appearance.largeEmojiNote") {
                ToggleRow(label: "settings.appearance.largeEmoji", isOn: $prefs.largeEmoji)
            }

            SettingsSection(note: "settings.appearance.emoticonsToEmojiNote") {
                ToggleRow(label: "settings.appearance.emoticonsToEmoji", isOn: $prefs.emoticonsToEmoji)
            }

            SettingsSection(note: "settings.appearance.prettifyLinksNote") {
                ToggleRow(label: "settings.appearance.prettifyLinks", isOn: $prefs.prettifyLinks)
            }

            SettingsSection(note: "settings.appearance.uiDensityNote") {
                PickerRow(label: "settings.appearance.uiDensity",
                          selection: $prefs.uiDensity,
                          options: [(.compact, "settings.appearance.densityCompact"), (.default, "settings.appearance.densityDefault"), (.spacious, "settings.appearance.densitySpacious")])
            }
            .id(Self.interfaceSection)

            SettingsSection {
                ToggleRow(label: "settings.appearance.showRoomAvatars", isOn: $prefs.showRoomAvatars)
                SettingsDivider()
                ToggleRow(label: "settings.appearance.showLastMessage", isOn: $prefs.showLastMessage)
                SettingsDivider()
                ToggleRow(label: "settings.appearance.mergeHomeAndDms", isOn: $prefs.mergeHomeAndDms)
                SettingsDivider()
                PickerRow(label: "settings.appearance.navigation",
                          selection: $prefs.navigation,
                          options: [(.tabs, "settings.appearance.navigationTabs"), (.sidebar, "settings.appearance.navigationSidebar")])
            }

            SettingsSection(note: "settings.appearance.showPresenceDotsNote") {
                ToggleRow(label: "settings.appearance.showPresenceDots", isOn: $prefs.showPresenceDots)
            }
        }
    }
}

private struct ChatPreview: View {
    @EnvironmentObject private var session: MatrixSession

    private static let otherId = "@merlin:wizardchat.org"
    private static let otherName = "Merlin"

    var body: some View {
        let now = Date()
        let myId = session.userId ?? "@you:wizardchat.org"
        let myName = session.displayName ?? session.userId ?? String(localized: "nav.you")
        VStack(spacing: WZ.Space.space0) {
            MessageRow(entry: entry(
                id: "preview-1", text: "settings.appearance.previewOtherMessage",
                mention: MessageMention(label: Self.label(myName), userId: myId, isOwn: true),
                sender: Self.otherId, senderName: Self.otherName, avatarUrl: nil, isOwn: false,
                timestamp: now.addingTimeInterval(-120)))
            MessageRow(entry: entry(
                id: "preview-2", text: "settings.appearance.previewOwnMessage",
                mention: MessageMention(label: Self.label(Self.otherName), userId: Self.otherId, isOwn: false),
                sender: myId, senderName: myName, avatarUrl: session.avatarUrl, isOwn: true,
                timestamp: now.addingTimeInterval(-60)))
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, WZ.Space.space4)
        .allowsHitTesting(false)
    }

    private static func label(_ name: String) -> String {
        name.hasPrefix("@") ? name : "@" + name
    }

    private func entry(id: String, text: String, mention: MessageMention, sender: String, senderName: String,
                       avatarUrl: String?, isOwn: Bool, timestamp: Date) -> ChatEntry {
        var entry = ChatEntry(
            id: id, kind: .message(body: L10n.format(text, mention.label), isEmote: false, isNotice: false),
            sender: sender, senderName: senderName, senderAvatarUrl: avatarUrl, isOwn: isOwn,
            timestamp: timestamp, isSending: false, isEdited: false)
        entry.mentions = [mention]
        return entry
    }
}

struct AccessibilitySettings: View {
    @EnvironmentObject private var prefs: AppPreferences

    var body: some View {
        SettingsPage(title: "settings.accessibility.title") {
            SettingsSection(note: "settings.accessibility.reducedMotionNote") {
                PickerRow(label: "settings.accessibility.reducedMotion",
                          selection: $prefs.reducedMotion,
                          options: [(.system, "settings.accessibility.reducedMotionSystem"), (.on, "settings.accessibility.reducedMotionOn"), (.off, "settings.accessibility.reducedMotionOff")])
            }
            SettingsSection(note: "settings.accessibility.autoplayGifsNote") {
                ToggleRow(label: "settings.accessibility.autoplayGifs", isOn: $prefs.autoplayGifs)
            }
        }
    }
}

struct PrivacySettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var ignored: [UserProfile] = []
    @State private var ignoredLoaded = false
    @State private var unignoring: UserProfile?
    @State private var ignoreError: String?
    @State private var inviteBlockingType: String?
    @State private var blocksInvites = false
    @State private var blockInvitesError: String?

    var body: some View {
        SettingsPage(title: "settings.privacy.title") {
            SettingsSection(title: "settings.privacy.chat", note: "settings.privacy.typingIndicatorsNote") {
                ToggleRow(label: "settings.privacy.typingIndicators", isOn: $prefs.typingIndicators)
            }
            SettingsSection(note: "settings.privacy.readReceiptsNote") {
                ToggleRow(label: "settings.privacy.sendReadReceipts", isOn: $prefs.sendReadReceipts)
            }
            SettingsSection(note: "settings.privacy.linkPreviewsNote") {
                PickerRow(label: "settings.privacy.linkPreviews", selection: $prefs.linkPreviews,
                          options: [(.off, "settings.privacy.linkPreviewsOff"), (.unencrypted, "settings.privacy.linkPreviewsUnencrypted"), (.all, "settings.privacy.linkPreviewsAll")])
            }
            SettingsSection(title: "settings.privacy.media") {
                PickerRow(label: "settings.privacy.mediaVisibility", selection: $prefs.mediaVisibility,
                          options: [(.always, "settings.privacy.mediaVisibilityAlways"), (.private, "settings.privacy.mediaVisibilityPrivate"), (.never, "settings.privacy.mediaVisibilityNever")])
            }
            if inviteBlockingType != nil {
                SettingsSection(note: "settings.privacy.blockInvitesNote", status: blockInvitesError.map { ($0, true) }) {
                    ToggleRow(label: "settings.privacy.blockInvites",
                              isOn: Binding(get: { blocksInvites }, set: { blocked in Task { await setBlocksInvites(blocked) } }))
                }
            }
            SettingsSection(title: "settings.privacy.ignoredUsers", status: ignoreError.map { ($0, true) }) {
                if !ignoredLoaded {
                    ProgressView().tint(theme.accent).frame(maxWidth: .infinity)
                } else if ignored.isEmpty {
                    Text(String(localized: "settings.privacy.noIgnoredUsers"))
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textMuted)
                }
                ForEach(ignored, id: \.userId) { user in ignoredRow(user) }
            }
        }
        .task { await loadIgnored() }
        .task { await loadInviteBlocking() }
        .alert(L10n.format("profile.unignoreUserConfirmTitle", unignoring.map(Self.name) ?? ""),
               isPresented: Binding(get: { unignoring != nil }, set: { if !$0 { unignoring = nil } }), presenting: unignoring) { user in
            Button(String(localized: "profile.unignoreUser")) { Task { await unignore(user) } }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: { _ in
            Text(String(localized: "profile.unignoreUserConfirmBody"))
        }
    }

    private static func name(_ user: UserProfile) -> String {
        user.displayName.flatMap { $0.isEmpty ? nil : $0 } ?? TimelineModel.localpart(user.userId)
    }

    private func ignoredRow(_ user: UserProfile) -> some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: Self.name(user), url: user.avatarUrl, id: user.userId, size: WZ.SizeAvatar.sm)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(Self.name(user))
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Text(user.userId)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            Button(String(localized: "profile.unignoreUser")) { unignoring = user }
                .font(.wizard(WZ.FontSize.md, .semibold))
                .foregroundStyle(theme.control)
                .buttonStyle(.plain)
        }
    }

    private func loadIgnored() async {
        let content = await session.accountDataJSON("m.ignored_user_list")
        let ids = ((content?["ignored_users"] as? [String: Any]) ?? [:]).keys.sorted()
        var profiles: [UserProfile] = []
        for id in ids {
            let profile = try? await session.client?.userProfile(userId: id)
            profiles.append(profile ?? UserProfile(userId: id, isIgnored: true))
        }
        ignored = profiles
        ignoredLoaded = true
    }

    private func loadInviteBlocking() async {
        guard let features = try? await session.client?.serverFeatures() else { return }
        if features.unstableFeatures.contains("org.matrix.msc4380.stable") {
            inviteBlockingType = "m.invite_permission_config"
        } else if features.unstableFeatures.contains("org.matrix.msc4380") {
            inviteBlockingType = "org.matrix.msc4380.invite_permission_config"
        }
        guard let inviteBlockingType else { return }
        blocksInvites = await session.accountDataJSON(inviteBlockingType)?["default_action"] as? String == "block"
    }

    private func setBlocksInvites(_ blocked: Bool) async {
        guard let inviteBlockingType else { return }
        blocksInvites = blocked
        do {
            try await session.setAccountDataJSON(inviteBlockingType, blocked ? ["default_action": "block"] : [:])
            blockInvitesError = nil
        } catch {
            blocksInvites = !blocked
            blockInvitesError = L10n.format("settings.privacy.blockInvitesFailed", error.localizedDescription)
        }
    }

    private func unignore(_ user: UserProfile) async {
        do {
            try await session.requireClient.unignoreUser(userId: user.userId)
            ignoreError = nil
            ignored.removeAll { $0.userId == user.userId }
        } catch {
            ignoreError = L10n.format("profile.ignoreFailed", error.localizedDescription)
        }
    }
}

struct LanguageSettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @State private var changed = false

    var body: some View {
        SettingsPage(title: "settings.language.title") {
            SettingsSection(status: changed ? (String(localized: "settings.language.restartHint"), false) : nil) {
                PickerRow(label: "settings.language.languageDisplay", selection: $prefs.language,
                          options: [("", "settings.language.languageSystem")] + AppPreferences.languages.map { ($0, "\(Self.label($0))") })
                SettingsDivider()
                PickerRow(label: "settings.language.timeFormat", selection: $prefs.timeFormat,
                          options: [(.automatic, "settings.language.timeFormatAuto"), (.twelveHour, "settings.language.timeFormat12h"),
                                    (.twentyFourHour, "settings.language.timeFormat24h")])
                if Locale.Language(identifier: Bundle.main.preferredLocalizations.first ?? "en").characterDirection == .rightToLeft {
                    SettingsDivider()
                    ToggleRow(label: "settings.language.mirrorRtl", isOn: $prefs.mirrorRtl)
                }
            }
        }
        .onChange(of: prefs.language) { _, _ in changed = true }
        .onChange(of: prefs.mirrorRtl) { _, _ in changed = true }
    }

    private static func label(_ code: String) -> String {
        let locale = Locale(identifier: code)
        let name = locale.localizedString(forIdentifier: code) ?? code
        return name.prefix(1).uppercased(with: locale) + name.dropFirst()
    }
}

struct DeveloperSettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var tokenExpanded = false

    var body: some View {
        SettingsPage(title: "developer.title") {
            SettingsSection(note: "developer.enableDescription") {
                ToggleRow(label: "developer.enable", isOn: $prefs.developerMode)
            }
            if prefs.developerMode {
                SettingsSection {
                    DisclosureGroup(isExpanded: $tokenExpanded) {
                        VStack(alignment: .leading, spacing: WZ.Space.space4) {
                            Label(String(localized: "developer.accessTokenWarning"),
                                  image: "ph-warning-regular")
                                .font(.wizard(WZ.FontSize.sm))
                                .foregroundStyle(theme.warningColor)
                            CopyRow(label: "developer.accessToken", value: session.client?.session.accessToken ?? "", secret: true)
                        }
                        .padding(.top, WZ.Space.space4)
                    } label: {
                        Text(String(localized: "developer.accessToken"))
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textPrimary)
                    }
                    SettingsDivider()
                    CopyRow(label: "developer.homeserverUrl", value: session.client?.session.homeserverUrl ?? "")
                    if let deviceId = session.deviceId {
                        SettingsDivider()
                        CopyRow(label: "settings.sessions.deviceId", value: deviceId)
                    }
                }
                SettingsSection {
                    NavigationLink {
                        AccountDataExplorer()
                    } label: {
                        Text(String(localized: "developer.accountData.title"))
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textPrimary)
                    }
                }
            }
        }
    }
}

extension WizardTheme {
}

struct AboutSettings: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var showWhatsNew = false
    @State private var soundCredits: [SoundCredit] = []

    private var version: String {
        let info = Bundle.main.infoDictionary
        return "v\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
    }

    var body: some View {
        SettingsPage(title: "settings.about.title") {
            VStack(spacing: WZ.Space.space4) {
                WizardLogo(size: WZ.Space.space12)
                Text(String(localized: "app.name"))
                    .font(.wizard(WZ.FontSize.xxl, .bold))
                    .foregroundStyle(theme.textPrimary)
                Text(String(localized: "auth.tagline"))
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textMuted)
                Text(version)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, WZ.Space.space4)
            .listRowSeparator(.hidden)

            SettingsSection {
                Link(destination: URL(string: "https://gitlab.com/wizardchat/wizardchat")!) {
                    Label(String(localized: "settings.about.viewSourceOnGitLab"), image: "ph-code-regular")
                }
                if let entry = WhatsNew.latest() {
                    Button { showWhatsNew = true } label: {
                        Label(String(localized: "whatsNew.title"), image: "ph-sparkle-regular")
                    }
                    .sheet(isPresented: $showWhatsNew) { WhatsNewSheet(entry: entry) }
                }
                ShareLink(items: Runtime.logFiles()) {
                    Label(String(localized: "settings.about.shareLogs"), image: "ph-file-text-regular")
                }
                Link(destination: URL(string: "https://wizardchat.org/privacy/")!) {
                    Label(String(localized: "settings.about.privacyPolicy"), image: "ph-shield-check-regular")
                }
            }
            .foregroundStyle(theme.control)

            SettingsSection(title: "settings.about.credits") {
                credit("matrix-rust-sdk", url: "https://github.com/matrix-org/matrix-rust-sdk",
                       text: String(localized: "settings.about.creditMatrix"))
                credit("Roboto", url: "https://fonts.google.com/specimen/Roboto",
                       text: String(localized: "settings.about.creditRoboto"))
                credit("RNNoise", url: "https://github.com/xiph/rnnoise",
                       text: String(localized: "settings.about.creditRnnoise"))
                DisclosureGroup(String(localized: "settings.about.sounds")) {
                    ForEach(soundCredits, id: \.url) { sound in
                        credit(sound.title, url: sound.url,
                               text: L10n.format("settings.about.creditSound", sound.author))
                    }
                }
                .tint(theme.textMuted)
                .task { soundCredits = (try? await session.client?.soundboardCredits()) ?? [] }
            }
        }
    }

    private func credit(_ name: String, url: String, text: String) -> some View {
        (Text(.init("[\(name)](\(url))")).foregroundColor(theme.accent)
         + Text(" ") + Text(LocalizedStringKey(text)).foregroundColor(theme.textMuted))
            .font(.wizard(WZ.FontSize.sm))
    }
}

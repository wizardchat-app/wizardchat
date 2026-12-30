import SwiftUI
import UIKit
import WizardChatCore

struct AppearanceSettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var iconError: String?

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

    private func pageLink(_ title: String.LocalizationValue,
                          @ViewBuilder thumbnail: () -> some View,
                          @ViewBuilder destination: @escaping () -> some View) -> some View {
        NavigationLink(destination: destination) {
            HStack(spacing: WZ.Space.space5) {
                thumbnail()
                    .frame(width: 44, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous)
                            .strokeBorder(theme.border, lineWidth: 1)
                    }
                    .accessibilityHidden(true)
                Text(String(localized: title))
                    .font(.wizard(WZ.FontSize.lg))
                    .foregroundStyle(theme.textPrimary)
            }
            .padding(.vertical, WZ.Space.space2)
        }
    }

    var body: some View {
        SettingsPage(title: "settings.appearance.title") {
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

            SettingsSection {
                pageLink("settings.appearance.chat") {
                    ChatThumbnail()
                } destination: {
                    ChatAppearanceSettings()
                }
                pageLink("settings.appearance.appLayout") {
                    AppLayoutThumbnail()
                } destination: {
                    AppLayoutSettings()
                }
            }
        }
    }
}

struct ChatPreview: View {
    var showcase = false
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    private static let otherId = "@merlin:wizardchat.org"
    private static let otherName = "Merlin"
    private static let adminRole = MemberRole(level: 100, defaultRole: .admin, exact: true, color: "#D99A1E")
    private static let moderatorRole = MemberRole(level: 50, defaultRole: .moderator, exact: true, color: "#2A9D8F")

    var body: some View {
        let now = Date()
        let myId = session.userId ?? "@you:wizardchat.org"
        let myName = session.displayName ?? session.userId ?? String(localized: "nav.you")
        VStack(spacing: WZ.Space.space0) {
            MessageRow(entry: entry(
                id: "preview-1", text: "settings.appearance.previewOtherMessage",
                mention: MessageMention(label: Self.label(myName), userId: myId, isOwn: true),
                sender: Self.otherId, senderName: Self.otherName, avatarUrl: nil, isOwn: false,
                timestamp: now.addingTimeInterval(-120)), sampleRole: showcase ? Self.adminRole : nil)
            if showcase && prefs.showJoinLeave {
                systemRow("settings.appearance.previewJoined")
            }
            if showcase && prefs.showProfileChanges {
                systemRow("settings.appearance.previewNameChanged")
            }
            MessageRow(entry: entry(
                id: "preview-2", text: "settings.appearance.previewOwnMessage",
                mention: MessageMention(label: Self.label(Self.otherName), userId: Self.otherId, isOwn: false),
                sender: myId, senderName: myName, avatarUrl: session.avatarUrl, isOwn: true,
                timestamp: now.addingTimeInterval(-60)), sampleRole: showcase ? Self.moderatorRole : nil)
            if showcase {
                MessageRow(entry: emojiEntry(sender: myId, senderName: myName, timestamp: now.addingTimeInterval(-30)),
                           sampleRole: Self.moderatorRole)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, WZ.Space.space4)
        .allowsHitTesting(false)
    }

    private func systemRow(_ text: String.LocalizationValue) -> some View {
        Text(String(localized: text))
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(theme.textMuted)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, WZ.Space.space9)
            .padding(.vertical, WZ.Space.space1)
    }

    private func emojiEntry(sender: String, senderName: String, timestamp: Date) -> ChatEntry {
        var entry = ChatEntry(
            id: "preview-3", kind: .message(body: "🧙‍♂️✨", isEmote: false, isNotice: false),
            sender: sender, senderName: senderName, senderAvatarUrl: session.avatarUrl, isOwn: true,
            timestamp: timestamp, isSending: false, isEdited: false)
        entry.isGrouped = true
        return entry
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
            SettingsSection {
                PickerRow(label: "settings.accessibility.reducedMotion",
                          selection: $prefs.reducedMotion,
                          options: [(.system, "settings.accessibility.reducedMotionSystem"), (.on, "settings.accessibility.reducedMotionOn"), (.off, "common.off")])
            }
            SettingsSection(note: "settings.accessibility.autoplayGifsNoteMobile") {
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
    @State private var syncsSettings: Bool?
    @State private var syncSettingsError: String?

    var body: some View {
        SettingsPage(title: "settings.privacy.title") {
            SettingsSection(title: "settings.privacy.chat") {
                ToggleRow(label: "settings.privacy.typingIndicators", note: "settings.privacy.typingIndicatorsNote",
                          isOn: $prefs.typingIndicators)
                ToggleRow(label: "settings.privacy.sendReadReceipts", note: "settings.privacy.readReceiptsNote",
                          isOn: $prefs.sendReadReceipts)
            }
            SettingsSection(note: "settings.privacy.linkPreviewsNote") {
                PickerRow(label: "settings.privacy.linkPreviews", selection: $prefs.linkPreviews,
                          options: [(.off, "common.off"), (.unencrypted, "settings.privacy.linkPreviewsUnencrypted"), (.all, "settings.privacy.linkPreviewsAll")])
            }
            SettingsSection(title: "settings.privacy.media") {
                PickerRow(label: "settings.privacy.mediaVisibility", selection: $prefs.mediaVisibility,
                          options: [(.always, "settings.privacy.mediaVisibilityAlways"), (.private, "settings.privacy.mediaVisibilityPrivate"), (.never, "settings.privacy.mediaVisibilityNever")])
            }
            SettingsSection(note: "settings.privacy.blockCaptureNote") {
                ToggleRow(label: "settings.privacy.blockCapture", isOn: $prefs.blockCapture)
            }
            if inviteBlockingType != nil {
                SettingsSection(note: "settings.privacy.blockInvitesNote", status: blockInvitesError.map { ($0, true) }) {
                    ToggleRow(label: "settings.privacy.blockInvites",
                              isOn: Binding(get: { blocksInvites }, set: { blocked in Task { await setBlocksInvites(blocked) } }))
                }
            }
            if let syncsSettings {
                SettingsSection(note: "settings.privacy.syncSettingsNote", status: syncSettingsError.map { ($0, true) }) {
                    ToggleRow(label: "settings.privacy.syncSettings",
                              isOn: Binding(get: { syncsSettings }, set: { enabled in Task { await setSyncsSettings(enabled) } }))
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
        .task { syncsSettings = try? await session.client?.settingsSyncEnabled() }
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

    private func setSyncsSettings(_ enabled: Bool) async {
        guard let client = session.client else { return }
        syncsSettings = enabled
        do {
            try await client.setSettingsSyncEnabled(enabled: enabled)
            syncSettingsError = nil
        } catch {
            syncsSettings = !enabled
            syncSettingsError = L10n.format("common.error", error.localizedDescription)
        }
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
            blockInvitesError = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func unignore(_ user: UserProfile) async {
        do {
            try await session.requireClient.unignoreUser(userId: user.userId)
            ignoreError = nil
            ignored.removeAll { $0.userId == user.userId }
        } catch {
            ignoreError = L10n.format("common.error", error.localizedDescription)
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
            SettingsSection {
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

    private var version: String {
        let info = Bundle.main.infoDictionary
        return "v\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
    }

    var body: some View {
        SettingsPage(title: "settings.about.title") {
            VStack(spacing: WZ.Space.space4) {
                WizardLogo(size: WZ.Space.space12)
                Text(verbatim: "WizardChat")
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
                CreditRow(name: "matrix-rust-sdk", url: "https://github.com/matrix-org/matrix-rust-sdk",
                          details: "© The Matrix.org Foundation C.I.C. · Apache License 2.0")
                CreditRow(name: "Phosphor Icons", url: "https://phosphoricons.com",
                          details: "© Phosphor Icons · MIT License")
                CreditRow(name: "Roboto", url: "https://fonts.google.com/specimen/Roboto",
                          details: "© The Roboto Project Authors · SIL Open Font License 1.1")
                CreditRow(name: "RNNoise", url: "https://github.com/xiph/rnnoise",
                          details: "© Jean-Marc Valin, Xiph.Org Foundation, Mozilla, Amazon · BSD 3-Clause License")
                CreditRow(name: "nnnoiseless", url: "https://github.com/jneem/nnnoiseless",
                          details: "© Joe Neeman · BSD 3-Clause License")
                NavigationLink {
                    SoundCreditsPage()
                } label: {
                    Text(String(localized: "settings.about.sounds"))
                }
            }
        }
    }
}

private struct SoundCreditsPage: View {
    @EnvironmentObject private var session: MatrixSession
    @State private var sounds: [SoundCredit] = []

    var body: some View {
        SettingsPage(title: "settings.about.sounds") {
            SettingsSection {
                ForEach(sounds, id: \.url) { sound in
                    CreditRow(name: sound.title, url: sound.url, details: "\(sound.author) · Freesound · CC0 1.0")
                }
            }
        }
        .task { sounds = (try? await session.client?.soundboardCredits()) ?? [] }
    }
}

private struct CreditRow: View {
    let name: String
    let url: String
    let details: String
    @Environment(\.theme) private var theme

    var body: some View {
        if let destination = URL(string: url) {
            Link(destination: destination) {
                HStack(spacing: WZ.Space.space4) {
                    VStack(alignment: .leading, spacing: WZ.Space.space1) {
                        Text(verbatim: name)
                            .font(.wizard(WZ.FontSize.lg))
                            .foregroundStyle(theme.textPrimary)
                        Text(verbatim: details)
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textMuted)
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Icon("arrow-square-out", size: WZ.SizeIcon.sm)
                        .foregroundStyle(theme.textMuted)
                        .accessibilityHidden(true)
                }
            }
        }
    }
}

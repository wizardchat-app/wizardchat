import SwiftUI

struct SettingsView: View {
    var isTab = false
    /// Changes when the You tab is tapped again, to go back to the list
    var popToRoot = 0
    @State private var path: [Page] = []
    @State private var search = ""
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    enum Page: Hashable, CaseIterable {
        case profile, account, privacy, emojis, soundboard, personas, notifications, voiceVideo, appearance, accessibility, language, sessions, encryption, developer, about, accounts

        var title: LocalizedStringKey { LocalizedStringKey(titleKey) }
        var name: String { NSLocalizedString(titleKey, comment: "") }

        var titleKey: String {
            switch self {
            case .profile: return "settings.profile.title"
            case .account: return "settings.account.title"
            case .privacy: return "settings.privacy.title"
            case .emojis: return "settings.emojisStickers.title"
            case .soundboard: return "call.soundboard.title"
            case .personas: return "settings.personas.title"
            case .notifications: return "settings.notifications.title"
            case .voiceVideo: return "settings.voiceVideo.title"
            case .appearance: return "settings.appearance.title"
            case .accessibility: return "settings.accessibility.title"
            case .language: return "settings.language.title"
            case .sessions: return "settings.sessions.title"
            case .encryption: return "settings.encryption.title"
            case .developer: return "developer.title"
            case .about: return "settings.about.title"
            case .accounts: return "settings.accounts.switch"
            }
        }

        var icon: String {
            switch self {
            case .profile: return "ph-user-circle-regular"
            case .account: return "ph-user-regular"
            case .privacy: return "ph-shield-regular"
            case .emojis: return "ph-smiley-sticker-regular"
            case .soundboard: return "ph-vinyl-record-regular"
            case .personas: return "ph-mask-happy-regular"
            case .notifications: return "ph-bell-regular"
            case .voiceVideo: return "ph-microphone-regular"
            case .appearance: return "ph-palette-regular"
            case .accessibility: return "ph-person-simple-circle-regular"
            case .language: return "ph-globe-simple-regular"
            case .sessions: return "ph-devices-regular"
            case .encryption: return "ph-lock-key-regular"
            case .developer: return "ph-wrench-regular"
            case .about: return "ph-info-regular"
            case .accounts: return "ph-users-regular"
            }
        }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if !search.trimmingCharacters(in: .whitespaces).isEmpty {
                    let matches = Page.allCases.filter { $0.name.localizedCaseInsensitiveContains(search.trimmingCharacters(in: .whitespaces)) }
                    Section {
                        if matches.isEmpty {
                            Text(String(localized: "nav.noMatches")).foregroundStyle(theme.textMuted)
                        }
                        ForEach(matches) { pageRow($0) }
                    }
                    .listRowBackground(theme.groupedRow)
                } else {
                Section {
                    NavigationLink(value: Page.profile) {
                        HStack(spacing: WZ.Space.space5) {
                            let name = session.displayName ?? session.userId ?? ""
                            AvatarView(name: name, url: session.avatarUrl, id: session.userId, size: WZ.SizeAvatar.lg, presenceOf: session.userId)
                            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                                Text(name)
                                    .font(.wizard(WZ.FontSize.xxl, .semibold))
                                    .foregroundStyle(theme.textPrimary)
                                if let status = session.customStatus?.text {
                                    Text(status)
                                        .font(.wizard(WZ.FontSize.sm))
                                        .foregroundStyle(theme.textSecondary)
                                }
                            }
                            .lineLimit(1)
                        }
                        .padding(.vertical, WZ.Space.space2)
                    }
                }
                .listRowBackground(theme.groupedRow)

                Section {
                    ForEach([Page.account, .privacy, .notifications, .emojis, .soundboard, .personas]) { pageRow($0) }
                }
                Section {
                    ForEach([Page.voiceVideo, .appearance, .accessibility, .language]) { pageRow($0) }
                }
                Section {
                    ForEach([Page.sessions, .encryption, .developer, .about]) { pageRow($0) }
                }
                }

            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .listRowBackground(theme.groupedRow)
            .background(theme.groupedBackground.ignoresSafeArea())
            .modifier(SettingsTitle(isTab: isTab))
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic),
                        prompt: Text(String(localized: "settings.search")))
            .toolbar {
                if !isTab {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(String(localized: "common.done")) { dismiss() }
                            .fontWeight(.semibold)
                    }
                }
            }
            .navigationDestination(for: Page.self) { page in
                switch page {
                case .profile: ProfileSettings()
                case .account: AccountSettings()
                case .privacy: PrivacySettings()
                case .emojis: EmojisSettings()
                case .soundboard: SoundboardSettings()
                case .personas: PersonasSettings()
                case .notifications: NotificationSettingsPage()
                case .voiceVideo: VoiceVideoSettings()
                case .appearance: AppearanceSettings()
                case .accessibility: AccessibilitySettings()
                case .language: LanguageSettings()
                case .sessions: SessionsSettings()
                case .encryption: EncryptionSettings()
                case .developer: DeveloperSettings()
                case .about: AboutSettings()
                case .accounts: AccountsPage()
                }
            }
            .tint(theme.control)
        }
        .onChange(of: popToRoot) { _, _ in path = [] }
        .holdsLayout()
    }

    private func pageRow(_ page: Page) -> some View {
        NavigationLink(value: page) {
            Label {
                HStack(spacing: WZ.Space.space4) {
                    Text(page.title)
                        .font(.wizard(WZ.FontSize.lg))
                        .foregroundStyle(theme.textPrimary)
                    if page == .personas {
                        Text(String(localized: "common.beta"))
                            .font(.wizard(WZ.FontSize.xs, .semibold))
                            .foregroundStyle(theme.accent)
                            .padding(.horizontal, WZ.Space.space3)
                            .padding(.vertical, WZ.Space.space1)
                            .background(theme.accent.opacity(0.15), in: Capsule())
                    }
                }
            } icon: {
                Image(page.icon)
                    .font(.system(size: WZ.SizeIcon.md))
                    .foregroundStyle(theme.textMuted)
            }
        }
        .listRowBackground(theme.groupedRow)
    }
}

struct AddAccountSheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            LoginView()
                .navigationTitle(String(localized: "auth.addAccountTitle"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(String(localized: "common.cancel")) { dismiss() }
                    }
                }
        }
    }
}

extension SettingsView.Page: Identifiable {
    var id: Self { self }
}

struct SettingsPage<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let content: () -> Content
    @Environment(\.theme) private var theme

    var body: some View {
        Form {
            content()
                .listRowBackground(theme.groupedRow)
        }
        .formStyle(.grouped)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(theme.groupedBackground.ignoresSafeArea())
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .font(.wizard(WZ.FontSize.lg))
        .foregroundStyle(theme.textPrimary)
    }
}

// Attach pickers, sheets and covers to the page, never to a section: a list copies them onto every row and they close again
struct SettingsSection<Content: View>: View {
    var title: LocalizedStringKey?
    var note: LocalizedStringKey?
    var status: (String, Bool)?
    @ViewBuilder let content: () -> Content
    @Environment(\.theme) private var theme

    var body: some View {
        Section {
            content()
        } header: {
            if let title {
                Text(title).settingsFootnote()
            }
        } footer: {
            if note != nil || status != nil {
                VStack(alignment: .leading, spacing: WZ.Space.space2) {
                    if let note { Text(note) }
                    if let status { StatusText(text: status.0, isError: status.1) }
                }
                .settingsFootnote()
            }
        }
        .listRowBackground(theme.groupedRow)
    }
}

extension View {
    func settingsFootnote() -> some View { modifier(SettingsFootnote()) }
}

private struct SettingsFootnote: ViewModifier {
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content.font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
    }
}

struct ActionRow: View {
    let label: String
    var role: ButtonRole?
    var busy = false
    let action: () -> Void
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(role: role, action: action) {
            HStack {
                Text(label)
                Spacer(minLength: WZ.Space.space4)
                if busy { ProgressView().tint(theme.textMuted) }
            }
            .contentShape(Rectangle())
        }
        .foregroundStyle(!isEnabled ? theme.textMuted : role == .destructive ? theme.danger : theme.control)
    }
}

struct EditRow: View {
    let label: LocalizedStringKey
    let value: String
    let action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        Button(action: action) {
            HStack(spacing: WZ.Space.space4) {
                Text(label).foregroundStyle(theme.textPrimary)
                Spacer(minLength: WZ.Space.space4)
                Text(value.isEmpty ? String(localized: "common.notSet") : value)
                    .foregroundStyle(value.isEmpty ? theme.textDisabled : theme.textSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

extension View {
    func textEntryAlert(
        _ title: LocalizedStringKey,
        isPresented: Binding<Bool>,
        text: Binding<String>,
        placeholder: String,
        confirm: LocalizedStringKey = "common.add",
        capitalization: TextInputAutocapitalization = .never,
        keyboard: UIKeyboardType = .default,
        isValid: @escaping (String) -> Bool = { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty },
        onConfirm: @escaping (String) -> Void
    ) -> some View {
        alert(title, isPresented: isPresented) {
            TextField(placeholder, text: text)
                .keyboardType(keyboard)
                .textInputAutocapitalization(capitalization)
                .autocorrectionDisabled()
            Button(confirm) { onConfirm(text.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)) }
                .disabled(!isValid(text.wrappedValue))
            Button("common.cancel", role: .cancel) {}
        }
    }
}

struct InlineActionStyle: ButtonStyle {
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(!isEnabled ? theme.textMuted : configuration.role == .destructive ? theme.danger : theme.control)
            .opacity(configuration.isPressed ? 0.5 : 1)
    }
}

struct SettingsDivider: View {
    var body: some View { EmptyView() }
}

private struct RowLabel: View {
    let label: LocalizedStringKey
    var note: LocalizedStringKey?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space1) {
            Text(label)
                .font(.wizard(WZ.FontSize.lg))
                .foregroundStyle(theme.textPrimary)
            if let note {
                Text(note)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

struct ToggleRow: View {
    let label: LocalizedStringKey
    var note: LocalizedStringKey?
    @Binding var isOn: Bool
    var disabled = false
    @Environment(\.theme) private var theme

    var body: some View {
        Toggle(isOn: $isOn) {
            RowLabel(label: label, note: note)
        }
        .tint(theme.accent)
        .disabled(disabled)
    }
}

struct CheckRow: View {
    let label: LocalizedStringKey
    @Binding var isOn: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        Button { isOn.toggle() } label: {
            HStack {
                RowLabel(label: label)
                Spacer(minLength: WZ.Space.space5)
                Image("ph-check-bold")
                    .font(.system(size: WZ.SizeIcon.sm, weight: .bold))
                    .foregroundStyle(theme.accent)
                    .opacity(isOn ? 1 : 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? [.isButton, .isSelected] : .isButton)
    }
}

struct PickerRow<Value: Hashable>: View {
    let label: LocalizedStringKey
    @Binding var selection: Value
    let options: [(Value, LocalizedStringKey)]
    @Environment(\.theme) private var theme

    var body: some View {
        Menu {
            Picker(selection: $selection) {
                ForEach(options.indices, id: \.self) { index in
                    Text(options[index].1).tag(options[index].0)
                }
            } label: {
                EmptyView()
            }
        } label: {
            LabelValueLayout(spacing: WZ.Space.space4) {
                RowLabel(label: label)
                    .multilineTextAlignment(.leading)
                HStack(spacing: WZ.Space.space2) {
                    if let current = options.first(where: { $0.0 == selection }) {
                        Text(current.1)
                            .multilineTextAlignment(.trailing)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Image("ph-caret-up-down-regular").font(.system(size: WZ.SizeIcon.xs))
                        .fixedSize()
                }
                .foregroundStyle(theme.textMuted)
            }
            .contentShape(Rectangle())
        }
        .tint(theme.textPrimary)
    }
}

private struct LabelValueLayout: Layout {
    let spacing: CGFloat

    private func widths(_ width: CGFloat, _ subviews: Subviews) -> (label: CGFloat, value: CGFloat) {
        let available = max(width - spacing, 0)
        let room = max(available / 2, available - subviews[0].sizeThatFits(.unspecified).width)
        let value = min(subviews[1].sizeThatFits(.unspecified).width, room)
        return (available - value, value)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width
            ?? subviews[0].sizeThatFits(.unspecified).width + spacing + subviews[1].sizeThatFits(.unspecified).width
        let (labelWidth, valueWidth) = widths(width, subviews)
        let height = max(subviews[0].sizeThatFits(ProposedViewSize(width: labelWidth, height: nil)).height,
                         subviews[1].sizeThatFits(ProposedViewSize(width: valueWidth, height: nil)).height)
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let (labelWidth, valueWidth) = widths(bounds.width, subviews)
        subviews[0].place(at: CGPoint(x: bounds.minX, y: bounds.midY), anchor: .leading,
                          proposal: ProposedViewSize(width: labelWidth, height: nil))
        subviews[1].place(at: CGPoint(x: bounds.maxX, y: bounds.midY), anchor: .trailing,
                          proposal: ProposedViewSize(width: valueWidth, height: nil))
    }
}

struct CopyRow: View {
    let label: LocalizedStringKey
    let value: String
    var secret = false
    @Environment(\.theme) private var theme
    @State private var revealed = false
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space2) {
            Text(label)
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textMuted)
            HStack(spacing: WZ.Space.space5) {
                Text(secret && !revealed ? String(repeating: "•", count: 24) : value)
                    .font(.system(size: WZ.SizeIcon.sm, design: .monospaced))
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(secret && revealed ? nil : 1)
                    .truncationMode(.middle)
                Spacer(minLength: 4)
                if secret {
                    Button {
                        revealed.toggle()
                    } label: {
                        Image(revealed ? "ph-eye-slash-regular" : "ph-eye-regular")
                    }
                    .accessibilityLabel(revealed ? String(localized: "common.hide") : String(localized: "common.show"))
                }
                Button {
                    UIPasteboard.general.string = value
                    copied = true
                } label: {
                    Image(copied ? "ph-check-bold" : "ph-copy-regular")
                }
                .accessibilityLabel(String(localized: "common.copy"))
            }
            .font(.system(size: WZ.SizeIcon.sm))
            .foregroundStyle(theme.control)
            .buttonStyle(.borderless)
        }
        .padding(.vertical, WZ.Space.space1)
    }
}

struct StatusText: View {
    let text: String
    var isError = true
    @Environment(\.theme) private var theme

    var body: some View {
        Text(text)
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(isError ? theme.error : theme.success)
            .listRowBackground(Color.clear)
    }
}

private struct SettingsTitle: ViewModifier {
    let isTab: Bool

    func body(content: Content) -> some View {
        if isTab {
            content.tabTitle(String(localized: "common.settings"))
        } else {
            content.navigationTitle(String(localized: "common.settings"))
        }
    }
}

import SwiftUI
import WizardChatCore

/// The setup of an account that just signed in
struct AccountSetup: View {
    @StateObject private var model = EncryptionSetupModel()

    var body: some View { SetupScreen(model: model) }
}

/// Encryption and settings of an account on this device. After signing in the app waits behind it;
/// when an open app loses its encryption setup, it covers the app.
struct SetupScreen: View {
    @ObservedObject var model: EncryptionSetupModel
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @AppStorage(SetupScreen.skippedKey) private var skippedDevice = ""
    @State private var path: [Page] = []

    static let skippedKey = "verifySkippedDevice"

    enum Page: Hashable { case otherDevice, recoveryKey, look(sync: Bool, hasSettings: Bool) }

    private enum Step: Equatable { case checking, key, confirm, settings }

    private var step: Step {
        if model.makingKey { return .key }
        guard session.identityChecked else { return .checking }
        if session.needsVerification, skippedDevice != session.deviceId { return .confirm }
        if session.needsEncryptionSetup || (session.setupStage == .key && !session.needsVerification) { return .key }
        // Covering an open app there is nothing left to do, and the cover is closing
        return session.setupStage == nil ? .checking : .settings
    }

    var body: some View {
        NavigationStack(path: $path) {
            root
                .toolbar { ToolbarItem(placement: .topBarTrailing) { accountMenu } }
                .navigationDestination(for: Page.self) { page in
                    switch page {
                    case .otherDevice: CompareDevicesPage()
                    case .recoveryKey: EnterRecoveryKeyPage()
                    case .look(let sync, let hasSettings): LookPage(sync: sync, hasSettings: hasSettings)
                    }
                }
        }
        .tint(theme.control)
        .modifier(EncryptionSetupPrompts(model: model))
        .interactiveDismissDisabled()
        .onChange(of: path) { _, path in
            // Confirming with an existing key makes the one that was being made obsolete. Only the user's
            // choice counts: right after a restart the new keys can look unconfirmed for a moment
            guard step == .confirm, !path.isEmpty, session.setupStage == .key else { return }
            session.setSetupStage(.start)
        }
        .onChange(of: step, initial: true) { _, step in
            path = []
            // Once encryption is done, only the settings are left if the app is reopened
            if step == .settings, session.setupStage == .start { session.setSetupStage(.settings) }
        }
    }

    @ViewBuilder
    private var root: some View {
        switch step {
        case .checking:
            SetupPage(step: 1, icon: "ph-shield-check-regular", title: String(localized: "setup.checkingTitle")) {
                SetupWaiting(text: String(localized: "common.loading"))
            }
        case .key:
            RecoveryKeyPage(model: model)
        case .confirm:
            ConfirmDevicePage(model: model, path: $path) {
                if session.setupStage == .key { session.setSetupStage(.start) }
                skippedDevice = session.deviceId ?? ""
            }
        case .settings:
            SyncPage(path: $path)
        }
    }

    private var accountMenu: some View {
        Menu {
            Section(session.userId ?? "") {
                Button(String(localized: "settings.account.logout"), role: .destructive) { Task { await session.logout() } }
            }
        } label: {
            Image("ph-user-circle-regular")
        }
        .accessibilityLabel(String(localized: "settings.account.title"))
        .disabled(model.busy)
    }
}

// MARK: Recovery key

/// Makes the account's encryption keys and shows the recovery key until it is saved
private struct RecoveryKeyPage: View {
    @ObservedObject var model: EncryptionSetupModel
    @EnvironmentObject private var session: MatrixSession
    @State private var saved = false

    var body: some View {
        Group {
            if let key = model.recoveryKey {
                SetupPage(step: 1, icon: "ph-key-regular", title: String(localized: "setup.saveKeyTitle"),
                          text: String(localized: "setup.saveKeyText")) {
                    RecoveryKeyBox(recoveryKey: key, saved: $saved)
                } actions: {
                    Button(String(localized: "setup.keySaved")) { model.finish(session) }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(!saved)
                }
            } else if model.existing {
                SetupPage(step: 1, icon: "ph-key-regular", title: String(localized: "setup.startOverTitle"),
                          text: String(localized: "setup.startOverText")) {
                } actions: {
                    Button(String(localized: "setup.startOver")) { model.makeKey(session, replace: true) }
                        .buttonStyle(SecondaryButtonStyle(destructive: true))
                }
            } else if model.busy || model.askPassword || !model.makingKey {
                SetupPage(step: 1, icon: "ph-key-regular", title: String(localized: "verification.thisDevice.setupTitle")) {
                    SetupWaiting(text: String(localized: "setup.makingKey"))
                }
            } else {
                SetupPage(step: 1, icon: "ph-key-regular", title: String(localized: "setup.keyFailedTitle"), text: model.error) {
                } actions: {
                    Button(String(localized: "common.retry")) { model.makeKey(session, replace: model.replacing) }
                        .buttonStyle(PrimaryButtonStyle())
                    if session.needsVerification {
                        Button(String(localized: "common.back")) { model.stop() }
                            .buttonStyle(SecondaryButtonStyle())
                    }
                }
            }
        }
        .task { if !model.makingKey { model.makeKey(session) } }
    }
}

// MARK: Confirming this device

private struct ConfirmDevicePage: View {
    @ObservedObject var model: EncryptionSetupModel
    @Binding var path: [SetupScreen.Page]
    let onSkip: () -> Void
    @EnvironmentObject private var session: MatrixSession
    @State private var hasOtherDevice: Bool?
    @State private var confirmStartOver = false
    @State private var confirmSkip = false

    private var hasRecoveryKey: Bool {
        session.encryption?.recovery == "enabled" || session.encryption?.recovery == "incomplete"
    }

    var body: some View {
        let canConfirm = hasOtherDevice != false || hasRecoveryKey
        SetupPage(step: 1, icon: "ph-shield-check-regular", title: String(localized: "setup.confirmTitle"),
                  text: String(localized: canConfirm ? "setup.confirmText" : "verification.thisDevice.noWayToConfirm")) {
            if hasOtherDevice == nil {
                SetupWaiting(text: String(localized: "common.loading"))
            } else {
                VStack(spacing: WZ.Space.space4) {
                    if hasOtherDevice == true {
                        Button { path.append(.otherDevice) } label: {
                            SetupOption(icon: "ph-devices-regular", title: String(localized: "verification.thisDevice.useOtherDevice"),
                                        hint: String(localized: "setup.otherDeviceHint"))
                        }
                    }
                    if hasRecoveryKey {
                        Button { path.append(.recoveryKey) } label: {
                            SetupOption(icon: "ph-key-regular", title: String(localized: "verification.thisDevice.useRecoveryKey"),
                                        hint: String(localized: "setup.recoveryKeyHint"))
                        }
                    }
                }
                .buttonStyle(.plain)
            }
        } actions: {
            if !canConfirm {
                Button(String(localized: "setup.startOver")) { confirmStartOver = true }
                    .buttonStyle(PrimaryButtonStyle())
            }
            HStack {
                if canConfirm {
                    Button(String(localized: "setup.cantConfirm")) { confirmStartOver = true }
                    Spacer(minLength: WZ.Space.space5)
                }
                Button(String(localized: "verification.thisDevice.skip")) { confirmSkip = true }
            }
            .frame(minHeight: WZ.Size.touchTarget)
        }
        .alert(String(localized: "setup.startOverTitle"), isPresented: $confirmStartOver) {
            Button(String(localized: "setup.startOver"), role: .destructive) { model.makeKey(session, replace: true) }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(String(localized: "setup.startOverText"))
        }
        .alert(String(localized: "verification.thisDevice.skipConfirmTitle"), isPresented: $confirmSkip) {
            Button(String(localized: "verification.thisDevice.skipConfirm"), role: .destructive, action: onSkip)
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(String(localized: "verification.thisDevice.skipConfirmBody"))
        }
        .task {
            let devices = try? await session.requireClient.devices()
            hasOtherDevice = devices?.contains { !$0.isCurrent && $0.crossSignedByOwner } ?? false
        }
    }
}

private struct CompareDevicesPage: View {
    @EnvironmentObject private var session: MatrixSession
    @StateObject private var attempt = Attempt()

    @MainActor
    private final class Attempt: ObservableObject {
        @Published var model = VerificationModel(.ownDevice)
    }

    var body: some View {
        CompareEmojis(model: attempt.model) { attempt.model = VerificationModel(.ownDevice) }
            .id(attempt.model.id)
            .task(id: attempt.model.id) { await attempt.model.begin(client: session.client) }
            .onDisappear {
                let model = attempt.model
                Task { await model.cancel() }
            }
    }
}

private struct CompareEmojis: View {
    @ObservedObject var model: VerificationModel
    let onRetry: () -> Void
    @State private var confirmed = false

    var body: some View {
        switch model.step {
        case .failed(let message): stopped(message)
        case .cancelled: stopped(String(localized: "verification.cancelledNote"))
        case .compare(let emojis) where !confirmed:
            SetupPage(step: 1, title: String(localized: "setup.compareTitle"), text: String(localized: "verification.compareEmojis")) {
                VerificationEmojiGrid(emojis: emojis).padding(.top, WZ.Space.space6)
            } actions: {
                Button(String(localized: "verification.theyMatch")) {
                    confirmed = true
                    Task { await model.confirm(true) }
                }
                .buttonStyle(PrimaryButtonStyle())
                Button(String(localized: "verification.theyDontMatch")) { Task { await model.confirm(false) } }
                    .buttonStyle(SecondaryButtonStyle())
            }
        case .compare, .done:
            waiting
        case .waitingForEmojis where confirmed:
            waiting
        default:
            SetupPage(step: 1, icon: "ph-devices-regular", title: String(localized: "setup.otherDeviceTitle"),
                      text: String(localized: "verification.otherDeviceHint")) {
                SetupWaiting(text: String(localized: "verification.waitingForOtherDevice"))
            }
        }
    }

    private var waiting: some View {
        SetupPage(step: 1, icon: "ph-shield-check-regular", title: String(localized: "setup.almostDone")) {
            SetupWaiting(text: String(localized: "setup.waitingForOtherDevice"))
        }
    }

    private func stopped(_ message: String) -> some View {
        SetupPage(step: 1, icon: "ph-devices-regular", title: String(localized: "verification.cancelled"), text: message) {
        } actions: {
            Button(String(localized: "common.retry"), action: onRetry).buttonStyle(PrimaryButtonStyle())
        }
    }
}

private struct EnterRecoveryKeyPage: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var key = ""
    @State private var busy = false
    @State private var errorMessage: String?
    @FocusState private var focused: Bool

    var body: some View {
        SetupPage(step: 1, title: String(localized: "settings.keyBackup.enterRecoveryKeyTitle"),
                  text: String(localized: "setup.recoveryKeyHint")) {
            TextField("", text: $key, prompt: Text(verbatim: "EsTq XofW VuGm Tele ...").foregroundColor(theme.textMuted), axis: .vertical)
                .font(.system(size: WZ.FontSize.lg, design: .monospaced))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .lineLimit(2...4)
                .padding(.vertical, WZ.Space.space4)
                .wizardField()
                .focused($focused)
                .accessibilityLabel(String(localized: "settings.encryption.recoveryKey"))
                .onChange(of: key) { _, _ in errorMessage = nil }
            if let errorMessage { SetupError(text: errorMessage) }
        } actions: {
            Button(String(localized: "common.confirm")) { Task { await submit() } }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy || key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .onAppear { focused = true }
    }

    private func submit() async {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            if try await !session.recover(with: key) {
                errorMessage = String(localized: "verification.thisDevice.noIdentityBackup")
            }
        } catch {
            errorMessage = String(localized: "settings.encryption.wrongKey")
        }
    }
}

// MARK: Settings

private struct SyncPage: View {
    @Binding var path: [SetupScreen.Page]
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var sync = true
    @State private var hasSettings: Bool?

    var body: some View {
        SetupPage(step: 2, icon: "ph-sliders-regular", title: String(localized: "setup.stepSettings")) {
            if hasSettings == nil {
                SetupWaiting(text: String(localized: "common.loading"))
            } else {
                ToggleRow(label: "settings.privacy.syncSettings", isOn: $sync)
                    .font(.wizard(WZ.FontSize.lg))
                    .padding(.horizontal, WZ.Space.space6)
                    .padding(.vertical, WZ.Space.space5)
                    .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
            }
        } actions: {
            Button(String(localized: "common.continue")) {
                path.append(.look(sync: sync, hasSettings: hasSettings ?? true))
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(hasSettings == nil)
        }
        .task {
            guard hasSettings == nil, let client = session.client else { return }
            sync = (try? await client.settingsSyncEnabled()) ?? true
            // Unknown counts as existing, so nobody's settings are replaced by accident
            hasSettings = (try? await client.syncedSettings()).map { $0 != SyncedSettings() } ?? true
        }
    }
}

enum SetupLayout: CaseIterable {
    case `default`, community

    var showRoomAvatars: Bool { self == .default }
    var mergeHomeAndDms: Bool { self == .community }
    var navigation: NavigationStyle { self == .community ? .sidebar : .tabs }

    var name: String.LocalizationValue {
        self == .default ? "setup.layoutDefault" : "setup.layoutCommunity"
    }
}

private struct LookPage: View {
    let sync: Bool
    let hasSettings: Bool
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    /// None keeps the settings the account already has
    @State private var layout: SetupLayout?
    @State private var saving = false
    @State private var errorMessage: String?

    init(sync: Bool, hasSettings: Bool) {
        self.sync = sync
        self.hasSettings = hasSettings
        _layout = State(initialValue: hasSettings ? nil : .default)
    }

    var body: some View {
        SetupPage(step: 2, title: String(localized: "setup.settingsTitle"), text: String(localized: "setup.settingsText")) {
            Group {
                if hasSettings { keepOrSwitch } else { cards }
            }
            .disabled(saving)
            .padding(.top, WZ.Space.space4)
            if let errorMessage { SetupError(text: errorMessage) }
        } actions: {
            Button(String(localized: "common.continue")) { Task { await save() } }
                .buttonStyle(PrimaryButtonStyle(loading: saving))
                .disabled(saving)
        }
    }

    private var cards: some View {
        HStack(spacing: WZ.Space.space5) {
            ForEach(SetupLayout.allCases, id: \.self) { option in
                Button { layout = option } label: {
                    VStack(spacing: WZ.Space.space5) {
                        LayoutPreview(layout: option)
                        Text(String(localized: option.name)).font(.wizard(WZ.FontSize.md, .medium))
                    }
                    .padding(.bottom, WZ.Space.space5)
                    .background(theme.fill)
                    .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous)
                            .strokeBorder(layout == option ? theme.accent : theme.border,
                                          lineWidth: layout == option ? WZ.BorderWidth.thick : WZ.BorderWidth.thin)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: option.name))
                .accessibilityAddTraits(layout == option ? .isSelected : [])
            }
        }
    }

    private var keepOrSwitch: some View {
        VStack(spacing: WZ.Space.space6) {
            Button { layout = nil } label: {
                SetupOption(icon: "ph-sliders-regular", title: String(localized: "setup.keepSettings"),
                            hint: String(localized: "setup.keepSettingsHint"))
                    .overlay {
                        RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous)
                            .strokeBorder(theme.accent, lineWidth: layout == nil ? WZ.BorderWidth.thick : 0)
                    }
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(layout == nil ? .isSelected : [])
            VStack(spacing: WZ.Space.space4) {
                Text(String(localized: "setup.otherLayout"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                Picker(String(localized: "setup.layout"), selection: $layout) {
                    ForEach(SetupLayout.allCases, id: \.self) { option in
                        Text(String(localized: option.name)).tag(Optional(option))
                    }
                }
                .pickerStyle(.segmented)
                if layout != nil, sync {
                    Text(String(localized: "setup.layoutOtherDevices"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
            }
        }
    }

    private func save() async {
        guard let client = session.client else { return }
        saving = true
        errorMessage = nil
        do {
            try await client.setSettingsSyncEnabled(enabled: sync)
            if let layout {
                try await client.updateSyncedSettings(changes: SyncedSettings(showRoomAvatars: layout.showRoomAvatars,
                                                                              mergeHomeAndDms: layout.mergeHomeAndDms,
                                                                              navigation: layout.navigation.rawValue))
                prefs.showRoomAvatars = layout.showRoomAvatars
                prefs.mergeHomeAndDms = layout.mergeHomeAndDms
                prefs.navigation = layout.navigation
            }
            session.setSetupStage(nil)
        } catch {
            errorMessage = L10n.format("common.error", error.localizedDescription)
            saving = false
        }
    }
}

/// The app's own room list, scaled down
private struct LayoutPreview: View {
    let layout: SetupLayout
    @State private var size = CGSize.zero

    private static let width = WZ.Size.panel

    var body: some View {
        GeometryReader { proxy in
            let scale = proxy.size.width / Self.width
            AppLayoutPreview(layout: layout)
                .frame(width: Self.width)
                .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
                .scaleEffect(scale, anchor: .topLeading)
        }
        .aspectRatio(size.height > 0 ? size.width / size.height : 1, contentMode: .fit)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

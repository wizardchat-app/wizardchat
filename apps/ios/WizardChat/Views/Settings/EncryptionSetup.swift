import WizardChatCore
import SwiftUI

@MainActor
final class EncryptionSetupModel: ObservableObject {
    @Published var busy = false
    @Published var askPassword = false
    @Published var password = ""
    @Published var approvalURL: URL?
    @Published var recoveryKey: String?
    @Published var error: String?
    private var cancelled = false

    func run(_ session: MatrixSession, password: String? = nil) {
        busy = true
        error = nil
        cancelled = false
        Task {
            defer {
                busy = false
                approvalURL = nil
                self.password = ""
            }
            do {
                try await session.resetIdentity(password: password) { url in
                    Task { @MainActor in self.approvalURL = url }
                }
                recoveryKey = try await session.enableRecovery()
                session.checkIdentity()
            } catch let failure as WizardError where failure.code == "passwordRequired" {
                askPassword = true
            } catch where !cancelled {
                self.error = L10n.format("settings.keyBackup.setupFailed", error.localizedDescription)
            } catch {}
        }
    }

    func cancelApproval(_ session: MatrixSession) {
        cancelled = true
        approvalURL = nil
        Task { await session.cancelIdentityReset() }
    }
}

struct EncryptionSetupPrompts: ViewModifier {
    @ObservedObject var model: EncryptionSetupModel
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    func body(content: Content) -> some View {
        content
            .alert(String(localized: "settings.keyBackup.uiaTitle"), isPresented: $model.askPassword) {
                SecureField(String(localized: "settings.keyBackup.uiaPasswordLabel"), text: $model.password)
                Button(String(localized: "common.confirm")) { model.run(session, password: model.password) }
                Button(String(localized: "common.cancel"), role: .cancel) { model.password = "" }
            } message: {
                Text(String(localized: "settings.keyBackup.uiaDescription"))
            }
            .sheet(item: Binding(get: { model.approvalURL.map { IdentifiedString(id: $0.absoluteString) } },
                                 set: { if $0 == nil { model.approvalURL = nil } })) { item in
                approvalSheet(item.id)
            }
    }

    private func approvalSheet(_ url: String) -> some View {
        NavigationStack {
            VStack(spacing: WZ.Space.space6) {
                Text(String(localized: "settings.keyBackup.uiaResetDescription"))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(theme.textMuted)
                Button(String(localized: "settings.keyBackup.uiaResetCta")) {
                    if let url = URL(string: url) { openURL(url) }
                }
                .buttonStyle(PrimaryButtonStyle())
                ProgressView().tint(theme.accent)
                Spacer()
            }
            .font(.wizard(WZ.FontSize.md))
            .padding(WZ.Space.space7)
            .frame(maxWidth: .infinity)
            .background(theme.bgSecondary)
            .navigationTitle(String(localized: "settings.keyBackup.uiaResetTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel")) { model.cancelApproval(session) }
                }
            }
        }
        .presentationDetents([.medium])
        .interactiveDismissDisabled()
    }
}

struct RecoveryKeyView: View {
    let recoveryKey: String
    var replaced = false
    let onDone: () -> Void
    @Environment(\.theme) private var theme
    @State private var saved = false

    var body: some View {
        VStack(spacing: WZ.Space.space6) {
            EncryptionHero(icon: "ph-key-regular",
                           title: String(localized: replaced ? "settings.keyBackup.newRecoveryKeyGenerated" : "settings.keyBackup.yourRecoveryKey"),
                           message: String(localized: replaced ? "settings.keyBackup.oldKeyWarningBody" : "settings.keyBackup.storeKeyWarning"))
            Text(recoveryKey)
                .font(.system(size: WZ.FontSize.lg, design: .monospaced))
                .lineSpacing(WZ.Space.space2)
                .foregroundStyle(theme.textPrimary)
                .textSelection(.enabled)
                .multilineTextAlignment(.center)
                .padding(WZ.Space.space6)
                .frame(maxWidth: .infinity)
                .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
            HStack(spacing: WZ.Space.space4) {
                Button {
                    UIPasteboard.general.string = recoveryKey
                    saved = true
                } label: {
                    Label(String(localized: "common.copy"), image: "ph-copy-regular").frame(maxWidth: .infinity)
                }
                .buttonStyle(SecondaryButtonStyle())
                ShareLink(item: recoveryKey) {
                    Label(String(localized: "common.download"), image: "ph-download-simple-regular").frame(maxWidth: .infinity)
                }
                .buttonStyle(SecondaryButtonStyle())
                .simultaneousGesture(TapGesture().onEnded { saved = true })
            }
            Spacer(minLength: WZ.Space.space6)
            Button(String(localized: "settings.keyBackup.savedConfirmButton"), action: onDone)
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!saved)
        }
    }
}

struct EncryptionHero: View {
    let icon: String
    let title: String
    let message: String
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space4) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.xl))
                .foregroundStyle(theme.control)
                .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                .background(theme.fill, in: Circle())
                .padding(.bottom, WZ.Space.space2)
            Text(title)
                .font(.wizard(WZ.FontSize.xxl, .bold))
                .foregroundStyle(theme.textPrimary)
                .multilineTextAlignment(.center)
            Text(message)
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textMuted)
                .multilineTextAlignment(.center)
        }
    }
}

struct EncryptionSetupScreen: View {
    @ObservedObject var model: EncryptionSetupModel
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @AppStorage(EncryptionSetupScreen.skippedKey) private var skippedDevice = ""
    @State private var hasOtherVerifiedSession = false
    @State private var verification: VerificationModel?
    @State private var showRecoveryKeyEntry = false
    @State private var confirmReset = false
    @State private var confirmSkip = false

    static let skippedKey = "verifySkippedDevice"

    private var hasRecoveryKey: Bool {
        session.encryption?.recovery == "enabled" || session.encryption?.recovery == "incomplete"
    }

    private var verifying: Bool { model.recoveryKey == nil && !session.needsEncryptionSetup }

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                ScrollView {
                    VStack(spacing: WZ.Space.space6) {
                        if let key = model.recoveryKey {
                            RecoveryKeyView(recoveryKey: key) { model.recoveryKey = nil }
                                .padding(.top, WZ.Space.space6)
                        } else if session.needsEncryptionSetup {
                            Spacer(minLength: WZ.Space.space6)
                            EncryptionHero(icon: "ph-lock-regular",
                                           title: String(localized: "verification.session.setupTitle"),
                                           message: String(localized: "verification.session.setupBody"))
                            Spacer(minLength: WZ.Space.space6)
                            primaryButton("verification.session.setupButton") { model.run(session) }
                        } else {
                            verify
                        }
                        if let error = model.error { StatusText(text: error) }
                    }
                    .padding(.horizontal, WZ.Space.space7)
                    .padding(.bottom, WZ.Space.space6)
                    .frame(maxWidth: 480)
                    .frame(maxWidth: .infinity, minHeight: proxy.size.height)
                }
            }
            .background(theme.bgPrimary.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if verifying {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { confirmSkip = true } label: { Image("ph-x-regular") }
                            .accessibilityLabel(String(localized: "verification.session.skip"))
                            .disabled(model.busy)
                            .confirmationDialog(String(localized: "verification.session.skipConfirmTitle"), isPresented: $confirmSkip, titleVisibility: .visible) {
                                Button(String(localized: "verification.session.skipConfirm"), role: .destructive) {
                                    skippedDevice = session.deviceId ?? ""
                                }
                            } message: {
                                Text(String(localized: "verification.session.skipConfirmBody"))
                            }
                    }
                }
                if model.recoveryKey == nil {
                    ToolbarItem(placement: .primaryAction) {
                        Button(String(localized: "settings.account.logout")) { Task { await session.logout() } }
                            .disabled(model.busy)
                    }
                }
            }
        }
        .modifier(EncryptionSetupPrompts(model: model))
        .interactiveDismissDisabled()
        .task(id: session.needsVerification) {
            guard session.needsVerification,
                  let devices = try? await session.requireClient.devices() else { return }
            hasOtherVerifiedSession = devices.contains { !$0.isCurrent && $0.crossSignedByOwner }
        }
        .sheet(isPresented: $showRecoveryKeyEntry) { RecoveryKeyEntrySheet() }
        .sheet(item: $verification) { VerificationSheet(model: $0) }
    }

    @ViewBuilder
    private var verify: some View {
        let cannotVerify = !hasOtherVerifiedSession && !hasRecoveryKey
        Spacer(minLength: WZ.Space.space6)
        EncryptionHero(icon: "ph-shield-check-regular",
                       title: String(localized: "verification.session.title"),
                       message: String(localized: cannotVerify ? "verification.session.noWayToVerify" : "verification.session.body"))
        Spacer(minLength: WZ.Space.space6)
        VStack(spacing: WZ.Space.space4) {
            if cannotVerify {
                primaryButton("verification.session.resetAndSetUp") { model.run(session) }
            } else {
                if hasOtherVerifiedSession {
                    primaryButton("verification.session.useOtherDevice", icon: "ph-devices-regular") {
                        verification = VerificationModel(.ownDevice)
                    }
                }
                if hasRecoveryKey {
                    if hasOtherVerifiedSession {
                        recoveryKeyButton.buttonStyle(SecondaryButtonStyle())
                    } else {
                        recoveryKeyButton.buttonStyle(PrimaryButtonStyle())
                    }
                }
                Button(String(localized: "verification.session.reset")) { confirmReset = true }
                    .font(.wizard(WZ.FontSize.md, .medium))
                    .foregroundStyle(theme.danger)
                    .padding(.top, WZ.Space.space3)
                    .disabled(model.busy)
                    .confirmationDialog(String(localized: "verification.setupOverwritesTitle"), isPresented: $confirmReset, titleVisibility: .visible) {
                        Button(String(localized: "settings.encryption.resetButton"), role: .destructive) { model.run(session) }
                    } message: {
                        Text(String(localized: "verification.setupOverwritesConfirm"))
                    }
            }
        }
    }

    private var recoveryKeyButton: some View {
        Button {
            showRecoveryKeyEntry = true
        } label: {
            Label(String(localized: "verification.session.useRecoveryKey"), image: "ph-key-regular")
        }
        .disabled(model.busy)
    }

    private func primaryButton(_ title: String, icon: String? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                if model.busy {
                    ProgressView().tint(theme.textOnAccent)
                } else if let icon {
                    Image(icon)
                }
                Text(String(localized: String.LocalizationValue(title)))
            }
        }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(model.busy)
    }
}

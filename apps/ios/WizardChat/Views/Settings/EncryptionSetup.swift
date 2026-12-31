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
    /// The setup page is showing the steps to a new key
    @Published private(set) var makingKey = false
    /// The account already has encryption the user may still want to keep
    @Published private(set) var existing = false
    private(set) var replacing = false
    private var cancelled = false

    /// Makes the account's keys, or only a new recovery key if the last one was never saved.
    /// Existing encryption is only replaced with `replace`.
    func makeKey(_ session: MatrixSession, replace: Bool = false) {
        guard !busy else { return }
        makingKey = true
        replacing = replace
        existing = false
        busy = true
        error = nil
        Task {
            do {
                let client = try session.requireClient
                guard let hasIdentity = await session.hasEncryptionIdentity() else {
                    throw WizardError(code: "connection", message: String(localized: "common.connectionFailed"))
                }
                let status = try await client.encryptionStatus()
                if !replace, hasIdentity {
                    if status.deviceVerified, session.setupStage == .key || status.recovery == "disabled" {
                        recoveryKey = status.recovery == "disabled" ? try await session.enableRecovery() : try await session.resetRecoveryKey()
                    } else {
                        makingKey = false
                        session.checkIdentity()
                    }
                    busy = false
                    return
                }
                var hadEncryption = hasIdentity || status.recovery != "disabled"
                if !hadEncryption { hadEncryption = try await client.keyBackupExistsOnServer() }
                if hadEncryption, !replace {
                    existing = true
                    busy = false
                    return
                }
                if !hadEncryption, let news = WhatsNew.latest() { WhatsNew.markSeen(news) }
                if session.setupStage != nil { session.setSetupStage(.key) }
                run(session)
            } catch {
                self.error = L10n.format("common.error", error.localizedDescription)
                busy = false
            }
        }
    }

    func finish(_ session: MatrixSession) {
        if session.setupStage != nil { session.setSetupStage(.settings) }
        stop()
    }

    func stop() {
        recoveryKey = nil
        makingKey = false
        error = nil
    }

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
            } catch let failure as WizardError where failure.code == "invalidCredentials" {
                self.error = String(localized: "auth.errors.credentials")
            } catch where !cancelled {
                self.error = L10n.format("common.error", error.localizedDescription)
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

    private var server: String { session.userId?.split(separator: ":", maxSplits: 1).last.map(String.init) ?? "" }

    func body(content: Content) -> some View {
        content
            .alert(String(localized: "setup.passwordTitle"), isPresented: $model.askPassword) {
                SecureField(String(localized: "auth.password"), text: $model.password)
                Button(String(localized: "common.confirm")) { model.run(session, password: model.password) }
                Button(String(localized: "common.cancel"), role: .cancel) { model.password = "" }
            } message: {
                Text(L10n.format("setup.passwordText", server))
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
    @State private var saved = false

    var body: some View {
        VStack(spacing: WZ.Space.space6) {
            EncryptionHero(icon: "ph-key-regular",
                           title: String(localized: replaced ? "settings.keyBackup.newRecoveryKeyGenerated" : "settings.keyBackup.yourRecoveryKey"),
                           message: String(localized: replaced ? "settings.keyBackup.oldKeyWarningBody" : "settings.keyBackup.storeKeyWarning"))
            RecoveryKeyBox(recoveryKey: recoveryKey, saved: $saved)
            Spacer(minLength: WZ.Space.space6)
            Button(String(localized: "settings.keyBackup.savedConfirmButton"), action: onDone)
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!saved)
        }
    }
}

struct RecoveryKeyBox: View {
    let recoveryKey: String
    @Binding var saved: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space6) {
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

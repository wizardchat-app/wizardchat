import SwiftUI
import WizardChatCore

/// Asks for the account's email address, then for the new password once the emailed link was opened
struct ResetPasswordView: View {
    let server: String
    let onDone: () -> Void
    @Environment(\.theme) private var theme
    @State private var secret = MatrixSession.newClientSecret()
    @State private var sid: String?
    @State private var attempt = 0
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var errorMessage: String?

    var body: some View {
        if sid == nil { emailPage } else { passwordPage }
    }

    private var emailPage: some View {
        SetupPage(step: 0, title: String(localized: "auth.resetTitle"), text: String(localized: "auth.resetEmailPrompt")) {
            TextField("", text: $email, prompt: Text(String(localized: "auth.emailPlaceholder")).foregroundColor(theme.textMuted))
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .wizardField()
                .onSubmit { sendLink() }
            if let errorMessage { SetupError(text: errorMessage) }
        } actions: {
            Button(String(localized: "auth.resetSendCode")) { sendLink() }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy || email.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    private var passwordPage: some View {
        SetupPage(step: 0, title: String(localized: "auth.resetComplete"), text: String(localized: "auth.resetLinkSent")) {
            VStack(alignment: .leading, spacing: WZ.Space.space3) {
                SecureField("", text: $password, prompt: Text(String(localized: "auth.password")).foregroundColor(theme.textMuted))
                    .textContentType(.newPassword)
                    .wizardField()
                    .onSubmit { savePassword() }
                if !password.isEmpty, password.count < LoginView.minPasswordLength {
                    Text(String(localized: "auth.passwordTooShort"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.error)
                }
            }
            if let errorMessage { SetupError(text: errorMessage) }
        } actions: {
            Button(String(localized: "auth.resetComplete")) { savePassword() }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy || password.count < LoginView.minPasswordLength)
        }
    }

    private func sendLink() {
        let address = email.trimmingCharacters(in: .whitespaces)
        guard !address.isEmpty else { return }
        attempt += 1
        run("M_UNRECOGNIZED", "auth.resetNotSupported") {
            sid = try await WizardClient.requestPasswordReset(server: server, email: address, secret: secret, attempt: attempt)
        }
    }

    private func savePassword() {
        guard let sid, password.count >= LoginView.minPasswordLength else { return }
        run("M_UNAUTHORIZED", "auth.resetClickLinkFirst") {
            try await WizardClient.resetPassword(server: server, newPassword: password, secret: secret, sid: sid, logoutDevices: true)
            onDone()
        }
    }

    private func run(_ errcode: String, _ explanation: String.LocalizationValue, _ action: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true
        errorMessage = nil
        Task {
            defer { busy = false }
            do {
                try await action()
            } catch let error as WizardError where error.errcode == errcode {
                errorMessage = String(localized: explanation)
            } catch {
                errorMessage = L10n.format("common.error", error.localizedDescription)
            }
        }
    }
}

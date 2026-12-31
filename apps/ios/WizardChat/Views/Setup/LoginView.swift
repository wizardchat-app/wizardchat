import AuthenticationServices
import WizardChatCore
import SwiftUI

/// Sign in or create an account. It asks the server what it supports first and only offers
/// that: the server's own page (OIDC), a password form, or single sign-on.
struct LoginView: View {
    enum Mode { case login, register }

    let mode: Mode
    @Binding var server: String
    @Binding var username: String
    let passwordWasReset: Bool
    let onSwitch: () -> Void
    let onForgotPassword: (String) -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    @Environment(\.theme) private var theme

    private enum UsernameState { case idle, checking, available, taken, reserved, invalid }

    static let minPasswordLength = 8
    private static let serverListURL = URL(string: "https://servers.joinmatrix.org")!
    private static let localpartCharacters = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789._=-/+")

    @State private var info: ServerInfo?
    @State private var registration: RegistrationInfo?
    @State private var registrationRateLimited = false
    @State private var unreachable = false
    @State private var checking = false
    @State private var password = ""
    @State private var usernameState = UsernameState.idle
    @State private var busy = false
    @State private var errorMessage: String?
    @State private var showQrSignIn = false
    @FocusState private var typing: Bool

    private var address: String { server.trimmingCharacters(in: .whitespaces) }

    private var serverName: String {
        let url = address.contains("://") ? address : "https://\(address)"
        return URL(string: url)?.host ?? ""
    }

    private var registersWithPassword: Bool { info?.oauth == false && registration?.enabled == true }

    var body: some View {
        SetupPage(step: 0, title: String(localized: mode == .login ? "auth.login" : "setup.registerTitle")) {
            VStack(alignment: .leading, spacing: WZ.Space.space5) {
                ServerField(server: $server)
                if mode == .register {
                    Link(String(localized: "auth.whichServer"), destination: Self.serverListURL)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.linkColor)
                }
                if checking {
                    SetupWaiting(text: String(localized: "auth.checkingServer"))
                        .padding(.top, WZ.Space.space4)
                } else if unreachable {
                    SetupError(text: String(localized: "auth.serverUnreachable"))
                } else if let info {
                    if mode == .login { loginFields(info) } else { registerFields(info) }
                }
                if let errorMessage {
                    SetupError(text: errorMessage)
                } else if passwordWasReset, mode == .login {
                    Text(String(localized: "auth.resetSuccess"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.success)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                }
            }
            .disabled(busy)
        } actions: {
            if let info, !checking {
                if mode == .login { loginActions(info) } else { registerActions(info) }
            }
            // Leaves room for the fields above the keyboard
            if !typing { switchMode }
        }
        .task(id: address) { await discover() }
        .task(id: "\(address)|\(username)|\(registration?.enabled == true)") {
            await checkUsername()
        }
        .sheet(isPresented: $showQrSignIn) {
            if let info { QrSignInSheet(server: info.homeserverUrl) }
        }
    }

    // MARK: Sections

    @ViewBuilder
    private func loginFields(_ info: ServerInfo) -> some View {
        if info.password, !info.oauth {
            usernameField
            passwordField(submit: { Task { await logInWithPassword() } })
            Button(String(localized: "auth.forgotPassword")) { onForgotPassword(info.homeserverUrl) }
                .font(.wizard(WZ.FontSize.sm))
        }
        if !info.oauth { ssoButtons(info, afterPassword: info.password) }
        if !info.oauth && !info.password && info.sso.isEmpty {
            note(String(localized: "auth.noLoginMethod"))
        }
    }

    @ViewBuilder
    private func loginActions(_ info: ServerInfo) -> some View {
        if info.oauth {
            Button(L10n.format("setup.continueOn", serverName)) { Task { await signInWithBrowser() } }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy)
            if info.qrLogin {
                Button { showQrSignIn = true } label: {
                    Label(String(localized: "auth.qr.signInTitle"), image: "ph-qr-code-regular")
                }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(busy)
            }
        } else if info.password {
            Button(String(localized: "auth.login")) { Task { await logInWithPassword() } }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy || username.isEmpty || password.isEmpty)
        }
    }

    @ViewBuilder
    private func registerFields(_ info: ServerInfo) -> some View {
        if registersWithPassword {
            usernameField
            if let hint = usernameHint {
                Text(hint)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(usernameError ? theme.error : theme.textMuted)
            }
            passwordField(submit: { Task { await register() } })
            if !password.isEmpty && password.count < Self.minPasswordLength {
                Text(String(localized: "auth.passwordTooShort"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.error)
            }
        }
        if !info.oauth {
            ssoButtons(info, afterPassword: registersWithPassword)
        }
        if !info.oauth && !registersWithPassword && info.sso.isEmpty {
            note(registrationRateLimited
                ? String(localized: "auth.registrationRateLimited")
                : String(localized: "auth.registrationUnavailable"))
        }
    }

    @ViewBuilder
    private func registerActions(_ info: ServerInfo) -> some View {
        if info.oauth {
            Button(L10n.format("setup.continueOn", serverName)) { Task { await signInWithBrowser(createAccount: true) } }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy)
        } else if registersWithPassword {
            Button(String(localized: "auth.registerSubmit")) { Task { await register() } }
                .buttonStyle(PrimaryButtonStyle(loading: busy))
                .disabled(busy || !canRegister)
        }
    }

    @ViewBuilder
    private func ssoButtons(_ info: ServerInfo, afterPassword: Bool) -> some View {
        if !info.sso.isEmpty {
            if afterPassword {
                LineDivider(text: String(localized: "common.or"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            ForEach(info.sso, id: \.self) { provider in
                Button(provider.id == nil
                    ? String(localized: "common.continueWithSso")
                    : L10n.format("auth.continueWithIdp", provider.name)) {
                    Task { await signInWithBrowser(sso: provider) }
                }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(busy)
            }
        }
    }

    private var usernameField: some View {
        TextField("", text: $username, prompt: Text(String(localized: "auth.username")).foregroundColor(theme.textMuted))
            .focused($typing)
            .textContentType(.username)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .wizardField()
    }

    private func passwordField(submit: @escaping () -> Void) -> some View {
        SecureField("", text: $password, prompt: Text(String(localized: "auth.password")).foregroundColor(theme.textMuted))
            .focused($typing)
            .textContentType(mode == .login ? .password : .newPassword)
            .wizardField()
            .onSubmit(submit)
    }

    private var switchMode: some View {
        HStack(spacing: WZ.Space.space2) {
            Text(String(localized: mode == .login ? "auth.noAccount" : "auth.haveAccount"))
                .foregroundStyle(theme.textMuted)
            Button(String(localized: mode == .login ? "auth.registerSubmit" : "auth.login"), action: onSwitch)
                .disabled(busy)
        }
        .font(.wizard(WZ.FontSize.sm))
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(theme.textMuted)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
    }

    // MARK: Username check (registration)

    private var fullId: String { "@\(username):\(serverName)" }

    private var usernameError: Bool {
        usernameState == .taken || usernameState == .reserved || usernameState == .invalid
    }

    private var usernameHint: String? {
        guard !username.isEmpty, !serverName.isEmpty else { return nil }
        switch usernameState {
        case .taken: return String(localized: "auth.usernameTaken")
        case .reserved: return String(localized: "auth.usernameReserved")
        case .invalid: return String(localized: "auth.usernameInvalidChars")
        case .available: return L10n.format("auth.usernameAvailable", fullId)
        case .checking: return L10n.format("auth.usernameChecking", fullId)
        case .idle: return L10n.format("auth.usernameHint", fullId)
        }
    }

    private var canRegister: Bool {
        !username.isEmpty && password.count >= Self.minPasswordLength && !usernameError && usernameState != .checking
    }

    private func checkUsername() async {
        guard mode == .register, !username.isEmpty, registration?.enabled == true else {
            usernameState = .idle
            return
        }
        guard username.unicodeScalars.allSatisfy(Self.localpartCharacters.contains) else {
            usernameState = .invalid
            return
        }
        usernameState = .checking
        try? await Task.sleep(for: .milliseconds(500))
        guard !Task.isCancelled else { return }
        do {
            let available = try await WizardClient.usernameAvailable(server: address, username: username)
            guard !Task.isCancelled else { return }
            usernameState = available ? .available : .taken
        } catch let error as WizardError {
            guard !Task.isCancelled else { return }
            switch error.errcode ?? "" {
            case "M_USER_IN_USE": usernameState = .taken
            case "M_INVALID_USERNAME": usernameState = .invalid
            case "M_EXCLUSIVE": usernameState = .reserved
            default: usernameState = .idle
            }
        } catch {
            if !Task.isCancelled { usernameState = .idle }
        }
    }

    // MARK: Actions

    private func discover() async {
        info = nil
        registration = nil
        registrationRateLimited = false
        unreachable = false
        errorMessage = nil
        guard !serverName.isEmpty else { return }
        checking = true
        defer { checking = false }
        // Wait until typing stops
        try? await Task.sleep(for: .milliseconds(400))
        guard !Task.isCancelled else { return }
        do {
            let discovered = try await session.discover(address)
            guard !Task.isCancelled else { return }
            do {
                registration = try await WizardClient.registrationInfo(server: discovered.homeserverUrl)
            } catch let error as WizardError {
                registrationRateLimited = error.errcode == "M_LIMIT_EXCEEDED"
            } catch {}
            guard !Task.isCancelled else { return }
            info = discovered
        } catch {
            if !Task.isCancelled { unreachable = true }
        }
    }

    private func signInWithBrowser(sso: IdentityProvider? = nil, createAccount: Bool = false) async {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            let url = try await session.startBrowserLogin(server: address, sso: sso, createAccount: createAccount)
            let callbackUrl = try await webAuthenticationSession.authenticate(
                using: url,
                callback: .customScheme(MatrixSession.callbackScheme),
                preferredBrowserSession: .shared,
                additionalHeaderFields: ["X-Element-User-Agent": DeviceModel.userAgent]
            )
            try await session.finishBrowserLogin(callbackUrl: callbackUrl)
        } catch ASWebAuthenticationSessionError.canceledLogin {
            await session.cancelBrowserLogin()
        } catch {
            await session.cancelBrowserLogin()
            errorMessage = message(for: error)
        }
    }

    private func logInWithPassword() async {
        guard !username.isEmpty, !password.isEmpty else {
            errorMessage = String(localized: "auth.fillAllFields")
            return
        }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            try await session.login(server: address, username: username, password: password)
        } catch {
            errorMessage = message(for: error)
        }
    }

    private func register() async {
        guard canRegister else { return }
        // Only flows without extra steps (dummy, terms) can be completed here
        let flows = registration?.flows ?? []
        let supported: (String) -> Bool = { $0 == "m.login.dummy" || $0 == "m.login.terms" }
        if !flows.isEmpty && !flows.contains(where: { $0.allSatisfy(supported) }) {
            let names = flows.map { $0.joined(separator: " -> ") }.joined(separator: ", ")
            errorMessage = L10n.format("auth.additionalVerification", names)
            return
        }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            try await session.register(server: address, username: username, password: password)
        } catch let error as WizardError {
            switch error.errcode ?? "" {
            case "M_USER_IN_USE": errorMessage = String(localized: "auth.usernameTaken")
            case "M_INVALID_USERNAME": errorMessage = String(localized: "auth.invalidUsername")
            case "M_EXCLUSIVE": errorMessage = String(localized: "auth.usernameReserved")
            case "M_WEAK_PASSWORD": errorMessage = L10n.format("auth.weakPassword", error.message)
            default: errorMessage = L10n.format("common.error", error.message)
            }
        } catch {
            errorMessage = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func message(for error: Error) -> String {
        if let error = error as? WizardError {
            switch error.code {
            case "invalidCredentials": return String(localized: "auth.errors.credentials")
            case "homeserver": return L10n.format("auth.errors.homeserver", address)
            default: return L10n.format("common.error", error.message)
            }
        }
        if let error = error as? LocalizedError, let description = error.errorDescription {
            return description
        }
        return L10n.format("common.error", "\(error)")
    }
}

import SwiftUI

/// The first page without an account, or when adding another one
struct WelcomeView: View {
    var onCancel: (() -> Void)?
    @Environment(\.theme) private var theme
    @State private var path: [Page] = []
    @State private var server = ServerField.suggestions[0]
    @State private var username = ""
    @State private var passwordWasReset = false

    private enum Page: Hashable {
        case login, register
        case resetPassword(server: String)
    }

    var body: some View {
        NavigationStack(path: $path) {
            welcome
                .navigationDestination(for: Page.self) { page in
                    switch page {
                    case .login: signIn(.login)
                    case .register: signIn(.register)
                    case .resetPassword(let server):
                        ResetPasswordView(server: server) {
                            passwordWasReset = true
                            path = [.login]
                        }
                    }
                }
        }
        .tint(theme.control)
    }

    private func signIn(_ mode: LoginView.Mode) -> some View {
        LoginView(mode: mode, server: $server, username: $username, passwordWasReset: passwordWasReset,
                  onSwitch: { path = [mode == .login ? .register : .login] },
                  onForgotPassword: { path.append(.resetPassword(server: $0)) })
    }

    private var welcome: some View {
        VStack(spacing: WZ.Space.space5) {
            Spacer()
            WizardLogo(size: WZ.SizeAvatar.xxl)
            Text(String(localized: "auth.title"))
                .font(.wizard(WZ.FontSize.display, .bold))
                .foregroundStyle(theme.textPrimary)
                .accessibilityAddTraits(.isHeader)
            Text(String(localized: "auth.tagline"))
                .font(.wizard(WZ.FontSize.lg))
                .foregroundStyle(theme.textMuted)
            Spacer()
            Button(String(localized: "auth.registerSubmit")) { path = [.register] }
                .buttonStyle(PrimaryButtonStyle())
            Button(String(localized: "auth.login")) { path = [.login] }
                .buttonStyle(SecondaryButtonStyle())
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, WZ.Space.space7)
        .padding(.vertical, WZ.Space.space5)
        .setupWidth()
        .background(theme.bgPrimary.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let onCancel {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel"), action: onCancel)
                }
            }
        }
    }
}

/// Free text with a menu of well-known account providers
struct ServerField: View {
    @Binding var server: String
    @Environment(\.theme) private var theme

    static let suggestions = ["matrix.org", "mozilla.org", "unredacted.org"]

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space3) {
            Text(String(localized: "setup.server"))
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textMuted)
                .accessibilityHidden(true)
            HStack(spacing: WZ.Space.space3) {
                TextField("", text: $server, prompt: Text(String(localized: "auth.serverUrl")).foregroundColor(theme.textMuted))
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .accessibilityLabel(String(localized: "setup.server"))
                Menu {
                    ForEach(Self.suggestions, id: \.self) { name in
                        Button(name) { server = name }
                    }
                } label: {
                    Image("ph-caret-down-regular")
                        .font(.system(size: WZ.SizeIcon.sm))
                        .foregroundStyle(theme.textMuted)
                        .frame(width: WZ.Size.touchTarget, height: WZ.Size.touchTarget)
                        .contentShape(Rectangle())
                }
                .padding(.trailing, -WZ.Space.space5)
                .accessibilityLabel(String(localized: "setup.showServers"))
            }
            .wizardField()
        }
    }
}

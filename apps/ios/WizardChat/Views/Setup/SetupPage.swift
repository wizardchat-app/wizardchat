import SwiftUI

extension EnvironmentValues {
    /// Setting up encryption again over an open app, which has no settings step
    @Entry var setupOverApp = false
}

/// One page of signing in and setting up: a title, the content, and the buttons at the bottom
struct SetupPage<Content: View, Actions: View>: View {
    let step: Int
    var icon: String?
    let title: String
    var text: String?
    @ViewBuilder let content: () -> Content
    @ViewBuilder let actions: () -> Actions
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            GeometryReader { proxy in
                ScrollView {
                    VStack(spacing: WZ.Space.space7) {
                        header
                        content()
                    }
                    .padding(.horizontal, WZ.Space.space7)
                    .padding(.vertical, WZ.Space.space6)
                    .setupWidth()
                    .frame(minHeight: icon == nil ? nil : proxy.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
                .scrollDismissesKeyboard(.interactively)
            }
            VStack(spacing: WZ.Space.space5) { actions() }
                .padding(.horizontal, WZ.Space.space7)
                .padding(.vertical, WZ.Space.space5)
                .setupWidth()
        }
        .font(.wizard(WZ.FontSize.md))
        .foregroundStyle(theme.textPrimary)
        .tint(theme.control)
        .background(theme.bgPrimary.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { SetupProgress(step: step) }
        }
    }

    private var header: some View {
        VStack(spacing: WZ.Space.space4) {
            if let icon {
                Image(icon)
                    .font(.system(size: WZ.SizeIcon.xl))
                    .foregroundStyle(theme.control)
                    .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                    .background(theme.fill, in: Circle())
                    .padding(.bottom, WZ.Space.space2)
                    .accessibilityHidden(true)
            }
            Text(title)
                .font(.wizard(WZ.FontSize.xxl, .bold))
                .accessibilityAddTraits(.isHeader)
            if let text {
                Text(text).foregroundStyle(theme.textMuted)
            }
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
    }
}

extension SetupPage where Actions == EmptyView {
    init(step: Int, icon: String? = nil, title: String, text: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.init(step: step, icon: icon, title: title, text: text, content: content, actions: { EmptyView() })
    }
}

extension View {
    func setupWidth() -> some View {
        frame(maxWidth: WZ.SizeDialog.md).frame(maxWidth: .infinity)
    }
}

private struct SetupProgress: View {
    let step: Int
    @Environment(\.theme) private var theme
    @Environment(\.setupOverApp) private var overApp

    private var labels: [String.LocalizationValue] {
        ["setup.stepAccount", "setup.stepSecure"] + (overApp ? [] : ["setup.stepSettings"])
    }

    var body: some View {
        HStack(spacing: WZ.Space.space2) {
            ForEach(labels.indices, id: \.self) { index in
                Capsule()
                    .fill(index <= step ? theme.accent : theme.bgActive)
                    .frame(width: WZ.Space.space9, height: WZ.Space.space2)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(String(localized: labels[step]))
        .accessibilityValue(Text(verbatim: "\(step + 1)/\(labels.count)"))
    }
}

/// A big row that leads to one way of doing the step
struct SetupOption: View {
    let icon: String
    let title: String
    let hint: String
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.lg))
                .foregroundStyle(theme.control)
                .frame(width: WZ.SizeIcon.xl)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                Text(title)
                    .font(.wizard(WZ.FontSize.lg, .medium))
                    .foregroundStyle(theme.textPrimary)
                Text(hint)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(WZ.Space.space6)
        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
        .contentShape(Rectangle())
    }
}

struct SetupWaiting: View {
    let text: String
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            ProgressView()
            Text(text).foregroundStyle(theme.textMuted)
        }
        .frame(maxWidth: .infinity)
    }
}

struct SetupError: View {
    let text: String
    @Environment(\.theme) private var theme

    var body: some View {
        Text(text)
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(theme.error)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
    }
}

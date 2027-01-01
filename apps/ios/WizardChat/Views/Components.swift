import SwiftUI
import WizardChatCore

private struct MediaLoaderKey: EnvironmentKey {
    static let defaultValue: MediaLoader? = nil
}

extension EnvironmentValues {
    var mediaLoader: MediaLoader? {
        get { self[MediaLoaderKey.self] }
        set { self[MediaLoaderKey.self] = newValue }
    }
}

private struct AvatarPlaceholderKey: EnvironmentKey {
    static let defaultValue: PlaceholderAvatar.Style = .hat
}

extension EnvironmentValues {
    var avatarPlaceholder: PlaceholderAvatar.Style {
        get { self[AvatarPlaceholderKey.self] }
        set { self[AvatarPlaceholderKey.self] = newValue }
    }
}

struct AvatarView: View {
    let name: String
    let url: String?
    var id: String? = nil
    var size: CGFloat = WZ.SizeAvatar.md
    var cornerRadius: CGFloat? = nil
    var initial = false
    var presenceOf: String? = nil
    var presenceRing: Color? = nil
    var presenceSize: CGFloat? = nil

    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @Environment(\.avatarPlaceholder) private var placeholder
    @State private var image: UIImage?

    var body: some View {
        // The colour is only for the placeholder; transparent pictures show what's behind them
        let shown = image ?? url.flatMap { mediaLoader?.cachedThumbnail($0) }
        shape
            .fill(shown == nil ? theme.avatarColor(id: id, name: name) : .clear)
            .overlay {
                if let shown {
                    Image(uiImage: shown)
                        .resizable()
                        .scaledToFill()
                } else if initial || placeholder == .letter {
                    Text(PlaceholderAvatar.letter(name))
                        .font(.custom("Roboto-SemiBold", fixedSize: size * 0.4))
                        .foregroundStyle(.white)
                } else {
                    WizardMark()
                        .fill(.white)
                        .frame(width: size * 0.58, height: size * 0.58)
                }
            }
            .clipShape(shape)
            .frame(width: size, height: size)
            .overlay(alignment: .bottomTrailing) {
                if let presenceOf { PresenceBadge(userId: presenceOf, avatarSize: presenceSize ?? size, ring: presenceRing) }
            }
            .task(id: url) {
                guard let url, let mediaLoader else {
                    image = nil
                    return
                }
                image = await mediaLoader.thumbnail(url, size: Int(size * 3))
            }
    }

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: cornerRadius ?? size / 2, style: .continuous)
    }
}

extension RoomSummary {
    /// A DM with a name of its own looks like a room
    var showsPerson: Bool { isDirect && !hasOwnName }
    var avatarId: String { showsPerson ? dmUserId ?? id : id }
}

extension WizardTheme {
    func presenceColor(_ presence: Presence) -> Color {
        switch presence {
        case .online: return presenceOnline
        case .unavailable: return presenceAway
        case .offline: return presenceOffline
        }
    }
}

extension PresenceOverride {
    var label: String {
        switch self {
        case .auto: return String(localized: "presence.auto")
        case .online: return String(localized: "presence.online")
        case .unavailable: return String(localized: "presence.away")
        case .offline: return String(localized: "presence.offline")
        }
    }

    init(_ presence: Presence) {
        switch presence {
        case .online: self = .online
        case .unavailable: self = .unavailable
        case .offline: self = .offline
        }
    }
}

/// Someone's online, away or offline dot on their avatar, when the server shares presence
struct PresenceBadge: View {
    let userId: String
    let avatarSize: CGFloat
    var ring: Color?

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var presence: PresenceStore
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    private var isMe: Bool { userId == session.userId }

    private var state: Presence? {
        guard prefs.showPresenceDots, presence.visible else { return nil }
        return isMe ? session.ownPresence : presence.states[userId]
    }

    var body: some View {
        let dot = min(21, max(9, (avatarSize * 0.36).rounded()))
        ZStack {
            if let state {
                Circle()
                    .fill(theme.presenceColor(state))
                    .overlay(Circle().strokeBorder(ring ?? theme.groupedRow, lineWidth: 2))
                    .frame(width: dot, height: dot)
                    .offset(x: avatarSize >= 64 ? -1 : 1, y: avatarSize >= 64 ? -1 : 1)
                    .accessibilityLabel(PresenceOverride(state).label)
            }
        }
        .task(id: presence.visible && !isMe ? userId : nil) {
            guard presence.visible, !isMe else { return }
            await presence.track(userId)
        }
    }
}

/// The status picker's dot; `auto` is an outlined ring
struct PresenceDot: View {
    let state: PresenceOverride
    var size: CGFloat = 10
    @Environment(\.theme) private var theme

    var body: some View {
        Image(uiImage: Self.image(state, size: size, theme: theme))
    }

    static func image(_ state: PresenceOverride, size: CGFloat, theme: WizardTheme) -> UIImage {
        let color: UIColor
        switch state {
        case .auto: color = .label
        case .online: color = UIColor(theme.presenceOnline)
        case .unavailable: color = UIColor(theme.presenceAway)
        case .offline: color = UIColor(theme.presenceOffline)
        }
        let image = UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { _ in
            let rect = CGRect(x: 0, y: 0, width: size, height: size)
            if state == .auto {
                let path = UIBezierPath(ovalIn: rect.insetBy(dx: 1, dy: 1))
                path.lineWidth = 2
                color.setStroke()
                path.stroke()
            } else {
                color.setFill()
                UIBezierPath(ovalIn: rect).fill()
            }
        }
        return image.withRenderingMode(.alwaysOriginal)
    }
}

/// Your own status: auto, online, away or offline, as in the web's status menu
struct PresenceStatusMenu: View {
    /// Just the dot in a ring, for the profile page's avatar as on the web
    var dotRing: Color?

    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var presence: PresenceStore
    @Environment(\.theme) private var theme
    @State private var explainUnsupported = false

    private var shown: PresenceOverride {
        prefs.presenceOverride == .auto ? PresenceOverride(session.ownPresence) : prefs.presenceOverride
    }

    var body: some View {
        Menu {
            if presence.supported == false {
                Button { explainUnsupported = true } label: {
                    Label(menu: String(localized: "presence.unsupported"), icon: "ph-warning-circle-regular", destructive: true)
                }
                Divider()
            }
            Picker(selection: $prefs.presenceOverride) {
                ForEach(PresenceOverride.allCases, id: \.self) { option in
                    Label { Text(option.label) } icon: { PresenceDot(state: option, size: 12) }
                        .tag(option)
                }
            } label: {
                EmptyView()
            }
            .pickerStyle(.inline)
        } label: {
            if let dotRing {
                PresenceDot(state: shown, size: 20)
                    .padding(5)
                    .background(dotRing, in: Circle())
            } else {
                row
            }
        }
        .accessibilityLabel(String(localized: "presence.changeStatus"))
        .alert(String(localized: "presence.unsupportedTitle"), isPresented: $explainUnsupported) {
            Button(String(localized: "common.ok"), role: .cancel) {}
        } message: {
            Text(L10n.format("presence.unsupportedMessage", serverName))
        }
    }

    private var row: some View {
            HStack(spacing: WZ.Space.space4) {
                PresenceDot(state: shown, size: 12)
                Text(shown.label)
                    .font(.wizard(WZ.FontSize.lg))
                    .foregroundStyle(theme.textPrimary)
                Spacer()
                if prefs.presenceOverride == .auto {
                    Text(PresenceOverride.auto.label)
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textMuted)
                }
                Image("ph-caret-up-down-regular")
                    .font(.system(size: WZ.SizeIcon.xs))
                    .foregroundStyle(theme.textMuted)
            }
            .contentShape(Rectangle())
    }

    private var serverName: String {
        (session.userId ?? "").split(separator: ":").dropFirst().joined(separator: ":")
    }
}

struct WizardLogo: View {
    var size: CGFloat = WZ.SizeAvatar.xl
    @Environment(\.theme) private var theme
    @EnvironmentObject private var prefs: AppPreferences

    /// Theme colours only when the themed app icon is on, so it matches the home screen icon.
    private var colors: [Color] { prefs.themedAppIcon ? theme.logo : WizardTheme.baseLogo }

    static let polygons: [[CGPoint]] = [
        [(0, 280), (100, 320), (200, 270), (100, 230)],
        [(100, 320), (300, 320), (200, 270)],
        [(400, 280), (300, 320), (200, 270), (300, 230)],
        [(100, 230), (200, 270), (230, 80), (200, 70)],
        [(200, 270), (300, 230), (260, 75), (230, 80)],
        [(200, 70), (230, 80), (260, 75), (300, 0)],
    ].map { $0.map { CGPoint(x: $0.0, y: $0.1 + 40) } }

    var body: some View {
        Canvas { context, canvasSize in
            let scale = canvasSize.width / 400
            for (index, points) in Self.polygons.enumerated() {
                var path = Path()
                path.addLines(points.map { CGPoint(x: $0.x * scale, y: $0.y * scale) })
                path.closeSubpath()
                context.fill(path, with: .color(colors[index]))
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel(Text(verbatim: "WizardChat"))
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    var loading = false
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: WZ.Space.space2) {
            if loading { ProgressView().tint(theme.textOnAccent) }
            configuration.label
        }
        .font(.wizard(WZ.FontSize.lg, .semibold))
        .foregroundStyle(theme.textOnAccent)
        .frame(maxWidth: .infinity, minHeight: WZ.Space.space11)
        .background(configuration.isPressed ? theme.accentHover : theme.accent, in: Capsule())
        .opacity(isEnabled || loading ? 1 : 0.4)
        .scaleEffect(configuration.isPressed ? 0.98 : 1)
        .animation(.easeOut(duration: WZ.MotionDuration.fast), value: configuration.isPressed)
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    var destructive = false
    @Environment(\.theme) private var theme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.wizard(WZ.FontSize.lg, .medium))
            .foregroundStyle(destructive ? theme.danger : theme.control)
            .frame(maxWidth: .infinity, minHeight: WZ.Space.space11)
            .background(configuration.isPressed ? theme.bgActive : theme.fill, in: Capsule())
            .opacity(isEnabled ? 1 : 0.4)
    }
}

struct WizardFieldStyle: ViewModifier {
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content
            .font(.wizard(WZ.FontSize.lg))
            .foregroundStyle(theme.textPrimary)
            .padding(.horizontal, WZ.Space.space5)
            .frame(minHeight: WZ.Space.space11)
            .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
    }
}

extension View {
    func wizardField() -> some View { modifier(WizardFieldStyle()) }

    /// Liquid Glass on iOS 26+ for floating controls (HIG: only the functional layer, sparingly);
    /// a thick material before that.
    @ViewBuilder
    func floatingGlass<S: Shape>(in shape: S) -> some View {
        if #available(iOS 26, *) {
            self.glassEffect(.regular, in: shape)
        } else {
            self.background(.thickMaterial, in: shape)
        }
    }
}

extension ToolbarContent {
    @ToolbarContentBuilder
    func glassBackgroundHidden() -> some ToolbarContent {
        if #available(iOS 26, *) {
            self.sharedBackgroundVisibility(.hidden)
        } else {
            self
        }
    }
}

extension WizardTheme {
    var fill: Color { bgHover }
    var groupedBackground: Color { colorScheme == .dark ? bgPrimary : bgSecondary }
    var groupedRow: Color { colorScheme == .dark ? bgSecondary : bgPrimary }
}

struct ThemedForm<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.theme) private var theme

    var body: some View {
        Form { content().listRowBackground(theme.groupedRow) }
            .scrollContentBackground(.hidden)
            .background(theme.groupedBackground.ignoresSafeArea())
    }
}

struct ThemedList<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.theme) private var theme

    var body: some View {
        List { content().listRowBackground(theme.groupedRow) }
            .scrollContentBackground(.hidden)
            .background(theme.groupedBackground.ignoresSafeArea())
    }
}

struct LineDivider: View {
    let text: String
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            line
            Text(text).layoutPriority(1)
            line
        }
    }

    private var line: some View {
        Rectangle().fill(theme.border).frame(height: WZ.Space.space0)
    }
}

struct MentionBadge: View {
    let count: Int
    @Environment(\.theme) private var theme

    var body: some View {
        CountBadge(count: count, color: theme.danger)
    }
}

struct CountBadge: View {
    let count: Int
    let color: Color

    var body: some View {
        Text(count > 99 ? "99+" : "\(count)")
            .font(.wizard(WZ.FontSize.xs, .bold))
            .monospacedDigit()
            .foregroundStyle(.white)
            .padding(.horizontal, count > 9 ? WZ.Space.space2 : 0)
            .frame(minWidth: WZ.Space.space7, minHeight: WZ.Space.space7)
            .background(color, in: Capsule())
    }
}

struct UnreadDot: View {
    var mention = false
    var size: CGFloat = WZ.Space.space4
    @Environment(\.theme) private var theme

    var body: some View {
        Circle().fill(mention ? theme.danger : theme.accent).frame(width: size, height: size)
    }
}

/// An icon with the unread dot at its bottom end, and a gap around the dot that shows whatever is behind
struct IconWithDot<Icon: View>: View {
    let unread: UnreadState
    @ViewBuilder let icon: Icon

    var body: some View {
        icon
            .overlay(alignment: .bottomTrailing) {
                if unread.unread {
                    Circle()
                        .frame(width: WZ.Space.space4 + 2 * WZ.BorderWidth.thick, height: WZ.Space.space4 + 2 * WZ.BorderWidth.thick)
                        .padding([.bottom, .trailing], -WZ.Space.space1 - WZ.BorderWidth.thick)
                        .blendMode(.destinationOut)
                }
            }
            .compositingGroup()
            .overlay(alignment: .bottomTrailing) {
                if unread.unread {
                    UnreadDot(mention: unread.mention).padding([.bottom, .trailing], -WZ.Space.space1)
                }
            }
    }
}

struct UnreadIndicator: View {
    let unread: UnreadState

    var body: some View {
        if unread.mention {
            MentionBadge(count: unread.mentions)
        } else if unread.unread {
            UnreadDot()
        }
    }
}

@MainActor
final class CopyToast: ObservableObject {
    static let shared = CopyToast()
    @Published private(set) var message: String?
    private var hideTask: Task<Void, Never>?

    func show(_ message: String) {
        self.message = message
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        hideTask?.cancel()
        hideTask = Task {
            try? await Task.sleep(for: .seconds(1.6))
            guard !Task.isCancelled else { return }
            self.message = nil
        }
    }
}

@MainActor
func copyToClipboard(_ text: String, message: String = String(localized: "common.copied")) {
    UIPasteboard.general.string = text
    CopyToast.shared.show(message)
}

struct CopyToastView: View {
    @ObservedObject private var toast = CopyToast.shared
    @Environment(\.theme) private var theme

    var body: some View {
        ZStack {
            if let message = toast.message { label(message) }
        }
        .animation(.spring(duration: WZ.MotionDuration.slow), value: toast.message)
        .allowsHitTesting(false)
    }

    private func label(_ message: String) -> some View {
        Label(message, image: "ph-check-circle-fill")
                .font(.wizard(WZ.FontSize.md, .semibold))
                .foregroundStyle(theme.textPrimary)
                .padding(.horizontal, WZ.Space.space6)
                .padding(.vertical, WZ.Space.space4)
                .floatingGlass(in: Capsule())
                .transition(.move(edge: .top).combined(with: .opacity))
                .accessibilityAddTraits(.updatesFrequently)
                .onAppear { UIAccessibility.post(notification: .announcement, argument: message) }
    }
}

struct CopyButton: View {
    let title: LocalizedStringKey
    let image: String
    let value: String
    @State private var copied = false

    var body: some View {
        Button {
            UIPasteboard.general.string = value
            copied = true
            Task {
                try? await Task.sleep(for: .seconds(1.6))
                copied = false
            }
        } label: {
            if copied {
                Label(String(localized: "common.copied"), image: "ph-check-bold")
            } else {
                Label(title, image: image)
            }
        }
        .animation(.easeOut(duration: WZ.MotionDuration.fast), value: copied)
        .sensoryFeedback(.success, trigger: copied) { _, new in new }
    }
}

struct ConnectionBanner: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme

    var body: some View {
        if session.connectionLost {
            HStack(spacing: WZ.Space.space4) {
                ProgressView().controlSize(.small).tint(theme.textOnAccent)
                Text(String(localized: "banner.offline"))
                    .font(.wizard(WZ.FontSize.md, .semibold))
            }
            .foregroundStyle(theme.textOnAccent)
            .padding(.horizontal, WZ.Space.space6)
            .frame(minHeight: WZ.Size.touchTarget)
            .background(theme.warningColor, in: Capsule())
            .accessibilityElement(children: .combine)
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

struct VerificationBanner: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var showVerify = false
    @AppStorage("verificationBannerDismissed") private var dismissed = false

    var body: some View {
        if session.encryption?.deviceVerified == false && !dismissed {
            HStack(spacing: WZ.Space.space5) {
                Image("ph-shield-warning-regular")
                    .font(.system(size: WZ.SizeIcon.lg))
                    .foregroundStyle(theme.danger)
                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                    Text(String(localized: "verification.thisDevice.title"))
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textPrimary)
                    Text(String(localized: "verification.unlockHint"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Button { dismissed = true } label: {
                    Image("ph-x-regular").font(.system(size: WZ.SizeIcon.xs, weight: .bold)).foregroundStyle(theme.textMuted)
                        .frame(width: WZ.Space.space9, height: WZ.Space.space9)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "common.dismiss"))
            }
            .padding(WZ.Space.space5)
            .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
            .contentShape(Rectangle())
            .onTapGesture { showVerify = true }
            .accessibilityAddTraits(.isButton)
            .sheet(isPresented: $showVerify) {
                NavigationStack {
                    SessionsSettings()
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { showVerify = false } }
                        }
                }
            }
        }
    }
}

extension Label where Title == Text, Icon == Image {
    init(menu title: String, icon: String, destructive: Bool = false) {
        self.init { Text(title) } icon: { Image.menuIcon(icon, destructive: destructive) }
    }

    init(menu title: LocalizedStringKey, icon: String, destructive: Bool = false) {
        self.init { Text(title) } icon: { Image.menuIcon(icon, destructive: destructive) }
    }
}

extension Image {
    static func icon(_ name: String) -> Image {
        UIImage(named: name) == nil ? Image(systemName: name) : Image(name)
    }

    static func menuIcon(_ name: String, destructive: Bool = false) -> Image {
        guard let image = UIImage(named: name) ?? UIImage(systemName: name) else { return Image(name) }
        return Image(uiImage: image.withTintColor(destructive ? .systemRed : .label, renderingMode: .alwaysOriginal))
    }
}

/// Builds a row's menu when it opens instead of every time the row appears
struct DeferredMenu<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View { content() }
}

private struct TabTitle: ViewModifier {
    let title: String

    func body(content: Content) -> some View {
        content
            .navigationTitle(title)
            .toolbarTitleDisplayMode(.inlineLarge)
    }
}

extension View {
    func tabTitle(_ title: String) -> some View { modifier(TabTitle(title: title)) }
}

extension View {
    func typeBadge(_ icon: String?, _ weight: PhosphorWeight = .bold, active: Bool = false) -> some View {
        modifier(TypeBadge(icon: icon, weight: weight, active: active))
    }
}

private struct TypeBadge: ViewModifier {
    let icon: String?
    let weight: PhosphorWeight
    let active: Bool
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content.overlay(alignment: .bottomTrailing) {
            if let icon {
                Icon(icon, weight, size: WZ.SizeIcon.xs)
                    .foregroundStyle(active ? theme.success : theme.textMuted)
                    .frame(width: WZ.Space.space7, height: WZ.Space.space7)
                    .background(theme.bgPrimary, in: Circle())
                    .overlay(Circle().stroke(active ? theme.success : theme.border, lineWidth: WZ.BorderWidth.thin))
                    .offset(x: WZ.Space.space2, y: WZ.Space.space2)
            }
        }
    }
}

import SwiftUI
import WizardChatCore

@MainActor
final class LayoutHold: ObservableObject {
    static let shared = LayoutHold()
    @Published private(set) var held: NavigationStyle?
    private var count = 0

    func add() { count += 1 }

    func remove() {
        count = max(0, count - 1)
        if count == 0 { held = nil }
    }

    func change(_ prefs: AppPreferences, to style: NavigationStyle) {
        if count > 0, held == nil { held = prefs.navigation }
        if held == style { held = nil }
        prefs.navigation = style
    }
}

extension View {
    func holdsLayout() -> some View {
        onAppear { LayoutHold.shared.add() }
            .onDisappear { LayoutHold.shared.remove() }
    }
}

private struct PinnedPreview<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @Environment(\.theme) private var theme

    var body: some View {
        content()
            .frame(maxWidth: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 26, style: .continuous)
                    .strokeBorder(theme.border, lineWidth: 1)
            }
            .padding(.horizontal, WZ.Space.space6)
            .padding(.top, WZ.Space.space2)
            .padding(.bottom, WZ.Space.space4)
            .background(theme.groupedBackground)
            .accessibilityHidden(true)
    }
}

struct ChatAppearanceSettings: View {
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @State private var backgroundPicker = ChatBackgroundPicker()

    var body: some View {
        SettingsPage(title: "settings.appearance.chat") {
            ChatBackgroundSection(picker: backgroundPicker)

            SettingsSection(title: "settings.appearance.messages") {
                Picker(String(localized: "settings.appearance.messageLayout"), selection: $prefs.messageLayout) {
                    Text(String(localized: "settings.appearance.modern")).tag(MessageLayout.modern)
                    Text(String(localized: "settings.appearance.classic")).tag(MessageLayout.classic)
                    Text(String(localized: "settings.appearance.compact")).tag(MessageLayout.compact)
                }
                .pickerStyle(.segmented)
                .padding(.vertical, WZ.Space.space3)
                if prefs.messageLayout == .classic {
                    ToggleRow(label: "settings.appearance.alignOwnRight", isOn: $prefs.alignOwnRight)
                }
                textSize
                PickerRow(label: "settings.appearance.density", selection: $prefs.chatDensity,
                          options: [(.compact, "settings.appearance.compact"), (.default, "settings.appearance.densityDefault"), (.spacious, "settings.appearance.densitySpacious")])
                PickerRow(label: "settings.appearance.roleColors", selection: $prefs.roleColors,
                          options: [(.names, "settings.appearance.roleColorsNames"), (.dot, "settings.appearance.roleColorsDot"), (.user, "settings.appearance.roleColorsUser"), (.off, "settings.appearance.roleColorsOff")])
                PickerRow(label: "settings.appearance.avatarPlaceholder", selection: $prefs.avatarPlaceholder,
                          options: [(.hat, "settings.appearance.avatarPlaceholderHat"), (.letter, "settings.appearance.avatarPlaceholderLetter")])
            }

            SettingsSection(title: "settings.appearance.showInChat") {
                ToggleRow(label: "settings.appearance.showJoinLeave", isOn: $prefs.showJoinLeave)
                ToggleRow(label: "settings.appearance.showProfileChanges", isOn: $prefs.showProfileChanges)
                ToggleRow(label: "settings.appearance.largeEmoji", isOn: $prefs.largeEmoji)
                ToggleRow(label: "settings.appearance.prettifyLinks", isOn: $prefs.prettifyLinks)
                ToggleRow(label: "settings.appearance.groupImages", note: "settings.appearance.groupImagesNote",
                          isOn: $prefs.groupImages)
            }

            SettingsSection(note: "settings.appearance.emoticonsToEmojiNote") {
                ToggleRow(label: "settings.appearance.emoticonsToEmoji", isOn: $prefs.emoticonsToEmoji)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            PinnedPreview {
                ChatPreview(showcase: true)
                    .background(ChatBackgroundView())
            }
        }
        .modifier(ChatBackgroundPickers(picker: backgroundPicker))
    }

    private var textSize: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space3) {
            HStack {
                Text(String(localized: "settings.appearance.textSize"))
                    .font(.wizard(WZ.FontSize.lg))
                    .foregroundStyle(theme.textPrimary)
                Spacer()
                Text(L10n.format("settings.appearance.textSizePx", "\(Int(prefs.chatFontSize))"))
                    .font(.wizard(WZ.FontSize.sm, .medium))
                    .foregroundStyle(theme.textMuted)
            }
            Slider(
                value: Binding(
                    get: { Double(AppPreferences.chatFontSizes.firstIndex(of: prefs.chatFontSize) ?? 2) },
                    set: { prefs.chatFontSize = AppPreferences.chatFontSizes[Int($0.rounded())] }
                ),
                in: 0...Double(AppPreferences.chatFontSizes.count - 1),
                step: 1
            ) {
                Text(String(localized: "settings.appearance.textSize"))
            } minimumValueLabel: {
                Text(verbatim: "A").font(.system(size: 13))
            } maximumValueLabel: {
                Text(verbatim: "A").font(.system(size: 21))
            }
            .tint(theme.accent)
            .foregroundStyle(theme.textSecondary)
            .onTapGesture(count: 2) { prefs.chatFontSize = AppPreferences.defaultChatFontSize }
        }
        .padding(.vertical, WZ.Space.space3)
    }
}

struct AppLayoutSettings: View {
    @EnvironmentObject private var prefs: AppPreferences

    var body: some View {
        SettingsPage(title: "settings.appearance.appLayout") {
            SettingsSection(title: "settings.appearance.navigation") {
                Picker(String(localized: "settings.appearance.navigation"),
                       selection: Binding(get: { prefs.navigation }, set: { LayoutHold.shared.change(prefs, to: $0) })) {
                    Text(String(localized: "settings.appearance.navigationTabs")).tag(NavigationStyle.tabs)
                    Text(String(localized: "settings.appearance.navigationSidebar")).tag(NavigationStyle.sidebar)
                }
                .pickerStyle(.segmented)
                .padding(.vertical, WZ.Space.space3)
                ToggleRow(label: "settings.appearance.openLastChat", isOn: $prefs.opensLastChat)
                ToggleRow(label: "settings.appearance.mergeHomeAndDms", isOn: $prefs.mergeHomeAndDms)
            }

            SettingsSection(title: "settings.appearance.roomList") {
                ToggleRow(label: "settings.appearance.showRoomAvatars", isOn: $prefs.showRoomAvatars)
                ToggleRow(label: "settings.appearance.showSpaceAvatars", isOn: $prefs.showSpaceAvatars)
                ToggleRow(label: "settings.appearance.showLastMessage", isOn: $prefs.showLastMessage)
                ToggleRow(label: "settings.appearance.showPresenceDots", note: "settings.appearance.showPresenceDotsNote",
                          isOn: $prefs.showPresenceDots)
            }
            SettingsSection(note: "settings.appearance.uiDensityNote") {
                PickerRow(label: "settings.appearance.uiDensity", selection: $prefs.uiDensity,
                          options: [(.compact, "settings.appearance.compact"), (.default, "settings.appearance.densityDefault"), (.spacious, "settings.appearance.densitySpacious")])
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            PinnedPreview { AppLayoutPreview() }
        }
    }
}

private struct PreviewRoom: Identifiable {
    let id: String
    let name: String.LocalizationValue
    let message: String.LocalizationValue
    var isDirect = false
}

struct AppLayoutPreview: View {
    /// Shows this layout instead of the current settings
    var layout: SetupLayout?
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme

    private var showsRoomAvatars: Bool { layout?.showRoomAvatars ?? prefs.showRoomAvatars }
    private var mergesDms: Bool { layout?.mergeHomeAndDms ?? prefs.mergeHomeAndDms }
    private var navigation: NavigationStyle { layout?.navigation ?? prefs.navigation }

    private var rooms: [PreviewRoom] {
        var rooms = [PreviewRoom(id: "!tower", name: "settings.appearance.previewRoomTower",
                                 message: "settings.appearance.previewRoomTowerMessage")]
        if mergesDms {
            rooms.append(PreviewRoom(id: "@morgana", name: "settings.appearance.previewRoomMorgana",
                                     message: "settings.appearance.previewRoomMorganaMessage", isDirect: true))
        } else {
            rooms.append(PreviewRoom(id: "!lab", name: "settings.appearance.previewRoomLab",
                                     message: "settings.appearance.previewRoomLabMessage"))
        }
        rooms.append(PreviewRoom(id: "!club", name: "settings.appearance.previewRoomClub",
                                 message: "settings.appearance.previewRoomClubMessage"))
        return rooms
    }

    var body: some View {
        HStack(spacing: WZ.Space.space0) {
            if navigation == .sidebar { rail }
            VStack(spacing: WZ.Space.space0) {
                VStack(spacing: WZ.Space.space0) {
                    ForEach(rooms) { row($0) }
                }
                .padding(.horizontal, WZ.Space.space6)
                .padding(.vertical, WZ.Space.space3)
                .frame(maxHeight: .infinity, alignment: .top)
                if navigation == .tabs {
                    tabBar
                } else if layout != nil {
                    // Setup shows both layouts side by side, at the same height
                    tabBar.hidden()
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .background(theme.bgPrimary)
        .animation(.snappy, value: navigation)
        .animation(.snappy, value: mergesDms)
        .animation(.snappy, value: prefs.uiDensity)
        .animation(.snappy, value: prefs.showLastMessage)
    }

    private func row(_ room: PreviewRoom) -> some View {
        let size = prefs.roomAvatarSize
        let name = String(localized: room.name)
        return HStack(spacing: WZ.Space.space5) {
            if !showsRoomAvatars && !room.isDirect {
                Icon("hash-straight", .bold, size: size * 0.45)
                    .foregroundStyle(theme.textMuted)
                    .frame(width: size, height: size)
            } else {
                AvatarView(name: name, url: nil, id: room.id, size: size, initial: !room.isDirect)
                    .overlay(alignment: .bottomTrailing) {
                        if room.isDirect && prefs.showPresenceDots {
                            let dot = min(21, max(9, (size * 0.36).rounded()))
                            Circle()
                                .fill(theme.presenceColor(.online))
                                .overlay(Circle().strokeBorder(theme.bgPrimary, lineWidth: 2))
                                .frame(width: dot, height: dot)
                                .offset(x: 1, y: 1)
                        }
                    }
            }
            VStack(alignment: .leading, spacing: WZ.Space.space2) {
                Text(name)
                    .font(.wizard(WZ.FontSize.lg))
                    .foregroundStyle(theme.textPrimary)
                if prefs.showLastMessage {
                    Text(String(localized: room.message))
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textMuted)
                }
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space0)
        }
        .padding(.vertical, prefs.roomRowPadding)
    }

    private var tabBar: some View {
        HStack(spacing: WZ.Space.space0) {
            tab("house", "nav.home", selected: true)
            if !mergesDms { tab("chat-circle", "nav.dms") }
            tab("stack", "room.settings.permissions.groups.spaces")
            AvatarView(name: session.displayName ?? session.userId ?? "", url: session.avatarUrl, id: session.userId,
                       size: WZ.SizeIcon.xl)
                .frame(maxWidth: .infinity)
        }
        .padding(.vertical, WZ.Space.space3)
        .padding(.horizontal, WZ.Space.space3)
        .background(theme.bgSecondary, in: Capsule())
        .overlay(Capsule().strokeBorder(theme.border, lineWidth: 1))
        .padding(.horizontal, WZ.Space.space5)
        .padding(.bottom, WZ.Space.space4)
    }

    private func tab(_ icon: String, _ label: String.LocalizationValue, selected: Bool = false) -> some View {
        VStack(spacing: WZ.Space.space1) {
            Icon(icon, selected ? .fill : .regular, size: WZ.SizeIcon.md)
            Text(String(localized: label))
                .font(.wizard(WZ.FontSize.xs, .medium))
                .lineLimit(1)
        }
        .foregroundStyle(selected ? theme.control : theme.textPrimary)
        .frame(maxWidth: .infinity)
    }

    private var rail: some View {
        VStack(spacing: WZ.Space.space4) {
            railIcon("house", selected: true)
            if !mergesDms { railIcon("chat-circle") }
            Capsule().fill(theme.border).frame(width: WZ.Space.space9, height: WZ.BorderWidth.thick)
            AvatarView(name: String(localized: "settings.appearance.previewSpaceArcana"), url: nil, id: "!arcana",
                       size: WZ.SizeAvatar.md, cornerRadius: WZ.Radius.lg, initial: true)
        }
        .padding(.vertical, WZ.Space.space4)
        .frame(width: WZ.SizeAvatar.md + 2 * WZ.Space.space5 + WZ.Space.space2)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(theme.bgSecondary)
        .transition(.move(edge: .leading).combined(with: .opacity))
    }

    private func railIcon(_ icon: String, selected: Bool = false) -> some View {
        Icon(icon, selected ? .fill : .regular, size: WZ.SizeIcon.md)
            .foregroundStyle(selected ? theme.textOnAccent : theme.textPrimary)
            .frame(width: WZ.SizeAvatar.md, height: WZ.SizeAvatar.md)
            .background(selected ? theme.accent : theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg))
    }
}

struct ChatThumbnail: View {
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            bubble(width: 22, color: theme.msgOtherBg)
            bubble(width: 18, color: theme.accent).frame(maxWidth: .infinity, alignment: .trailing)
            bubble(width: 26, color: theme.msgOtherBg)
        }
        .padding(6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.bgPrimary)
    }

    private func bubble(width: CGFloat, color: Color) -> some View {
        Capsule().fill(color).frame(width: width, height: 7)
    }
}

struct AppLayoutThumbnail: View {
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            VStack(alignment: .leading, spacing: WZ.Space.space3) {
                ForEach(0..<4, id: \.self) { index in
                    line(width: index.isMultiple(of: 2) ? 24 : 18)
                }
            }
            .padding(WZ.Space.space3)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            HStack {
                Spacer()
                dot(theme.accent)
                Spacer()
                dot(theme.border)
                Spacer()
                dot(theme.border)
                Spacer()
            }
            .frame(height: 11)
            .background(theme.bgSecondary)
        }
        .background(theme.bgPrimary)
    }

    private func line(width: CGFloat) -> some View {
        HStack(spacing: WZ.Space.space2) {
            Circle().fill(theme.border).frame(width: 6, height: 6)
            Capsule().fill(theme.border).frame(width: width - 6, height: 4)
        }
    }

    private func dot(_ color: Color) -> some View {
        Circle().fill(color).frame(width: 5, height: 5)
    }
}

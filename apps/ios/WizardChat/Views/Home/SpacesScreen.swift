import WizardChatCore
import SwiftUI

struct SpacesScreen: View {
    @ObservedObject var roomList: RoomListModel
    let onCreateSpace: () -> Void
    let onExplore: () -> Void
    var onJoin: (() -> Void)?

    @Environment(\.theme) private var theme
    @State private var search = ""
    @State private var settingsSpace: SpaceSummary?
    @State private var leavingSpace: SpaceSummary?

    private var spaces: [SpaceSummary] {
        guard !search.isEmpty else { return roomList.spaces }
        return roomList.spaces.filter { $0.name.localizedCaseInsensitiveContains(search) }
    }

    private let columns = [GridItem(.adaptive(minimum: 92, maximum: 120), spacing: WZ.Space.space6, alignment: .top)]

    var body: some View {
        grid
        .sheet(item: $settingsSpace) { space in
            SpaceSettingsView(space: space, roomList: roomList)
        }
        .confirmationDialog(
            L10n.format("space.leaveConfirm", leavingSpace?.name ?? ""),
            isPresented: Binding(get: { leavingSpace != nil }, set: { if !$0 { leavingSpace = nil } }),
            titleVisibility: .visible
        ) {
            Button(String(localized: "common.leave"), role: .destructive) {
                if let space = leavingSpace {
                    Task {
                        do {
                            try await roomList.client.leave(roomId: space.id)
                        } catch {
                            CopyToast.shared.show(L10n.format("room.leaveFailed", error.localizedDescription))
                        }
                    }
                }
            }
        }
    }

    private var grid: some View {
        ScrollView {
            LazyVGrid(columns: columns, spacing: WZ.Space.space7) {
                ForEach(spaces) { space in
                    NavigationLink(value: Route.space(space.id)) {
                        SpaceTile(name: space.name, unread: roomList.unreadState(of: .space(space.id))) {
                            AvatarView(name: space.name, url: space.avatarUrl, id: space.id, size: WZ.SizeAvatar.xl, cornerRadius: WZ.Radius.xl, initial: true)
                        }
                    }
                    .buttonStyle(.plain)
                    .contextMenu { spaceMenu(space) }
                }
                if !roomList.isLoaded && search.isEmpty {
                    ForEach(0..<6, id: \.self) { _ in SkeletonTile() }
                }
            }
            .padding(.horizontal, WZ.Space.space6)
            .padding(.top, WZ.Space.space4)
        }
        .background(theme.bgPrimary.ignoresSafeArea())
        .tabTitle(String(localized: "room.settings.permissions.groups.spaces"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: onCreateSpace) { Image("ph-plus-regular") }
                    .accessibilityLabel(String(localized: "space.chooseCreateJoin"))
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(action: onExplore) { Image("ph-compass-regular") }
                    .accessibilityLabel(String(localized: "explore.title"))
            }
        }
        // Under the title: iOS 26 would otherwise put it at the bottom, next to the tab bar.
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: Text(String(localized: "common.search")))
    }

    @ViewBuilder
    private func spaceMenu(_ space: SpaceSummary) -> some View {
        if roomList.rooms(for: .space(space.id)).contains(where: \.canMarkRead) {
            Button { Task { await roomList.markAsRead(roomList.rooms(for: .space(space.id))) } } label: {
                Label(menu: String(localized: "common.markRead"), icon: "ph-envelope-simple-open-regular")
            }
        }
        Button { copyToClipboard("https://matrix.to/#/\(space.id)", message: String(localized: "timeline.linkCopied")) } label: {
            Label(menu: String(localized: "common.copyLink"), icon: "ph-link-simple-regular")
        }
        Button { settingsSpace = space } label: {
            Label(menu: String(localized: "space.settingsTitle"), icon: "ph-gear-regular")
        }
        Divider()
        Button(role: .destructive) { leavingSpace = space } label: {
            Label(menu: String(localized: "space.leave"), icon: "ph-sign-out-regular", destructive: true)
        }
    }
}

private struct SkeletonTile: View {
    @Environment(\.theme) private var theme
    @State private var pulse = false

    var body: some View {
        VStack(spacing: WZ.Space.space4) {
            RoundedRectangle(cornerRadius: WZ.Radius.xl).fill(theme.fill).frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
            Capsule().fill(theme.fill).frame(width: WZ.SizeAvatar.lg, height: WZ.Space.space4)
        }
        .frame(maxWidth: .infinity)
        .opacity(pulse ? 1 : 0.5)
        .animation(.easeInOut(duration: 0.8).repeatForever(), value: pulse)
        .onAppear { pulse = true }
    }
}

private struct SpaceTile<Icon: View>: View {
    let name: String
    let unread: UnreadState
    @ViewBuilder let icon: () -> Icon
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space4) {
            icon()
                .overlay(alignment: .topTrailing) {
                    if unread.mention {
                        MentionBadge(count: unread.mentions)
                            .overlay(Capsule().stroke(theme.bgPrimary, lineWidth: WZ.BorderWidth.thick))
                            .offset(x: WZ.Space.space3, y: -WZ.Space.space2)
                    } else if unread.unread {
                        UnreadDot(size: WZ.Space.space6)
                            .overlay(Circle().stroke(theme.bgPrimary, lineWidth: WZ.BorderWidth.thick))
                            .offset(x: WZ.Space.space2, y: -WZ.Space.space2)
                    }
                }
            Text(name)
                .font(.wizard(WZ.FontSize.sm, .medium))
                .foregroundStyle(theme.textPrimary)
                .multilineTextAlignment(.center)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }
}

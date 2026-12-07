import WizardChatCore
import SwiftUI

struct SpacesScreen: View {
    @ObservedObject var roomList: RoomListModel
    let onCreateSpace: () -> Void
    let onExplore: () -> Void
    var onJoin: (() -> Void)?

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @State private var search = ""
    @State private var settingsSpace: SpaceSummary?
    @State private var leavingSpace: SpaceSummary?
    @AppStorage("spacesSidebar.selected") private var selectedSpaceId = ""
    @State private var railOrder: [String]?
    @State private var dragging: String?
    @State private var dragStart = 0
    @State private var dragTranslation: CGFloat = 0
    @State private var suppressRailTap = false
    @GestureState private var railGestureActive = false
    private let railPitch = WZ.SizeAvatar.md + WZ.Space.space5

    private var railSpaces: [SpaceSummary] {
        guard let railOrder else { return roomList.spaces }
        return railOrder.compactMap { roomList.space(id: $0) }
    }

    private var spaces: [SpaceSummary] {
        guard !search.isEmpty else { return roomList.spaces }
        return roomList.spaces.filter { $0.name.localizedCaseInsensitiveContains(search) }
    }

    private var sidebarSpace: SpaceSummary? {
        guard prefs.spacesSidebar else { return nil }
        return roomList.space(id: selectedSpaceId) ?? roomList.spaces.first
    }

    private let columns = [GridItem(.adaptive(minimum: 92, maximum: 120), spacing: WZ.Space.space6, alignment: .top)]

    var body: some View {
        Group {
            if let space = sidebarSpace {
                HStack(spacing: 0) {
                    rail(selected: space.id)
                    RoomListScreen(roomList: roomList, selection: .space(space.id), onJoin: onJoin, embedded: true)
                        .id(space.id)
                }
                .background(theme.bgPrimary.ignoresSafeArea())
            } else {
                grid
            }
        }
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
                            AvatarView(name: space.name, url: space.avatarUrl, size: WZ.SizeAvatar.xl, cornerRadius: WZ.Radius.xl, initial: true)
                        }
                    }
                    .buttonStyle(.plain)
                    .contextMenu { spaceMenu(space) }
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

    private func rail(selected: String) -> some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: WZ.Space.space5) {
                ForEach(Array(railSpaces.enumerated()), id: \.element.id) { index, space in
                    let isSelected = space.id == selected
                    let lifted = dragging == space.id
                    Button {
                        if !suppressRailTap { selectedSpaceId = space.id }
                    } label: {
                        SpaceRailItem(space: space, unread: roomList.unreadState(of: .space(space.id)), selected: isSelected && !lifted)
                    }
                    .buttonStyle(.plain)
                    .scaleEffect(lifted ? 1.08 : 1)
                    .shadow(color: .black.opacity(lifted ? 0.35 : 0), radius: WZ.Space.space4, y: WZ.Space.space2)
                    .offset(y: lifted ? dragTranslation - CGFloat(index - dragStart) * railPitch : 0)
                    .zIndex(lifted ? 1 : 0)
                    .animation(.easeOut(duration: WZ.MotionDuration.fast), value: lifted)
                    .simultaneousGesture(railDrag(space.id, index: index))
                    .accessibilityLabel(space.name)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .coordinateSpace(.named("spaceRail"))
            .padding(.vertical, WZ.Space.space4)
            .frame(width: WZ.SizeAvatar.md + 2 * WZ.Space.space4)
            .background(theme.bgSecondary, in: RoundedRectangle(cornerRadius: WZ.Radius.xl))
            .padding(.leading, WZ.Space.space4)
            .padding(.vertical, WZ.Space.space2)
        }
        .scrollDisabled(dragging != nil)
        .onChange(of: roomList.spaces.map(\.id)) { _, ids in
            guard dragging == nil, let order = railOrder else { return }
            if order == ids || Set(order) != Set(ids) { railOrder = nil }
        }
        .onChange(of: railGestureActive) { _, active in
            if !active { endRailDrag() }
        }
    }

    private func railDrag(_ id: String, index: Int) -> some Gesture {
        LongPressGesture(minimumDuration: 0.3)
            .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .named("spaceRail")))
            .updating($railGestureActive) { value, active, _ in
                if case .second(true, _) = value { active = true }
            }
            .onChanged { value in
                guard case .second(true, let drag) = value else { return }
                if dragging == nil {
                    suppressRailTap = true
                    railOrder = railSpaces.map(\.id)
                    dragging = id
                    dragStart = index
                    dragTranslation = 0
                }
                guard dragging == id, let drag, var ids = railOrder, let current = ids.firstIndex(of: id) else { return }
                dragTranslation = drag.translation.height
                let target = min(max(dragStart + Int((dragTranslation / railPitch).rounded()), 0), ids.count - 1)
                if target != current {
                    ids.move(fromOffsets: IndexSet(integer: current), toOffset: target > current ? target + 1 : target)
                    withAnimation(.easeOut(duration: WZ.MotionDuration.fast)) { railOrder = ids }
                }
            }
            .onEnded { _ in endRailDrag() }
    }

    private func endRailDrag() {
        guard let id = dragging else { return }
        dragging = nil
        dragTranslation = 0
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { suppressRailTap = false }
        guard let ids = railOrder, let to = ids.firstIndex(of: id), to != dragStart else {
            railOrder = nil
            return
        }
        Task {
            do {
                try await roomList.client.moveSpace(spaceId: id, index: to)
            } catch {
                railOrder = nil
            }
        }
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

private struct SpaceRailItem: View {
    let space: SpaceSummary
    let unread: UnreadState
    let selected: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        AvatarView(name: space.name, url: space.avatarUrl, size: WZ.SizeAvatar.md, cornerRadius: WZ.Radius.lg, initial: true)
            .overlay(alignment: .topTrailing) {
                if unread.mention {
                    MentionBadge(count: unread.mentions)
                        .overlay(Capsule().stroke(theme.bgSecondary, lineWidth: WZ.BorderWidth.thick))
                        .offset(x: WZ.Space.space2, y: -WZ.Space.space2)
                }
            }
            .frame(maxWidth: .infinity)
            .overlay(alignment: .leading) {
                Capsule()
                    .fill(theme.textPrimary)
                    .frame(width: WZ.Space.space2, height: selected ? WZ.Space.space9 : (unread.unread ? WZ.Space.space4 : 0))
            }
            .contentShape(Rectangle())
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

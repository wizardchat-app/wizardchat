import WizardChatCore
import SwiftUI

enum Route: Hashable {
    case room(String)
    case space(String)
    case chat(String)
    case thread(String, String)
    case members(String)
}

struct RoomListScreen: View {
    @ObservedObject var roomList: RoomListModel
    let selection: SidebarSelection
    var onOpenInbox: (() -> Void)?
    var onJoin: (() -> Void)?
    var onExplore: (() -> Void)?
    var embedded = false
    var onSearch: (() -> Void)?

    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.theme) private var theme
    @Environment(\.roomOpener) private var roomOpener
    @EnvironmentObject private var session: MatrixSession
    @State private var search = ""
    @State private var searchActive = false
    @State private var leaving: RoomSummary?
    @State private var settingsRoom: RoomSummary?
    @State private var invitingRoom: RoomSummary?
    @State private var showNewRoom = false
    @State private var showNewMessage = false
    @State private var showSpaceSettings = false
    @State private var showBrowseRooms = false
    @State private var preview: RoomPreviewRequest?
    @State private var reordering = false
    @State private var draggedGroup: String?
    @State private var barWidth: CGFloat = 0
    @State private var showInterfaceSettings = false
    @State private var newSectionFor: String?
    @State private var renaming: RoomSection?
    @State private var deleting: RoomSection?
    @State private var sectionName = ""
    @State private var sectionError: String?
    @State private var collapsed = Set(UserDefaults.standard.stringArray(forKey: "roomList.collapsed") ?? [])

    private var title: String {
        switch selection {
        case .home: return String(localized: "nav.home")
        case .dms: return String(localized: "room.dm.directMessages")
        case .space(let id): return roomList.space(id: id)?.name ?? String(localized: "explore.typeSpace")
        }
    }

    private var spaceId: String? {
        if case .space(let id) = selection { return id }
        return nil
    }

    private var unjoined: [SpaceChild]? { spaceId.flatMap { roomList.unjoined(in: $0) } }

    private var rooms: [RoomSummary] {
        guard roomList.isLoaded else { return [] }
        let rooms = roomList.rooms(for: selection)
        guard !search.isEmpty else { return rooms }
        return rooms.filter { $0.displayName.localizedCaseInsensitiveContains(search) }
    }

    private var groups: [RoomGroup] {
        guard roomList.isLoaded else { return [] }
        let groups = roomList.groups(for: selection)
        guard !search.isEmpty else { return groups }
        return groups.map { RoomGroup(kind: $0.kind, rooms: $0.rooms.filter { $0.displayName.localizedCaseInsensitiveContains(search) }) }
    }

    /// In a space we're in no room of yet, its rooms take the list's place
    private var offersRooms: Bool {
        search.isEmpty && groups.isEmpty && unjoined?.isEmpty == false
    }

    var body: some View {
        List {
            Group {
                if onOpenInbox != nil {
                    VerificationBanner()
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                }
                if let spaceId, roomList.isUpgraded(spaceId) {
                    SpaceUpgradeNotice(spaceId: spaceId)
                        .padding(WZ.Space.space4)
                        .background(theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                }
                if spaceId != nil, search.isEmpty, roomList.isLoaded, !offersRooms,
                   unjoined?.contains(where: { !$0.knocked }) ?? true {
                    BrowseRoomsRow { showBrowseRooms = true }
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                }
                if selection == .home, search.isEmpty, roomList.isLoaded {
                    ActiveNowSection(roomList: roomList)
                    let recent = JumpBackInSection.recent(roomList.joinedRooms)
                    if !recent.isEmpty {
                        JumpBackInSection(rooms: recent)
                    } else if let onJoin, let onExplore {
                        StarterActionsSection(onNewMessage: { showNewMessage = true },
                                              onJoin: onJoin, onExplore: onExplore)
                    }
                }
            }
            .disabled(reordering)
            .opacity(reordering ? 0.4 : 1)
            if !roomList.isLoaded {
                ForEach(0..<8, id: \.self) { _ in
                    SkeletonRow().listRowBackground(Color.clear).listRowSeparator(.hidden)
                }
            } else if offersRooms {
                ForEach(unjoined ?? [], id: \.id) { unjoinedRow($0) }
            } else if rooms.isEmpty, spaceId == nil || unjoined != nil || !search.isEmpty, !search.isEmpty || selection == .dms || groups.isEmpty {
                emptyNote(search.isEmpty ? emptyText : "nav.noMatches", padding: WZ.Space.space9)
            }
            let groups = groups
            if selection == .dms, groups.count == 1, case .rooms = groups[0].kind {
                ForEach(groups[0].rooms) { roomRow($0) }
            } else {
                ForEach(groups) { group in
                    Section {
                        if !isCollapsed(group) || reordering {
                            if case .dms = group.kind, group.rooms.isEmpty, search.isEmpty {
                                emptyNote("nav.noDirectMessagesYet", padding: WZ.Space.space6)
                            }
                            let movable = reordering && isMovable(group)
                            ForEach(group.rooms) { roomRow($0).opacity(reordering && (!movable || draggedGroup ?? group.id != group.id) ? 0.4 : 1) }
                                .onMove(perform: movable ? { moveRooms(group, from: $0, to: $1) } : nil)
                        }
                    } header: {
                        groupHeader(group, in: groups)
                            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 8))
                    }
                }
            }
        }
        .environment(\.editMode, .constant(reordering ? .active : .inactive))
        .background(RowDragObserver(enabled: reordering) { sectionFromEnd in
            let index = sectionFromEnd.map { groups.count - $0 }
            let pressed = index.flatMap { groups.indices.contains($0) && isMovable(groups[$0]) ? groups[$0].id : nil }
            withAnimation(.easeOut(duration: 0.2)) { draggedGroup = pressed }
        })
        .onChange(of: spaceId) { _, _ in
            showSpaceSettings = false
            showBrowseRooms = false
            reordering = false
        }
        .onChange(of: spaceId.flatMap { roomList.space(id: $0)?.replaces } ?? [], initial: true) { _, replaced in keepCollapsed(from: replaced) }
        .listStyle(.plain)
        .listSectionSpacing(0)
        .environment(\.defaultMinListHeaderHeight, 0)
        .scrollContentBackground(.hidden)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { barWidth = $0 }
        .background((embedded ? Color.clear : theme.bgPrimary).ignoresSafeArea())
        .modifier(RootTitle(title: title, isRoot: spaceId == nil, embedded: embedded))
        .navigationBarBackButtonHidden(reordering)
        .toolbar(reordering ? .hidden : .automatic, for: .tabBar)
        // Under the title: iOS 26 would otherwise put it at the bottom, behind the tab island.
        // Typing searches everything, not just this list.
        .overlay {
            if !search.trimmingCharacters(in: .whitespaces).isEmpty {
                GlobalSearchResults(roomList: roomList, query: search)
            } else if searchActive {
                RecentSearchesView(userId: session.userId) { search = $0 }
            }
        }
        .modifier(ListSearch(enabled: !embedded, locked: reordering, text: $search, active: $searchActive) {
            RecentSearches.add(search, for: session.userId)
        })
        .toolbar {
            if embedded {
                ToolbarItem(placement: .topBarLeading) {
                    Text(title)
                        .font(.wizard(WZ.FontSize.xxl, .bold))
                        .foregroundStyle(theme.textPrimary)
                        .lineLimit(1)
                        .frame(maxWidth: max(barWidth - (spaceId == nil ? 150 : 200), WZ.Space.space12), alignment: .leading)
                        .fixedSize()
                        .accessibilityAddTraits(.isHeader)
                }
                .glassBackgroundHidden()
            }
            if reordering {
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.done")) { reordering = false }.fontWeight(.semibold)
                }
            } else {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if spaceId == nil {
                            Button { showNewMessage = true } label: { Label(menu: String(localized: "common.newDm"), icon: "ph-chat-circle-regular") }
                        }
                        if selection != .dms {
                            Button { showNewRoom = true } label: { Label(menu: String(localized: "nav.newRoom"), icon: "ph-hash-straight-regular") }
                            if spaceId != nil {
                                Button { showBrowseRooms = true } label: { Label(menu: String(localized: "space.browseRooms"), icon: "ph-stack-regular") }
                            }
                            if spaceId == nil, let onJoin {
                                Button(action: onJoin) { Label(menu: String(localized: "space.join.title"), icon: "ph-link-simple-regular") }
                            }
                        }
                    } label: {
                        Image("ph-plus-regular")
                    }
                    .accessibilityLabel(String(localized: "nav.new"))
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu { viewOptions } label: { Image("ph-dots-three-regular") }
                        .accessibilityLabel(String(localized: "nav.viewOptions"))
                }
                if let onSearch {
                    if #available(iOS 26, *) {
                        ToolbarSpacer(.fixed, placement: .topBarTrailing)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(action: onSearch) { Image("ph-magnifying-glass-regular") }
                            .accessibilityLabel(String(localized: "common.search"))
                    }
                }
                if spaceId != nil {
                    if #available(iOS 26, *) {
                        ToolbarSpacer(.fixed, placement: .topBarTrailing)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { showSpaceSettings = true } label: { Image("ph-gear-regular") }
                            .accessibilityLabel(String(localized: "space.settingsTitle"))
                    }
                }
                if let onOpenInbox {
                    if #available(iOS 26, *) {
                        ToolbarSpacer(.fixed, placement: .topBarTrailing)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        InboxButton(roomList: roomList, action: onOpenInbox)
                    }
                }
            }
        }
        .sheet(isPresented: $showNewMessage) { UserPickerView(mode: .directMessage) }
        .sheet(isPresented: $showInterfaceSettings) {
            NavigationStack {
                AppLayoutSettings()
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button(String(localized: "common.done")) { showInterfaceSettings = false }.fontWeight(.semibold)
                        }
                    }
            }
            .holdsLayout()
        }
        .sheet(item: $invitingRoom) { room in UserPickerView(mode: .invite(room.id)) }
        .sheet(isPresented: $showNewRoom) { CreateRoomView(spaceId: spaceId) }
        .task(id: [spaceId, "\(rooms.count)"]) { await loadChildren() }
        .roomPreviewHost($preview, roomList: roomList) { id, isSpace in
            if isSpace { Task { await loadChildren() } } else { openRoom(id, notifier: notifier) }
        }
        .sheet(isPresented: $showBrowseRooms, onDismiss: { Task { await loadChildren() } }) {
            if let spaceId {
                NavigationStack {
                    SpaceOverviewView(spaceId: spaceId, roomList: roomList) { roomId in
                        showBrowseRooms = false
                        openRoom(roomId, notifier: notifier)
                    }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.done")) { showBrowseRooms = false } }
                    }
                }
            }
        }
        .sheet(isPresented: $showSpaceSettings) {
            if let spaceId, let space = roomList.space(id: spaceId) {
                SpaceSettingsView(space: space, roomList: roomList)
            }
        }
        .textEntryAlert(renaming == nil ? "room.sections.new" : "room.sections.renameTitle",
                        isPresented: Binding(get: { newSectionFor != nil || renaming != nil },
                                             set: { if !$0 { newSectionFor = nil; renaming = nil } }),
                        text: $sectionName, placeholder: "", confirm: "common.save", capitalization: .sentences) { _ in
            Task { await saveSectionName() }
        }
        .confirmationDialog(L10n.format("room.sections.deleteTitle", deleting?.name ?? ""),
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible) {
            Button(String(localized: "room.sections.delete"), role: .destructive) {
                guard let section = deleting else { return }
                sectionTask { try await roomList.client.deleteRoomSection(tag: section.tag) }
            }
        } message: {
            Text(String(localized: "room.sections.deleteMessage"))
        }
        .alert(sectionError ?? "", isPresented: Binding(get: { sectionError != nil }, set: { if !$0 { sectionError = nil } })) {
            Button(String(localized: "common.close"), role: .cancel) {}
        }
        .sheet(item: $settingsRoom) { room in
            RoomSettingsView(room: room, client: roomList.client) { eventId in
                settingsRoom = nil
                notifier.eventToFocus = (room.id, eventId)
                openRoom(room.id, notifier: notifier)
            }
        }
        .confirmationDialog(
            L10n.format("room.info.leaveConfirm", leaving?.displayName ?? ""),
            isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }),
            titleVisibility: .visible
        ) {
            Button(String(localized: "common.leave"), role: .destructive) {
                if let room = leaving {
                    Task {
                        do {
                            try await roomList.leave(room)
                        } catch {
                            CopyToast.shared.show(L10n.format("common.error", error.localizedDescription))
                        }
                    }
                }
            }
        }
    }

    private func loadChildren() async {
        if let spaceId { await roomList.loadChildren(of: spaceId) }
    }

    private func unjoinedRow(_ child: SpaceChild) -> some View {
        Button { preview = RoomPreviewRequest(child.id, via: child.via) } label: {
            SpaceChildLabel(child: child, isVoice: false) {
                SpaceChildJoin(child: child, onPreview: { preview = $0 }, onJoined: loadChildren,
                               onError: { CopyToast.shared.show($0) })
            }
        }
        .buttonStyle(.plain)
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
    }

    private func emptyNote(_ text: LocalizedStringKey, padding: CGFloat) -> some View {
        Text(text)
            .font(.wizard(WZ.FontSize.md))
            .foregroundStyle(theme.textMuted)
            .frame(maxWidth: .infinity)
            .padding(.vertical, padding)
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
    }

    private func roomRow(_ room: RoomSummary) -> some View {
        let row = RoomRow(room: room, showsHashIcon: !prefs.showRoomAvatars && !room.isDirect,
                          muted: roomList.notificationMode(of: room) == .mute)
        return Group {
            if reordering {
                row
            } else {
                RouteLink(value: Route.room(room.id), voice: room.isVoice) { row }
                    .navigationLinkIndicatorVisibility(.hidden)
            }
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
        .listRowBackground(theme.bgPrimary)
        .listRowSeparator(.hidden)
        .modifier(RoomSwipeActions(enabled: !embedded, room: room, roomList: roomList, leaving: $leaving))
        .contextMenu { if !reordering { DeferredMenu { roomMenu(room) } } }
    }

    @ViewBuilder
    private func roomMenu(_ room: RoomSummary) -> some View {
        let unread = room.canMarkRead
        if room.isVoice {
            Button { roomOpener.openChat(room.id) } label: {
                Label(menu: String(localized: "room.openChat"), icon: "ph-chat-text-regular")
            }
        }
        Button { Task { await roomList.setRead(room, read: unread) } } label: {
            Label(menu: String(localized: unread ? "common.markRead" : "nav.markAsUnread"),
                  icon: unread ? "ph-envelope-simple-open-regular" : "ph-envelope-simple-regular")
        }
        Button { settingsRoom = room } label: {
            Label(menu: String(localized: "common.settings"), icon: "ph-gear-regular")
        }
        Menu {
            Picker(selection: Binding(get: { roomList.notificationMode(of: room) },
                                      set: { mode in Task { await roomList.setNotificationMode(room, mode) } })) {
                Label(menu: String(localized: "room.notifications.default"), icon: "ph-bell-regular").tag(NotificationMode?.none)
                Label(menu: String(localized: "room.notifications.all"), icon: "ph-bell-ringing-regular").tag(NotificationMode?.some(.all))
                Label(menu: String(localized: "room.notifications.mentions"), icon: "ph-bell-simple-regular").tag(NotificationMode?.some(.mentions))
                Label(menu: String(localized: "room.notifications.mute"), icon: "ph-bell-slash-regular").tag(NotificationMode?.some(.mute))
            } label: {
                EmptyView()
            }
            .pickerStyle(.inline)
        } label: {
            Label(menu: String(localized: "settings.notifications.title"), icon: "ph-bell-regular")
        }
        if selection != .dms {
            Button {
                sectionTask { try await roomList.client.setFavourite(roomId: room.id, favourite: !room.isFavourite) }
            } label: {
                Label(menu: String(localized: room.isFavourite ? "room.removeFavourite" : "room.addFavourite"),
                      icon: room.isFavourite ? "ph-star-fill" : "ph-star-regular")
            }
            sectionMenu(for: room)
        }
        Button { invitingRoom = room } label: {
            Label(menu: String(localized: "common.invite"), icon: "ph-user-plus-regular")
        }
        Button { copyToClipboard("https://matrix.to/#/\(room.id)", message: String(localized: "timeline.linkCopied")) } label: {
            Label(menu: String(localized: "common.copyLink"), icon: "ph-link-simple-regular")
        }
        Divider()
        Button(role: .destructive) { leaving = room } label: {
            Label(menu: room.isDirect ? String(localized: "room.dm.leaveDm") : String(localized: "room.leaveRoom"), icon: "ph-sign-out-regular", destructive: true)
        }
    }

    @ViewBuilder
    private func sectionMenu(for room: RoomSummary) -> some View {
        let context = roomList.sectionContext(selection)
        let current = roomList.sectionTag(of: room.id)
        Menu {
            ForEach(roomList.sections.filter { $0.spaceId == context || $0.tag == current }, id: \.tag) { section in
                Button {
                    sectionTask { try await roomList.client.setRoomSection(roomId: room.id, tag: section.tag) }
                } label: {
                    if section.tag == current { Label(section.name, image: "ph-check-bold") } else { Text(section.name) }
                }
            }
            Button { startNewSection(for: room.id) } label: {
                Label(menu: String(localized: "room.sections.new"), icon: "ph-plus-regular")
            }
            if current != nil {
                Divider()
                Button {
                    sectionTask { try await roomList.client.setRoomSection(roomId: room.id, tag: nil) }
                } label: {
                    Label(menu: String(localized: "room.sections.remove"), icon: "ph-x-regular")
                }
            }
        } label: {
            Label(menu: String(localized: "room.sections.moveTo"), icon: "ph-list-bullets-regular")
        }
    }

    @ViewBuilder
    private func groupHeader(_ group: RoomGroup, in groups: [RoomGroup]) -> some View {
        let anchors = groups.filter { if case .favourites = $0.kind { false } else { !$0.isSubspace } }.map(\.id)
        let index = anchors.firstIndex(of: group.id)
        let closed = isCollapsed(group) && !reordering
        let withAvatar = group.isSubspace && prefs.showSpaceAvatars
        HStack(spacing: WZ.Space.space0) {
            HStack(spacing: WZ.Space.space3) {
                if withAvatar, case .subspace(let space) = group.kind {
                    spaceIcon(space).padding(.trailing, WZ.Space.space3)
                }
                Text(groupTitle(group))
                    .font(.wizard(withAvatar ? WZ.FontSize.lg : WZ.FontSize.md, .semibold))
                    .foregroundStyle(withAvatar && group.rooms.contains(where: \.isUnread) ? theme.textPrimary : theme.textSecondary)
                    .lineLimit(1)
                Image("ph-caret-right-bold")
                    .font(.system(size: WZ.SizeIcon.xs))
                    .foregroundStyle(theme.textMuted)
                    .rotationEffect(.degrees(closed ? 0 : 90))
                    .frame(width: WZ.SizeIcon.md)
                if closed { collapsedBadge(group) }
                Spacer(minLength: WZ.Space.space4)
            }
            .padding(.vertical, withAvatar ? prefs.roomRowPadding : 0)
            .frame(maxWidth: .infinity, minHeight: WZ.SizeControl.sm + WZ.Space.space1, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { if !reordering { toggle(group) } }
            .sensoryFeedback(.selection, trigger: closed)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(groupTitle(group))
            .accessibilityHint(String(localized: closed ? "common.expand" : "common.collapse"))
            .accessibilityAddTraits([.isHeader, .isButton])
            .accessibilityAction { if !reordering { toggle(group) } }
            if let index, anchors.count > 1 || group.isSection {
                Menu {
                    if case .section(let section) = group.kind {
                        Button { renaming = section; sectionName = section.name } label: {
                            Label(menu: String(localized: "common.rename"), icon: "ph-pencil-simple-regular")
                        }
                    }
                    Button { moveGroup(group, by: -1, in: groups) } label: {
                        Label(menu: String(localized: "common.moveUp"), icon: "ph-caret-up-down-regular")
                    }
                    .disabled(index == 0)
                    Button { moveGroup(group, by: 1, in: groups) } label: {
                        Label(menu: String(localized: "common.moveDown"), icon: "ph-caret-up-down-regular")
                    }
                    .disabled(index == anchors.count - 1)
                    if case .section(let section) = group.kind {
                        Divider()
                        Button(role: .destructive) { deleting = section } label: {
                            Label(menu: String(localized: "room.sections.delete"), icon: "ph-trash-regular", destructive: true)
                        }
                    }
                } label: {
                    Image("ph-dots-three-bold")
                        .font(.system(size: WZ.SizeIcon.sm))
                        .foregroundStyle(theme.textMuted)
                        .frame(width: WZ.Size.touchTarget, height: WZ.SizeControl.sm + WZ.Space.space1)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(String(localized: "room.sections.options"))
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func spaceIcon(_ space: SpaceSection) -> some View {
        let size = prefs.roomAvatarSize
        return AvatarView(name: space.name, url: space.avatarUrl, id: space.spaceId, size: size,
                          cornerRadius: size > WZ.SizeAvatar.md ? WZ.Radius.lg : WZ.Radius.md, initial: true)
            .typeBadge("stack")
    }

    @ViewBuilder
    private func collapsedBadge(_ group: RoomGroup) -> some View {
        if group.rooms.contains(where: \.isUnread) {
            UnreadDot(mention: group.rooms.contains { $0.mentionCount > 0 })
        }
    }

    private func collapseKey(_ group: RoomGroup) -> String {
        "\(roomList.sectionContext(selection))::\(group.id)"
    }

    private func isCollapsed(_ group: RoomGroup) -> Bool { collapsed.contains(collapseKey(group)) }

    private func toggle(_ group: RoomGroup) {
        let key = collapseKey(group)
        withAnimation(.snappy(duration: WZ.MotionDuration.normal)) {
            if collapsed.contains(key) { collapsed.remove(key) } else { collapsed.insert(key) }
        }
        UserDefaults.standard.set(Array(collapsed), forKey: "roomList.collapsed")
    }

    private func keepCollapsed(from replaced: [String]) {
        guard let spaceId else { return }
        let moved = Set(collapsed.map { key in
            replaced.first { key.hasPrefix($0) }.map { spaceId + key.dropFirst($0.count) } ?? key
        })
        guard moved != collapsed else { return }
        collapsed = moved
        UserDefaults.standard.set(Array(collapsed), forKey: "roomList.collapsed")
    }

    private func groupTitle(_ group: RoomGroup) -> String {
        switch group.kind {
        case .favourites: String(localized: "nav.favourites")
        case .section(let section): section.name
        case .rooms: String(localized: "nav.rooms")
        case .dms: String(localized: "room.dm.directMessages")
        case .recent: String(localized: "nav.recent")
        case .subspace(let section): section.name
        }
    }

    @ViewBuilder
    private var viewOptions: some View {
        if selection != .dms {
            Menu {
                Picker(selection: $prefs.sortRoomsByActivity) {
                    Label(menu: String(localized: "nav.sortCustom"), icon: "ph-hand-grabbing-regular").tag(false)
                    Label(menu: String(localized: "nav.sortActivity"), icon: "ph-clock-counter-clockwise-regular").tag(true)
                } label: {
                    EmptyView()
                }
                .pickerStyle(.inline)
                if selection == .home, prefs.sortRoomsByActivity {
                    Divider()
                    Toggle(isOn: $prefs.keepSectionsByActivity) {
                        Label(menu: String(localized: "nav.keepSections"), icon: "ph-list-bullets-regular")
                    }
                    .toggleStyle(.automatic)
                }
            } label: {
                Label(menu: String(localized: "nav.sortBy"), icon: "ph-sort-ascending-regular")
            }
        }
        Button { showInterfaceSettings = true } label: {
            Label(menu: String(localized: "nav.interfaceSettings"), icon: "ph-gear-regular")
        }
        if selection != .dms, !(selection == .home && roomList.showsFlatHome) {
            Divider()
            Button { startNewSection(for: nil) } label: { Label(menu: String(localized: "room.sections.new"), icon: "ph-list-bullets-regular") }
            if roomList.groups(for: selection).contains(where: isMovable) {
                Button { reordering = true } label: { Label(menu: String(localized: "nav.reorderRooms"), icon: "ph-caret-up-down-regular") }
            }
        }
    }

    private func isMovable(_ group: RoomGroup) -> Bool {
        guard group.rooms.count > 1 else { return false }
        switch group.kind {
        case .favourites: return true
        case .rooms: return selection == .home
        case .section, .dms, .recent, .subspace: return false
        }
    }

    private func moveRooms(_ group: RoomGroup, from source: IndexSet, to destination: Int) {
        var ids = group.rooms.map(\.id)
        ids.move(fromOffsets: source, toOffset: destination)
        prefs.sortRoomsByActivity = false
        Task {
            if case .favourites = group.kind {
                await roomList.saveFavouriteOrder(ids)
            } else {
                await roomList.saveHomeOrder(ids)
            }
        }
    }

    private func moveGroup(_ group: RoomGroup, by offset: Int, in groups: [RoomGroup]) {
        sectionTask { try await roomList.moveGroup(group.id, by: offset, in: groups) }
    }

    private func startNewSection(for roomId: String?) {
        sectionName = ""
        renaming = nil
        newSectionFor = roomId ?? ""
    }

    private func saveSectionName() async {
        let name = sectionName.trimmingCharacters(in: .whitespaces)
        let section = renaming
        let roomId = newSectionFor
        newSectionFor = nil
        renaming = nil
        guard !name.isEmpty else { return }
        sectionTask {
            if let section {
                try await roomList.client.renameRoomSection(tag: section.tag, name: name)
            } else {
                let tag = try await roomList.client.createRoomSection(name: name, spaceId: roomList.sectionContext(selection))
                if let roomId, !roomId.isEmpty {
                    try await roomList.client.setRoomSection(roomId: roomId, tag: tag)
                }
            }
        }
    }

    private func sectionTask(_ work: @escaping () async throws -> Void) {
        Task {
            do { try await work() } catch {
                sectionError = L10n.format("common.error", error.localizedDescription)
            }
        }
    }

    private var emptyText: LocalizedStringKey {
        switch selection {
        case .dms: return "nav.noDirectMessagesYet"
        default: return "nav.noRoomsHereYet"
        }
    }
}

/// The sidebar layout keeps sideways swipes for moving between the room list and the open room
private struct RoomSwipeActions: ViewModifier {
    let enabled: Bool
    let room: RoomSummary
    let roomList: RoomListModel
    @Binding var leaving: RoomSummary?
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        if enabled {
            content
                .swipeActions(edge: .leading) {
                    let unread = room.canMarkRead
                    Button {
                        Task { await roomList.setRead(room, read: unread) }
                    } label: {
                        Label(unread ? String(localized: "common.markRead") : String(localized: "nav.markAsUnread"),
                              image: unread ? "ph-envelope-simple-open-regular" : "ph-envelope-simple-regular")
                    }
                    .tint(theme.accent)
                }
                .swipeActions(edge: .trailing) {
                    Button(role: .destructive) { leaving = room } label: {
                        Label(room.isDirect ? String(localized: "room.dm.leaveDm") : String(localized: "room.leaveRoom"), image: "ph-sign-out-regular")
                    }
                    .tint(theme.danger)
                }
        } else {
            content
        }
    }
}

struct InboxButton: View {
    @ObservedObject var roomList: RoomListModel
    let action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        let mentions = !roomList.mentionRooms.isEmpty
        let badge = mentions || !roomList.invites.isEmpty || !roomList.threadRooms.isEmpty
        Button(action: action) {
            Image("ph-tray-regular")
                .overlay(alignment: .topTrailing) {
                    if badge {
                        Circle()
                            .fill(mentions ? theme.danger : theme.accent)
                            .frame(width: WZ.Space.space4, height: WZ.Space.space4)
                            .offset(x: WZ.Space.space2, y: -WZ.Space.space1)
                    }
                }
        }
        .accessibilityLabel(String(localized: "inbox.title"))
    }
}

struct RoomRow: View {
    let room: RoomSummary
    let showsHashIcon: Bool
    var muted = false
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme

    private var avatarSize: CGFloat { prefs.roomAvatarSize }

    private var preview: String? {
        guard prefs.showLastMessage, !room.isVoice, let last = room.lastMessage else { return nil }
        let text: String
        switch last.kind {
        case "text": text = last.body
        case "emote": text = "* \(last.body)"
        case "poll": text = L10n.format("media.poll", last.body)
        case "image", "video", "audio", "voice", "file", "sticker", "location":
            text = L10n.format("media.\(last.kind)")
        default: text = last.body
        }
        guard !text.isEmpty else { return nil }
        if last.sender == session.userId || room.isDirect { return text }
        let name = last.senderName ?? String(last.sender.dropFirst().split(separator: ":").first ?? "")
        return "\(name): \(text)"
    }
    private var inCall: Bool { !room.callParticipants.isEmpty }

    private var typeIcon: String { room.isVoice ? "speaker-high" : "hash-straight" }
    private var typeWeight: PhosphorWeight { !room.isVoice ? .bold : inCall ? .fill : .regular }
    private var live: Bool { room.isVoice && room.inCall }
    private var hasUnread: Bool { room.isUnread }

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            if showsHashIcon {
                Icon(typeIcon, typeWeight, size: avatarSize * 0.45)
                    .foregroundStyle(live ? theme.success : theme.textMuted)
                    .frame(width: avatarSize, height: avatarSize)
            } else {
                AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId, size: avatarSize, initial: !room.showsPerson,
                           presenceOf: room.isDirect ? room.dmUserId : nil, presenceRing: theme.bgPrimary,
                           presenceSize: WZ.SizeAvatar.md)
                    .typeBadge(room.isDirect ? nil : typeIcon, typeWeight, active: live)
            }
            VStack(alignment: .leading, spacing: WZ.Space.space2) {
                HStack(spacing: WZ.Space.space4) {
                    Text(room.title)
                        .italic(room.isEmpty)
                        .font(.wizard(WZ.FontSize.lg, hasUnread ? .semibold : .regular))
                        .foregroundStyle(hasUnread ? theme.textPrimary : theme.textPrimary.opacity(0.85))
                        .lineLimit(1)
                    Spacer(minLength: WZ.Space.space0)
                    if !hasSecondLine { status }
                    if !room.isVoice, let last = room.lastActivity {
                        RoomTime(date: Date(timeIntervalSince1970: Double(last) / 1000), unread: room.unreadState)
                    }
                    if !hasSecondLine { UnreadIndicator(unread: room.unreadState) }
                }
                if hasSecondLine {
                    HStack(spacing: WZ.Space.space4) {
                        if let preview {
                            Text(preview)
                                .font(.wizard(WZ.FontSize.md))
                                .foregroundStyle(theme.textMuted)
                                .lineLimit(1)
                        } else {
                            ParticipantStack(roomId: room.id, userIds: room.callParticipants)
                        }
                        Spacer(minLength: WZ.Space.space0)
                        status
                        UnreadIndicator(unread: room.unreadState)
                    }
                }
            }
        }
        .padding(.vertical, prefs.roomRowPadding)
        .contentShape(Rectangle())
    }

    private var hasSecondLine: Bool { preview != nil || (room.isVoice && inCall) }

    @ViewBuilder
    private var status: some View {
        if inCall && !room.isVoice {
            Image("ph-phone-fill")
                .font(.system(size: WZ.SizeIcon.sm))
                .foregroundStyle(theme.success)
                .accessibilityLabel(String(localized: "call.inProgress"))
        }
        if muted {
            Image("ph-bell-slash-regular")
                .font(.system(size: WZ.SizeIcon.sm))
                .foregroundStyle(theme.textMuted)
                .accessibilityLabel(String(localized: "room.notifications.mute"))
        }
    }
}

private struct RoomTime: View {
    let date: Date
    let unread: UnreadState
    @State private var today = Calendar.current.startOfDay(for: .now)
    @Environment(\.timeFormat) private var timeFormat
    @Environment(\.theme) private var theme

    var body: some View {
        Text(date.recentText(timeFormat))
            .font(.wizard(WZ.FontSize.sm))
            .foregroundStyle(unread.mention ? theme.danger : unread.unread ? theme.accent : theme.textMuted)
            .lineLimit(1)
            .fixedSize()
            .id(today)
            .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in
                today = Calendar.current.startOfDay(for: .now)
            }
    }
}

struct SkeletonRow: View {
    @Environment(\.theme) private var theme
    @State private var pulse = false

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            Circle().fill(theme.fill).frame(width: WZ.Space.space10, height: WZ.Space.space10)
            Capsule().fill(theme.fill).frame(width: WZ.SizeAvatar.xxl, height: WZ.Space.space5)
        }
        .padding(.vertical, WZ.Space.space3)
        .opacity(pulse ? 1 : 0.5)
        .animation(.easeInOut(duration: 0.8).repeatForever(), value: pulse)
        .onAppear { pulse = true }
    }
}

private struct ListSearch: ViewModifier {
    let enabled: Bool
    let locked: Bool
    @Binding var text: String
    @Binding var active: Bool
    let onSubmit: () -> Void

    func body(content: Content) -> some View {
        if enabled {
            content.environment(\.isEnabled, true)
                .searchable(text: $text, isPresented: $active, placement: .navigationBarDrawer(displayMode: .automatic),
                               prompt: Text(String(localized: "nav.searchPlaceholder")))
                .onSubmit(of: .search, onSubmit)
                .disabled(locked)
        } else {
            content
        }
    }
}

/// SwiftUI doesn't say when a row is being moved, so this watches the list behind it.
private struct RowDragObserver: UIViewRepresentable {
    let enabled: Bool
    /// The list section a row is being moved in, counted from the end, or nil once it's dropped
    let onChange: (Int?) -> Void

    func makeCoordinator() -> TouchObserver { TouchObserver(target: nil, action: nil) }
    func makeUIView(context: Context) -> UIView { UIView() }

    func updateUIView(_ view: UIView, context: Context) {
        let observer = context.coordinator
        observer.onChange = onChange
        observer.isEnabled = enabled
        guard enabled, observer.view == nil else { return }
        var ancestor = view.superview
        while let current = ancestor {
            if let list = Self.list(in: current) { return list.addGestureRecognizer(observer) }
            ancestor = current.superview
        }
    }

    static func dismantleUIView(_: UIView, coordinator: TouchObserver) {
        coordinator.view?.removeGestureRecognizer(coordinator)
    }

    private static func list(in view: UIView) -> UICollectionView? {
        view as? UICollectionView ?? view.subviews.lazy.compactMap(list(in:)).first
    }

    /// Never recognizes anything: the system cancels the touch when it lifts a row, so only the list knows about the drag.
    final class TouchObserver: UIGestureRecognizer {
        var onChange: (Int?) -> Void = { _ in }
        private var watch: Task<Void, Never>?

        override func touchesBegan(_ touches: Set<UITouch>, with _: UIEvent) {
            state = .failed
            guard let list = view as? UICollectionView, !list.hasActiveDrag, let touch = touches.first,
                  let row = list.indexPathForItem(at: touch.location(in: list)) else { return }
            let section = list.numberOfSections - row.section
            watch?.cancel()
            watch = Task { @MainActor [weak self] in
                let deadline = ContinuousClock.now + .seconds(1)
                while !list.hasActiveDrag {
                    try? await Task.sleep(for: .milliseconds(30))
                    if Task.isCancelled || .now > deadline { return }
                }
                self?.onChange(section)
                while list.hasActiveDrag { try? await Task.sleep(for: .milliseconds(30)) }
                self?.onChange(nil)
            }
        }
    }
}

private struct RootTitle: ViewModifier {
    let title: String
    let isRoot: Bool
    var embedded = false

    func body(content: Content) -> some View {
        if embedded {
            content.navigationBarTitleDisplayMode(.inline)
        } else if isRoot {
            content.tabTitle(title)
        } else {
            content.navigationTitle(title).navigationBarTitleDisplayMode(.large)
        }
    }
}

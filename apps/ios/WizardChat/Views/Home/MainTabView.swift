import SwiftUI
import WizardChatCore

struct MainTabView: View {
    enum Tab: String, CaseIterable { case home, dms, spaces, me }

    @ObservedObject var roomList: RoomListModel
    @EnvironmentObject private var notifier: MessageNotifier
    @EnvironmentObject private var calls: CallManager
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.theme) private var theme
    @Environment(\.avatarPlaceholder) private var avatarPlaceholder

    @State private var showCallServer = false
    @State private var tab: Tab = .home
    @State private var paths: [Tab: [Route]] = [:]
    @State private var profileIcon: UIImage?
    @State private var settingsPopToRoot = 0
    @State private var showCreateSpace = false
    @State private var createSpaceStartsInJoin = false
    @State private var showNewRoom = false
    @State private var newRoomAfterSheet = false
    @State private var showInbox = false
    @State private var inboxInvite: String?
    @State private var showExplore = false
    @State private var showAccounts = false
    @State private var whatsNew: WhatsNew.Entry?
    @State private var preview: RoomPreviewRequest?
    @State private var pendingPreview: RoomPreviewRequest?
    @State private var linkedUser: IdentifiedString?
    @Namespace private var callTransition
    @StateObject private var encryptionSetup = EncryptionSetupModel()
    @AppStorage(SetupScreen.skippedKey) private var skippedVerificationDevice = ""

    @State private var rail: RailNavigator
    @State private var startupChat: String?
    private static var startedUserId: String?
    @State private var openedRooms = OpenedRooms()
    @ObservedObject private var layoutHold = LayoutHold.shared

    private var navigation: NavigationStyle { layoutHold.held ?? prefs.navigation }
    @State private var voiceSheet: IdentifiedString?
    @State private var routeAfterVoiceSheet: Route?
    @ObservedObject private var upgrades = RoomUpgrades.shared

    init(roomList: RoomListModel, userId: String?, prefs: AppPreferences) {
        self.roomList = roomList
        // The view is also rebuilt while the app runs, for example when the system text size changes
        let isStart = Self.startedUserId != userId
        let usesRail = (LayoutHold.shared.held ?? prefs.navigation) == .sidebar
        let lastChat = (isStart ? prefs.opensLastChat : usesRail) ? prefs.lastChat(of: userId) : nil
        _rail = State(initialValue: RailNavigator(restoring: usesRail ? lastChat : nil))
        _startupChat = State(initialValue: lastChat)
    }

    var body: some View {
        Group {
            if navigation == .sidebar {
                railLayout
            } else {
                tabs
            }
        }
        .environment(\.voiceOpener, openVoiceSheet)
        .sheet(item: $voiceSheet, onDismiss: {
            if let route = routeAfterVoiceSheet {
                routeAfterVoiceSheet = nil
                openVoiceRoute(route)
            }
        }) { item in
            VoiceRoomSheet(roomId: item.id, roomList: roomList) { routeAfterVoiceSheet = $0 }
        }
        .task(id: "\(session.avatarUrl ?? "")|\(session.displayName ?? session.userId ?? "")|\(avatarPlaceholder)") {
            profileIcon = await AvatarImage.circular(session.avatarUrl, name: session.displayName ?? session.userId ?? "",
                                                     id: session.userId, media: session.media, theme: theme,
                                                     placeholder: avatarPlaceholder, side: WZ.SizeIcon.xl)
            // Saved for the account switcher, which can't always reach this account's server
            if let userId = session.userId {
                if let url = session.avatarUrl {
                    if let own = await session.media?.thumbnail(url) { SessionStore.saveAvatar(own, for: userId) }
                } else {
                    SessionStore.saveAvatar(nil, for: userId)
                }
            }
        }
        .overlay(alignment: .top) {
            CopyToastView().padding(.top, WZ.Space.space2)
        }
        .overlay(alignment: .top) {
            if navigation == .sidebar ? railShowsConnectionBanner : showsConnectionBanner(in: tab) {
                ConnectionBanner()
            }
        }
        .animation(.spring(duration: WZ.MotionDuration.slow), value: session.connectionLost)
        .overlay(alignment: .top) {
            if let call = calls.incoming, calls.incomingCallId == nil {
                IncomingCallBanner(call: call)
                    .padding(.top, WZ.Space.space2)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.spring(duration: WZ.MotionDuration.slow), value: calls.incoming)
        .overlay(alignment: .top) {
            if !calls.showCallScreen { AloneNotice() }
        }
        .animation(.spring(duration: WZ.MotionDuration.slow), value: calls.aloneDeadline)
        .fullScreenCover(isPresented: $calls.showCallScreen) {
            DMCallScreen { show($0, chat: true) }.navigationTransition(.zoom(sourceID: CallAccessoryModifier.sourceID, in: callTransition))
        }
        .alert(calls.alert ?? "", isPresented: Binding(get: { calls.alert != nil && !calls.showCallScreen },
                                                       set: { if !$0 { calls.alert = nil } })) {
            if calls.failureNeedsCallServer {
                Button(String(localized: "call.setCallServer")) { showCallServer = true }
            }
            Button(String(localized: "common.ok"), role: .cancel) {}
        }
        .sheet(isPresented: $showCallServer) { CallServerSheet() }
        .alert(upgrades.incomplete?.title ?? "",
               isPresented: Binding(get: { upgrades.incomplete != nil }, set: { if !$0 { upgrades.incomplete = nil } })) {
            Button(String(localized: "common.ok"), role: .cancel) {}
        } message: {
            Text(upgrades.incomplete?.message ?? "")
        }
        .onChange(of: badgeCounts, initial: true) { _, counts in notifier.updateBadge(counts[0], marked: counts[1]) }
        .onChange(of: readRooms, initial: true) { _, _ in notifier.clearRead(roomList.joinedRooms) }
        .onChange(of: shareRooms, initial: true) { _, _ in ShareSender.publishRooms(roomList) }
        .onChange(of: prefs.mergeHomeAndDms, initial: true) { _, merged in
            if merged, tab == .dms { tab = .home }
        }
        .onChange(of: layoutHold.held) { old, new in
            if old == .sidebar, new == nil, tab == .me { tab = .home }
        }
        .fullScreenCover(isPresented: Binding(get: {
            session.needsEncryptionSetup || encryptionSetup.makingKey
                || (session.needsVerification && skippedVerificationDevice != (session.deviceId ?? ""))
        },
                                              set: { _ in })) {
            SetupScreen(model: encryptionSetup).environment(\.setupOverApp, true)
        }
        .environment(\.roomOpener, RoomOpener(
            open: { id, isSpace in if isSpace { showSpace(id) } else { show(id) } },
            openChat: { id in
                if navigation == .sidebar { rail.path.append(.chat(id)) } else { paths[tab, default: []].append(.chat(id)) }
            }
        ))
        .roomPreviewHost($preview, roomList: roomList, onOpen: open(_:isSpace:))
        .onOpenURL { url in
            guard url.scheme == "wizardchat" else { return }
            Task { await ShareSender.sendPending(roomList: roomList, notifier: notifier) }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            notifier.clearRead(roomList.joinedRooms)
            Task { await ShareSender.sendPending(roomList: roomList, notifier: notifier) }
        }
        .onChange(of: roomList.isLoaded, initial: true) { _, loaded in
            if loaded { Task { await ShareSender.sendPending(roomList: roomList, notifier: notifier) } }
        }
        .animation(.easeOut(duration: WZ.MotionDuration.normal), value: calls.isInCall)
        .onChange(of: notifier.roomToOpen) { _, _ in openNotificationRoom() }
        .onAppear {
            Self.startedUserId = session.userId
            notifier.askForPermission(prefs)
            openLastChat()
            openNotificationRoom()
        }
        .onChange(of: roomList.isLoaded) { _, _ in
            openLastChat()
            openNotificationRoom()
        }
        .onChange(of: notifier.linkToOpen, initial: true) { _, _ in openLink() }
        .onChange(of: roomList.isLoaded) { _, _ in openLink() }
        .onChange(of: openRoomId) { _, id in
            if let id { prefs.saveLastChat(id, of: session.userId) }
        }
        .sheet(item: $linkedUser) { UserProfileSheet(userId: $0.id) }
        .sheet(item: $whatsNew) { entry in
            WhatsNewSheet(entry: entry)
        }
        .onChange(of: roomList.isLoaded, initial: true) { _, loaded in
            if loaded, whatsNew == nil { whatsNew = WhatsNew.unseen }
        }
        .sheet(isPresented: $showInbox, onDismiss: { inboxInvite = nil }) {
            InboxView(roomList: roomList, onOpenRoom: { show($0) }, onOpenMessage: { roomId, eventId in
                notifier.eventToFocus = (roomId, eventId)
                show(roomId, chat: true)
            }, onOpenSpace: showSpace, onOpenThread: showThread,
                      invite: inboxInvite)
        }
        .sheet(isPresented: $showCreateSpace, onDismiss: {
            if let pendingPreview {
                self.pendingPreview = nil
                preview = pendingPreview
            }
            guard newRoomAfterSheet else { return }
            newRoomAfterSheet = false
            showNewRoom = true
        }) {
            CreateSpaceView(startInJoin: createSpaceStartsInJoin, onDone: showSpace,
                            onPreview: { pendingPreview = RoomPreviewRequest($0) },
                            onCreateRoom: {
                                tab = .home
                                paths[.home] = []
                                rail.selection = .home
                                rail.show(.list)
                                newRoomAfterSheet = true
                            })
        }
        .sheet(isPresented: $showNewRoom) { CreateRoomView(spaceId: nil) }
        .sheet(isPresented: $showExplore) {
            ExploreView(roomList: roomList, onOpen: open(_:isSpace:))
        }
    }

    private var railLayout: some View {
        RailLayout(roomList: roomList, nav: rail,
                   onCreateSpace: openCreateOrJoin, onJoin: openJoin, onExplore: { showExplore = true },
                   onInbox: { showInbox = true }, onOpenCall: openCall, onRoute: railRoute) { route in
            railDestination(route)
        }
        .tint(theme.control)
    }

    private var tabs: some View {
        TabView(selection: Binding(get: { tab }, set: select)) {
            tabItem(.home, title: "nav.home", icon: "house", unread: roomList.unreadState(of: .home))
            if !prefs.mergeHomeAndDms {
                tabItem(.dms, title: "nav.dms", icon: "chat-circle", unread: roomList.unreadState(of: .dms))
            }
            tabItem(.spaces, title: "room.settings.permissions.groups.spaces", icon: "stack", unread: spacesUnread)
            SwiftUI.Tab(value: Tab.me) {
                tabContent(.me).tint(theme.control)
            } label: {
                Group {
                    if let profileIcon { Image(uiImage: profileIcon) } else { Image.ph("user", .fill) }
                }
                .accessibilityLabel(String(localized: "nav.you"))
            }
        }
        .tint(theme.control)
        .background(LastTabLongPress { showAccounts = true })
        .sheet(isPresented: $showAccounts) { AccountSwitchSheet() }
        .modifier(MinimizeTabBarOnScroll())
        .modifier(CallAccessoryModifier(show: showsCallBar(in: tab), namespace: callTransition, onOpen: openCall))
    }

    private func tabItem(_ item: Tab, title: LocalizedStringKey, icon: String, unread: UnreadState) -> some TabContent<Tab> {
        SwiftUI.Tab(value: item) {
            tabContent(item).tint(theme.control)
        } label: {
            Label { Text(title) } icon: { Image.ph(icon, tab == item ? .fill : .regular) }
        }
        .badge(unread.mentions)
    }

    private var spacesUnread: UnreadState {
        let rooms = Dictionary(roomList.spaces.flatMap { roomList.rooms(for: .space($0.id)) }.map { ($0.id, $0) },
                               uniquingKeysWith: { a, _ in a })
        return rooms.values.reduce(into: UnreadState()) { $0.add($1.unreadState) }
    }

    /// The tab bar takes only an image and tints it, so the avatar is drawn round and kept in colour
    /// The avatar as a tab bar image (tab items only take images): the picture, or the same
    /// coloured fallback avatars show everywhere else
    @MainActor
    private var badgeCounts: [Int] {
        let rooms = roomList.joinedRooms
        return [rooms.filter { $0.unreadNotifications > 0 }.count,
                rooms.filter { $0.markedUnread && $0.unreadNotifications == 0 }.count]
    }

    @MainActor
    private var shareRooms: [String] { roomList.joinedRooms.filter(\.canSendMessages).map(\.id) }

    @MainActor
    private var readRooms: [String] {
        roomList.joinedRooms.filter { $0.unreadCount == 0 && $0.mentionCount == 0 }
            .map { "\($0.id)|\($0.latestEventTs ?? $0.lastActivity ?? 0)" }
    }

    @ViewBuilder
    private func tabContent(_ item: Tab) -> some View {
        switch item {
        case .me:
            SettingsView(isTab: true, popToRoot: settingsPopToRoot)
                .safeAreaInset(edge: .bottom) { callBar(in: item) }
        default:
            NavigationStack(path: binding(for: item)) {
                Group {
                    switch item {
                    case .home: RoomListScreen(roomList: roomList, selection: .home, onOpenInbox: { showInbox = true },
                                               onJoin: openJoin, onExplore: { showExplore = true })
                    case .dms: RoomListScreen(roomList: roomList, selection: .dms, onOpenInbox: { showInbox = true })
                    default: SpacesScreen(roomList: roomList, onCreateSpace: openCreateOrJoin,
                                          onExplore: { showExplore = true }, onJoin: openJoin)
                    }
                }
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .room(let id), .chat(let id):
                        Group {
                            if let room = roomList.room(id: id) {
                                if room.isVoice, case .room = route {
                                    VoiceRoomView(room: room, client: roomList.client) { paths[item, default: []].append(.chat(id)) }
                                } else {
                                    RoomView(room: room, client: roomList.client).id(room.id)
                                        .onAppear { openedRooms.ids.insert(id) }
                                }
                            } else {
                                ProgressView().tint(theme.accent)
                                    .task { await previewIfUnknown(id, route: route, in: item) }
                            }
                        }
                        .gesture(membersSwipe { paths[item, default: []].append(.members(id)) })
                        .toolbar(.hidden, for: .tabBar)
                    case .members(let id):
                        MembersView(roomId: id)
                            .toolbar(.hidden, for: .tabBar)
                    case .space(let id):
                        RoomListScreen(roomList: roomList, selection: .space(roomList.currentSpaceId(id)), onJoin: openJoin)
                    case .thread(let id, let root):
                        Group {
                            if let room = roomList.room(id: id) {
                                RoomView(room: room, client: roomList.client, threadRoot: root).id("\(id)|\(root)")
                            } else {
                                ProgressView().tint(theme.accent)
                            }
                        }
                        .toolbar(.hidden, for: .tabBar)
                    }
                }
            }
            .safeAreaInset(edge: .bottom) { callBar(in: item) }
        }
    }

    private func openCall() {
        if let room = calls.room, room.isVoice { show(room.id) } else { calls.showCallScreen = true }
    }

    @ViewBuilder
    private func callBar(in item: Tab) -> some View {
        if !CallAccessoryModifier.supported, showsCallBar(in: item) {
            CallBar(onOpen: openCall)
            .matchedTransitionSource(id: CallAccessoryModifier.sourceID, in: callTransition)
            .padding(.horizontal, WZ.Space.space6)
            .padding(.bottom, WZ.Space.space2)
            .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    private func showsCallBar(in item: Tab) -> Bool {
        guard calls.isInCall, calls.room?.id != nil else { return false }
        switch paths[item]?.last {
        case .room?, .chat?, .thread?: return false
        default: return true
        }
    }

    private func showsConnectionBanner(in item: Tab) -> Bool {
        switch paths[item]?.last {
        case .chat?, .thread?: return false
        case .room(let id)?: return roomList.room(id: id)?.isVoice ?? true
        default: return true
        }
    }

    private var railShowsConnectionBanner: Bool {
        guard rail.settledPanel == .chat, let route = rail.path.last ?? rail.room else { return rail.settledPanel == .list }
        switch route {
        case .chat, .thread: return false
        case .room(let id): return roomList.room(id: id)?.isVoice ?? true
        case .space, .members: return true
        }
    }

    private func membersSwipe(_ open: @escaping () -> Void) -> RailPanGesture {
        RailPanGesture(
            canBegin: { _, velocity in velocity.x < 0 },
            onChange: { _ in },
            onEnd: { translation, velocity in
                if translation < -WZ.Space.space12 || velocity < -500 { open() }
            }
        )
    }

    private func railRoute(_ route: Route) {
        switch route {
        case .room(let id) where isVoice(id) && !calls.isInCall(roomId: id): voiceSheet = IdentifiedString(id: id)
        case .room, .chat: rail.open(route)
        case .space(let id): showSpace(id)
        case .thread(let id, let root):
            rail.open(.room(id))
            rail.path = [.thread(id, root)]
        case .members:
            rail.show(.members)
        }
    }

    @ViewBuilder
    private func railDestination(_ route: Route) -> some View {
        switch route {
        case .room(let id), .chat(let id):
            if let room = roomList.room(id: id) {
                if room.isVoice, case .room = route {
                    VoiceRoomView(room: room, client: roomList.client) { rail.path.append(.chat(id)) }
                } else {
                    RoomView(room: room, client: roomList.client).id(room.id)
                        .onAppear { openedRooms.ids.insert(id) }
                }
            } else {
                ProgressView().tint(theme.accent)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(theme.bgSecondary.ignoresSafeArea())
                    .task { await railPreviewIfUnknown(id) }
            }
        case .space(let id):
            RoomListScreen(roomList: roomList, selection: .space(roomList.currentSpaceId(id)), onJoin: openJoin)
        case .thread(let id, let root):
            if let room = roomList.room(id: id) {
                RoomView(room: room, client: roomList.client, threadRoot: root).id("\(id)|\(root)")
            } else {
                ProgressView().tint(theme.accent)
            }
        case .members(let id):
            MembersView(roomId: id)
        }
    }

    private func railPreviewIfUnknown(_ id: String) async {
        let wasLeft = openedRooms.ids.remove(id) != nil
        try? await Task.sleep(for: wasLeft ? .milliseconds(300) : .seconds(8))
        guard !Task.isCancelled, roomList.isLoaded, roomList.room(id: id) == nil, rail.roomId == id else { return }
        rail.close()
        if rail.restoredId != id, !wasLeft { preview = RoomPreviewRequest(id) }
    }

    private func binding(for item: Tab) -> Binding<[Route]> {
        Binding(get: { paths[item] ?? [] }, set: { paths[item] = $0 })
    }

    private func select(_ item: Tab) {
        guard item == tab else { tab = item; return }
        paths[item] = []
        if item == .me { settingsPopToRoot += 1 }
    }

    private func isVoice(_ id: String) -> Bool {
        roomList.room(id: id)?.isVoice == true
    }

    private func openVoiceSheet(_ id: String) {
        if calls.isInCall(roomId: id) { openVoiceRoute(.room(id)) } else { voiceSheet = IdentifiedString(id: id) }
    }

    private func openVoiceRoute(_ route: Route) {
        if navigation == .sidebar {
            rail.open(route)
        } else if tab == .me, case .chat(let id) = route {
            show(id, chat: true)
        } else if tab == .me, case .room(let id) = route {
            show(id, sheet: false)
        } else if paths[tab]?.last != route {
            paths[tab, default: []].append(route)
        }
    }

    private var openRoomId: String? {
        if navigation == .sidebar { return rail.roomId }
        return paths[tab]?.lazy.reversed().compactMap { route in
            switch route {
            case .room(let id), .chat(let id): id
            default: nil
            }
        }.first
    }

    private func openLastChat() {
        guard let id = startupChat, roomList.isLoaded else { return }
        startupChat = nil
        guard notifier.roomToOpen == nil, notifier.linkToOpen == nil, notifier.accountToOpen == nil else { return }
        let isJoined = roomList.room(id: id) != nil
        if navigation == .sidebar {
            guard rail.restoredId == id else { return }
            if isJoined {
                selectRailList(of: id)
            } else {
                rail.close()
                rail.selection = .home
            }
        } else if isJoined, tab == .home, paths[.home, default: []].isEmpty {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { show(id, chat: true) }
        }
    }

    private func selectRailList(of roomId: String) {
        guard !roomList.rooms(for: rail.selection).contains(where: { $0.id == roomId }) else { return }
        if roomList.room(id: roomId)?.isDirect == true {
            rail.selection = prefs.mergeHomeAndDms ? .home : .dms
        } else if let space = roomList.space(containing: roomId) {
            rail.selection = .space(space.id)
        } else {
            rail.selection = .home
        }
    }

    private func show(_ roomId: String, chat: Bool = false, sheet: Bool = true) {
        let room = roomList.room(id: roomId)
        if sheet, !chat, room?.isVoice == true, !calls.isInCall(roomId: roomId) {
            voiceSheet = IdentifiedString(id: roomId)
            return
        }
        let route: Route = chat ? .chat(roomId) : .room(roomId)
        if navigation == .sidebar {
            selectRailList(of: roomId)
            rail.open(route)
            return
        }
        if room?.isDirect == true, !prefs.mergeHomeAndDms {
            tab = .dms
            paths[.dms] = [route]
        } else if let space = roomList.space(containing: roomId) {
            tab = .spaces
            paths[.spaces] = [.space(space.id), route]
        } else {
            tab = .home
            paths[.home] = [route]
        }
    }

    private func open(_ id: String, isSpace: Bool) {
        if isSpace { showSpace(id) } else { show(id) }
    }

    private func previewIfUnknown(_ id: String, route: Route, in item: Tab) async {
        let wasLeft = openedRooms.ids.remove(id) != nil
        try? await Task.sleep(for: wasLeft ? .milliseconds(300) : .seconds(8))
        guard !Task.isCancelled, roomList.isLoaded, roomList.room(id: id) == nil,
              let index = paths[item]?.lastIndex(of: route) else { return }
        paths[item]?.removeSubrange(index...)
        if !wasLeft { preview = RoomPreviewRequest(id) }
    }

    private func showThread(_ roomId: String, root: String) {
        show(roomId)
        if navigation == .sidebar {
            rail.path.append(.thread(roomId, root))
        } else {
            paths[tab, default: []].append(.thread(roomId, root))
        }
    }

    private func openJoin() {
        createSpaceStartsInJoin = true
        showCreateSpace = true
    }

    private func openCreateOrJoin() {
        createSpaceStartsInJoin = false
        showCreateSpace = true
    }

    private func showSpace(_ spaceId: String) {
        if navigation == .sidebar {
            rail.selection = .space(spaceId)
            rail.show(.list)
            return
        }
        tab = .spaces
        paths[.spaces] = [.space(spaceId)]
    }

    private func openLink() {
        guard let link = notifier.linkToOpen, notifier.accountToOpen == nil, roomList.isLoaded else { return }
        startupChat = nil
        notifier.linkToOpen = nil
        let covered = showCreateSpace || showExplore || showInbox || preview != nil || voiceSheet != nil || linkedUser != nil
        showCreateSpace = false; showExplore = false; showInbox = false; preview = nil; voiceSheet = nil; linkedUser = nil
        Task {
            // A sheet can't appear while another one is still sliding away
            if covered { try? await Task.sleep(for: .milliseconds(600)) }
            if let userId = RoomLinks.userId(link) {
                linkedUser = IdentifiedString(id: userId)
            } else {
                RoomLinks.open(link, roomList: roomList, opener: RoomOpener(open: open(_:isSpace:)),
                               preview: RoomPreviewAction { preview = $0 }) { notifier.eventToFocus = ($0, $1) }
            }
        }
    }

    private func openNotificationRoom() {
        guard let roomId = notifier.roomToOpen, notifier.accountToOpen == nil, roomList.isLoaded else { return }
        startupChat = nil
        notifier.roomToOpen = nil
        showCreateSpace = false; showExplore = false; preview = nil
        let invite = notifier.inviteToOpen
        notifier.inviteToOpen = false
        let chat = notifier.opensChat
        notifier.opensChat = false
        if invite || roomList.invites.contains(where: { $0.id == roomId }) {
            notifier.threadToOpen = nil
            notifier.eventToFocus = nil
            inboxInvite = roomId
            showInbox = true
            return
        }
        showInbox = false
        if let root = notifier.threadToOpen {
            notifier.threadToOpen = nil
            showThread(roomId, root: root)
        } else {
            show(roomId, chat: chat)
        }
    }
}

private struct CallAccessoryModifier: ViewModifier {
    static let sourceID = "call"

    let show: Bool
    let namespace: Namespace.ID
    let onOpen: () -> Void

    static var supported: Bool {
        if #available(iOS 26.1, *) { return true }
        return false
    }

    func body(content: Content) -> some View {
        if #available(iOS 26.1, *) {
            content.tabViewBottomAccessory(isEnabled: show) {
                CallAccessory(onOpen: onOpen).matchedTransitionSource(id: Self.sourceID, in: namespace)
            }
        } else {
            content
        }
    }
}

private struct MinimizeTabBarOnScroll: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content.tabBarMinimizeBehavior(.onScrollDown)
        } else {
            content
        }
    }
}

private final class OpenedRooms {
    var ids: Set<String> = []
}

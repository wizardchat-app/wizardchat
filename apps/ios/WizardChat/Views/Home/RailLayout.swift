import SwiftUI
import WizardChatCore

enum RailPanel { case list, chat, members }

@Observable
final class RailNavigator {
    var selection: SidebarSelection = RailNavigator.savedSelection {
        didSet { UserDefaults.standard.set(Self.key(selection), forKey: "rail.selection") }
    }
    var room: Route? = RailNavigator.savedRoom {
        didSet { UserDefaults.standard.set(roomId, forKey: "rail.room") }
    }
    var path: [Route] = []
    private(set) var panel: RailPanel = RailNavigator.savedRoom == nil ? .list : .chat
    private(set) var settledPanel: RailPanel = RailNavigator.savedRoom == nil ? .list : .chat
    var drag: CGFloat = 0
    @ObservationIgnored var onSliding: ((Bool) -> Void)?
    @ObservationIgnored private var pendingOpen: Task<Void, Never>?
    private(set) var restoredId = UserDefaults.standard.string(forKey: "rail.room")

    var roomId: String? {
        switch room {
        case .room(let id)?, .chat(let id)?: id
        default: nil
        }
    }

    func open(_ route: Route) {
        restoredId = nil
        guard route != room else { return slide(to: .chat) }
        room = route
        path = []
        guard panel == .list else { return slide(to: .chat) }
        // Building the room blocks the main thread, so it slides in once its messages are there
        pendingOpen?.cancel()
        pendingOpen = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled { self?.slideWhenDrawn() }
        }
    }

    /// Waits until the main thread keeps up again, as drawing the messages would stall the slide
    private func slideWhenDrawn() {
        pendingOpen?.cancel()
        pendingOpen = Task { @MainActor [weak self] in
            for _ in 0..<10 {
                let start = ContinuousClock.now
                try? await Task.sleep(for: .milliseconds(16))
                if Task.isCancelled { return }
                if ContinuousClock.now - start < .milliseconds(30) { break }
            }
            self?.slide(to: .chat)
        }
    }

    func roomReady() {
        guard pendingOpen != nil else { return }
        slideWhenDrawn()
    }

    func show(_ next: RailPanel) {
        slide(to: next)
    }

    func offset(width: CGFloat) -> CGFloat {
        guard roomId != nil else { return width }
        return min(max(rest(panel, width: width) + drag, panel == .members ? -width : 0), width)
    }

    func settle(velocity: CGFloat, width: CGFloat) {
        let current = offset(width: width)
        let projected = current + velocity * 0.15
        let target: RailPanel = projected > width / 2 ? .list : projected < -width / 2 && panel == .members ? .members : .chat
        let distance = rest(target, width: width) - current
        slide(to: target, velocity: abs(distance) < 1 ? 0 : min(max(velocity / distance, 0), 12))
    }

    private func rest(_ panel: RailPanel, width: CGFloat) -> CGFloat {
        switch panel {
        case .list: width
        case .chat: 0
        case .members: -width
        }
    }

    private func slide(to next: RailPanel, velocity: CGFloat = 0) {
        pendingOpen?.cancel()
        pendingOpen = nil
        onSliding?(true)
        withAnimation(.interpolatingSpring(duration: WZ.MotionDuration.slow, bounce: 0, initialVelocity: velocity), completionCriteria: .removed) {
            drag = 0
            panel = room == nil ? .list : next
        } completion: { [self] in
            guard drag == 0 else { return }
            onSliding?(false)
            if settledPanel != panel { settledPanel = panel }
        }
    }

    private static func key(_ selection: SidebarSelection) -> String {
        switch selection {
        case .home: "home"
        case .dms: "dms"
        case .space(let id): id
        }
    }

    private static var savedRoom: Route? {
        UserDefaults.standard.string(forKey: "rail.room").map { .chat($0) }
    }

    private static var savedSelection: SidebarSelection {
        switch UserDefaults.standard.string(forKey: "rail.selection") {
        case nil, "home"?: .home
        case "dms"?: .dms
        case let id?: .space(id)
        }
    }
}

private struct RouteHandlerKey: EnvironmentKey {
    static let defaultValue: ((Route) -> Void)? = nil
}

extension EnvironmentValues {
    @Entry var voiceOpener: ((String) -> Void)?

    var routeHandler: ((Route) -> Void)? {
        get { self[RouteHandlerKey.self] }
        set { self[RouteHandlerKey.self] = newValue }
    }
}

struct RouteLink<Label: View>: View {
    let value: Route
    var voice = false
    @ViewBuilder let label: () -> Label
    @Environment(\.routeHandler) private var routeHandler
    @Environment(\.voiceOpener) private var voiceOpener

    init(value: Route, voice: Bool = false, @ViewBuilder label: @escaping () -> Label) {
        self.value = value
        self.voice = voice
        self.label = label
    }

    var body: some View {
        if voice, case .room(let id) = value, let voiceOpener {
            Button { voiceOpener(id) } label: {
                label().contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else if let routeHandler {
            Button { routeHandler(value) } label: {
                label().contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            NavigationLink(value: value, label: label)
        }
    }
}

struct RailRoomActions {
    var showList: (() -> Void)?
    let ready: () -> Void
}

private struct RailRoomActionsKey: EnvironmentKey {
    static let defaultValue: RailRoomActions? = nil
}

extension EnvironmentValues {
    @Entry var roomHidden = false
    @Entry var replySwipesLeft = false

    var railRoom: RailRoomActions? {
        get { self[RailRoomActionsKey.self] }
        set { self[RailRoomActionsKey.self] = newValue }
    }
}

struct RailLayout<RoomContent: View>: View {
    @ObservedObject var roomList: RoomListModel
    let nav: RailNavigator
    let onCreateSpace: () -> Void
    let onJoin: () -> Void
    let onExplore: () -> Void
    let onInbox: () -> Void
    let onOpenCall: () -> Void
    let onRoute: (Route) -> Void
    @ViewBuilder let roomContent: (Route) -> RoomContent

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.verticalSizeClass) private var heightClass
    @State private var showSettings = false
    @State private var showProfile = false
    @State private var settingsAfterProfile = false
    @State private var showSearch = false
    @State private var panelInset: CGFloat = 0
    @State private var safeBottom: CGFloat = 0

    var body: some View {
        GeometryReader { geo in
            if sizeClass == .regular, heightClass != .compact {
                regular(width: geo.size.width)
            } else {
                compact(width: geo.size.width)
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.bottom } action: { safeBottom = $0 }
        .background(theme.bgSecondary.ignoresSafeArea())
        .onAppear { nav.onSliding = { [weak roomList] in roomList?.holdUpdates($0) } }
        .fullScreenCover(isPresented: $showSettings) { SettingsView().preferredColorScheme(theme.colorScheme) }
        .fullScreenCover(isPresented: $showSearch) { RailSearchView(roomList: roomList, onRoute: onRoute) }
        .sheet(isPresented: $showProfile, onDismiss: {
            guard settingsAfterProfile else { return }
            settingsAfterProfile = false
            showSettings = true
        }) {
            RailProfileSheet(onSettings: {
                settingsAfterProfile = true
                showProfile = false
            })
        }
        .onChange(of: prefs.mergeHomeAndDms, initial: true) { _, merged in
            if merged, nav.selection == .dms { nav.selection = .home }
        }
        .onChange(of: roomList.isLoaded ? roomList.spaces.map(\.id) : nil, initial: true) { _, ids in
            guard case .space(let id) = nav.selection, let ids, !ids.contains(id) else { return }
            let replacement = roomList.spaces.first { $0.replaces.contains(id) }
            nav.selection = replacement.map { .space($0.id) } ?? .home
        }
    }

    private func compact(width: CGFloat) -> some View {
        ZStack(alignment: .leading) {
            navigationPane
                .modifier(RailSlide(nav: nav, pane: .list, width: width))
            if let roomId = nav.roomId {
                membersPane(roomId)
                    .modifier(RailSlide(nav: nav, pane: .members, width: width))
                roomPane(besideList: false)
                    .environment(\.roomHidden, nav.settledPanel != .chat)
                    .environment(\.replySwipesLeft, true)
                    .modifier(RailSlide(nav: nav, pane: .chat, width: width))
            }
        }
        .gesture(RailPanGesture(
            canBegin: { _, velocity in canPan(velocity: velocity) },
            onChange: { nav.drag = $0 },
            onEnd: { _, velocity in nav.settle(velocity: velocity, width: width) }
        ))
    }

    private func regular(width: CGFloat) -> some View {
        HStack(spacing: 0) {
            navigationPane.frame(width: min(WZ.Size.panel + WZ.Space.space12 + WZ.Space.space6, width * 0.45))
            ZStack(alignment: .trailing) {
                if nav.roomId != nil {
                    roomPane(besideList: true)
                        .mask { UnevenRoundedRectangle(topLeadingRadius: WZ.Radius.xl).ignoresSafeArea(edges: .bottom) }
                        .gesture(RailPanGesture(
                            canBegin: { _, velocity in velocity.x < 0 ? nav.panel != .members : nav.panel == .members },
                            onChange: { _ in },
                            onEnd: { _, velocity in nav.show(velocity < 0 ? .members : .chat) }
                        ))
                } else {
                    theme.bgPrimary
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: WZ.Radius.xl))
                        .ignoresSafeArea(edges: .bottom)
                }
                if nav.panel == .members, let roomId = nav.roomId {
                    membersPane(roomId)
                        .frame(width: WZ.Size.panel)
                        .overlay(alignment: .leading) { Rectangle().fill(theme.border).frame(width: WZ.BorderWidth.thin) }
                        .transition(.move(edge: .trailing))
                }
            }
        }
    }

    private var navigationPane: some View {
        HStack(alignment: .top, spacing: 0) {
            RailSidebar(roomList: roomList, nav: nav, onCreateSpace: onCreateSpace, onJoin: onJoin, onExplore: onExplore)
            NavigationStack {
                RoomListScreen(roomList: roomList, selection: nav.selection, onJoin: onJoin, onExplore: onExplore, embedded: true,
                               onSearch: nav.selection == .home ? { showSearch = true } : nil)
                    .id(nav.selection)
                    .contentMargins(.bottom, max(panelInset - safeBottom, 0), for: .scrollContent)
                    .environment(\.routeHandler, onRoute)
                    .clipShape(Rectangle())
                    .containerBackground(theme.bgPrimary, for: .navigation)
            }
            .safeAreaPadding(.top, WZ.Space.space4)
            .ignoresSafeArea(edges: .bottom)
        }
        .background(theme.bgPrimary.ignoresSafeArea())
        .overlay(alignment: .bottom) {
            RailUserPanel(roomList: roomList, onSettings: { showSettings = true },
                          onProfile: { showProfile = true }, onInbox: onInbox, onOpenCall: onOpenCall)
            .padding([.horizontal, .bottom], WZ.Space.space7)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { panelInset = $0 }
            .ignoresSafeArea(edges: .bottom)
        }
    }

    private func roomPane(besideList: Bool) -> some View {
        NavigationStack(path: Binding(get: { nav.path }, set: { nav.path = $0 })) {
            Group {
                if let room = nav.room { roomContent(room) }
            }
            .navigationDestination(for: Route.self) { roomContent($0).environment(\.railRoom, nil) }
        }
        .id(nav.room)
        .environment(\.railRoom, RailRoomActions(showList: besideList ? nil : { nav.show(.list) }, ready: { nav.roomReady() }))
    }

    private func membersPane(_ roomId: String) -> some View {
        NavigationStack {
            MembersView(roomId: roomId)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { nav.show(.chat) } label: { Image("ph-caret-left-bold") }
                            .accessibilityLabel(String(localized: "common.back"))
                    }
                }
        }
        .id(roomId)
            .background(theme.bgPrimary.ignoresSafeArea())
    }

    private func canPan(velocity: CGPoint) -> Bool {
        guard nav.roomId != nil else { return false }
        return switch nav.panel {
        case .list: velocity.x < 0
        case .members: velocity.x > 0
        case .chat: velocity.x > 0 && nav.path.isEmpty
        }
    }
}

private struct RailSlide: ViewModifier {
    let nav: RailNavigator
    let pane: RailPanel
    let width: CGFloat
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        let offset = nav.offset(width: width)
        switch pane {
        case .list: content.opacity(offset < 0 ? 0 : 1).accessibilityHidden(nav.panel != .list)
        case .members: content.opacity(offset < 0 ? 1 : 0).accessibilityHidden(nav.panel != .members)
        case .chat:
            let shape = RoundedRectangle(cornerRadius: offset == 0 ? 0 : WZ.Radius.xl)
            content
                .mask { shape.ignoresSafeArea() }
                .background {
                    shape.fill(theme.bgSecondary)
                        .shadow(color: .black.opacity(offset == 0 ? 0 : 0.25), radius: WZ.Space.space6)
                        .ignoresSafeArea()
                }
                .offset(x: offset)
                .allowsHitTesting(nav.panel == .chat)
                .accessibilityHidden(nav.panel != .chat)
        }
    }
}

struct RailPanGesture: UIGestureRecognizerRepresentable {
    let canBegin: (CGPoint, CGPoint) -> Bool
    let onChange: (CGFloat) -> Void
    let onEnd: (CGFloat, CGFloat) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        context.coordinator.canBegin = canBegin
        return pan
    }

    func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
        context.coordinator.canBegin = canBegin
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        let sign = SwipeToReplyGesture.leadingSign(recognizer.view)
        let x = recognizer.translation(in: recognizer.view).x * sign
        switch recognizer.state {
        case .changed: onChange(x)
        case .ended: onEnd(x, recognizer.velocity(in: recognizer.view).x * sign)
        case .cancelled, .failed: onEnd(0, 0)
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var canBegin: (CGPoint, CGPoint) -> Bool = { _, _ in false }

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer, let view = pan.view else { return false }
            let sign = SwipeToReplyGesture.leadingSign(view)
            let velocity = pan.velocity(in: view)
            guard abs(velocity.x) > abs(velocity.y) * 1.6 else { return false }
            var location = pan.location(in: view)
            if sign < 0 { location.x = view.bounds.width - location.x }
            return canBegin(location, CGPoint(x: velocity.x * sign, y: velocity.y))
        }
    }
}

private struct RailSidebar: View {
    @ObservedObject var roomList: RoomListModel
    let nav: RailNavigator
    let onCreateSpace: () -> Void
    let onJoin: () -> Void
    let onExplore: () -> Void

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @State private var order: [String]?
    @State private var dragging: String?
    @State private var dragStart = 0
    @State private var dragTranslation: CGFloat = 0
    @State private var suppressTap = false
    @GestureState private var gestureActive = false
    private let pitch = WZ.Size.railItem + WZ.Space.space4

    private var spaces: [SpaceSummary] {
        guard let order else { return roomList.spaces }
        return order.compactMap { roomList.space(id: $0) }
    }

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: WZ.Space.space4) {
                fixedItem(.home, icon: "house", label: "nav.home")
                if !prefs.mergeHomeAndDms {
                    fixedItem(.dms, icon: "chat-circle", label: "nav.dms")
                }
                if !roomList.spaces.isEmpty {
                    Capsule().fill(theme.border).frame(width: WZ.Space.space9, height: WZ.BorderWidth.thick)
                }
                VStack(spacing: WZ.Space.space4) {
                    ForEach(Array(spaces.enumerated()), id: \.element.id) { index, space in
                        spaceItem(space, index: index)
                    }
                }
                .coordinateSpace(.named("spaceRail"))
                addMenu
            }
            .padding(.top, WZ.Space.space4)
            .padding(.bottom, WZ.Space.space2 + WZ.Space.space12 + WZ.Space.space8)
        }
        .scrollDisabled(dragging != nil)
        .frame(width: WZ.Size.railItem + 2 * WZ.Space.space5 + WZ.Space.space2)
        .background {
            UnevenRoundedRectangle(topTrailingRadius: WZ.Radius.xl)
                .fill(theme.bgSecondary)
                .ignoresSafeArea(edges: .bottom)
        }
        .onChange(of: roomList.spaces.map(\.id)) { _, ids in
            guard dragging == nil, let order else { return }
            if order == ids || Set(order) != Set(ids) { self.order = nil }
        }
        .onChange(of: gestureActive) { _, active in
            if !active { endDrag() }
        }
    }

    private func select(_ selection: SidebarSelection) {
        nav.selection = selection
        nav.show(.list)
    }

    private func fixedItem(_ selection: SidebarSelection, icon: String, label: String) -> some View {
        let selected = nav.selection == selection
        return Button { select(selection) } label: {
            RailItem(unread: roomList.unreadState(of: selection), selected: selected) {
                Image.ph(icon, selected ? .fill : .regular)
                    .font(.system(size: WZ.SizeIcon.md))
                    .foregroundStyle(selected ? theme.textOnAccent : theme.textPrimary)
                    .frame(width: WZ.Size.railItem, height: WZ.Size.railItem)
                    .background(selected ? theme.accent : theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg))
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: String.LocalizationValue(label)))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func spaceItem(_ space: SpaceSummary, index: Int) -> some View {
        let selected = nav.selection == .space(space.id)
        let lifted = dragging == space.id
        return Button {
            if !suppressTap { select(.space(space.id)) }
        } label: {
            RailItem(unread: roomList.unreadState(of: .space(space.id)), selected: selected && !lifted) {
                AvatarView(name: space.name, url: space.avatarUrl, id: space.id, size: WZ.Size.railItem, cornerRadius: WZ.Radius.lg, initial: true)
            }
        }
        .buttonStyle(.plain)
        .scaleEffect(lifted ? 1.08 : 1)
        .shadow(color: .black.opacity(lifted ? 0.35 : 0), radius: WZ.Space.space4, y: WZ.Space.space2)
        .offset(y: lifted ? dragTranslation - CGFloat(index - dragStart) * pitch : 0)
        .zIndex(lifted ? 1 : 0)
        .animation(.easeOut(duration: WZ.MotionDuration.fast), value: lifted)
        .simultaneousGesture(reorder(space.id, index: index))
        .accessibilityLabel(space.name)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var addMenu: some View {
        Menu {
            Button(action: onCreateSpace) {
                Label(menu: String(localized: "space.create.title"), icon: "ph-plus-regular")
            }
            Button(action: onJoin) {
                Label(menu: String(localized: "space.join.title"), icon: "ph-link-simple-regular")
            }
            Button(action: onExplore) {
                Label(menu: String(localized: "explore.title"), icon: "ph-compass-regular")
            }
        } label: {
            Image("ph-plus-regular")
                .font(.system(size: WZ.SizeIcon.md))
                .foregroundStyle(theme.textPrimary)
                .frame(width: WZ.Size.railItem, height: WZ.Size.railItem)
                .background(theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg))
        }
        .accessibilityLabel(String(localized: "space.chooseCreateJoin"))
    }

    private func reorder(_ id: String, index: Int) -> some Gesture {
        LongPressGesture(minimumDuration: 0.3)
            .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .named("spaceRail")))
            .updating($gestureActive) { value, active, _ in
                if case .second(true, _) = value { active = true }
            }
            .onChanged { value in
                guard case .second(true, let drag) = value else { return }
                if dragging == nil {
                    suppressTap = true
                    order = spaces.map(\.id)
                    dragging = id
                    dragStart = index
                    dragTranslation = 0
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                }
                guard dragging == id, let drag, var ids = order, let current = ids.firstIndex(of: id) else { return }
                dragTranslation = drag.translation.height
                let target = min(max(dragStart + Int((dragTranslation / pitch).rounded()), 0), ids.count - 1)
                if target != current {
                    ids.move(fromOffsets: IndexSet(integer: current), toOffset: target > current ? target + 1 : target)
                    withAnimation(.easeOut(duration: WZ.MotionDuration.fast)) { order = ids }
                }
            }
            .onEnded { _ in endDrag() }
    }

    private func endDrag() {
        guard let id = dragging else { return }
        dragging = nil
        dragTranslation = 0
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { suppressTap = false }
        guard let ids = order, let to = ids.firstIndex(of: id), to != dragStart else {
            order = nil
            return
        }
        Task {
            do {
                try await roomList.client.moveSpace(spaceId: id, index: to)
            } catch {
                order = nil
            }
        }
    }
}

private struct RailItem<Icon: View>: View {
    let unread: UnreadState
    let selected: Bool
    @ViewBuilder let icon: () -> Icon
    @Environment(\.theme) private var theme

    var body: some View {
        icon()
            .overlay(alignment: .topTrailing) {
                if unread.mention {
                    MentionBadge(count: unread.mentions)
                        .overlay(Capsule().stroke(theme.bgSecondary, lineWidth: WZ.BorderWidth.thick))
                        .offset(x: WZ.Space.space2, y: -WZ.Space.space2)
                }
            }
            .frame(maxWidth: .infinity)
            .overlay(alignment: .leading) {
                UnevenRoundedRectangle(bottomTrailingRadius: WZ.Radius.sm, topTrailingRadius: WZ.Radius.sm)
                    .fill(theme.accent)
                    .frame(width: WZ.Space.space2, height: selected ? WZ.Space.space9 : (unread.unread ? WZ.Space.space4 : 0))
                    .animation(.snappy(duration: WZ.MotionDuration.normal), value: selected)
            }
            .contentShape(Rectangle())
    }
}

private struct RailUserPanel: View {
    @ObservedObject var roomList: RoomListModel
    let onSettings: () -> Void
    let onProfile: () -> Void
    let onInbox: () -> Void
    let onOpenCall: () -> Void

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var calls: CallManager
    @Environment(\.theme) private var theme

    private var callRoom: RoomSummary? { calls.isInCall ? calls.room : nil }

    private var subtitle: String {
        if let status = session.customStatus?.text, !status.isEmpty { return status }
        return (prefs.presenceOverride == .auto ? PresenceOverride(session.ownPresence) : prefs.presenceOverride).label
    }

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            HStack(spacing: WZ.Space.space4) {
                let name = session.displayName ?? session.userId ?? ""
                AvatarView(name: name, url: session.avatarUrl, id: session.userId, size: WZ.SizeAvatar.md, presenceOf: session.userId,
                           presenceRing: theme.bgTertiary)
                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                    Text(name)
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textPrimary)
                    if let callRoom {
                        (Text(calls.statusText).foregroundColor(calls.statusColor(theme))
                            + Text(verbatim: " · \(callRoom.displayName)").foregroundColor(theme.textSecondary))
                            .font(.wizard(WZ.FontSize.sm))
                            .contentTransition(.opacity)
                    } else {
                        Text(subtitle)
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textSecondary)
                    }
                }
                .lineLimit(1)
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
            .onTapGesture { if callRoom != nil { onOpenCall() } else { onSettings() } }
            .onLongPressGesture(minimumDuration: 0.4) {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                onProfile()
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityHint(String(localized: callRoom == nil ? "settings.title" : "call.returnToCall"))
            .accessibilityAction(.default) { if callRoom != nil { onOpenCall() } else { onSettings() } }
            .accessibilityAction(named: Text(String(localized: "settings.profile.title")), onProfile)
            if callRoom != nil { callControls }
            InboxButton(roomList: roomList, action: onInbox)
                .font(.system(size: WZ.SizeIcon.lg))
                .foregroundStyle(theme.textSecondary)
                .frame(width: WZ.Size.touchTarget, height: WZ.Size.touchTarget)
                .contentShape(Rectangle())
        }
        .padding(.leading, WZ.Space.space4)
        .padding(.trailing, WZ.Space.space3)
        .padding(.vertical, WZ.Space.space3)
        .background(theme.bgTertiary, in: RoundedRectangle(cornerRadius: WZ.Radius.xl))
        .overlay(RoundedRectangle(cornerRadius: WZ.Radius.xl).stroke(theme.border, lineWidth: WZ.BorderWidth.thin))
        .animation(.snappy(duration: WZ.MotionDuration.normal), value: callRoom?.id)
    }

    @ViewBuilder
    private var callControls: some View {
        HStack(spacing: 0) {
            if prefs.pushToTalk {
                PushToTalkButton(size: WZ.SizeControl.md, iconSize: WZ.SizeIcon.md, plain: true)
            } else {
                control(calls.micMuted ? "ph-microphone-slash-regular" : "ph-microphone-regular",
                        color: calls.micMuted ? theme.danger : theme.textPrimary,
                        label: calls.micMuted ? "call.unmute" : "call.mute") { calls.toggleMic() }
            }
            control(calls.deafened ? "ph-speaker-slash-regular" : "ph-speaker-high-regular",
                    color: calls.deafened ? theme.danger : theme.textPrimary,
                    label: calls.deafened ? "call.undeafen" : "call.deafen") { calls.toggleDeafen() }
            control("ph-phone-x-regular", color: theme.danger, label: "call.hangup") { calls.leave() }
        }
        .transition(.opacity.combined(with: .scale(scale: 0.9)))
    }

    private func control(_ icon: String, color: Color, label: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                .foregroundStyle(color)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: WZ.SizeControl.md, height: WZ.SizeControl.md)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

struct RailSearchView: View {
    @ObservedObject var roomList: RoomListModel
    let onRoute: (Route) -> Void

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var active = false

    var body: some View {
        NavigationStack {
            Group {
                if query.trimmingCharacters(in: .whitespaces).isEmpty {
                    RecentSearchesView(userId: session.userId) { query = $0 }
                } else {
                    GlobalSearchResults(roomList: roomList, query: query)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(theme.bgPrimary.ignoresSafeArea())
            .searchable(text: $query, isPresented: $active, placement: .navigationBarDrawer(displayMode: .always),
                        prompt: Text(String(localized: "nav.searchPlaceholder")))
            .onSubmit(of: .search) { RecentSearches.add(query, for: session.userId) }
            .navigationTitle(String(localized: "common.search"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Image("ph-x-regular") }
                        .accessibilityLabel(String(localized: "common.close"))
                }
            }
            .environment(\.routeHandler) { route in
                dismiss()
                onRoute(route)
            }
            .tint(theme.control)
        }
        .onAppear { active = true }
        .onChange(of: notifier.roomToOpen) { _, room in
            if room != nil { dismiss() }
        }
    }
}

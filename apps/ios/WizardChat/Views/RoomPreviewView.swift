import SwiftUI
import WizardChatCore

struct RoomPreviewRequest: Identifiable {
    let target: String
    let via: [String]
    let initial: PublicRoom?
    var id: String { target }

    init(_ idOrAliasOrLink: String, via servers: [String] = [], initial: PublicRoom? = nil) {
        let (target, via) = MatrixSession.joinTarget(idOrAliasOrLink, via: servers)
        if let event = target.range(of: "/$") {
            self.target = String(target[..<event.lowerBound])
        } else {
            self.target = target
        }
        self.via = via
        self.initial = initial
    }
}

struct RoomPreviewAction {
    var show: (RoomPreviewRequest) -> Void = { _ in }

    func callAsFunction(_ request: RoomPreviewRequest) { show(request) }
}

private struct RoomPreviewActionKey: EnvironmentKey {
    static let defaultValue = RoomPreviewAction()
}

extension EnvironmentValues {
    var roomPreview: RoomPreviewAction {
        get { self[RoomPreviewActionKey.self] }
        set { self[RoomPreviewActionKey.self] = newValue }
    }
}

private struct RoomPreviewHost: ViewModifier {
    @Binding var request: RoomPreviewRequest?
    let roomList: RoomListModel
    let onOpen: (String, Bool) -> Void

    func body(content: Content) -> some View {
        content
            .environment(\.roomPreview, RoomPreviewAction { request = $0 })
            .sheet(item: $request) { request in
                RoomPreviewView(request: request, roomList: roomList) { id, isSpace in
                    self.request = nil
                    onOpen(id, isSpace)
                }
            }
    }
}

extension View {
    func roomPreviewHost(_ request: Binding<RoomPreviewRequest?>, roomList: RoomListModel,
                         onOpen: @escaping (String, Bool) -> Void) -> some View {
        modifier(RoomPreviewHost(request: request, roomList: roomList, onOpen: onOpen))
    }
}

struct RoomPreviewView: View {
    let request: RoomPreviewRequest
    @ObservedObject var roomList: RoomListModel
    let onOpen: (String, Bool) -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    @State private var room: PublicRoom?
    @State private var failed = false
    @State private var inviter: String?
    @State private var children: [SpaceChild]?
    @State private var childrenLoaded = false
    @State private var busy = false
    @State private var accepting = false
    @State private var knocked = false

    private enum Action { case open, invite, knocking, knock, join }

    init(request: RoomPreviewRequest, roomList: RoomListModel, onOpen: @escaping (String, Bool) -> Void) {
        self.request = request
        self.roomList = roomList
        self.onOpen = onOpen
        _room = State(initialValue: request.initial)
    }

    private var roomId: String { room?.id ?? request.target }

    private var isSpace: Bool {
        room?.isSpace ?? roomList.allSpaces.contains { $0.id == roomId }
    }

    private var name: String { room?.name ?? room?.alias ?? request.target }

    private var action: Action {
        if roomList.isJoined(roomId) || roomList.allSpaces.contains(where: { $0.id == roomId }) { return .open }
        if roomList.invites.contains(where: { $0.id == roomId }) { return .invite }
        if knocked || roomList.knockedRoomIds.contains(roomId) { return .knocking }
        switch room?.membership {
        case "joined": return .open
        case "invited": return .invite
        case "knocked": return .knocking
        default: return MatrixSession.needsKnock(room?.joinRule) ? .knock : .join
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                if room == nil && !failed {
                    ProgressView().tint(theme.accent).frame(maxWidth: .infinity).padding(.vertical, WZ.Space.space9)
                } else {
                    details
                }
            }
            .background(theme.bgSecondary)
            .safeAreaInset(edge: .bottom) {
                if room != nil || failed { actions }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(theme.bgSecondary, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.close")) { dismiss() }
                }
            }
            .tint(theme.control)
        }
        .overlay(alignment: .top) { CopyToastView().padding(.top, WZ.Space.space2) }
        .presentationDetents([.medium, .large])
        .task { await load() }
    }

    private var details: some View {
        VStack(spacing: WZ.Space.space4) {
            AvatarView(name: name, url: room?.avatarUrl, id: room?.id, size: WZ.SizeAvatar.xl,
                       cornerRadius: isSpace ? WizardTheme.radiusMd : nil, initial: true)
            VStack(spacing: WZ.Space.space1) {
                Text(name)
                    .font(.wizard(WZ.FontSize.xl, .semibold))
                    .foregroundStyle(theme.textPrimary)
                    .multilineTextAlignment(.center)
                if let alias = room?.alias, alias != name {
                    Text(alias)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                        .textSelection(.enabled)
                }
            }
            if let room { chips(room) }
            if action == .invite, let inviter {
                Text(L10n.format("roomPreview.invitedBy", inviter))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            if failed && room == nil {
                Text(String(localized: "roomPreview.noPreview"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                    .multilineTextAlignment(.center)
            }
            if let topic = room?.topic, !topic.isEmpty {
                Text(topic)
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textPrimary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if isSpace {
                if let children {
                    spaceRooms(children)
                } else if !childrenLoaded {
                    ProgressView().tint(theme.accent).frame(maxWidth: .infinity).padding(.vertical, WZ.Space.space5)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, WZ.Space.space6)
        .padding(.vertical, WZ.Space.space4)
    }

    private func chips(_ room: PublicRoom) -> some View {
        HStack(spacing: WZ.Space.space2) {
            chip(room.isSpace ? String(localized: "explore.typeSpace")
                 : room.isDirect ? String(localized: "roomPreview.directMessage") : String(localized: "explore.typeRoom"))
            if let rule = joinRuleLabel(room.joinRule) { chip(rule) }
            chip(ExploreView.memberCountText(room.memberCount))
        }
    }

    private func chip(_ text: String) -> some View {
        Text(text)
            .font(.wizard(WZ.FontSize.xs, .medium))
            .foregroundStyle(theme.textMuted)
            .lineLimit(1)
            .padding(.horizontal, WZ.Space.space3)
            .padding(.vertical, WZ.Space.space1)
            .background(theme.fill, in: Capsule())
    }

    private func joinRuleLabel(_ rule: String?) -> String? {
        switch rule {
        case "public": return String(localized: "roomPreview.joinRulePublic")
        case "invite": return String(localized: "roomPreview.joinRuleInvite")
        case "knock", "knock_restricted": return String(localized: "roomPreview.joinRuleKnock")
        case "restricted": return String(localized: "roomPreview.joinRuleRestricted")
        default: return nil
        }
    }

    private func spaceRooms(_ children: [SpaceChild]) -> some View {
        VStack(alignment: .leading, spacing: WZ.Space.space3) {
            Text(String(localized: "roomPreview.spaceRooms"))
                .font(.wizard(WZ.FontSize.sm, .semibold))
                .foregroundStyle(theme.textMuted)
            if children.isEmpty {
                Text(String(localized: "roomPreview.noRooms"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            ForEach(children, id: \.id) { child in
                HStack(spacing: WZ.Space.space4) {
                    AvatarView(name: child.name, url: child.avatarUrl, id: child.id, size: WZ.SizeAvatar.md,
                               cornerRadius: WizardTheme.radiusSm, initial: true)
                    VStack(alignment: .leading, spacing: WZ.Space.space0) {
                        Text(child.name)
                            .font(.wizard(WZ.FontSize.md, .semibold))
                            .foregroundStyle(theme.textPrimary)
                        Text(ExploreView.memberCountText(child.memberCount))
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textMuted)
                    }
                    .lineLimit(1)
                    Spacer(minLength: WZ.Space.space4)
                    if child.joined {
                        Text(String(localized: "explore.joined"))
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textMuted)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, WZ.Space.space2)
    }

    private var actions: some View {
        VStack(spacing: WZ.Space.space3) {
            switch action {
            case .open:
                Button(String(localized: "roomPreview.open")) { onOpen(roomId, isSpace) }
                    .buttonStyle(PrimaryButtonStyle())
            case .invite:
                Button(String(localized: "roomPreview.accept")) { Task { await accept() } }
                    .buttonStyle(PrimaryButtonStyle(loading: accepting))
                Button(String(localized: "roomPreview.decline")) { Task { await decline() } }
                    .buttonStyle(SecondaryButtonStyle())
            case .knocking:
                Button(String(localized: "explore.knocking")) {}
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(true)
            case .knock:
                Text(String(localized: "explore.knockBody"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                    .multilineTextAlignment(.center)
                Button(String(localized: "explore.knock")) { Task { await knock() } }
                    .buttonStyle(PrimaryButtonStyle())
            case .join:
                Button(busy ? String(localized: "explore.joining") : String(localized: "common.join")) { Task { await join() } }
                    .buttonStyle(PrimaryButtonStyle())
            }
        }
        .disabled(busy)
        .padding(.horizontal, WZ.Space.space6)
        .padding(.vertical, WZ.Space.space4)
        .background(theme.bgSecondary)
    }

    private func load() async {
        guard let client = session.client else {
            failed = room == nil
            return
        }
        do {
            room = try await client.roomPreview(idOrAlias: request.target, via: request.via.isEmpty ? nil : request.via)
        } catch {
            if room == nil { failed = true }
        }
        if action == .invite, let info = try? await client.inviteInfo(roomId: roomId) {
            inviter = info.inviterName ?? info.inviterId
        }
        if room?.isSpace == true {
            children = try? await client.spaceHierarchy(spaceId: roomId).children
        }
        childrenLoaded = true
    }

    private func accept() async {
        busy = true
        accepting = true
        defer {
            busy = false
            accepting = false
        }
        do {
            try await session.requireClient.acceptInvite(roomId: roomId)
            onOpen(roomId, isSpace)
        } catch {
            CopyToast.shared.show(L10n.format("inbox.failedToAcceptInvite", "\(error)"))
        }
    }

    private func decline() async {
        busy = true
        defer { busy = false }
        do {
            try await session.requireClient.declineInvite(roomId: roomId)
            CopyToast.shared.show(String(localized: "roomPreview.declined"))
            dismiss()
        } catch {
            CopyToast.shared.show(L10n.format("inbox.failedToDeclineInvite", "\(error)"))
        }
    }

    private func knock() async {
        busy = true
        defer { busy = false }
        do {
            _ = try await session.knock(request.target, via: request.via)
            knocked = true
        } catch {
            CopyToast.shared.show(L10n.format("explore.knockFailed", "\(error)"))
        }
    }

    private func join() async {
        busy = true
        defer { busy = false }
        do {
            let id = try await session.join(request.target, via: request.via)
            if let room {
                onOpen(id, room.isSpace)
            } else {
                let details = try? await session.requireClient.roomDetails(roomId: id)
                onOpen(id, details?.isSpace ?? false)
            }
        } catch {
            CopyToast.shared.show(L10n.format("common.joinFailed", "\(error)"))
        }
    }
}

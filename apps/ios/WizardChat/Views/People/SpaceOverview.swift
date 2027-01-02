import WizardChatCore
import SwiftUI

struct SpaceOverviewView: View {
    let spaceId: String
    @ObservedObject var roomList: RoomListModel
    let onOpenRoom: (String) -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var children: [SpaceChild] = []
    @State private var loaded = false
    @State private var canManage = false
    @State private var editing = false
    @State private var preview: RoomPreviewRequest?
    @State private var leaving: SpaceChild?
    @State private var removing: SpaceChild?
    @State private var showCreateRoom = false
    @State private var showCreateSpace = false
    @State private var adding: AddSpaceChildrenSheet.Kind?
    @State private var error: String?

    private var suggested: [SpaceChild] { children.filter { $0.suggested && !$0.isSpace } }
    private var rooms: [SpaceChild] { children.filter { !$0.suggested && !$0.isSpace } }
    private var spaces: [SpaceChild] { children.filter(\.isSpace) }

    var body: some View {
        ThemedForm {
            if roomList.isUpgraded(spaceId) { Section { SpaceUpgradeNotice(spaceId: spaceId) } }
            section(String(localized: "space.suggested"), suggested)
            section(String(localized: "nav.rooms"), rooms)
            section(String(localized: "nav.spaces"), spaces)
            if editing {
                Section {
                    addRow("room.create.title", "ph-plus-regular") { showCreateRoom = true }
                    addRow("space.createSubspace", "ph-plus-regular") { showCreateSpace = true }
                    addRow("space.addExistingRooms", "ph-stack-plus-regular") { adding = .rooms }
                    addRow("space.addExistingSubSpace", "ph-stack-plus-regular") { adding = .spaces }
                }
            }
            if let error { Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error) }
        }
        .overlay {
            if loaded && children.isEmpty && !editing {
                ContentUnavailableView(String(localized: "nav.noRooms"), image: "ph-hash-straight-regular")
            }
        }
        .environment(\.editMode, .constant(editing ? .active : .inactive))
        .navigationTitle(String(localized: editing ? "space.manageRooms" : "space.overview"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if canManage {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(String(localized: editing ? "common.done" : "common.edit")) { withAnimation { editing.toggle() } }
                }
            }
        }
        .roomPreviewHost($preview, roomList: roomList) { id, isSpace in
            if isSpace { Task { await load() } } else { onOpenRoom(id) }
        }
        .confirmationDialog(leaveTitle, isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }),
                            titleVisibility: .visible, presenting: leaving) { child in
            Button(String(localized: "common.leave"), role: .destructive) { Task { await leave(child) } }
        }
        .confirmationDialog(L10n.format("room.members.removeConfirm", removing?.name ?? ""),
                            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible, presenting: removing) { child in
            Button(String(localized: "space.removeRoom"), role: .destructive) { Task { await remove(child) } }
        }
        .sheet(isPresented: $showCreateRoom, onDismiss: { Task { await load() } }) {
            CreateRoomView(spaceId: spaceId)
        }
        .sheet(isPresented: $showCreateSpace, onDismiss: { Task { await load() } }) {
            CreateRoomView(spaceId: spaceId, onSpaceCreated: { _ in })
        }
        .sheet(item: $adding, onDismiss: { Task { await load() } }) { kind in
            AddSpaceChildrenSheet(spaceId: spaceId, kind: kind, roomList: roomList, existing: Set(children.map(\.id)))
        }
        .task(id: spaceId) { await load() }
        .refreshable { await load() }
    }

    private var leaveTitle: String {
        guard let leaving else { return "" }
        return leaving.isSpace ? L10n.format("space.leaveConfirm", leaving.name) : L10n.format("room.info.leaveConfirm", leaving.name)
    }

    @ViewBuilder
    private func section(_ title: String, _ list: [SpaceChild]) -> some View {
        if !list.isEmpty {
            Section(title) {
                ForEach(list, id: \.id) { child in
                    row(child)
                        .swipeActions {
                            if !editing && child.joined {
                                Button(role: .destructive) { leaving = child } label: {
                                    Label(String(localized: "common.leave"), image: "ph-sign-out-regular")
                                }
                                .tint(theme.danger)
                            }
                        }
                }
                .onMove { from, to in move(list, from: from, to: to) }
                .moveDisabled(!editing)
            }
        }
    }

    @ViewBuilder
    private func row(_ child: SpaceChild) -> some View {
        if editing {
            label(child)
        } else if child.isSpace && child.joined {
            NavigationLink {
                SpaceOverviewView(spaceId: child.id, roomList: roomList, onOpenRoom: onOpenRoom)
            } label: { label(child) }
        } else {
            Button {
                if child.joined { onOpenRoom(child.id) } else { preview = RoomPreviewRequest(child.id, via: child.via) }
            } label: { label(child) }
            .buttonStyle(.plain)
        }
    }

    private func isVoice(_ child: SpaceChild) -> Bool { roomList.room(id: child.id)?.isVoice == true }

    private func label(_ child: SpaceChild) -> some View {
        SpaceChildLabel(child: child, isVoice: isVoice(child)) { trailing(child) }
    }

    @ViewBuilder
    private func trailing(_ child: SpaceChild) -> some View {
        if editing {
            if !child.isSpace {
                iconButton(child.suggested ? "ph-star-fill" : "ph-star-regular", theme.accent,
                           String(localized: child.suggested ? "space.unsetSuggested" : "space.setSuggested")) {
                    Task { await setSuggested(child, !child.suggested) }
                }
            }
            iconButton("ph-trash-regular", theme.danger, String(localized: "space.removeRoom")) { removing = child }
        } else {
            SpaceChildJoin(child: child, onPreview: { preview = $0 }, onJoined: load, onError: { error = $0 })
        }
    }

    private func iconButton(_ image: String, _ color: Color, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(image)
                .font(.system(size: WZ.SizeIcon.lg))
                .foregroundStyle(color)
                .frame(width: WZ.SizeIcon.lg, height: WZ.SizeIcon.lg)
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(label)
    }

    private func addRow(_ key: String.LocalizationValue, _ image: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: WZ.Space.space5) {
                Image(image).font(.system(size: WZ.SizeIcon.md)).frame(width: WZ.SizeAvatar.sm)
                Text(String(localized: key))
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .foregroundStyle(theme.control)
    }

    private func load() async {
        guard let client = session.client else { return }
        canManage = await session.canSendState("m.space.child", in: spaceId)
        if !canManage { editing = false }
        do {
            children = try await client.spaceChildren(spaceId: spaceId)
            error = nil
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
        loaded = true
    }

    private func leave(_ child: SpaceChild) async {
        do {
            try await session.requireClient.leave(roomId: child.id)
            await load()
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func remove(_ child: SpaceChild) async {
        do {
            try await session.requireClient.removeFromSpace(spaceId: spaceId, childId: child.id)
            children.removeAll { $0.id == child.id }
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func setSuggested(_ child: SpaceChild, _ on: Bool) async {
        do {
            try await session.requireClient.updateSpaceChild(spaceId: spaceId, childId: child.id, suggested: on, order: nil, clearOrder: false)
            if let index = children.firstIndex(where: { $0.id == child.id }) { children[index].suggested = on }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func move(_ list: [SpaceChild], from: IndexSet, to: Int) {
        var ordered = list.map(\.id)
        let moved = from.map { ordered[$0] }
        ordered.move(fromOffsets: from, toOffset: to)
        guard let movedId = moved.first else { return }
        let positions = Set(list.map(\.id))
        var queue = ordered.compactMap { id in list.first { $0.id == id } }
        children = children.map { positions.contains($0.id) ? queue.removeFirst() : $0 }
        Task {
            do {
                try await session.requireClient.reorderSpaceChildren(spaceId: spaceId, ordered: ordered, moved: movedId)
            } catch {
                self.error = L10n.format("common.error", error.localizedDescription)
                await load()
            }
        }
    }
}

struct SpaceChildLabel<Trailing: View>: View {
    let child: SpaceChild
    let isVoice: Bool
    @ViewBuilder let trailing: () -> Trailing
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: child.name, url: child.avatarUrl, id: child.id, size: WZ.SizeAvatar.md,
                       cornerRadius: child.isSpace ? WZ.Radius.md : nil, initial: true)
                .typeBadge(child.isSpace ? "stack" : isVoice ? "speaker-high" : "hash-straight",
                           isVoice ? .regular : .bold)
            VStack(alignment: .leading, spacing: 2) {
                Text(child.name).lineLimit(1).foregroundStyle(theme.textPrimary)
                if let topic = child.topic, !topic.isEmpty {
                    Text(topic).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            trailing()
        }
        .contentShape(Rectangle())
    }
}

struct SpaceChildJoin: View {
    let child: SpaceChild
    let onPreview: (RoomPreviewRequest) -> Void
    let onJoined: () async -> Void
    let onError: (String) -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var busy = false

    var body: some View {
        if busy {
            ProgressView()
        } else if child.knocked {
            Text(String(localized: "explore.knocking")).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
        } else if child.invited {
            pill("common.accept") { onPreview(RoomPreviewRequest(child.id, via: child.via)) }
        } else if !child.joined {
            let knock = MatrixSession.needsKnock(child.joinRule)
            pill(knock ? "explore.knock" : "common.join") { Task { await join(knock: knock) } }
        }
    }

    private func pill(_ title: String.LocalizationValue, action: @escaping () -> Void) -> some View {
        Button(String(localized: title), action: action)
            .font(.wizard(WZ.FontSize.sm, .semibold))
            .buttonStyle(.bordered)
            .tint(theme.control)
    }

    private func join(knock: Bool) async {
        busy = true
        defer { busy = false }
        do {
            if knock {
                _ = try await session.knock(child.id, via: child.via)
            } else {
                _ = try await session.join(child.id, via: child.via)
            }
            await onJoined()
        } catch {
            onError(L10n.format("common.error", error.localizedDescription))
        }
    }
}

struct BrowseRoomsRow: View {
    let action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        Button(action: action) {
            HStack(spacing: WZ.Space.space5) {
                Icon("compass", .regular, size: WZ.SizeIcon.lg).foregroundStyle(theme.accent)
                Text(String(localized: "space.browseRooms"))
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward")
                    .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                    .foregroundStyle(theme.textMuted)
            }
            .padding(WZ.Space.space5)
            .background(theme.bgSecondary, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct AddSpaceChildrenSheet: View {
    enum Kind: String, Identifiable { case rooms, spaces; var id: String { rawValue } }

    let spaceId: String
    let kind: Kind
    @ObservedObject var roomList: RoomListModel
    let existing: Set<String>

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var selected: Set<String> = []
    @State private var busy = false
    @State private var error: String?

    private struct Candidate: Identifiable {
        let id: String
        let name: String
        let avatarUrl: String?
        let avatarId: String
    }

    private var candidates: [Candidate] {
        let all: [Candidate] = switch kind {
        case .rooms:
            roomList.allJoinedRooms.filter { !$0.isDirect }
                .map { Candidate(id: $0.id, name: $0.displayName, avatarUrl: $0.avatarUrl, avatarId: $0.avatarId) }
        case .spaces:
            roomList.allSpaces.filter { $0.id != spaceId }
                .map { Candidate(id: $0.id, name: $0.name, avatarUrl: $0.avatarUrl, avatarId: $0.id) }
        }
        return all.filter { !existing.contains($0.id) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    var body: some View {
        NavigationStack {
            ThemedList {
                ForEach(candidates) { candidate in
                    Button {
                        if selected.contains(candidate.id) { selected.remove(candidate.id) } else { selected.insert(candidate.id) }
                    } label: {
                        HStack(spacing: WZ.Space.space5) {
                            AvatarView(name: candidate.name, url: candidate.avatarUrl, id: candidate.avatarId, size: WZ.SizeAvatar.sm,
                                       cornerRadius: kind == .spaces ? WZ.Radius.md : nil, initial: true)
                            Text(candidate.name).foregroundStyle(theme.textPrimary).lineLimit(1)
                            Spacer()
                            Image(selected.contains(candidate.id) ? "ph-check-circle-fill" : "ph-circle-regular")
                                .foregroundStyle(theme.accent)
                        }
                    }
                }
            }
            .overlay {
                if candidates.isEmpty {
                    ContentUnavailableView(String(localized: kind == .spaces ? "space.addExistingSubSpaceEmpty" : "space.noOtherRooms"),
                                           image: kind == .spaces ? "ph-squares-four-regular" : "ph-hash-straight-regular")
                }
            }
            .navigationTitle(String(localized: kind == .spaces ? "space.addExistingSubSpace" : "space.addRooms"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.add")) { Task { await add() } }.disabled(selected.isEmpty || busy)
                }
            }
            .safeAreaInset(edge: .bottom) {
                if let error { Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error).padding() }
            }
            .tint(theme.control)
        }
    }

    private func add() async {
        busy = true
        defer { busy = false }
        do {
            for id in selected { try await session.addChild(id, to: spaceId) }
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

import WizardChatCore
import SwiftUI

struct InboxView: View {
    @ObservedObject var roomList: RoomListModel
    let onOpenRoom: (String) -> Void
    let onOpenSpace: (String) -> Void
    let onOpenThread: (String, String) -> Void
    var invite: String?

    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    private enum Tab { case invites, mentions, threads }

    @State private var tab = Tab.invites
    @State private var busyId: String?
    @State private var acceptingId: String?
    @State private var errorMessage: String?
    @State private var preview: RoomPreviewRequest?
    @State private var inviters: [String: String] = [:]
    @State private var threads: [(room: RoomSummary, thread: UnreadThread)] = []
    @State private var mentions: [(room: RoomSummary, mention: UnreadMention)] = []
    @EnvironmentObject private var session: MatrixSession

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    tabs
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
                if let errorMessage {
                    Text(errorMessage)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.error)
                        .listRowBackground(Color.clear)
                }
                switch tab {
                case .invites:
                    if roomList.invites.isEmpty {
                        empty(String(localized: "inbox.emptyInvites"), icon: "ph-tray-regular")
                    } else {
                        Section {
                            ForEach(roomList.invites) { invite in inviteRow(invite) }
                        }
                    }
                case .threads:
                    if threads.isEmpty {
                        empty(String(localized: "inbox.emptyThreads"), icon: "ph-chat-dots-regular")
                    } else {
                        Section {
                            ForEach(threads, id: \.thread.rootEventId) { item in threadRow(item.room, item.thread) }
                        }
                    }
                case .mentions:
                    if roomList.mentionRooms.isEmpty {
                        empty(String(localized: "inbox.emptyMentions"), icon: "ph-bell-regular")
                    } else {
                        Section {
                            Button {
                                Task { await roomList.markAsRead(roomList.mentionRooms) }
                            } label: {
                                Label(String(localized: "common.markAllRead"), image: "ph-envelope-simple-open-regular")
                                    .foregroundStyle(theme.control)
                            }
                        }
                        Section {
                            if visibleMentions.isEmpty {
                                ForEach(roomList.mentionRooms) { room in mentionRow(room) }
                            } else {
                                ForEach(visibleMentions, id: \.mention.eventId) { item in mentionMessageRow(item.room, item.mention) }
                            }
                        }
                    }
                }
            }
            .navigationTitle(String(localized: "inbox.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.done")) { dismiss() }
                }
            }
            .tint(theme.control)
        }
        .task(id: roomList.mentionRooms.map { "\($0.id)|\($0.mentionCount)|\($0.lastActivity ?? 0)" }) {
            await loadMentions()
        }
        .task(id: roomList.threadRooms.map { "\($0.id)|\($0.unreadThreads)|\($0.lastActivity ?? 0)" }) {
            await loadThreads()
        }
        .onChange(of: invite, initial: true) { _, invite in
            if let invite { tab = .invites; preview = RoomPreviewRequest(invite) }
        }
        .roomPreviewHost($preview, roomList: roomList) { id, isSpace in
            if isSpace { onOpenSpace(id) } else { onOpenRoom(id) }
            dismiss()
        }
        .presentationDetents([.medium, .large])
    }

    /// Two equal halves, the active one raised, each with its count
    private var tabs: some View {
        HStack(spacing: WZ.Space.space1) {
            tabButton(String(localized: "inbox.tabInvites"), count: roomList.invites.count, color: theme.accent, tab: .invites)
            tabButton(String(localized: "inbox.tabMentions"), count: mentionCount, color: theme.danger, tab: .mentions)
            tabButton(String(localized: "inbox.tabThreads"), count: threads.count,
                      color: threads.contains { $0.thread.mentions > 0 } ? theme.danger : theme.accent, tab: .threads)
        }
        .padding(WZ.Space.space1)
        .background(theme.fill, in: Capsule())
    }

    private func tabButton(_ title: String, count: Int, color: Color, tab: Tab) -> some View {
        let isActive = self.tab == tab
        return Button {
            self.tab = tab
        } label: {
            HStack(spacing: WZ.Space.space3) {
                Text(title)
                    .font(.wizard(WZ.FontSize.md, isActive ? .semibold : .regular))
                if count > 0 {
                    CountBadge(count: count, color: color)
                }
            }
            .foregroundStyle(isActive ? theme.textPrimary : theme.textMuted)
            .frame(maxWidth: .infinity)
            .frame(height: WZ.Space.space10)
            .background(isActive ? theme.bgTertiary : .clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func empty(_ text: String, icon: String) -> some View {
        VStack(spacing: WZ.Space.space4) {
            Image(icon)
                .font(.system(size: WZ.SizeIcon.xl))
                .foregroundStyle(theme.textMuted)
            Text(text)
                .font(.wizard(WZ.FontSize.md))
                .foregroundStyle(theme.textMuted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, WZ.Space.space10)
        .listRowBackground(Color.clear)
    }

    /// The room's avatar with the same type badge the room list shows
    private func avatar(_ room: RoomSummary) -> some View {
        AvatarView(name: room.displayName, url: room.avatarUrl, id: room.avatarId, size: WZ.SizeAvatar.md, initial: !room.isDirect)
            .overlay(alignment: .bottomTrailing) {
                if !room.isDirect {
                    Image(room.isSpace ? "ph-stack-regular" : room.isVoice ? "ph-speaker-high-regular" : "ph-hash-straight-bold")
                        .font(.system(size: WZ.SizeIcon.xs))
                        .foregroundStyle(theme.textMuted)
                        .frame(width: WZ.Space.space7, height: WZ.Space.space7)
                        .background(theme.bgPrimary, in: Circle())
                        .overlay(Circle().stroke(theme.border, lineWidth: WZ.BorderWidth.thin))
                        .offset(x: WZ.Space.space2, y: WZ.Space.space2)
                }
            }
    }

    private func roundButton(_ icon: String, label: String, background: Color, foreground: Color,
                             loading: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Group {
                if loading {
                    ProgressView().tint(foreground)
                } else {
                    Image(icon)
                        .font(.system(size: WZ.SizeIcon.sm, weight: .bold))
                        .foregroundStyle(foreground)
                }
            }
            .frame(width: WZ.Space.space10, height: WZ.Space.space10)
            .background(background, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func inviteRow(_ invite: RoomSummary) -> some View {
        HStack(spacing: WZ.Space.space5) {
            avatar(invite)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(invite.displayName)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                if let inviter = inviters[invite.id] {
                    Text(L10n.format("inbox.invitedBy", inviter))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            roundButton("ph-x-bold", label: String(localized: "common.decline"), background: theme.fill,
                        foreground: theme.textPrimary) { Task { await decline(invite) } }
                .opacity(acceptingId == invite.id ? 0.4 : 1)
            roundButton("ph-check-bold", label: String(localized: "common.accept"), background: theme.accent,
                        foreground: theme.textOnAccent, loading: acceptingId == invite.id) { Task { await accept(invite) } }
        }
        .contentShape(Rectangle())
        .onTapGesture { preview = RoomPreviewRequest(invite.id) }
        .task(id: invite.id) {
            if let info = try? await session.client?.inviteInfo(roomId: invite.id) {
                inviters[invite.id] = info.inviterName ?? info.inviterId
            }
        }
        .allowsHitTesting(busyId != invite.id)
        .opacity(busyId == invite.id && acceptingId != invite.id ? 0.5 : 1)
    }

    private func mentionRow(_ room: RoomSummary) -> some View {
        HStack(spacing: WZ.Space.space5) {
            avatar(room)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(room.displayName)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Text(room.mentionCount == 1 ? String(localized: "inbox.youWereMentioned") : L10n.format("inbox.youWereMentionedTimes", room.mentionCount))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            MentionBadge(count: room.mentionCount)
            markReadButton(room)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            onOpenRoom(room.id)
            dismiss()
        }
        .swipeActions(edge: .trailing) {
            Button { Task { await roomList.markAsRead([room]) } } label: {
                Label(String(localized: "common.markRead"), image: "ph-envelope-simple-open-regular")
            }
            .tint(theme.accent)
        }
    }

    private func markReadButton(_ room: RoomSummary) -> some View {
        roundButton("ph-envelope-simple-open-regular", label: String(localized: "common.markRead"), background: theme.fill,
                    foreground: theme.textPrimary) { Task { await roomList.markAsRead([room]) } }
    }

    private var visibleMentions: [(room: RoomSummary, mention: UnreadMention)] {
        let ids = Set(roomList.mentionRooms.map(\.id))
        return mentions.filter { ids.contains($0.room.id) }
    }

    private var mentionCount: Int {
        visibleMentions.isEmpty ? roomList.mentionRooms.count : visibleMentions.count
    }

    private func mentionMessageRow(_ room: RoomSummary, _ mention: UnreadMention) -> some View {
        HStack(spacing: WZ.Space.space5) {
            avatar(room)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(room.displayName)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Text(L10n.format("inbox.mentionedYou",
                                 Self.withVia(mention.persona, account: mention.senderName ?? mention.sender)))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            markReadButton(room)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            onOpenRoom(room.id)
            dismiss()
        }
        .swipeActions(edge: .trailing) {
            Button { Task { await roomList.markAsRead([room]) } } label: {
                Label(String(localized: "common.markRead"), image: "ph-envelope-simple-open-regular")
            }
            .tint(theme.accent)
        }
    }

    private func threadRow(_ room: RoomSummary, _ thread: UnreadThread) -> some View {
        let sender = Self.withVia(thread.latestPersona, account: thread.latestSenderName ?? thread.latestSender)
        return HStack(spacing: WZ.Space.space5) {
            avatar(room)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(thread.rootBody.map { "\(room.displayName) · \($0)" } ?? room.displayName)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                Text(thread.latestBody.map { L10n.format("inbox.threadReply", sender, $0) }
                     ?? L10n.format("inbox.threadReplied", sender))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            UnreadDot(mention: thread.mentions > 0)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            onOpenThread(room.id, thread.rootEventId)
            dismiss()
        }
    }

    private static func withVia(_ persona: PersonaView?, account: String) -> String {
        guard let name = persona?.displayName else { return account }
        return "\(name) (\(L10n.plain("timeline.personaVia", account)))"
    }

    private func loadMentions() async {
        guard let client = session.client else { return }
        var found: [(room: RoomSummary, mention: UnreadMention)] = []
        for room in roomList.mentionRooms {
            guard let unread = try? await client.unreadMentions(roomId: room.id, limit: 15) else { continue }
            found += unread.map { (room: room, mention: $0) }
        }
        mentions = Array(found.sorted { $0.mention.timestamp > $1.mention.timestamp }.prefix(50))
    }

    private func loadThreads() async {
        guard let client = session.client else { return }
        var found: [(room: RoomSummary, thread: UnreadThread)] = []
        for room in roomList.threadRooms {
            guard let unread = try? await client.unreadThreads(roomId: room.id) else { continue }
            found += unread.map { (room: room, thread: $0) }
        }
        threads = found.sorted { $0.thread.latestTimestamp > $1.thread.latestTimestamp }
    }

    private func accept(_ invite: RoomSummary) async {
        busyId = invite.id
        acceptingId = invite.id
        errorMessage = nil
        defer {
            busyId = nil
            acceptingId = nil
        }
        do {
            try await roomList.accept(invite)
            if roomList.spaces.contains(where: { $0.id == invite.id }) { onOpenSpace(invite.id) } else { onOpenRoom(invite.id) }
            dismiss()
        } catch {
            errorMessage = L10n.format("common.error", "\(error)")
        }
    }

    private func decline(_ invite: RoomSummary) async {
        busyId = invite.id
        errorMessage = nil
        defer { busyId = nil }
        do {
            try await roomList.decline(invite)
        } catch {
            errorMessage = L10n.format("common.error", "\(error)")
        }
    }
}

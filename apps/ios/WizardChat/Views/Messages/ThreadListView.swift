import SwiftUI
import WizardChatCore

private enum ThreadSort: String {
    case activity, newest
}

struct ThreadListView: View {
    let room: RoomSummary
    let client: WizardClient

    @Environment(\.theme) private var theme
    @EnvironmentObject private var prefs: AppPreferences
    @AppStorage("threadSort") private var sort = ThreadSort.activity
    @State private var openThread: IdentifiedString?
    @State private var unreads: [String: ThreadUnread] = [:]
    @State private var mine = false
    @State private var loadedMine: Bool?
    @State private var threads: [ThreadInfo] = []
    @State private var next: String?
    @State private var loading = true
    @State private var error: String?

    private var sorted: [ThreadInfo] {
        threads.sorted { time(of: $0) > time(of: $1) }
    }

    private func time(of thread: ThreadInfo) -> Int {
        sort == .newest ? thread.timestamp : thread.latestTimestamp ?? thread.timestamp
    }

    var body: some View {
        List {
            Section {
                Picker("", selection: $mine) {
                    Text(String(localized: "timeline.threadsAll")).tag(false)
                    Text(String(localized: "timeline.threadsMy")).tag(true)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }

            Section {
                if let error {
                    StatusText(text: error).listRowBackground(Color.clear)
                } else if threads.isEmpty && !loading {
                    Text(String(localized: mine ? "timeline.threadListEmptyMy" : "timeline.threadListEmpty"))
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textMuted)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, WZ.Space.space8)
                        .listRowBackground(Color.clear)
                }
                ForEach(sorted, id: \.rootEventId) { thread in
                    Button { openThread = IdentifiedString(id: thread.rootEventId) } label: {
                        ThreadRow(thread: thread, roomId: room.id, time: time(of: thread), unread: unreads[thread.rootEventId])
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(theme.groupedRow)
                    .contextMenu {
                        if unreads[thread.rootEventId] != nil {
                            Button { markRead(thread.rootEventId) } label: {
                                Label(menu: String(localized: "common.markRead"), icon: "ph-envelope-simple-open-regular")
                            }
                        }
                    }
                }
                if loading || (next != nil && error == nil) {
                    ProgressView().tint(theme.accent)
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                        .task(id: next) {
                            if next != nil, !loading { Task { await load(more: true) } }
                        }
                }
            }
        }
        .listStyle(.insetGrouped)
        .listSectionSpacing(WZ.Space.space5)
        .scrollContentBackground(.hidden)
        .background(theme.groupedBackground.ignoresSafeArea())
        .navigationTitle(String(localized: "timeline.threads"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker(String(localized: "nav.sortBy"), selection: $sort) {
                        Text(String(localized: "nav.sortActivity")).tag(ThreadSort.activity)
                        Text(String(localized: "timeline.threadsSortNewest")).tag(ThreadSort.newest)
                    }
                    .pickerStyle(.inline)
                } label: {
                    Image("ph-sort-ascending-regular")
                }
                .accessibilityLabel(String(localized: "nav.sortBy"))
            }
        }
        .tint(theme.control)
        .navigationDestination(item: $openThread) { root in
            RoomView(room: room, client: client, threadRoot: root.id)
        }
        // Also runs when coming back from a thread, where the list should keep its place
        .task(id: mine) {
            if loadedMine == mine { await refresh() } else { await load(more: false) }
        }
        .task(id: "\(room.unreadMessages)|\(room.unreadMentions)|\(room.unreadThreads)|\(room.lastActivity ?? 0)") { await loadUnreads() }
        .onChange(of: room.lastActivity) { Task { await refresh() } }
    }

    private func loadUnreads() async {
        guard let list = try? await client.threadUnreads(roomId: room.id) else { return }
        unreads = Dictionary(list.map { ($0.rootEventId, $0) }, uniquingKeysWith: { a, _ in a })
    }

    private func markRead(_ root: String) {
        Task {
            let thread = try? await client.timelineOf(roomId: room.id, kind: .thread(.init(rootEventId: root)))
            try? await thread?.markAsRead(_private: !prefs.sendReadReceipts)
            await loadUnreads()
        }
    }

    private func refresh() async {
        if threads.isEmpty {
            await load(more: false)
            return
        }
        let requested = mine
        guard let page = try? await client.threads(roomId: room.id, mine: requested, from: nil), requested == mine else { return }
        let fresh = Set(page.threads.map(\.rootEventId))
        threads = page.threads + threads.filter { !fresh.contains($0.rootEventId) }
    }

    private func load(more: Bool) async {
        if !more {
            threads = []
            next = nil
            loadedMine = mine
        }
        loading = true
        error = nil
        defer { loading = false }
        do {
            let page = try await client.threads(roomId: room.id, mine: mine, from: more ? next : nil)
            threads += page.threads.filter { new in !threads.contains { $0.rootEventId == new.rootEventId } }
            next = page.next
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct ThreadRow: View {
    let thread: ThreadInfo
    let roomId: String
    let time: Int
    let unread: ThreadUnread?
    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var roles: RoleStore
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme
    @State private var name: String?
    @State private var avatarUrl: String?
    @State private var latestName: String?

    private var title: String {
        if !thread.title.isEmpty { return thread.title }
        return thread.deleted ? String(localized: "timeline.messageDeleted") : String(localized: "timeline.threadPanel")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space2) {
            HStack(alignment: .firstTextBaseline, spacing: WZ.Space.space3) {
                Text(title)
                    .font(.wizard(WZ.FontSize.lg, unread == nil ? .medium : .bold))
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(thread.preview.isEmpty ? 2 : 1)
                Spacer(minLength: WZ.Space.space0)
                Text(Date(timeIntervalSince1970: Double(time) / 1000), format: .relative(presentation: .named))
                    .font(.wizard(WZ.FontSize.xs))
                    .foregroundStyle(theme.textMuted)
                    .lineLimit(1)
                    .fixedSize()
                if let unread { UnreadDot(mention: unread.mentions > 0) }
            }
            if !thread.preview.isEmpty {
                Text(thread.preview)
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textMuted)
                    .lineLimit(1)
            }
            HStack(spacing: WZ.Space.space4) {
                HStack(spacing: WZ.Space.space3) {
                    AvatarView(name: rootName, url: thread.persona.avatar(or: avatarUrl), id: thread.persona.colorId(or: thread.sender), size: WZ.SizeAvatar.xs)
                    RoleNameLabel(name: rootName, role: roles.role(of: thread.sender, in: roomId), userId: thread.persona.colorId(or: thread.sender),
                                  font: .wizard(WZ.FontSize.sm, .semibold), size: WZ.FontSize.sm, showIcon: false)
                }
                HStack(spacing: WZ.Space.space2) {
                    Image("ph-chat-dots-regular").resizable().frame(width: WZ.SizeIcon.sm, height: WZ.SizeIcon.sm)
                    Text(verbatim: "\(thread.replies)").font(.wizard(WZ.FontSize.sm))
                }
                .fixedSize()
                .foregroundStyle(theme.textMuted)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(L10n.format("timeline.threadReplies", thread.replies))
                latest
            }
        }
        .padding(.vertical, WZ.Space.space2)
        .contentShape(Rectangle())
        .task(id: [thread.rootEventId, thread.latestSender]) {
            let profile = await session.memberProfile(thread.sender, in: roomId)
            name = profile.name
            avatarUrl = profile.avatarUrl
            if let latest = thread.latestSender {
                latestName = await session.memberProfile(latest, in: roomId).name
            }
        }
    }

    @ViewBuilder
    private var latest: some View {
        if let sender = thread.latestSender, let text = thread.latestTitle {
            let style = NameStyle(
                color: theme.nameColor(roles.role(of: sender, in: roomId), mode: prefs.roleColors, userId: thread.latestPersona.colorId(or: sender)),
                dot: nil, emoji: nil
            )
            let font = Font.wizard(WZ.FontSize.sm, .semibold)
            (theme.nameText(thread.latestPersona?.displayName ?? latestName ?? sender, style: style, font: font, size: WZ.FontSize.sm)
                + Text(verbatim: ": \(text)").font(.wizard(WZ.FontSize.sm)).foregroundColor(theme.textMuted))
                .lineLimit(1)
        }
    }

    private var rootName: String {
        thread.persona?.displayName ?? name ?? thread.sender
    }
}

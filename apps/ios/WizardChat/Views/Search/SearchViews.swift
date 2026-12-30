import WizardChatCore
import SwiftUI

struct HighlightedText: View {
    let text: String
    let query: String
    var font: Font = .wizard(WZ.FontSize.md)
    @Environment(\.theme) private var theme

    var body: some View {
        Text(attributed).font(font)
    }

    private var attributed: AttributedString {
        var result = AttributedString(text)
        let needle = query.trimmingCharacters(in: .whitespaces)
        guard !needle.isEmpty else { return result }
        var start = result.startIndex
        while start < result.endIndex,
              let range = result[start...].range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) {
            result[range].foregroundColor = theme.accent
            result[range].inlinePresentationIntent = .stronglyEmphasized
            start = range.upperBound
        }
        return result
    }
}

extension String {
    /// A message can match the words of a query apart from each other
    func match(of query: String) -> String {
        let found = { (part: String) in self.range(of: part, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        if found(query) { return query }
        return query.split(separator: " ").map(String.init).first(where: found) ?? query
    }

    func snippet(around query: String, radius: Int = 60) -> String {
        guard let range = self.range(of: query, options: [.caseInsensitive, .diacriticInsensitive]) else {
            return String(prefix(radius * 2))
        }
        let start = index(range.lowerBound, offsetBy: -radius, limitedBy: startIndex) ?? startIndex
        let end = index(range.upperBound, offsetBy: radius, limitedBy: endIndex) ?? endIndex
        var piece = String(self[start..<end]).replacingOccurrences(of: "\n", with: " ")
        if start > startIndex { piece = "..." + piece }
        if end < endIndex { piece += "..." }
        return piece
    }
}

struct RoomSearchView: View {
    @Environment(\.timeFormat) private var timeFormat
    let room: RoomSummary
    let onJump: (String) -> Void

    @StateObject private var model: TimelineModel
    @Environment(\.theme) private var theme
    @State private var query = ""
    @FocusState private var searchFocused: Bool

    init(room: RoomSummary, client: WizardClient, onJump: @escaping (String) -> Void) {
        self.room = room
        self.onJump = onJump
        _model = StateObject(wrappedValue: TimelineModel(
            client: client, roomId: room.id, onlyTypes: [.text, .notice, .emote, .file, .image, .video, .audio, .location]))
    }

    private var needle: String { query.trimmingCharacters(in: .whitespaces) }

    private var results: [ChatEntry] {
        guard !needle.isEmpty else { return [] }
        return model.entries.reversed().filter { entry in
            guard entry.eventId != nil else { return false }
            return entry.summary.localizedCaseInsensitiveContains(needle)
                || entry.senderName.localizedCaseInsensitiveContains(needle)
        }
    }

    var body: some View {
        let results = results
        List {
            ForEach(results) { entry in
                Button { if let id = entry.eventId { onJump(id) } } label: { row(entry) }
                    .buttonStyle(.plain)
                    .listRowBackground(theme.bgSecondary)
            }
            if !needle.isEmpty {
                footer(isEmpty: results.isEmpty)
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(theme.bgSecondary)
        .overlay {
            if needle.isEmpty {
                ContentUnavailableView(String(localized: "search.title"), image: "ph-magnifying-glass-regular",
                                       description: Text(String(localized: "search.roomHint")))
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: String(localized: "search.thisRoom"))
        .searchFocused($searchFocused)
        .autocorrectionDisabled()
        .navigationTitle(String(localized: "common.search"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.start() }
        .task {
            try? await Task.sleep(for: .milliseconds(400))
            searchFocused = true
        }
    }

    private func row(_ entry: ChatEntry) -> some View {
        HStack(alignment: .top, spacing: WZ.Space.space4) {
            AvatarView(name: entry.senderName, url: entry.senderAvatarUrl, id: entry.colorId, size: WZ.SizeAvatar.sm)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                HStack {
                    HighlightedText(text: entry.senderName, query: needle, font: .wizard(WZ.FontSize.md, .semibold))
                    if let account = entry.personaAccountName {
                        Text(L10n.plain("timeline.personaVia", account))
                            .font(.wizard(WZ.FontSize.xs))
                            .foregroundStyle(theme.textMuted)
                            .lineLimit(1)
                    }
                    Spacer()
                    Text(entry.timestamp.dateTimeText(timeFormat))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
                HighlightedText(text: entry.summary.snippet(around: needle), query: needle)
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(3)
            }
        }
        .padding(.vertical, WZ.Space.space1)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func footer(isEmpty: Bool) -> some View {
        if !model.reachedStart {
            HStack(spacing: WZ.Space.space4) {
                ProgressView()
                Text(String(localized: "search.searchingOlder")).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
            }
            .frame(maxWidth: .infinity)
            .padding(WZ.Space.space6)
            .task(id: needle) {
                while !Task.isCancelled && !model.reachedStart {
                    await model.paginateBackwards()
                    try? await Task.sleep(for: .milliseconds(100))
                }
            }
        } else if isEmpty {
            Text(String(localized: "search.noResults")).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.textMuted)
                .frame(maxWidth: .infinity)
                .padding(WZ.Space.space8)
        }
    }
}

enum RecentSearches {
    private static let limit = 8

    private static func key(_ userId: String) -> String { "recentSearches.\(userId)" }

    static func all(_ userId: String?) -> [String] {
        userId.flatMap { UserDefaults.standard.stringArray(forKey: key($0)) } ?? []
    }

    static func add(_ query: String, for userId: String?) {
        let term = query.trimmingCharacters(in: .whitespaces)
        guard let userId, term.count >= 2 else { return }
        let others = all(userId).filter { $0.caseInsensitiveCompare(term) != .orderedSame }
        UserDefaults.standard.set(Array(([term] + others).prefix(limit)), forKey: key(userId))
    }

    static func forget(_ userId: String) {
        UserDefaults.standard.removeObject(forKey: key(userId))
    }
}

struct RecentSearchesView: View {
    let userId: String?
    let onPick: (String) -> Void

    @Environment(\.theme) private var theme
    @State private var terms: [String]

    init(userId: String?, onPick: @escaping (String) -> Void) {
        self.userId = userId
        self.onPick = onPick
        _terms = State(initialValue: RecentSearches.all(userId))
    }

    var body: some View {
        if !terms.isEmpty {
            List {
                Section {
                    ForEach(terms, id: \.self) { term in
                        Button { onPick(term) } label: {
                            HStack(spacing: WZ.Space.space5) {
                                Image("ph-clock-counter-clockwise-regular").foregroundStyle(theme.textMuted)
                                Text(term).font(.wizard(WZ.FontSize.lg)).foregroundStyle(theme.textPrimary).lineLimit(1)
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    HStack {
                        Text(String(localized: "search.recent"))
                        Spacer()
                        Button(String(localized: "common.clear")) {
                            if let userId { RecentSearches.forget(userId) }
                            terms = []
                        }
                        .font(.wizard(WZ.FontSize.sm))
                    }
                }
                .listRowBackground(theme.groupedRow)
            }
            .scrollContentBackground(.hidden)
            .background(theme.bgPrimary)
        }
    }
}

struct GlobalSearchResults: View {
    @ObservedObject var roomList: RoomListModel
    let query: String

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.theme) private var theme
    @State private var messages: [MessageHit] = []
    @State private var searchingMessages = false

    private var prefix: Character? { query.first.flatMap { "#@*".contains($0) ? $0 : nil } }
    private var text: String {
        var trimmed = query.trimmingCharacters(in: .whitespaces)
        if prefix != nil { trimmed.removeFirst() }
        return trimmed.trimmingCharacters(in: .whitespaces)
    }

    private func rank<T>(_ items: [T], name: (T) -> String) -> [T] {
        guard !text.isEmpty else { return items }
        let lower = text.lowercased()
        let matching = items.filter { name($0).lowercased().contains(lower) }
        return matching.filter { name($0).lowercased().hasPrefix(lower) }
            + matching.filter { !name($0).lowercased().hasPrefix(lower) }
    }

    private var rooms: [RoomSummary] {
        let all = roomList.allJoinedRooms
        switch prefix {
        case "#": return rank(all.filter { !$0.isDirect }, name: \.displayName)
        case "@": return rank(all.filter(\.isDirect), name: \.displayName)
        case "*": return []
        default: return rank(all, name: \.displayName)
        }
    }

    private var spaces: [SpaceSummary] {
        guard prefix == nil || prefix == "*" else { return [] }
        return rank(roomList.spaces, name: \.name)
    }

    var body: some View {
        let rooms = Array(rooms.prefix(prefix == nil ? 12 : 40))
        let spaces = Array(spaces.prefix(8))
        List {
            if !rooms.isEmpty {
                Section(String(localized: "search.global.roomsAndDms")) {
                    ForEach(rooms) { room in
                        Button {
                            remember()
                            openRoom(room.id, notifier: notifier)
                        } label: { roomRow(room) }
                            .buttonStyle(.plain)
                    }
                }
                .listRowBackground(theme.groupedRow)
            }
            if !spaces.isEmpty {
                Section(String(localized: "room.settings.permissions.groups.spaces")) {
                    ForEach(spaces) { space in
                        RouteLink(value: Route.space(space.id)) {
                            row(name: space.name, avatarUrl: space.avatarUrl, id: space.id, isSpace: true, initial: true, icon: "ph-squares-four-regular")
                        }
                        .simultaneousGesture(TapGesture().onEnded { remember() })
                    }
                }
                .listRowBackground(theme.groupedRow)
            }
            if prefix == nil && text.count >= 3 {
                Section {
                    ForEach(messages) { hit in
                        Button {
                            remember()
                            notifier.threadToOpen = hit.threadRoot
                            if hit.threadRoot == nil { notifier.eventToFocus = (hit.roomId, hit.eventId) }
                            notifier.opensChat = true
                            openRoom(hit.roomId, notifier: notifier)
                        } label: { messageRow(hit) }
                            .buttonStyle(.plain)
                    }
                    if searchingMessages {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if messages.isEmpty {
                        Text(String(localized: "search.noResults")).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.textMuted)
                    }
                } header: {
                    Text(String(localized: "room.settings.permissions.groups.messages"))
                }
                .listRowBackground(theme.groupedRow)
            }
            if rooms.isEmpty && spaces.isEmpty && (prefix != nil || text.count < 3) {
                Text(String(localized: "common.noResults")).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.textMuted)
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .background(theme.bgPrimary)
        .task(id: text) {
            guard prefix == nil, text.count >= 3 else { messages = []; return }
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            guard let client = session.client else { return }
            searchingMessages = true
            for await found in MessageSearching.results(text, client: client) {
                messages = found.hits.map { hit in
                    MessageHit(eventId: hit.eventId, threadRoot: hit.threadRoot, roomId: hit.roomId,
                               roomName: roomList.room(id: hit.roomId)?.displayName ?? hit.roomName ?? hit.roomId,
                               body: hit.body, date: Date(timeIntervalSince1970: TimeInterval(hit.timestamp) / 1000))
                }
            }
            guard !Task.isCancelled else { return }
            searchingMessages = false
        }
    }

    private func remember() { RecentSearches.add(query, for: session.userId) }

    private func roomRow(_ room: RoomSummary) -> some View {
        row(name: room.displayName, avatarUrl: room.avatarUrl, id: room.avatarId, isSpace: false, initial: !room.showsPerson,
            icon: room.isDirect ? "ph-user-regular" : room.isVoice ? "ph-speaker-high-regular" : "ph-hash-straight-regular")
    }

    private func row(name: String, avatarUrl: String?, id: String, isSpace: Bool, initial: Bool, icon: String) -> some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: name, url: avatarUrl, id: id, size: WZ.SizeAvatar.md, cornerRadius: isSpace ? 9 : nil, initial: initial)
            HighlightedText(text: name, query: text, font: .wizard(WZ.FontSize.lg, .medium))
                .foregroundStyle(theme.textPrimary)
                .lineLimit(1)
            Spacer()
            Image(icon)
                .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                .foregroundStyle(theme.textMuted)
        }
        .contentShape(Rectangle())
    }

    private func messageRow(_ hit: MessageHit) -> some View {
        VStack(alignment: .leading, spacing: WZ.Space.space1) {
            HStack {
                Text(hit.roomName).font(.wizard(WZ.FontSize.sm, .semibold)).foregroundStyle(theme.textMuted)
                Spacer()
                Text(hit.date.formatted(date: .abbreviated, time: .omitted)).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
            }
            let match = hit.body.match(of: text)
            HighlightedText(text: hit.body.snippet(around: match), query: match)
                .foregroundStyle(theme.textPrimary)
                .lineLimit(3)
        }
        .contentShape(Rectangle())
    }
}

struct MessageHit: Identifiable {
    var id: String { eventId }
    let eventId: String
    let threadRoot: String?
    let roomId: String
    let roomName: String
    let body: String
    let date: Date
}

enum MessageSearching {
    static func results(_ term: String, client: WizardClient) -> AsyncStream<MessageSearch> {
        AsyncStream { continuation in
            let subscription = client.watchMessageSearch(term: term, roomId: nil) { found in
                continuation.yield(found)
                if !found.searching { continuation.finish() }
            }
            continuation.onTermination = { _ in subscription.cancel() }
        }
    }
}

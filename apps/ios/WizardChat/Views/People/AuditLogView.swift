import SwiftUI
import WizardChatCore

struct AuditLogView: View {
    let roomId: String

    private enum Filter: String, CaseIterable { case all, moderation, members, settings }

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var items: [AuditItem] = []
    @State private var people: [String: AuditPerson] = [:]
    @State private var members: [String: (name: String, avatar: String?)] = [:]
    @State private var next: String?
    @State private var loaded = false
    @State private var loading = false
    @State private var error: String?
    @State private var filter = Filter.all

    private static let fillCount = 30

    private var shown: [AuditItem] {
        switch filter {
        case .all: return items
        case .moderation: return items.filter { $0.category == .moderation }
        case .members: return items.filter { $0.category == .members }
        case .settings: return items.filter { $0.category == .settings }
        }
    }

    var body: some View {
        ThemedList {
            Section {
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.error)
                } else if loaded && shown.isEmpty && next == nil {
                    Text(String(localized: "room.settings.audit.empty"))
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textMuted)
                }
                ForEach(shown, id: \.id) { item in
                    row(item)
                        .onAppear { if item.id == shown.last?.id { Task { await loadMore() } } }
                }
                if !loaded || loading {
                    ProgressView().tint(theme.accent).frame(maxWidth: .infinity)
                }
            }
        }
        .navigationTitle(String(localized: "room.settings.audit.title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Picker(String(localized: "room.settings.audit.filterLabel"), selection: $filter) {
                        ForEach(Filter.allCases, id: \.self) { option in
                            Text(NSLocalizedString("room.settings.audit.filters.\(option.rawValue)", comment: "")).tag(option)
                        }
                    }
                } label: {
                    Image(filter == .all ? "ph-funnel-simple-regular" : "ph-funnel-simple-fill")
                }
                .accessibilityLabel(String(localized: "room.settings.audit.filterLabel"))
            }
        }
        .refreshable { await reload() }
        .task { await reload() }
        .onChange(of: filter) { _, _ in Task { await fill() } }
    }

    private func row(_ item: AuditItem) -> some View {
        let actor = person(item.actorId)
        return HStack(alignment: .top, spacing: WZ.Space.space5) {
            AvatarView(name: actor.name, url: actor.avatar, id: item.actorId, size: WZ.SizeAvatar.sm)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                ForEach(Array(item.lines.enumerated()), id: \.offset) { _, line in
                    Text(sentence(line, actor: actor.name))
                        .font(.wizard(WZ.FontSize.md))
                        .foregroundStyle(theme.textSecondary)
                }
                if let reason = item.reason {
                    Text(L10n.format("room.settings.audit.reason", reason))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
                if let detail = item.detail {
                    Text(detail)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
                Text(Date(timeIntervalSince1970: Double(item.ts) / 1000).formatted(date: .abbreviated, time: .shortened))
                    .font(.wizard(WZ.FontSize.xs))
                    .foregroundStyle(theme.textMuted)
            }
        }
    }

    private func sentence(_ line: AuditLine, actor: String) -> AttributedString {
        var args: [CVarArg] = [actor]
        if let target = line.targetId { args.append(person(target).name) }
        if let value = line.value { args.append(display(line.key, value)) }
        if let from = line.fromLevel, let to = line.toLevel {
            args.append(RolesPermissionsView.label(for: Int64(from)))
            args.append(RolesPermissionsView.label(for: Int64(to)))
        }
        let format = NSLocalizedString("room.settings.audit.actions.\(line.key)", comment: "")
        return Self.bolded(String(format: format, locale: .current, arguments: args))
    }

    private func display(_ key: String, _ value: String) -> String {
        switch key {
        case "joinRuleChanged":
            switch value {
            case "public": return String(localized: "room.settings.security.accessPublic")
            case "knock": return String(localized: "room.settings.security.accessKnock")
            case "restricted", "knock_restricted": return String(localized: "room.settings.security.accessSpaceMembers")
            default: return String(localized: "room.settings.security.accessInvite")
            }
        case "historyChanged":
            switch value {
            case "world_readable": return String(localized: "room.settings.security.historyAnyone")
            case "invited": return String(localized: "room.settings.security.historyInvited")
            case "joined": return String(localized: "room.settings.security.historyMembersSinceJoin")
            default: return String(localized: "room.settings.security.historyShared")
            }
        case "childAdded", "childRemoved", "parentAdded", "parentRemoved":
            return session.roomList?.room(id: value)?.displayName
                ?? session.roomList?.allSpaces.first { $0.id == value }?.name
                ?? value
        default:
            return value
        }
    }

    private static func bolded(_ text: String) -> AttributedString {
        var result = AttributedString()
        var rest = Substring(text)
        while let open = rest.range(of: #"<(actor|target|b|room)>"#, options: .regularExpression) {
            result += AttributedString(String(rest[..<open.lowerBound]))
            let tag = rest[open].dropFirst().dropLast()
            guard let close = rest.range(of: "</\(tag)>", range: open.upperBound..<rest.endIndex) else {
                rest = rest[open.upperBound...]
                continue
            }
            var name = AttributedString(String(rest[open.upperBound..<close.lowerBound]))
            name.font = .wizard(WZ.FontSize.md, .semibold)
            result += name
            rest = rest[close.upperBound...]
        }
        result += AttributedString(String(rest))
        return result
    }

    private func person(_ userId: String) -> (name: String, avatar: String?) {
        if let member = members[userId] { return member }
        if let found = people[userId] { return (found.displayName, found.avatarUrl) }
        return (userId, nil)
    }

    private func reload() async {
        guard let client = session.client else { return }
        let list = (try? await client.members(roomId: roomId)) ?? []
        members = Dictionary(list.compactMap { m in m.displayName.map { (m.userId, ($0, m.avatarUrl)) } }, uniquingKeysWith: { a, _ in a })
        items = []
        people = [:]
        next = nil
        loaded = false
        await load(from: nil)
        await fill()
    }

    private func loadMore() async {
        guard let next, !loading else { return }
        await load(from: next)
    }

    private func fill() async {
        while shown.count < Self.fillCount, next != nil, error == nil, !loading {
            await loadMore()
        }
    }

    private func load(from: String?) async {
        guard let client = session.client else { return }
        loading = true
        defer {
            loading = false
            loaded = true
        }
        do {
            let page = try await client.auditLog(roomId: roomId, from: from)
            items += page.items
            for found in page.people where people[found.userId] == nil { people[found.userId] = found }
            next = page.next
            error = nil
        } catch {
            self.error = L10n.format("room.settings.audit.loadFailed", error.localizedDescription)
            next = nil
        }
    }
}

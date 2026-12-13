import WizardChatCore
import SwiftUI

enum RoleLevel: Int64, CaseIterable, Identifiable {
    case member = 0, moderator = 50, admin = 100
    var id: Int64 { rawValue }

    var title: LocalizedStringKey {
        switch self {
        case .member: return "room.members.member"
        case .moderator: return "room.members.moderator"
        case .admin: return "room.members.admin"
        }
    }

    var whoTitle: LocalizedStringKey {
        switch self {
        case .member: return "room.members.everyone"
        case .moderator: return "room.members.moderators"
        case .admin: return "room.members.admins"
        }
    }
}

extension Member {
    var level: Int64 { powerLevel.map(Int64.init) ?? .max }
}

struct RoleRights {
    let ownLevel: Int64
    let canEditLevels: Bool

    func canChange(targetLevel: Int64, isSelf: Bool) -> Bool {
        canEditLevels && (isSelf || targetLevel < ownLevel)
    }

    func canAssign(_ level: Int64) -> Bool { canEditLevels && level <= ownLevel }

    static func load(client: WizardClient?, roomId: String) async -> RoleRights {
        guard let details = try? await client?.roomDetails(roomId: roomId) else {
            return RoleRights(ownLevel: 0, canEditLevels: false)
        }
        return RoleRights(ownLevel: details.ownPowerLevel.map(Int64.init) ?? .max,
                          canEditLevels: details.permissions.changePermissions)
    }
}

struct RoleMenu: View {
    let roomId: String
    let userId: String
    let currentLevel: Int64
    let rights: RoleRights
    let onChanged: () -> Void

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var roleStore: RoleStore
    @Environment(\.theme) private var theme
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var confirmLevel: Int64?
    @State private var error: String?
    @State private var iconImages: [String: UIImage] = [:]

    private var isSelf: Bool { userId == session.userId }

    private var tags: [RoleTag] { roleStore.roles(in: roomId)?.tags.filter { $0.level != nil } ?? [] }

    private var options: [(level: Int64, title: String, tag: RoleTag?)] {
        let tagged = tags.map { (level: Int64($0.level!), title: $0.label, tag: Optional($0)) }
        let shown = tagged.isEmpty ? RoleLevel.allCases.map { (level: $0.rawValue, title: Self.defaultTitle($0), tag: RoleTag?.none) } : tagged
        return shown.sorted { $0.level > $1.level }
    }

    private func choose(_ level: Int64) {
        guard level != currentLevel else { return }
        // Making someone your equal, or lowering yourself, can't be undone by you.
        if (level >= rights.ownLevel && !isSelf) || (isSelf && level < currentLevel) {
            confirmLevel = level
        } else {
            Task { await set(level) }
        }
    }

    private func menuIcon(_ tag: RoleTag?) -> UIImage {
        let side: CGFloat = 20
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: side, height: side))
        let image = renderer.image { _ in
            let rect = CGRect(x: 0, y: 0, width: side, height: side)
            if let icon = tag?.icon {
                if icon.isImage {
                    iconImages[icon.key]?.draw(in: rect)
                } else {
                    let text = NSAttributedString(string: icon.key, attributes: [.font: UIFont.systemFont(ofSize: side * 0.8)])
                    let size = text.size()
                    text.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
                }
                return
            }
            let dot = rect.insetBy(dx: 4, dy: 4)
            if let color = theme.rawRoleColor(hex: tag?.color, defaultRole: tag?.defaultRole).map(theme.readable) {
                UIColor(color).setFill()
                UIBezierPath(ovalIn: dot).fill()
            } else {
                UIColor(theme.textMuted).setStroke()
                let ring = UIBezierPath(ovalIn: dot.insetBy(dx: 0.75, dy: 0.75))
                ring.lineWidth = 1.5
                ring.stroke()
            }
        }
        return image.withRenderingMode(.alwaysOriginal)
    }

    private var currentTitle: String {
        roleStore.role(of: userId, in: roomId)?.label ?? Self.defaultName(for: currentLevel)
    }

    var body: some View {
        Menu {
            Picker(selection: Binding(get: { currentLevel }, set: { choose($0) })) {
                ForEach(options, id: \.level) { option in
                    Label {
                        Text(option.title)
                    } icon: {
                        Image(uiImage: menuIcon(option.tag))
                    }
                    .tag(option.level)
                    .selectionDisabled(!rights.canAssign(option.level))
                }
            } label: {
                EmptyView()
            }
            .pickerStyle(.inline)
        } label: {
            LabeledContent {
                Text(currentTitle).foregroundStyle(theme.textMuted)
            } label: {
                Label(String(localized: "room.members.role"), image: "ph-shield-check-regular")
            }
        }
        .task(id: tags.compactMap { $0.icon?.isImage == true ? $0.icon?.key : nil }) {
            for tag in tags {
                guard let icon = tag.icon, icon.isImage, iconImages[icon.key] == nil,
                      let image = await mediaLoader?.thumbnail(icon.key, size: 96) else { continue }
                iconImages[icon.key] = image
            }
        }
        .alert(confirmTitle, isPresented: Binding(get: { confirmLevel != nil }, set: { if !$0 { confirmLevel = nil } }),
               presenting: confirmLevel) { level in
            Button(String(localized: "room.members.changeRole"), role: .destructive) { Task { await set(level) } }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: { _ in
            Text(isSelf ? String(localized: "room.members.selfDemoteWarning") : String(localized: "room.members.equalLevelWarning"))
        }
        if let error {
            Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
        }
    }

    private var confirmTitle: String {
        isSelf ? String(localized: "room.members.selfDemoteTitle") : String(localized: "room.members.equalLevelTitle")
    }

    static func defaultName(for level: Int64) -> String {
        switch level {
        case .max: return String(localized: "room.members.founder")
        case 100...: return String(localized: "room.members.admin")
        case 50..<100: return String(localized: "room.members.moderator")
        case 0: return String(localized: "room.members.member")
        default: return L10n.format("room.members.customLevel", "\(level)")
        }
    }

    private static func defaultTitle(_ level: RoleLevel) -> String {
        switch level {
        case .member: return String(localized: "room.members.member")
        case .moderator: return String(localized: "room.members.moderator")
        case .admin: return String(localized: "room.members.admin")
        }
    }

    private func set(_ level: Int64) async {
        do {
            try await session.requireClient.setPowerLevel(roomId: roomId, userId: userId, level: Double(level))
            error = nil
            onChanged()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RolesPermissionsView: View {
    let roomId: String

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var roleStore: RoleStore
    @Environment(\.theme) private var theme
    @State private var levels: [String: JSONValue]?
    @State private var isSpace = false
    @State private var staff: [Member] = []
    @State private var memberLevels: Set<Int64> = []
    @State private var rights = RoleRights(ownLevel: 0, canEditLevels: false)
    @State private var selected: String?
    @State private var error: String?
    @State private var pending: (row: PermissionRow, level: Int64)?
    @State private var customRow: PermissionRow?
    @State private var customText = ""
    @StateObject private var tagsModel = RoleTagsModel()

    private var groups: [PermissionGroup] {
        PermissionGroup.all.dropFirst().compactMap { group in
            let rows = group.rows.filter { $0.scope == .both || ($0.scope == .space) == isSpace }
            return rows.isEmpty ? nil : PermissionGroup(id: group.id, rows: rows)
        }
    }

    private var knownLevels: [Int64] {
        let tagLevels = roleStore.roles(in: roomId)?.tags.compactMap { $0.level.map(Int64.init) } ?? []
        return Array(memberLevels.union([0, 50, 100]).union(tagLevels)).sorted(by: >)
    }

    private func levelLabel(_ level: Int64) -> String {
        let tags = roleStore.roles(in: roomId)?.tags.filter { $0.level != nil } ?? []
        guard !tags.isEmpty else { return Self.label(for: level) }
        if let exact = tags.first(where: { $0.level.map(Int64.init) == level }) { return exact.label }
        if let lower = tags.filter({ Int64($0.level!) < level }).max(by: { $0.level! < $1.level! }) {
            return L10n.format("room.members.roleAtLevel", lower.label, "\(level)")
        }
        return L10n.format("room.members.levelFallback", "\(level)")
    }

    var body: some View {
        ThemedForm {
            RoleTagsSections(roomId: roomId, isSpace: isSpace, model: tagsModel)
            Section {
                if staff.isEmpty {
                    Text(String(localized: "room.members.noAdminsOrModerators")).foregroundStyle(theme.textMuted)
                }
                if let levels, let defaultRole = PermissionGroup.all.first?.rows.first {
                    permissionRow(defaultRole, current: defaultRole.effective(in: levels))
                }
                ForEach(staff, id: \.userId) { member in
                    Button { selected = member.userId } label: {
                        HStack(spacing: WZ.Space.space5) {
                            AvatarView(name: member.displayName ?? member.userId, url: member.avatarUrl, id: member.userId, size: WZ.SizeAvatar.sm)
                            Text(member.displayName ?? member.userId)
                                .foregroundStyle(theme.textPrimary)
                                .lineLimit(1)
                            Spacer()
                            Text(roleStore.role(of: member.userId, in: roomId)?.label ?? RoleMenu.defaultName(for: member.level))
                                .font(.wizard(WZ.FontSize.sm))
                                .foregroundStyle(theme.textMuted)
                        }
                    }
                }
            } footer: {
                Text(String(localized: "room.members.changeRoleHint"))
            }

            if let levels {
                ForEach(groups) { group in
                    Section {
                        ForEach(group.rows) { row in
                            permissionRow(row, current: row.effective(in: levels))
                        }
                    } header: {
                        Text(L10n.format("room.settings.permissions.groups.\(group.id)"))
                    } footer: {
                        if !rights.canEditLevels && group.id == groups.last?.id {
                            Text(String(localized: "room.settings.permissions.editHint"))
                        }
                    }
                }
            }
            if let error {
                Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
            }
        }
        .tint(theme.control)
        .modifier(RoleTagsDialogs(roomId: roomId, isSpace: isSpace, model: tagsModel))
        .navigationTitle(String(localized: "room.settings.permissions.title"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .alert(String(localized: "room.settings.permissions.confirmTitle"), isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } })) {
            Button(String(localized: "room.settings.permissions.confirmDanger"), role: .destructive) {
                guard let pending else { return }
                Task { await apply(pending.row, level: pending.level) }
            }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(String(localized: "room.settings.permissions.confirmMessage"))
        }
        .alert(String(localized: "room.settings.permissions.custom"), isPresented: Binding(get: { customRow != nil }, set: { if !$0 { customRow = nil } })) {
            TextField(String(localized: "room.settings.permissions.level"), text: $customText)
                .keyboardType(.numberPad)
            Button(String(localized: "room.settings.permissions.confirmDanger"), role: .destructive) {
                guard let row = customRow else { return }
                guard let level = Int64(customText.trimmingCharacters(in: .whitespaces)), level >= 0 else { return }
                guard level <= rights.ownLevel else {
                    error = L10n.format("room.settings.permissions.saveFailed", L10n.format("room.members.levelFallback", "\(level)"))
                    return
                }
                Task { await apply(row, level: level) }
            }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(String(localized: "room.settings.permissions.confirmMessage"))
        }
        .sheet(item: Binding(get: { selected.map(IdentifiedString.init) }, set: { selected = $0?.id })) { item in
            UserProfileSheet(userId: item.id, roomId: roomId) { Task { await load() } }
        }
    }

    private func permissionRow(_ row: PermissionRow, current: Int64) -> some View {
        let options = Array(Set(knownLevels).union([current])).sorted(by: >)
        return Menu {
            Picker(selection: Binding(get: { current }, set: { level in
                if level != current { pending = (row, level) }
            })) {
                ForEach(options, id: \.self) { level in
                    Text(levelLabel(level)).tag(level)
                        .selectionDisabled(level > rights.ownLevel)
                }
            } label: {
                EmptyView()
            }
            Button(String(localized: "room.settings.permissions.custom")) {
                customText = "\(current)"
                customRow = row
            }
        } label: {
            HStack(spacing: WZ.Space.space4) {
                Text(L10n.format("room.settings.permissions.rows.\(row.id)"))
                    .foregroundStyle(theme.textPrimary)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: WZ.Space.space4)
                HStack(spacing: WZ.Space.space2) {
                    Text(levelLabel(current))
                    Image("ph-caret-up-down-regular").font(.system(size: WZ.SizeIcon.xs))
                }
                .foregroundStyle(theme.textMuted)
                .fixedSize()
            }
            .contentShape(Rectangle())
        }
        .disabled(!rights.canEditLevels)
    }

    static func label(for level: Int64) -> String {
        let member = String(localized: "room.members.member")
        let moderator = String(localized: "room.members.moderator")
        switch level {
        case 100: return String(localized: "room.members.admin")
        case 50: return moderator
        case 0: return member
        case 1..<50: return L10n.format("room.members.roleAtLevel", member, "\(level)")
        case 51..<100: return L10n.format("room.members.roleAtLevel", moderator, "\(level)")
        default: return L10n.format("room.members.levelFallback", "\(level)")
        }
    }

    private func load() async {
        guard let client = session.client else { return }
        rights = await RoleRights.load(client: client, roomId: roomId)
        isSpace = (try? await client.roomDetails(roomId: roomId))?.isSpace ?? false
        levels = (try? await client.stateEvent(roomId: roomId, eventType: "m.room.power_levels", stateKey: ""))??.object ?? [:]
        let members = (try? await client.members(roomId: roomId)) ?? []
        staff = members.filter { !$0.isInvite && $0.level >= 50 }.sorted { $0.level > $1.level }
        memberLevels = Set(members.compactMap { $0.powerLevel.map(Int64.init) }.filter { $0 >= 0 })
    }

    private func apply(_ row: PermissionRow, level: Int64) async {
        guard let levels, let client = session.client else { return }
        do {
            try await client.setPowerLevels(roomId: roomId, content: .object(row.updating(levels, to: level)))
            error = nil
            await load()
        } catch {
            self.error = L10n.format("room.settings.permissions.saveFailed", error.localizedDescription)
        }
    }
}

struct PermissionRow: Identifiable {
    enum Kind { case scalar, state, message, nested }
    enum Scope { case both, room, space }

    let id: String
    let key: String
    let kind: Kind
    var linked: [String] = []
    var scope: Scope = .both

    private var specDefault: Int64 {
        switch kind {
        case .state: return 50
        case .message: return 0
        case .nested: return 50
        case .scalar: return ["kick": 50, "ban": 50, "redact": 50, "state_default": 50][key] ?? 0
        }
    }

    private func inherited(in levels: [String: JSONValue]) -> Int64 {
        switch kind {
        case .state: return levels["state_default"]?.number.map(Int64.init) ?? specDefault
        case .message: return levels["events_default"]?.number.map(Int64.init) ?? specDefault
        default: return specDefault
        }
    }

    func effective(in levels: [String: JSONValue]) -> Int64 {
        switch kind {
        case .state, .message: return levels["events"]?[key]?.number.map(Int64.init) ?? inherited(in: levels)
        case .nested: return levels["notifications"]?[key]?.number.map(Int64.init) ?? specDefault
        case .scalar: return levels[key]?.number.map(Int64.init) ?? specDefault
        }
    }

    func updating(_ levels: [String: JSONValue], to value: Int64) -> [String: JSONValue] {
        var next = levels
        let inherited = inherited(in: levels)
        switch kind {
        case .state, .message:
            var events = levels["events"]?.object ?? [:]
            for key in [key] + linked {
                events[key] = value == inherited ? nil : .number(Double(value))
            }
            next["events"] = events.isEmpty ? nil : .object(events)
        case .nested:
            var notifications = levels["notifications"]?.object ?? [:]
            notifications[key] = value == inherited ? nil : .number(Double(value))
            next["notifications"] = notifications.isEmpty ? nil : .object(notifications)
        case .scalar:
            next[key] = .number(Double(value))
        }
        return next
    }
}

struct PermissionGroup: Identifiable {
    let id: String
    let rows: [PermissionRow]

    static let all: [PermissionGroup] = [
        .init(id: "roles", rows: [.init(id: "users_default", key: "users_default", kind: .scalar)]),
        .init(id: "messages", rows: [
            .init(id: "send_message", key: "m.room.message", kind: .message, scope: .room),
            .init(id: "send_sticker", key: "m.sticker", kind: .message, scope: .room),
            .init(id: "send_reaction", key: "m.reaction", kind: .message, scope: .room),
            .init(id: "pin_events", key: "m.room.pinned", kind: .state, scope: .room),
            .init(id: "notify_everyone", key: "room", kind: .nested, scope: .room),
            .init(id: "other_message_events", key: "events_default", kind: .scalar, scope: .room),
        ]),
        .init(id: "calls", rows: [.init(id: "start_join_call", key: "org.matrix.msc3401.call.member", kind: .state, scope: .room)]),
        .init(id: "moderation", rows: [
            .init(id: "invite", key: "invite", kind: .scalar),
            .init(id: "kick", key: "kick", kind: .scalar),
            .init(id: "ban", key: "ban", kind: .scalar),
            .init(id: "redact_others", key: "redact", kind: .scalar, scope: .room),
            .init(id: "redact_self", key: "m.room.redaction", kind: .message, scope: .room),
        ]),
        .init(id: "profile", rows: [
            .init(id: "change_avatar", key: "m.room.avatar", kind: .state),
            .init(id: "change_name", key: "m.room.name", kind: .state),
            .init(id: "change_topic", key: "m.room.topic", kind: .state),
            .init(id: "change_alias", key: "m.room.canonical_alias", kind: .state),
        ]),
        .init(id: "settings", rows: [
            .init(id: "change_join_rules", key: "m.room.join_rules", kind: .state),
            .init(id: "change_history_visibility", key: "m.room.history_visibility", kind: .state, scope: .room),
            .init(id: "change_power_levels", key: "m.room.power_levels", kind: .state),
            .init(id: "change_server_acl", key: "m.room.server_acl", kind: .state, scope: .room),
            .init(id: "upgrade_room", key: "m.room.tombstone", kind: .state, scope: .room),
            .init(id: "change_encryption", key: "m.room.encryption", kind: .state, scope: .room),
            .init(id: "other_state_events", key: "state_default", kind: .scalar),
            .init(id: "manage_emotes", key: "im.ponies.room_emotes", kind: .state, linked: ["m.room.image_pack", "moe.crafty.room_soundboard", "org.wizardchat.soundboard"]),
            .init(id: "modify_widgets", key: "im.vector.modular.widgets", kind: .state, scope: .room),
        ]),
        .init(id: "spaces", rows: [.init(id: "space_child", key: "m.space.child", kind: .state, scope: .space)]),
    ]
}

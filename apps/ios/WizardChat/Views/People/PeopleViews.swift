import WizardChatCore
import SwiftUI

@MainActor
func openRoom(_ roomId: String, notifier: MessageNotifier) {
    notifier.roomToOpen = roomId
}

struct MembersView: View {
    let roomId: String

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var roleStore: RoleStore
    @Environment(\.theme) private var theme
    @State private var members: [Member] = []
    @State private var knocking: [MemberEntry] = []
    @State private var banned: [MemberEntry] = []
    @State private var nonMembers: [Member] = []
    @State private var nonMemberProfiles: [String: MemberDirectory.Profile] = [:]
    @State private var loaded = false
    @State private var search = ""
    @State private var selected: String?
    @State private var showInvite = false
    @State private var canInvite = false

    private struct Group: Identifiable {
        let id: String
        let title: String
        var role: MemberRole?
        let members: [Member]
    }

    private var groups: [Group] {
        let filtered = matching(members)
        let sorted = { (list: [Member]) in
            list.sorted { ($0.displayName ?? $0.userId).localizedCaseInsensitiveCompare($1.displayName ?? $1.userId) == .orderedAscending }
        }
        let joined = filtered.filter { !$0.isInvite }
        var result: [Group]
        if let roles = roleStore.roles(in: roomId) {
            let byLevel = Dictionary(grouping: joined) { roles.role(of: $0.userId).level }
            result = byLevel.keys.sorted { ($0 ?? .max) > ($1 ?? .max) }.map { level in
                let list = byLevel[level] ?? []
                let role = roles.role(of: list[0].userId)
                return Group(id: "role-\(level.map(String.init) ?? "founder")", title: role.label, role: role, members: sorted(list))
            }
        } else {
            result = [Group(id: "members", title: String(localized: "common.members"), members: sorted(joined))]
        }
        result.append(Group(id: "invited", title: String(localized: "room.members.invited"), members: sorted(filtered.filter(\.isInvite))))
        return result.filter { !$0.members.isEmpty }
    }

    private var pending: [MemberEntry] { matching(knocking) }
    private var bannedMatches: [MemberEntry] { matching(banned) }

    private func matching(_ list: [Member]) -> [Member] {
        guard !search.isEmpty else { return list }
        return list.filter {
            ($0.displayName ?? "").localizedCaseInsensitiveContains(search) || $0.userId.localizedCaseInsensitiveContains(search)
        }
    }

    private var nonMemberMatches: [Member] {
        // Leaving a room drops the name from its member list
        let named = nonMembers.map { member in
            var member = member
            member.displayName = member.displayName ?? nonMemberProfiles[member.userId]?.name
            member.avatarUrl = member.avatarUrl ?? nonMemberProfiles[member.userId]?.avatarUrl
            return member
        }
        return matching(named).sorted {
            if $0.level != $1.level { return $0.level > $1.level }
            return ($0.displayName ?? $0.userId).localizedCaseInsensitiveCompare($1.displayName ?? $1.userId) == .orderedAscending
        }
    }

    private func matching(_ entries: [MemberEntry]) -> [MemberEntry] {
        guard !search.isEmpty else { return entries }
        return entries.filter {
            ($0.displayName ?? "").localizedCaseInsensitiveContains(search) || $0.userId.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        ThemedList {
            if canInvite {
                Button { showInvite = true } label: {
                    Label(String(localized: "room.members.invite"), image: "ph-user-plus-regular").foregroundStyle(theme.control)
                }
            }
            if !pending.isEmpty {
                Section {
                    ForEach(pending, id: \.userId) { entry in
                        Button { selected = entry.userId } label: { EntryRow(entry: entry) }
                            .buttonStyle(.plain)
                    }
                } header: {
                    Text(String(localized: "room.members.pending")) + Text("  \(pending.count)").foregroundStyle(theme.textMuted.opacity(0.7))
                }
            }
            ForEach(groups) { group in
                Section {
                    ForEach(group.members, id: \.userId) { member in
                        Button { selected = member.userId } label: {
                            MemberRow(member: member, role: group.role)
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    HStack(spacing: WZ.Space.space2) {
                        RoleIconView(icon: group.role?.icon, size: WZ.FontSize.sm)
                        Text(group.title).foregroundStyle(theme.textMuted)
                        Text("\(group.members.count)").foregroundStyle(theme.textMuted.opacity(0.7))
                    }
                }
            }
            if !nonMemberMatches.isEmpty {
                Section {
                    ForEach(nonMemberMatches, id: \.userId) { member in
                        Button { selected = member.userId } label: {
                            EntryRow(entry: MemberEntry(userId: member.userId, displayName: member.displayName, avatarUrl: member.avatarUrl,
                                                        reason: roleStore.role(of: member.userId, in: roomId)?.label ?? RoleMenu.defaultName(for: member.level)))
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    Text(String(localized: "room.members.nonMembers")) + Text("  \(nonMemberMatches.count)").foregroundStyle(theme.textMuted.opacity(0.7))
                }
            }
            if !bannedMatches.isEmpty {
                Section {
                    ForEach(bannedMatches, id: \.userId) { entry in
                        Button { selected = entry.userId } label: { EntryRow(entry: entry) }
                            .buttonStyle(.plain)
                    }
                } header: {
                    Text(String(localized: "room.members.banned")) + Text("  \(bannedMatches.count)").foregroundStyle(theme.textMuted.opacity(0.7))
                }
            }
        }
        .overlay { if !loaded { ProgressView().tint(theme.accent) } }
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: String(localized: "room.settings.members.searchMembers"))
        .navigationTitle(String(localized: "common.members"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await load()
            guard let client = session.client else { return }
            let (changes, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
            let subscription = client.watchStateChanges { [roomId] change in
                if change.roomId == roomId && Self.watchedEvents.contains(change.eventType) { continuation.yield() }
            }
            continuation.onTermination = { _ in subscription.cancel() }
            for await _ in changes { await load() }
        }
        .sheet(item: Binding(get: { selected.map(IdentifiedString.init) }, set: { selected = $0?.id })) { item in
            UserProfileSheet(userId: item.id, roomId: roomId) { Task { await load() } }
        }
        .task(id: nonMembers.map(\.userId)) {
            await withTaskGroup(of: (String, MemberDirectory.Profile).self) { group in
                for member in nonMembers where member.displayName == nil && nonMemberProfiles[member.userId] == nil {
                    let userId = member.userId
                    group.addTask { (userId, await session.memberProfile(userId, in: nil)) }
                }
                for await (userId, profile) in group { nonMemberProfiles[userId] = profile }
            }
        }
        .sheet(isPresented: $showInvite) {
            UserPickerView(mode: .invite(roomId)) { Task { await load() } }
        }
    }

    nonisolated private static let watchedEvents: Set<String> = ["m.room.member", "m.room.power_levels", RoleStore.tagsEvent]

    private func load() async {
        guard let client = session.client else { return }
        MemberDirectory.shared.forget(roomId: roomId)
        await roleStore.refresh(roomId)
        members = (try? await client.members(roomId: roomId)) ?? []
        let permissions = (try? await client.roomDetails(roomId: roomId))?.permissions
        canInvite = permissions?.invite ?? false
        knocking = canInvite ? (try? await client.membersInState(roomId: roomId, membership: "knock")) ?? [] : []
        banned = permissions?.ban == true ? (try? await client.membersInState(roomId: roomId, membership: "ban")) ?? [] : []
        nonMembers = permissions?.changePermissions == true ? (try? await client.roleHoldersOutside(roomId: roomId)) ?? [] : []
        loaded = true
    }
}

struct IdentifiedString: Identifiable, Hashable { let id: String }

private struct EntryRow: View {
    let entry: MemberEntry
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: entry.displayName ?? entry.userId, url: entry.avatarUrl, id: entry.userId, size: WZ.SizeAvatar.md)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(entry.displayName ?? entry.userId)
                    .font(.wizard(WZ.FontSize.lg, .medium))
                    .foregroundStyle(theme.textPrimary)
                Text(entry.reason ?? entry.userId)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer()
        }
        .contentShape(Rectangle())
    }
}

private struct MemberRow: View {
    let member: Member
    let role: MemberRole?
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var fetchedStatus: String?

    private var status: String? {
        member.userId == session.userId ? session.customStatus?.text : fetchedStatus
    }

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: member.displayName ?? member.userId, url: member.avatarUrl, id: member.userId, size: WZ.SizeAvatar.md,
                       presenceOf: member.isInvite ? nil : member.userId)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                RoleNameLabel(name: member.displayName ?? member.userId, role: member.isInvite ? nil : role, userId: member.isInvite ? nil : member.userId,
                              font: .wizard(WZ.FontSize.lg, .medium), size: WZ.FontSize.lg, showIcon: false)
                if let status {
                    Text(status).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                }
            }
            .lineLimit(1)
            Spacer()
        }
        .contentShape(Rectangle())
        .task(id: member.userId) {
            guard let client = session.client, member.userId != session.userId, !member.isInvite else { return }
            fetchedStatus = await StatusDirectory.shared.status(of: member.userId, client: client)?.text
        }
    }
}

struct UserProfileSheet: View {
    let userId: String
    var roomId: String?
    var onChange: (() -> Void)?

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @EnvironmentObject private var roleStore: RoleStore
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(\.roomOpener) private var roomOpener
    @State private var name: String?
    @State private var avatarUrl: String?
    @State private var statusText: String?
    @State private var pronouns: String?
    @State private var existingDm: String?
    @State private var mutualRooms: [MutualRoom] = []
    @State private var rights = RoleRights(ownLevel: 0, canEditLevels: false)
    @State private var level: Int64 = 0
    @State private var isMember = false
    @State private var isNonMember = false
    @State private var canInvite = false
    @State private var canKick = false
    @State private var canBan = false
    @State private var canRemoveMessages = false
    @State private var messagesToRemove: [String] = []
    @State private var knock: MemberEntry?
    @State private var canApprove = false
    @State private var canReject = false
    @State private var ban: MemberEntry?
    @State private var canUnban = false
    @State private var confirm: Action?
    @State private var reason = ""
    @State private var busy = false
    @State private var error: String?
    @State private var trust: UserTrust?
    @State private var verification: VerificationModel?

    enum Action: Identifiable { case kick, ban, unban, ignore, report; var id: Self { self } }

    private var isMe: Bool { userId == session.userId }
    private var role: MemberRole? { isMember || isNonMember ? roleStore.role(of: userId, in: roomId) : nil }

    private var mutualGroups: [(title: String, rooms: [MutualRoom])] {
        [
            (String(localized: "nav.spaces"), mutualRooms.filter { $0.isSpace }),
            (String(localized: "nav.rooms"), mutualRooms.filter { !$0.isSpace && !$0.isDirect }),
            (String(localized: "room.dm.directMessages"), mutualRooms.filter { !$0.isSpace && $0.isDirect }),
        ].filter { !$0.rooms.isEmpty }
    }

    var body: some View {
        NavigationStack {
            ThemedList {
                Section {
                    VStack(spacing: WZ.Space.space4) {
                        AvatarView(name: name ?? userId, url: avatarUrl, id: userId, size: WZ.SizeAvatar.xl,
                                   presenceOf: userId, presenceRing: theme.groupedBackground)
                        HStack(spacing: WZ.Space.space2) {
                            if let dot = theme.roleDot(role, mode: prefs.roleColors) {
                                Circle().fill(dot).frame(width: WZ.FontSize.xxl * 0.5, height: WZ.FontSize.xxl * 0.5)
                            }
                            Text(name ?? userId)
                                .font(.wizard(WZ.FontSize.xxl, .bold))
                                .foregroundStyle(theme.nameColor(role, mode: prefs.roleColors, userId: userId))
                                .multilineTextAlignment(.center)
                            if trust?.verified == true {
                                Image("ph-shield-check-fill")
                                    .font(.system(size: WZ.SizeIcon.md))
                                    .foregroundStyle(theme.accent)
                                    .accessibilityLabel(String(localized: "common.verified"))
                            }
                        }
                        Text(userId)
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textMuted)
                            .textSelection(.enabled)
                        if let pronouns {
                            Text(pronouns)
                                .font(.wizard(WZ.FontSize.md))
                                .foregroundStyle(theme.textSecondary)
                                .multilineTextAlignment(.center)
                        }
                        if let statusText {
                            Text(statusText)
                                .font(StatusEmoji.isEmojiOnly(statusText) ? .system(size: 32) : .wizard(WZ.FontSize.md))
                                .foregroundStyle(theme.textSecondary)
                                .multilineTextAlignment(.center)
                        }
                        if let role { RoleBadge(role: role) }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                if isMe {
                    Section {
                        PresenceStatusMenu()
                    }
                }
                if let roomId, isMember || isNonMember, rights.canChange(targetLevel: level, isSelf: isMe) {
                    Section {
                        RoleMenu(roomId: roomId, userId: userId, currentLevel: level, rights: rights) {
                            Task { await load(); onChange?() }
                        }
                    }
                }
                if canInvite {
                    Section {
                        Button { Task { await invite() } } label: {
                            Label(String(localized: "common.invite"), image: "ph-user-plus-regular")
                        }
                        .disabled(busy)
                    }
                }
                if let knock, canApprove || canReject {
                    Section {
                        if canApprove {
                            Button { Task { await answerKnock(approve: true) } } label: {
                                Label(String(localized: "room.members.approve"), image: "ph-check-regular")
                            }
                            .disabled(busy)
                        }
                        if canReject {
                            Button(role: .destructive) { Task { await answerKnock(approve: false) } } label: {
                                Label(String(localized: "room.members.reject"), image: "ph-x-regular").foregroundStyle(theme.danger)
                            }
                            .disabled(busy)
                        }
                    } header: {
                        Text(String(localized: "room.members.pending"))
                    } footer: {
                        if let reason = knock.reason, !reason.isEmpty { Text(reason) }
                    }
                }
                if let ban, canUnban {
                    Section {
                        Button { confirm = .unban } label: {
                            Label(String(localized: "room.members.unban"), image: "ph-arrow-counter-clockwise-regular")
                        }
                        .disabled(busy)
                    } header: {
                        Text(String(localized: "room.members.banned"))
                    } footer: {
                        if let reason = ban.reason, !reason.isEmpty { Text(reason) }
                    }
                }
                if !mutualRooms.isEmpty {
                    Section {
                        NavigationLink {
                            MutualRoomsList(groups: mutualGroups) { room in
                                dismiss()
                                roomOpener.open(room.roomId, room.isSpace)
                            }
                            .navigationTitle(L10n.format("profile.mutualRooms", mutualRooms.count))
                        } label: {
                            Label(L10n.format("profile.mutualRooms", mutualRooms.count), image: "ph-users-three-regular")
                        }
                    }
                }
                if !isMe {
                    Section {
                        Button { Task { await message() } } label: {
                            Label(String(localized: existingDm == nil ? "room.dm.startChat" : "room.dm.goToChat"), image: "ph-chat-circle-regular")
                        }
                        .disabled(busy || (existingDm != nil && existingDm == roomId))
                        if let trust, trust.hasIdentity, !trust.verified {
                            Button { verification = VerificationModel(.user(id: userId, name: name ?? userId)) } label: {
                                Label(String(localized: "verification.verifyUser"), image: "ph-shield-check-regular")
                            }
                        }
                    }
                }
                Section {
                    CopyButton(title: "profile.copyId", image: "ph-copy-regular", value: userId)
                    CopyButton(title: "common.copyLink", image: "ph-link-simple-regular", value: "https://matrix.to/#/\(userId)")
                }
                if !isMe {
                    Section {
                        if canRemoveMessages {
                            Button(role: .destructive) { Task { await prepareRemoval() } } label: {
                                Label(String(localized: "profile.removeMessages"), image: "ph-eraser-regular").foregroundStyle(theme.danger)
                            }
                            .disabled(busy)
                        }
                        if canKick {
                            Button(role: .destructive) { confirm = .kick } label: {
                                Label(String(localized: "room.members.kick"), image: "ph-user-minus-regular").foregroundStyle(theme.danger)
                            }
                        }
                        if canBan {
                            Button(role: .destructive) { confirm = .ban } label: {
                                Label(String(localized: "room.members.ban"), image: "ph-prohibit-regular").foregroundStyle(theme.danger)
                            }
                        }
                        Button(role: .destructive) { confirm = .ignore } label: {
                            Label(String(localized: "profile.ignoreUser"), image: "ph-eye-slash-regular").foregroundStyle(theme.danger)
                        }
                        Button(role: .destructive) { confirm = .report } label: {
                            Label(String(localized: "profile.reportUser"), image: "ph-flag-regular").foregroundStyle(theme.danger)
                        }
                    } footer: {
                        Text(String(localized: "room.members.ignoreHint"))
                    }
                    .tint(theme.danger)
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .tint(theme.control)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { dismiss() } }
            }
            .alert(alertTitle, isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } }),
                   presenting: confirm) { action in
                if action != .ignore && action != .unban { TextField(String(localized: "common.reasonOptional"), text: $reason) }
                Button(actionTitle(action), role: action == .unban ? nil : .destructive) { Task { await perform(action) } }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            } message: { action in
                if action == .report { Text(String(localized: "room.reportRoomDesc")) }
                if action == .unban { Text(L10n.format("room.members.unbanConfirmMessage", "\(name ?? userId)")) }
            }
        }
        .alert(L10n.format("profile.removeMessagesConfirmTitle", "\(name ?? userId)"),
               isPresented: Binding(get: { !messagesToRemove.isEmpty }, set: { if !$0 { messagesToRemove = [] } })) {
            Button(L10n.format("profile.removeMessagesConfirmButton", messagesToRemove.count), role: .destructive) {
                let ids = messagesToRemove
                Task { await removeMessages(ids) }
            }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        } message: {
            Text(L10n.format("profile.removeMessagesConfirmBody", messagesToRemove.count, "\(name ?? userId)"))
        }
        .sheet(item: $verification, onDismiss: { Task { await loadTrust() } }) { model in
            VerificationSheet(model: model)
        }
        .presentationDetents([.medium, .large])
        .task { await load() }
        .task { if !isMe { existingDm = try? await session.client?.existingDm(userId: userId) } }
        .task { await watchTrust() }
    }

    private func loadTrust() async {
        guard !isMe, let client = session.client else { return }
        trust = try? await client.userTrust(userId: userId)
    }

    private func watchTrust() async {
        guard !isMe, let client = session.client else { return }
        await loadTrust()
        let (changes, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let subscription = client.watchTrustChanges { [userId] userIds in
            if userIds.contains(userId) { continuation.yield() }
        }
        continuation.onTermination = { _ in subscription.cancel() }
        for await _ in changes { await loadTrust() }
    }

    private var alertTitle: String {
        let who = name ?? userId
        switch confirm {
        case .kick: return L10n.format("room.members.kickConfirm", "\(who)")
        case .ban: return L10n.format("room.members.banConfirm", "\(who)")
        case .unban: return L10n.format("room.members.unbanConfirm", "\(who)")
        case .ignore: return L10n.format("profile.ignoreUserConfirmTitle", "\(who)")
        case .report: return String(localized: "profile.reportUser")
        case nil: return ""
        }
    }

    private func actionTitle(_ action: Action) -> LocalizedStringKey {
        switch action {
        case .kick: return "room.members.kick"
        case .ban: return "room.members.ban"
        case .unban: return "room.members.unban"
        case .ignore: return "profile.ignoreUser"
        case .report: return "timeline.reportShort"
        }
    }

    private func load() async {
        isNonMember = false
        canInvite = false
        if let roomId, let client = session.client,
           let member = (try? await client.members(roomId: roomId))?.first(where: { $0.userId == userId }) {
            name = member.displayName
            avatarUrl = member.avatarUrl
            level = member.level
            isMember = true
            rights = await RoleRights.load(client: client, roomId: roomId)
            if !isMe, let permissions = (try? await client.roomDetails(roomId: roomId))?.permissions {
                canKick = permissions.kick && level < rights.ownLevel
                canBan = permissions.ban && level < rights.ownLevel
                canRemoveMessages = permissions.redactOthers && level < rights.ownLevel
            }
        } else if let roomId, let client = session.client, !isMe,
                  let entry = (try? await client.membersInState(roomId: roomId, membership: "knock"))?.first(where: { $0.userId == userId }) {
            knock = entry
            name = entry.displayName
            avatarUrl = entry.avatarUrl
            if let permissions = (try? await client.roomDetails(roomId: roomId))?.permissions {
                canApprove = permissions.invite
                canReject = permissions.kick
            }
        } else if let roomId, let client = session.client, !isMe,
                  let entry = (try? await client.membersInState(roomId: roomId, membership: "ban"))?.first(where: { $0.userId == userId }) {
            ban = entry
            name = entry.displayName
            avatarUrl = entry.avatarUrl
            canUnban = (try? await client.roomDetails(roomId: roomId))?.permissions.ban ?? false
        } else if let roomId, let client = session.client, !isMe,
                  let member = (try? await client.roleHoldersOutside(roomId: roomId))?.first(where: { $0.userId == userId }) {
            name = member.displayName
            avatarUrl = member.avatarUrl
            level = member.level
            rights = await RoleRights.load(client: client, roomId: roomId)
            isNonMember = true
            if let permissions = (try? await client.roomDetails(roomId: roomId))?.permissions {
                canInvite = permissions.invite
                canBan = permissions.ban && level < rights.ownLevel
                canRemoveMessages = permissions.redactOthers && level < rights.ownLevel
            }
        }
        pronouns = await session.pronouns(of: userId)
        if !isMe, let rooms = try? await session.client?.mutualRooms(userId: userId) {
            mutualRooms = rooms
        }
        if let profile = await session.profile(of: userId) {
            name = name ?? profile.displayName
            avatarUrl = avatarUrl ?? profile.avatarUrl
            let expired = profile.customStatus?.expiresAt.map { Double($0) / 1000 < Date.now.timeIntervalSince1970 } ?? false
            statusText = expired ? nil : profile.customStatus?.text
        }
    }

    private func prepareRemoval() async {
        guard let roomId, let client = session.client else { return }
        let ids = (try? await client.recentUserMessages(roomId: roomId, userId: userId)) ?? []
        if ids.isEmpty {
            CopyToast.shared.show(String(localized: "profile.noMessagesToRemove"))
        } else {
            messagesToRemove = ids
        }
    }

    private func removeMessages(_ ids: [String]) async {
        guard let roomId else { return }
        busy = true
        defer { busy = false }
        do {
            try await session.requireClient.redactEvents(roomId: roomId, eventIds: ids)
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func answerKnock(approve: Bool) async {
        guard let roomId else { return }
        busy = true
        defer { busy = false }
        do {
            if approve {
                try await session.requireClient.acceptKnock(roomId: roomId, userId: userId)
            } else {
                try await session.requireClient.rejectKnock(roomId: roomId, userId: userId)
            }
            onChange?()
            dismiss()
        } catch {
            self.error = L10n.format(approve ? "common.error" : "common.error", error.localizedDescription)
        }
    }

    private func invite() async {
        guard let roomId else { return }
        busy = true
        defer { busy = false }
        do {
            try await session.requireClient.invite(roomId: roomId, userId: userId)
            onChange?()
            dismiss()
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func message() async {
        busy = true
        defer { busy = false }
        do {
            let roomId = try await session.startDirectMessage(with: userId)
            dismiss()
            openRoom(roomId, notifier: notifier)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func perform(_ action: Action) async {
        let reason = reason.isEmpty ? nil : reason
        self.reason = ""
        if action == .report {
            do {
                try await session.requireClient.reportUser(userId: userId, reason: reason ?? "")
                CopyToast.shared.show(String(localized: "profile.reportUserSuccess"))
            } catch {
                self.error = L10n.format("common.error", error.localizedDescription)
            }
            return
        }
        do {
            switch action {
            case .kick: if let roomId { try await session.requireClient.kick(roomId: roomId, userId: userId, reason: reason) }
            case .ban: if let roomId { try await session.requireClient.ban(roomId: roomId, userId: userId, reason: reason) }
            case .unban: if let roomId { try await session.requireClient.unban(roomId: roomId, userId: userId) }
            case .ignore: try await session.ignore(userId)
            case .report: break
            }
            onChange?()
            dismiss()
        } catch {
            self.error = action == .unban ? L10n.format("common.error", error.localizedDescription) : error.localizedDescription
        }
    }
}

private struct MutualRoomsList: View {
    let groups: [(title: String, rooms: [MutualRoom])]
    let open: (MutualRoom) -> Void

    @Environment(\.theme) private var theme

    var body: some View {
        ThemedList {
            ForEach(groups, id: \.title) { group in
                Section(group.title) {
                    ForEach(group.rooms, id: \.roomId) { room in
                        Button { open(room) } label: {
                            HStack(spacing: WZ.Space.space4) {
                                AvatarView(name: room.name ?? room.roomId, url: room.avatarUrl, id: room.roomId, size: WZ.SizeAvatar.sm, initial: true)
                                Text(room.name ?? room.roomId)
                                    .font(.wizard(WZ.FontSize.lg))
                                    .foregroundStyle(theme.textPrimary)
                                    .lineLimit(1)
                            }
                        }
                    }
                }
            }
        }
    }
}

struct UserPickerView: View {
    enum Mode {
        case invite(String)
        case directMessage
        case select(title: String, exclude: [String], onSelect: ([UserResult]) -> Void)
    }

    let mode: Mode
    var onDone: (() -> Void)?

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var query = ""
    @State private var results: [UserResult] = []
    @State private var selected: [UserResult] = []
    @State private var members: Set<String> = []
    @State private var searchedTerm: String?
    @State private var busy = false
    @State private var error: String?

    private var isInvite: Bool {
        switch mode {
        case .invite, .select: true
        case .directMessage: false
        }
    }

    private var excluded: Set<String> {
        var ids = members
        if let own = session.userId { ids.insert(own) }
        if case .select(_, let exclude, _) = mode { ids.formUnion(exclude) }
        return ids
    }

    private var title: String {
        switch mode {
        case .invite: String(localized: "room.members.invite")
        case .directMessage: String(localized: "common.newDm")
        case .select(let title, _, _): title
        }
    }

    private var trimmed: String { query.trimmingCharacters(in: .whitespaces) }

    private var recent: [UserResult] {
        let all = RecentPeople.suggestions(session).filter { !excluded.contains($0.userId) }
        guard !trimmed.isEmpty else { return Array(all.prefix(RecentPeople.limit)) }
        let needle = trimmed.lowercased()
        return all.filter { ($0.displayName ?? "").lowercased().contains(needle) || $0.userId.lowercased().contains(needle) }
    }

    private var directory: [UserResult] {
        guard !trimmed.isEmpty else { return [] }
        let shown = Set(recent.map(\.userId))
        var list = results.filter { !excluded.contains($0.userId) && !shown.contains($0.userId) }
        if trimmed.hasPrefix("@"), trimmed.contains(":"), !excluded.contains(trimmed),
           !shown.contains(trimmed), !results.contains(where: { $0.userId == trimmed }) {
            list.insert(UserResult(userId: trimmed), at: 0)
        }
        return list
    }

    var body: some View {
        NavigationStack {
            ThemedList {
                if !selected.isEmpty {
                    Section {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: WZ.Space.space4) {
                                ForEach(selected, id: \.userId) { user in
                                    Button { toggle(user) } label: {
                                        HStack(spacing: WZ.Space.space3) {
                                            AvatarView(name: user.displayName ?? user.userId, url: user.avatarUrl, id: user.userId, size: WZ.SizeAvatar.xs)
                                            Text(user.displayName ?? user.userId).font(.wizard(WZ.FontSize.md, .medium))
                                            Image("ph-x-regular").font(.system(size: WZ.SizeIcon.xs, weight: .bold))
                                        }
                                        .foregroundStyle(theme.textPrimary)
                                        .padding(.leading, WZ.Space.space2).padding(.trailing, WZ.Space.space4).padding(.vertical, WZ.Space.space2)
                                        .background(theme.fill, in: Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                }
                if let hint {
                    Section {} header: {
                        Text(hint).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                    }
                    .listSectionSpacing(WZ.Space.space3)
                }
                if !recent.isEmpty {
                    Section(String(localized: "invite.recent")) {
                        ForEach(recent, id: \.userId) { row($0) }
                    }
                }
                if !directory.isEmpty {
                    if recent.isEmpty {
                        Section { ForEach(directory, id: \.userId) { row($0) } }
                    } else {
                        Section(String(localized: "invite.directory")) {
                            ForEach(directory, id: \.userId) { row($0) }
                        }
                    }
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .contentMargins(.top, WZ.Space.space3, for: .scrollContent)
            .safeAreaInset(edge: .top, spacing: 0) {
                SearchBar(text: $query, prompt: "room.members.searchPlaceholder", loading: searching)
                    .keyboardType(.emailAddress)
                    .background(theme.groupedBackground)
            }
            .task(id: query) {
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                let term = trimmed
                let found = await session.searchUsers(term)
                guard !Task.isCancelled else { return }
                results = found
                searchedTerm = term
            }
            .task {
                guard case .invite(let roomId) = mode, let client = session.client else { return }
                members = Set(((try? await client.members(roomId: roomId)) ?? []).map(\.userId))
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } }
                if case .select(_, _, let onSelect) = mode {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(String(localized: "common.add")) {
                            onSelect(selected)
                            dismiss()
                        }
                        .disabled(selected.isEmpty)
                    }
                } else if isInvite {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(String(localized: "common.invite")) { Task { await invite() } }
                            .disabled(selected.isEmpty || busy)
                    }
                }
            }
            .tint(theme.control)
        }
    }

    private var searching: Bool { !trimmed.isEmpty && searchedTerm != trimmed }

    private var hint: String? {
        if trimmed.isEmpty { return String(localized: "room.members.searchHint") }
        if recent.isEmpty && directory.isEmpty && results.isEmpty && !searching { return String(localized: "room.members.noOneFound") }
        return nil
    }

    private func row(_ user: UserResult) -> some View {
        Button { pick(user) } label: {
            HStack(spacing: WZ.Space.space5) {
                AvatarView(name: user.displayName ?? user.userId, url: user.avatarUrl, id: user.userId, size: WZ.SizeAvatar.md)
                VStack(alignment: .leading, spacing: WZ.Space.space0) {
                    Text(user.displayName ?? user.userId)
                        .font(.wizard(WZ.FontSize.lg, .medium)).foregroundStyle(theme.textPrimary)
                    if user.displayName != nil {
                        Text(user.userId).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                    }
                }
                .lineLimit(1)
                Spacer()
                if isInvite {
                    Image(selected.contains { $0.userId == user.userId } ? "ph-check-circle-fill" : "ph-circle-regular")
                        .foregroundStyle(theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(busy)
    }

    private func toggle(_ user: UserResult) {
        if let index = selected.firstIndex(where: { $0.userId == user.userId }) {
            selected.remove(at: index)
        } else {
            selected.append(user)
        }
    }

    private func pick(_ user: UserResult) {
        if isInvite { toggle(user); return }
        Task {
            busy = true
            defer { busy = false }
            do {
                let roomId = try await session.startDirectMessage(with: user.userId)
                RecentPeople.record([user], session: session)
                dismiss()
                openRoom(roomId, notifier: notifier)
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private func invite() async {
        guard case .invite(let roomId) = mode, let client = session.client else { return }
        busy = true
        defer { busy = false }
        var failed: [(userId: String, reason: String)] = []
        for user in selected {
            do {
                try await client.invite(roomId: roomId, userId: user.userId)
            } catch {
                failed.append((user.userId, error.localizedDescription))
            }
        }
        RecentPeople.record(selected.filter { user in !failed.contains { $0.userId == user.userId } }, session: session)
        onDone?()
        if failed.isEmpty {
            dismiss()
        } else {
            error = L10n.format("common.error", failed.map { "\($0.userId): \($0.reason)" }.joined(separator: "\n"))
            selected.removeAll { user in !failed.contains { $0.userId == user.userId } }
        }
    }
}

@MainActor
enum RecentPeople {
    static let limit = 20

    private static func key(_ session: MatrixSession) -> String { "recentPeople.\(session.userId ?? "")" }

    private static func stored(_ session: MatrixSession) -> [UserResult] {
        guard let data = UserDefaults.standard.data(forKey: key(session)) else { return [] }
        return (try? JSONDecoder().decode([UserResult].self, from: data)) ?? []
    }

    static func record(_ users: [UserResult], session: MatrixSession) {
        guard !users.isEmpty else { return }
        let ids = Set(users.map(\.userId))
        let list = Array((users + stored(session).filter { !ids.contains($0.userId) }).prefix(limit))
        UserDefaults.standard.set(try? JSONEncoder().encode(list), forKey: key(session))
    }

    static func suggestions(_ session: MatrixSession) -> [UserResult] {
        let dms = (session.roomList?.allJoinedRooms ?? [])
            .filter { $0.dmUserId != nil }
            .sorted { ($0.lastActivity ?? 0) > ($1.lastActivity ?? 0) }
            .map { UserResult(userId: $0.dmUserId!, displayName: $0.dmUserName ?? $0.name, avatarUrl: $0.dmUserAvatar ?? $0.avatarUrl) }
        var seen = Set<String>()
        return (stored(session) + dms).filter { seen.insert($0.userId).inserted }
    }
}

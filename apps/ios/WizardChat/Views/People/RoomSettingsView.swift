import WizardChatCore
import PhotosUI
import SwiftUI

struct RoomSettingsView: View {
    let room: RoomSummary
    let client: WizardClient
    var onJump: ((String) -> Void)?
    var onMediaReply: ((ChatEntry) -> Void)?

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var name = ""
    @State private var topic = ""
    @State private var topicBlocks: [RichBlock] = []
    @State private var avatarUrl: String?
    @State private var hasCustomAvatar = false
    @State private var memberCount = 0
    @State private var alias: String?
    @State private var details: RoomDetails?
    @State private var canEditName = false
    @State private var canEditTopic = false
    @State private var canEditAvatar = false
    @State private var canPin = false
    @State private var canAudit = false
    @State private var upgradableVersion: String?
    @State private var confirmUpgrade = false
    @ObservedObject private var upgrades = RoomUpgrades.shared
    @State private var bridges: [RoomBridge] = []
    @State private var pinnedCount = 0
    @State private var confirmLeave = false
    @State private var reportingRoom = false
    @State private var reportReason = ""
    @State private var error: String?
    @State private var editing = false
    @State private var showSearch = false
    @State private var showJumpToDate = false
    @State private var notificationMode: NotificationMode?

    private func openPinned(_ entry: ChatEntry, _ jump: (String) -> Void) {
        if let root = entry.threadRoot {
            dismiss()
            notifier.threadToOpen = root
            openRoom(room.id, notifier: notifier)
        } else if let eventId = entry.eventId {
            jump(eventId)
        }
    }

    private var canEdit: Bool { canEditName || canEditTopic || canEditAvatar }

    private var showsAdminSection: Bool {
        !room.isDirect || upgradableVersion != nil || prefs.developerMode
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    VStack(spacing: WZ.Space.space1) {
                        ViewableAvatar(url: avatarUrl, name: room.displayName) {
                            AvatarView(name: room.displayName, url: avatarUrl, id: room.avatarId, size: WZ.SizeAvatar.xl, initial: !room.showsPerson)
                        }
                        .padding(.bottom, WZ.Space.space3)
                        Text(name.isEmpty ? room.displayName : name)
                            .font(.wizard(WZ.FontSize.xxl, .bold))
                            .foregroundStyle(theme.textPrimary)
                            .multilineTextAlignment(.center)
                        if let alias { Text(alias).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.textMuted) }
                        if let details { statusChips(details).padding(.vertical, WZ.Space.space3) }
                        if !topicBlocks.isEmpty {
                            RoomTopicView(blocks: topicBlocks)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }

                Section {
                    HStack(spacing: WZ.Space.space3) {
                        if onJump != nil {
                            Button { showSearch = true } label: {
                                RoomQuickActionLabel(title: String(localized: "common.search"), icon: "ph-magnifying-glass-regular")
                            }
                            Button { showJumpToDate = true } label: {
                                RoomQuickActionLabel(title: String(localized: "room.header.jumpToDate"), icon: "ph-calendar-dots-regular")
                            }
                        }
                        Menu {
                            Picker(selection: Binding(get: { notificationMode }, set: { mode in Task { await setNotificationMode(mode) } })) {
                                Label(menu: String(localized: "room.notifications.default"), icon: "ph-bell-regular").tag(NotificationMode?.none)
                                Label(menu: String(localized: "room.notifications.all"), icon: "ph-bell-ringing-regular").tag(NotificationMode?.some(.all))
                                Label(menu: String(localized: "room.notifications.mentions"), icon: "ph-bell-simple-regular").tag(NotificationMode?.some(.mentions))
                                Label(menu: String(localized: "room.notifications.mute"), icon: "ph-bell-slash-regular").tag(NotificationMode?.some(.mute))
                            } label: {
                                EmptyView()
                            }
                            .pickerStyle(.inline)
                        } label: {
                            RoomQuickActionLabel(title: notificationTitle, icon: notificationIcon)
                        }
                        .accessibilityLabel(String(localized: "settings.notifications.title"))
                        .accessibilityValue(notificationTitle)
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }

                Section {
                    NavigationLink {
                        RoomMediaView(room: room, client: client, onReply: onMediaReply,
                                      onShowInChat: onJump.map { jump in { entry in entry.eventId.map(jump) } })
                    } label: {
                        Label(String(localized: "timeline.mediaLinksAndDocs"), image: "ph-images-regular")
                    }
                    NavigationLink {
                        PinnedMessagesView(room: room, client: client, canPin: canPin, onJump: onJump.map { jump in { openPinned($0, jump) } })
                    } label: {
                        LabeledContent { Text("\(pinnedCount)") } label: { Label(String(localized: "room.header.pinnedMessages"), image: "ph-push-pin-regular") }
                    }
                    NavigationLink {
                        MembersView(roomId: room.id)
                    } label: {
                        LabeledContent { Text("\(memberCount)") } label: { Label(String(localized: "common.members"), image: "ph-users-regular") }
                    }
                }

                Section {
                    NicknameRow(roomId: room.id)
                    NavigationLink {
                        RoomSecurityView(roomId: room.id, direct: room.isDirect)
                            .onDisappear { Task { details = try? await client.roomDetails(roomId: room.id) } }
                    } label: {
                        Label(String(localized: "room.settings.security.title"), image: "ph-lock-regular")
                    }
                    if !room.isDirect {
                        NavigationLink {
                            RoomPacksView(roomId: room.id)
                        } label: {
                            Label(String(localized: "settings.emojisStickers.title"), image: "ph-smiley-regular")
                        }
                        NavigationLink {
                            RoomSoundPacksView(roomId: room.id)
                        } label: {
                            Label(String(localized: "call.soundboard.title"), image: "ph-vinyl-record-regular")
                        }
                    }
                }

                if showsAdminSection {
                    Section {
                        if !room.isDirect {
                            NavigationLink {
                                RoomAddressesView(roomId: room.id)
                            } label: {
                                Label(String(localized: "room.settings.addresses.title"), image: "ph-link-simple-regular")
                            }
                            NavigationLink {
                                RolesPermissionsView(roomId: room.id)
                            } label: {
                                Label(String(localized: "room.settings.permissions.title"), image: "ph-shield-check-regular")
                            }
                            if canAudit {
                                NavigationLink {
                                    AuditLogView(roomId: room.id)
                                } label: {
                                    Label(String(localized: "room.settings.audit.title"), image: "ph-scroll-regular")
                                }
                            }
                            if !bridges.isEmpty {
                                NavigationLink {
                                    RoomBridgesView(roomId: room.id, bridges: bridges)
                                } label: {
                                    LabeledContent { Text("\(bridges.count)") } label: {
                                        Label(String(localized: "room.settings.bridges.title"), image: "ph-plugs-connected-regular")
                                    }
                                }
                            }
                        }
                        if let upgradableVersion {
                            Button { confirmUpgrade = true } label: {
                                LabeledContent {
                                    if upgrades.running.contains(room.id) { ProgressView().tint(theme.textMuted) } else { Text(upgradableVersion) }
                                } label: {
                                    Label(String(localized: "room.upgrade.title"), image: "ph-arrow-up-regular")
                                }
                            }
                            .disabled(upgrades.running.contains(room.id))
                        }
                        if prefs.developerMode {
                            CopyRow(label: "room.settings.general.id", value: room.id)
                        }
                    }
                }

                Section {
                    Button(role: .destructive) { confirmLeave = true } label: {
                        Label(room.isDirect ? String(localized: "room.dm.leaveDm") : String(localized: "room.leaveRoom"),
                              image: "ph-sign-out-regular")
                            .foregroundStyle(theme.danger)
                    }
                    Button(role: .destructive) { reportingRoom = true } label: {
                        Label(String(localized: "room.reportRoom"), image: "ph-flag-regular")
                            .foregroundStyle(theme.danger)
                    }
                }

                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .tint(theme.control)
            .navigationTitle(room.isDirect ? String(localized: "room.info.conversation") : String(localized: "room.settingsTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Image("ph-x-regular") }
                        .accessibilityLabel(String(localized: "common.close"))
                }
                if canEdit {
                    ToolbarItem(placement: .primaryAction) {
                        Button(String(localized: "common.edit")) { editing = true }
                    }
                }
            }
            .navigationDestination(isPresented: $showSearch) {
                if let onJump { RoomSearchView(room: room, client: client, onJump: onJump) }
            }
            .navigationDestination(isPresented: $showJumpToDate) {
                if let onJump { JumpToDateView(room: room, client: client, onJump: onJump) }
            }
            .sheet(isPresented: $editing) {
                RoomEditView(roomId: room.id, displayName: room.displayName, avatarId: room.avatarId,
                             avatarUrl: avatarUrl, initial: !room.showsPerson,
                             originalName: name, originalTopic: topic,
                             canEditName: canEditName, canEditTopic: canEditTopic, canEditAvatar: canEditAvatar,
                             resetAvatarConfirm: room.isDirect && hasCustomAvatar
                                 ? L10n.format("room.dm.resetAvatarConfirm", room.dmUserName ?? room.displayName) : nil,
                             onSaved: load)
            }
            .confirmationDialog(L10n.format("room.info.leaveConfirm", "\(room.displayName)"), isPresented: $confirmLeave, titleVisibility: .visible) {
                Button(String(localized: "common.leave"), role: .destructive) {
                    Task {
                        do {
                            try await client.leave(roomId: room.id)
                            dismiss()
                        } catch {
                            self.error = L10n.format("common.error", error.localizedDescription)
                        }
                    }
                }
            }
            .alert(String(localized: "room.upgrade.title"), isPresented: $confirmUpgrade) {
                Button(String(localized: "room.upgrade.title"), role: .destructive) {
                    upgrades.start(room.id, client: client) { newRoom in
                        dismiss()
                        openRoom(newRoom, notifier: notifier)
                    }
                }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            } message: {
                Text(String(localized: "room.upgrade.confirm"))
            }
            .alert(String(localized: "room.reportRoom"), isPresented: $reportingRoom) {
                TextField(String(localized: "common.reasonOptional"), text: $reportReason)
                Button(String(localized: "timeline.reportShort"), role: .destructive) {
                    let reason = reportReason
                    reportReason = ""
                    Task { await reportRoom(reason) }
                }
                Button(String(localized: "common.cancel"), role: .cancel) { reportReason = "" }
            } message: {
                Text(String(localized: "room.reportRoomDesc"))
            }
        }
        .task { await load() }
    }

    private func reportRoom(_ reason: String) async {
        do {
            try await client.reportRoom(roomId: room.id, reason: reason)
            CopyToast.shared.show(String(localized: "room.reportRoomSuccess"))
        } catch {
            self.error = L10n.format("common.error", error.localizedDescription)
        }
    }

    private func statusChips(_ details: RoomDetails) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: WZ.Space.space3) { statusChipRow(details) }
            VStack(spacing: WZ.Space.space3) { statusChipRow(details) }
        }
    }

    @ViewBuilder private func statusChipRow(_ details: RoomDetails) -> some View {
        if details.isPublic {
            statusChip("room.access.public", "ph-globe-regular")
        } else if details.isEncrypted {
            statusChip("room.header.encrypted", "ph-lock-regular")
        } else {
            statusChip("room.header.notEncrypted", "ph-lock-open-regular")
        }
        switch details.historyReaders {
        case .newMembers: statusChip("room.header.historyNewMembers", "ph-clock-counter-clockwise-regular")
        case .anyone: statusChip("room.header.historyAnyone", "ph-eye-regular")
        case .members: statusChip("room.header.historyMembers", "ph-eye-slash-regular")
        }
    }

    private func statusChip(_ text: LocalizedStringKey, _ icon: String) -> some View {
        HStack(spacing: WZ.Space.space2) {
            Image(icon).font(.system(size: WZ.SizeIcon.xs))
            Text(text).font(.wizard(WZ.FontSize.sm, .medium))
        }
        .foregroundStyle(theme.textSecondary)
        .padding(.horizontal, WZ.Space.space5)
        .padding(.vertical, WZ.Space.space2)
        .background(theme.fill, in: Capsule())
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        let info = try? await client.roomDetails(roomId: room.id)
        details = info
        name = info?.name ?? room.name ?? ""
        topic = info?.topic ?? ""
        topicBlocks = info?.topicBlocks ?? []
        notificationMode = session.roomList?.notificationMode(of: room) ?? room.notificationMode
        hasCustomAvatar = info?.avatarUrl != nil
        if let custom = info?.avatarUrl {
            avatarUrl = custom
        } else if room.isDirect, let partner = room.dmUserId {
            avatarUrl = await session.memberProfile(partner, in: room.id).avatarUrl ?? room.dmUserAvatar
        } else {
            avatarUrl = info == nil ? room.avatarUrl : nil
        }
        alias = info?.canonicalAlias
        pinnedCount = info?.pinnedEventIds.count ?? 0
        memberCount = info?.memberCount ?? room.memberCount
        if let permissions = info?.permissions {
            canEditName = permissions.changeName
            canEditTopic = permissions.changeTopic
            canEditAvatar = permissions.changeAvatar
            canPin = permissions.pin
            canAudit = permissions.kick || permissions.ban || permissions.redactOthers
        }
        bridges = await RoomBridge.load(client: client, roomId: room.id)
        if !room.isDirect, let version = try? await client.roomVersionInfo(roomId: room.id), version.upgradeTo != nil {
            upgradableVersion = version.current
        }
    }

    private var notificationTitle: String {
        switch notificationMode {
        case .none: String(localized: "room.notifications.default")
        case .some(.all): String(localized: "room.notifications.all")
        case .some(.mentions): String(localized: "room.notifications.mentions")
        case .some(.mute): String(localized: "room.notifications.mute")
        }
    }

    private var notificationIcon: String {
        switch notificationMode {
        case .none: "ph-bell-regular"
        case .some(.all): "ph-bell-ringing-regular"
        case .some(.mentions): "ph-bell-simple-regular"
        case .some(.mute): "ph-bell-slash-regular"
        }
    }

    private func setNotificationMode(_ mode: NotificationMode?) async {
        notificationMode = mode
        if let roomList = session.roomList {
            await roomList.setNotificationMode(room, mode)
            notificationMode = roomList.notificationMode(of: room)
        } else {
            do {
                try await client.setRoomNotificationMode(roomId: room.id, mode: mode)
            } catch {
                notificationMode = room.notificationMode
            }
        }
    }
}

struct CreateRoomView: View {
    var spaceId: String?
    /// Set to create a space instead of a room; gets the new space
    var onSpaceCreated: ((String) -> Void)?
    /// Replaces Cancel with Back
    var onBack: (() -> Void)?

    enum Access: Hashable { case spaceMembers, invite, `public` }

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var name = ""
    @State private var topic = ""
    @State private var isVoice = false
    @State private var access: Access
    @State private var encrypted = true
    @State private var federate = true
    @State private var starterRooms = true
    @State private var alias = ""
    @State private var foundersVersion: String?
    @State private var founders: [UserResult] = []
    @State private var pickingFounders = false
    @State private var busy = false
    @State private var error: String?

    init(spaceId: String? = nil, onSpaceCreated: ((String) -> Void)? = nil, onBack: (() -> Void)? = nil) {
        self.spaceId = spaceId
        self.onSpaceCreated = onSpaceCreated
        self.onBack = onBack
        _access = State(initialValue: spaceId == nil ? .invite : .spaceMembers)
    }

    private var isSpace: Bool { onSpaceCreated != nil }
    private var accessOptions: [Access] { spaceId == nil ? [.invite, .public] : [.spaceMembers, .invite, .public] }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    TextField(String(localized: "common.name"), text: $name)
                    TextField(String(localized: "room.create.topicOptional"), text: $topic, axis: .vertical).lineLimit(1...3)
                }
                if isSpace {
                    Section {
                        toggleRow(String(localized: "space.create.starterRooms"), isOn: $starterRooms)
                    } footer: {
                        Text(String(localized: "space.create.starterRoomsNote"))
                    }
                }
                if !isSpace {
                Section {
                    optionRow(String(localized: "room.create.typeChat"), note: String(localized: "room.create.typeChatNote"),
                              icon: "ph-hash-straight-regular", selected: !isVoice) { isVoice = false }
                    optionRow(String(localized: "room.create.typeVoice"), note: String(localized: "room.create.typeVoiceNote"),
                              icon: "ph-speaker-high-regular", selected: isVoice) { isVoice = true }
                } header: {
                    Text(String(localized: "room.create.type"))
                }
                }
                Section {
                    ForEach(accessOptions, id: \.self) { option in
                        optionRow(label(option), note: hint(option), icon: icon(option), selected: access == option) {
                            access = option
                            encrypted = option != .public
                        }
                    }
                } header: {
                    Text(String(localized: isSpace ? "space.create.access" : "room.create.access"))
                }
                if access == .public {
                    Section {
                        HStack(spacing: WZ.Space.space1) {
                            Text("#").foregroundStyle(theme.textMuted)
                            TextField(String(localized: "room.create.addressPlaceholder"), text: $alias)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                            Text(":\(server)").foregroundStyle(theme.textMuted).lineLimit(1)
                        }
                    } header: {
                        Text(String(localized: isSpace ? "space.create.roomAddress" : "room.create.roomAddress"))
                    }
                }
                if access != .public && !isSpace {
                    Section {
                        toggleRow(String(localized: "room.settings.general.e2ee"), isOn: $encrypted)
                    } footer: {
                        Text(String(localized: "room.create.e2eeNote"))
                    }
                }
                Section {
                    toggleRow(String(localized: "room.create.federation"), isOn: $federate)
                } footer: {
                    Text(String(localized: "room.create.federationNote"))
                }
                if foundersVersion != nil {
                    Section {
                        founderRow(name: session.displayName ?? session.userId ?? "", userId: session.userId ?? "",
                                   avatarUrl: session.avatarUrl, onRemove: nil)
                        ForEach(founders, id: \.userId) { founder in
                            founderRow(name: founder.displayName ?? founder.userId, userId: founder.userId,
                                       avatarUrl: founder.avatarUrl) {
                                founders.removeAll { $0.userId == founder.userId }
                            }
                        }
                        Button { pickingFounders = true } label: {
                            Label(String(localized: "common.add"), image: "ph-user-plus-regular")
                        }
                    } header: {
                        Text(String(localized: "room.create.founders"))
                    } footer: {
                        Text(String(localized: "room.create.foundersNote"))
                    }
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .tint(theme.control)
            .navigationTitle(isSpace ? String(localized: "space.create.title")
                             : spaceId == nil ? String(localized: "nav.newRoom") : String(localized: "space.newRoom"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if let onBack {
                        Button(String(localized: "common.back"), action: onBack)
                    } else {
                        Button(String(localized: "common.cancel")) { dismiss() }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() } else {
                        Button(String(localized: "common.create")) { Task { await create() } }
                            .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
            .task { foundersVersion = await session.foundersRoomVersion() }
            .sheet(isPresented: $pickingFounders) {
                UserPickerView(mode: .select(title: String(localized: "room.create.founders"),
                                             exclude: [session.userId ?? ""] + founders.map(\.userId)) { picked in
                    founders += picked.filter { new in !founders.contains { $0.userId == new.userId } }
                })
            }
        }
    }

    /// A choice with its explanation right under it, ticked when selected
    private func optionRow(_ title: String, note: String, icon: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: WZ.Space.space5) {
                Image(icon)
                    .font(.system(size: WZ.SizeIcon.md))
                    .foregroundStyle(theme.textPrimary)
                    .frame(width: WZ.SizeIcon.lg)
                VStack(alignment: .leading, spacing: WZ.Space.space0) {
                    Text(title).foregroundStyle(theme.textPrimary)
                    Text(note).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
                }
                Spacer(minLength: WZ.Space.space4)
                if selected {
                    Image("ph-check-bold")
                        .font(.system(size: WZ.SizeIcon.md))
                        .foregroundStyle(theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func toggleRow(_ title: String, isOn: Binding<Bool>) -> some View {
        Toggle(isOn: isOn) {
            Text(title).foregroundStyle(theme.textPrimary)
        }
        // The form's tint is the white control colour, meant for its buttons
        .tint(theme.accent)
    }

    private func founderRow(name: String, userId: String, avatarUrl: String?, onRemove: (() -> Void)?) -> some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: name, url: avatarUrl, id: userId, size: WZ.SizeAvatar.sm)
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Text(name).foregroundStyle(theme.textPrimary)
                Text(userId).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted)
            }
            .lineLimit(1)
            Spacer()
            if let onRemove {
                Button(action: onRemove) {
                    Image("ph-x-regular")
                        .font(.system(size: WZ.SizeIcon.sm))
                        .foregroundStyle(theme.textMuted)
                        .frame(width: WZ.Size.touchTarget, height: WZ.Size.touchTarget)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "common.remove"))
            }
        }
    }

    private func label(_ option: Access) -> String {
        switch option {
        case .spaceMembers: String(localized: "room.access.spaceMembers")
        case .invite: String(localized: isSpace ? "space.create.accessInvite" : "room.create.accessInvite")
        case .public: String(localized: isSpace ? "space.create.public" : "room.create.accessPublic")
        }
    }

    private func icon(_ option: Access) -> String {
        switch option {
        case .spaceMembers: "ph-users-regular"
        case .invite: "ph-lock-regular"
        case .public: "ph-globe-simple-regular"
        }
    }

    private func hint(_ option: Access) -> String {
        switch option {
        case .spaceMembers: String(localized: "room.create.accessStandardNote")
        case .invite: String(localized: "room.create.accessInviteNote")
        case .public: String(localized: isSpace ? "room.create.accessPublicNote" : "room.create.accessPublicNote")
        }
    }

    private var server: String { String((session.userId ?? "").split(separator: ":", maxSplits: 1).last ?? "") }

    private func create() async {
        busy = true
        defer { busy = false }
        do {
            let roomId = try await session.createRoom(
                name: name.trimmingCharacters(in: .whitespaces),
                topic: topic.isEmpty ? nil : topic,
                isPublic: access == .public, encrypted: encrypted, isVoice: isVoice,
                alias: alias.isEmpty ? nil : alias, spaceId: spaceId, federate: federate,
                spaceMembers: access == .spaceMembers, founders: founders.map(\.userId), roomVersion: foundersVersion,
                isSpace: isSpace)
            if isSpace && starterRooms {
                for (key, voice) in [("space.create.starterChat", false), ("space.create.starterVoice", true)] {
                    _ = try? await session.createRoom(
                        name: String(localized: String.LocalizationValue(key)), topic: nil, isPublic: false,
                        encrypted: true, isVoice: voice, alias: nil, spaceId: roomId, federate: federate,
                        spaceMembers: true)
                }
            }
            dismiss()
            if let onSpaceCreated { onSpaceCreated(roomId) } else { openRoom(roomId, notifier: notifier) }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct NicknameRow: View {
    let roomId: String
    var space = false

    @EnvironmentObject private var session: MatrixSession
    @State private var nickname: String?

    var body: some View {
        NavigationLink {
            NicknameView(roomId: roomId, space: space, current: nickname) { nickname = $0 }
        } label: {
            LabeledContent { Text(nickname ?? "") } label: {
                Label(String(localized: "room.nickname.title"), image: "ph-user-regular")
            }
        }
        .task { nickname = (try? await session.client?.roomNickname(roomId: roomId)) ?? nil }
    }
}

private struct NicknameView: View {
    let roomId: String
    let space: Bool
    let current: String?
    let onSaved: (String?) -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var name = ""
    @State private var saving = false
    @State private var error: String?

    private var dirty: Bool { name.trimmingCharacters(in: .whitespaces) != (current ?? "") }

    var body: some View {
        ThemedForm {
            Section {
                TextField(session.displayName ?? "", text: $name)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .onSubmit { if dirty { Task { await save(name) } } }
            } footer: {
                Text(String(localized: space ? "room.nickname.spaceNote" : "room.nickname.roomNote"))
            }
            if current != nil || space {
                Section {
                    Button(String(localized: "room.nickname.reset")) { Task { await save("") } }
                        .disabled(saving)
                }
            }
            if let error {
                Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
            }
        }
        .tint(theme.control)
        .navigationTitle(String(localized: "room.nickname.title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(String(localized: "common.save")) { Task { await save(name) } }
                    .disabled(!dirty || saving)
            }
        }
        .onAppear { name = current ?? "" }
    }

    private func save(_ value: String) async {
        guard let client = session.client else { return }
        saving = true
        defer { saving = false }
        do {
            if space {
                let failed = try await client.setSpaceNickname(spaceId: roomId, name: value)
                if failed > 0 {
                    error = L10n.format("room.nickname.someFailed", failed)
                    onSaved((try? await client.roomNickname(roomId: roomId)) ?? nil)
                    return
                }
            } else {
                try await client.setRoomNickname(roomId: roomId, name: value)
            }
            let trimmed = value.trimmingCharacters(in: .whitespaces)
            onSaved(trimmed.isEmpty ? nil : trimmed)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RoomTopicView: View {
    let blocks: [RichBlock]
    var alignment: HorizontalAlignment = .center
    @Environment(\.theme) private var theme

    var body: some View {
        RichBlocksView(blocks: blocks,
                       style: RichStyle(mentions: [], revealSpoilers: true, prettifyLinks: false, scale: 1, theme: theme),
                       alignment: alignment)
            .font(.wizard(WZ.FontSize.md))
            .foregroundStyle(theme.textPrimary)
            .tint(theme.linkColor)
            .multilineTextAlignment(alignment == .center ? .center : .leading)
            .padding(.top, alignment == .center ? WZ.Space.space2 : 0)
    }
}

struct ViewableAvatar<Content: View>: View {
    let url: String?
    let name: String
    @ViewBuilder let content: Content
    @State private var viewing = false

    var body: some View {
        if let url {
            Button { viewing = true } label: { content }
                .buttonStyle(.plain)
                .fullScreenCover(isPresented: $viewing) {
                    let media = MediaInfo(source: .object(["url": .string(url)]), filename: name,
                                          spoiler: false, voice: false, isAnimated: false)
                    MediaViewer(items: [MediaViewerItem(id: "avatar", media: ChatEntry.MediaContent(media, body: name))],
                                startId: "avatar")
                }
        } else {
            content
        }
    }
}

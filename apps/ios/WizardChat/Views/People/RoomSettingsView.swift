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
    @State private var avatarUrl: String?
    @State private var hasCustomAvatar = false
    @State private var confirmResetAvatar = false
    @State private var memberCount = 0
    @State private var alias: String?
    @State private var canEditName = false
    @State private var canEditTopic = false
    @State private var canEditAvatar = false
    @State private var canPin = false
    @State private var canAudit = false
    @State private var canUpgrade = false
    @State private var roomVersion: String?
    @State private var confirmUpgrade = false
    @State private var upgrading = false
    @State private var bridges: [RoomBridge] = []
    @State private var pinnedCount = 0
    @State private var confirmLeave = false
    @State private var reportingRoom = false
    @State private var reportReason = ""
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var saving = false
    @State private var error: String?
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    VStack(spacing: WZ.Space.space4) {
                        avatar
                        if room.isDirect && canEditAvatar && hasCustomAvatar {
                            Button(String(localized: "room.settings.general.resetAvatar")) { confirmResetAvatar = true }
                                .font(.wizard(WZ.FontSize.sm, .semibold))
                                .buttonStyle(.plain)
                                .foregroundStyle(theme.control)
                                .disabled(saving)
                        }
                        Text(name.isEmpty ? room.displayName : name)
                            .font(.wizard(WZ.FontSize.xxl, .bold))
                            .foregroundStyle(theme.textPrimary)
                            .multilineTextAlignment(.center)
                        if let alias { Text(alias).font(.wizard(WZ.FontSize.md)).foregroundStyle(theme.textMuted) }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }

                if canEditName || canEditTopic || prefs.developerMode {
                    Section(String(localized: "room.settings.general.title")) {
                        if canEditName {
                            labeledField(String(localized: "common.name")) {
                                TextField(String(localized: "common.name"), text: $name)
                            }
                        }
                        if canEditTopic {
                            labeledField(String(localized: "room.topic")) {
                                TextField(String(localized: "room.topicPlaceholder"), text: $topic, axis: .vertical).lineLimit(1...4)
                            }
                        }
                        if prefs.developerMode {
                            CopyRow(label: "room.settings.general.id", value: room.id)
                        }
                        if hasChanges {
                            ActionRow(label: String(localized: "common.save"), busy: saving) { Task { await save() } }
                                .disabled(saving)
                        }
                    }
                }
                if !canEditName && !canEditTopic && !topic.isEmpty {
                    Section(String(localized: "room.topic")) { Text(topic).foregroundStyle(theme.textPrimary) }
                }

                Section {
                    NicknameRow(roomId: room.id)
                    NavigationLink {
                        MembersView(roomId: room.id)
                    } label: {
                        LabeledContent { Text("\(memberCount)") } label: { Label(String(localized: "common.members"), image: "ph-users-regular") }
                    }
                    if let onJump {
                        NavigationLink {
                            RoomSearchView(room: room, client: client, onJump: onJump)
                        } label: {
                            Label(String(localized: "search.title"), image: "ph-magnifying-glass-regular")
                        }
                    }
                    NavigationLink {
                        RoomMediaView(room: room, client: client, onReply: onMediaReply,
                                      onShowInChat: onJump.map { jump in { entry in entry.eventId.map(jump) } })
                    } label: {
                        Label(String(localized: "timeline.mediaLinksAndDocs"), image: "ph-images-regular")
                    }
                    NavigationLink {
                        PinnedMessagesView(room: room, client: client, canPin: canPin)
                    } label: {
                        LabeledContent { Text("\(pinnedCount)") } label: { Label(String(localized: "room.header.pinnedMessages"), image: "ph-push-pin-regular") }
                    }
                    if let onJump {
                        NavigationLink {
                            JumpToDateView(room: room, client: client, onJump: onJump)
                        } label: {
                            Label(String(localized: "room.header.jumpToDate"), image: "ph-clock-counter-clockwise-regular")
                        }
                    }
                    NavigationLink {
                        RoomSecurityView(roomId: room.id, direct: room.isDirect)
                    } label: {
                        Label(String(localized: "room.settings.security.title"), image: "ph-lock-regular")
                    }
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
                        NavigationLink {
                            RoomPacksView(roomId: room.id)
                        } label: {
                            Label(String(localized: "room.settings.emojis.title"), image: "ph-smiley-regular")
                        }
                        NavigationLink {
                            RoomSoundPacksView(roomId: room.id)
                        } label: {
                            Label(String(localized: "room.settings.sounds.title"), image: "ph-vinyl-record-regular")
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
                }

                if canUpgrade, let roomVersion {
                    Section {
                        Button { confirmUpgrade = true } label: {
                            HStack {
                                Label(String(localized: "room.upgrade.title"), image: "ph-arrow-up-regular")
                                Spacer(minLength: WZ.Space.space4)
                                if upgrading { ProgressView().tint(theme.textMuted) }
                            }
                        }
                        .disabled(upgrading)
                    } footer: {
                        Text(L10n.format("room.upgrade.currentVersion", roomVersion))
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
                ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { dismiss() } }
            }
            .confirmationDialog(L10n.format("room.info.leaveConfirm", "\(room.displayName)"), isPresented: $confirmLeave, titleVisibility: .visible) {
                Button(String(localized: "common.leave"), role: .destructive) {
                    Task {
                        do {
                            try await client.leave(roomId: room.id)
                            dismiss()
                        } catch {
                            self.error = L10n.format("room.leaveFailed", error.localizedDescription)
                        }
                    }
                }
            }
            .alert(String(localized: "room.upgrade.title"), isPresented: $confirmUpgrade) {
                Button(String(localized: "room.upgrade.title"), role: .destructive) { Task { await upgrade() } }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            } message: {
                Text(String(localized: "room.upgrade.confirm"))
            }
            .alert(String(localized: "room.reportRoomTitle"), isPresented: $reportingRoom) {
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
            .confirmationDialog(L10n.format("room.dm.resetAvatarConfirm", room.dmUserName ?? room.displayName),
                                isPresented: $confirmResetAvatar, titleVisibility: .visible) {
                Button(String(localized: "room.settings.general.resetAvatar"), role: .destructive) {
                    Task { await resetAvatar() }
                }
            }
            .photosPicker(isPresented: $pickingPhoto, selection: $photo, matching: .images)
            .onChange(of: photo) { _, item in
                guard let item else { return }
                Task { await setAvatar(item) }
            }
        }
        .task { await load() }
    }

    private func reportRoom(_ reason: String) async {
        do {
            try await client.reportRoom(roomId: room.id, reason: reason)
            CopyToast.shared.show(String(localized: "room.reportRoomSuccess"))
        } catch {
            self.error = L10n.format("room.reportRoomFailed", error.localizedDescription)
        }
    }

    @ViewBuilder
    private var avatar: some View {
        let picture = AvatarView(name: room.displayName, url: avatarUrl, id: room.avatarId, size: WZ.SizeAvatar.xl, initial: !room.isDirect)
        if canEditAvatar {
            Button { pickingPhoto = true } label: {
                picture.overlay(alignment: .bottomTrailing) {
                    Image(saving ? "ph-hourglass-regular" : "ph-camera-regular")
                        .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                        .foregroundStyle(theme.accent)
                        .frame(width: WZ.Space.space9, height: WZ.Space.space9)
                        .background(theme.bgTertiary, in: Circle())
                        .overlay(Circle().stroke(theme.bgSecondary, lineWidth: WZ.BorderWidth.thick))
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "room.info.changePicture"))
        } else {
            picture
        }
    }

    @State private var originalName = ""
    @State private var originalTopic = ""
    private var hasChanges: Bool { name != originalName || topic != originalTopic }

    private func load() async {
        let info = try? await client.roomDetails(roomId: room.id)
        if !loaded {
            name = info?.name ?? room.name ?? ""
            topic = info?.topic ?? ""
            originalName = name
            originalTopic = topic
            loaded = true
        }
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
        if !room.isDirect, await session.canSendState("m.room.tombstone", in: room.id) {
            roomVersion = (try? await client.roomSettings(roomId: room.id))?.roomVersion
            canUpgrade = roomVersion != nil
        }
    }

    private func upgrade() async {
        upgrading = true
        defer { upgrading = false }
        do {
            let parents = ((try? await client.spaceGraph()) ?? [])
                .filter { $0.children.contains { $0.roomId == room.id } }
                .map(\.spaceId)
            let joinRule = (try? await client.roomSettings(roomId: room.id))?.joinRule
            let members = (try? await client.members(roomId: room.id)) ?? []
            let version = try await client.serverCapabilities().defaultRoomVersion
            let newRoom = try await client.upgradeRoom(roomId: room.id, version: version)
            await withTaskGroup(of: Void.self) { group in
                if joinRule != "public" {
                    for member in members where !member.isInvite && member.userId != session.userId {
                        group.addTask { try? await client.invite(roomId: newRoom, userId: member.userId) }
                    }
                }
                for parent in parents {
                    group.addTask { try? await client.addToSpace(spaceId: parent, childId: newRoom, suggested: false) }
                }
            }
            dismiss()
            openRoom(newRoom, notifier: notifier)
        } catch {
            self.error = L10n.format("room.upgrade.failed", error.localizedDescription)
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do {
            if name != originalName { try await client.setRoomName(roomId: room.id, name: name) }
            if topic != originalTopic { try await client.setRoomTopic(roomId: room.id, topic: topic) }
            originalName = name
            originalTopic = topic
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func setAvatar(_ item: PhotosPickerItem) async {
        saving = true
        defer { saving = false; photo = nil }
        guard let data = try? await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data),
              let jpeg = image.preparingThumbnail(of: CGSize(width: WZ.SizeDialog.md, height: WZ.SizeDialog.md * image.size.height / max(image.size.width, 1)))?
                .jpegData(compressionQuality: 0.85) else { return }
        do {
            try await client.setRoomAvatar(roomId: room.id, data: jpeg, mimetype: "image/jpeg")
            try? await Task.sleep(for: .milliseconds(500))
            avatarUrl = (try? await client.roomDetails(roomId: room.id))?.avatarUrl
            hasCustomAvatar = avatarUrl != nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func labeledField<Field: View>(_ label: String, @ViewBuilder field: () -> Field) -> some View {
        VStack(alignment: .leading, spacing: WZ.Space.space1) {
            Text(label).font(.wizard(WZ.FontSize.sm, .medium)).foregroundStyle(theme.textMuted)
            field().foregroundStyle(theme.textPrimary)
        }
        .padding(.vertical, WZ.Space.space1)
    }

    private func resetAvatar() async {
        saving = true
        defer { saving = false }
        do {
            try await client.removeRoomAvatar(roomId: room.id)
            hasCustomAvatar = false
            if let partner = room.dmUserId {
                avatarUrl = await session.memberProfile(partner, in: room.id).avatarUrl ?? room.dmUserAvatar
            } else {
                avatarUrl = nil
            }
        } catch {
            self.error = error.localizedDescription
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
                        toggleRow(String(localized: "room.create.e2ee"), isOn: $encrypted)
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
        case .spaceMembers: String(localized: "room.create.accessStandard")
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
        case .public: String(localized: isSpace ? "space.create.accessPublicNote" : "room.create.accessPublicNote")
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

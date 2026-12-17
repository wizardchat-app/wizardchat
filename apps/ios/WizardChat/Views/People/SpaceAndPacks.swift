import WizardChatCore
import PhotosUI
import SwiftUI

struct SpaceSettingsView: View {
    let space: SpaceSummary
    @ObservedObject var roomList: RoomListModel

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var notifier: MessageNotifier
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var name = ""
    @State private var topic = ""
    @State private var original = ("", "")
    @State private var avatarUrl: String?
    @State private var canEditName = false
    @State private var canEditTopic = false
    @State private var canEditAvatar = false
    @State private var canAudit = false
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var confirmLeave = false
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    VStack(spacing: WZ.Space.space4) {
                        Button { pickingPhoto = true } label: {
                            AvatarView(name: space.name, url: avatarUrl, id: space.id, size: WZ.SizeAvatar.xl, cornerRadius: WZ.Radius.xl, initial: true)
                                .overlay(alignment: .bottomTrailing) {
                                    if canEditAvatar {
                                        Image(saving ? "ph-hourglass-regular" : "ph-camera-regular")
                                            .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                                            .foregroundStyle(theme.accent)
                                            .frame(width: WZ.Space.space8, height: WZ.Space.space8)
                                            .background(theme.bgTertiary, in: Circle())
                                    }
                                }
                        }
                        .buttonStyle(.plain)
                        .disabled(!canEditAvatar)
                        Text(name.isEmpty ? space.name : name)
                            .font(.wizard(WZ.FontSize.xxl, .bold))
                            .foregroundStyle(theme.textPrimary)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }

                if canEditName || canEditTopic {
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
                        if (name, topic) != original {
                            ActionRow(label: String(localized: "common.save"), busy: saving) { Task { await save() } }
                                .disabled(saving)
                        }
                    }
                }

                Section {
                    NavigationLink {
                        SpaceOverviewView(spaceId: space.id, roomList: roomList, onOpenRoom: open)
                    } label: {
                        Label(String(localized: "space.overview"), image: "ph-stack-regular")
                    }
                }

                Section {
                    NicknameRow(roomId: space.id, space: true)
                    NavigationLink { MembersView(roomId: space.id) } label: { Label(String(localized: "common.members"), image: "ph-users-regular") }
                    NavigationLink { RoomSecurityView(roomId: space.id, space: true) } label: {
                        Label(String(localized: "room.settings.security.title"), image: "ph-lock-regular")
                    }
                    NavigationLink { RoomAddressesView(roomId: space.id) } label: {
                        Label(String(localized: "room.settings.addresses.title"), image: "ph-link-simple-regular")
                    }
                    NavigationLink { RolesPermissionsView(roomId: space.id) } label: {
                        Label(String(localized: "room.settings.permissions.title"), image: "ph-shield-check-regular")
                    }
                    if canAudit {
                        NavigationLink { AuditLogView(roomId: space.id) } label: {
                            Label(String(localized: "room.settings.audit.title"), image: "ph-scroll-regular")
                        }
                    }
                    NavigationLink { RoomPacksView(roomId: space.id) } label: {
                        Label(String(localized: "room.settings.emojis.title"), image: "ph-smiley-regular")
                    }
                    NavigationLink { RoomSoundPacksView(roomId: space.id) } label: {
                        Label(String(localized: "room.settings.sounds.title"), image: "ph-vinyl-record-regular")
                    }
                }

                Section {
                    Button(role: .destructive) { confirmLeave = true } label: {
                        Label(String(localized: "space.leave"), image: "ph-sign-out-regular").foregroundStyle(theme.danger)
                    }
                }
                if let error { Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error) }
            }
            .tint(theme.control)
            .navigationTitle(String(localized: "space.settingsTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(String(localized: "common.done")) { dismiss() } } }
            .confirmationDialog(L10n.format("room.info.leaveConfirm", "\(space.name)"), isPresented: $confirmLeave, titleVisibility: .visible) {
                Button(String(localized: "common.leave"), role: .destructive) {
                    Task {
                        do {
                            try await session.client?.leave(roomId: space.id)
                            dismiss()
                        } catch {
                            self.error = L10n.format("room.leaveFailed", error.localizedDescription)
                        }
                    }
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

    private func open(_ roomId: String) {
        dismiss()
        openRoom(roomId, notifier: notifier)
    }

    private func load() async {
        guard let client = session.client else { return }
        let info = try? await client.roomDetails(roomId: space.id)
        if original == ("", "") {
            name = info?.name ?? space.name
            topic = info?.topic ?? ""
            original = (name, topic)
        }
        avatarUrl = info?.avatarUrl ?? space.avatarUrl
        canEditName = info?.permissions.changeName ?? false
        canEditTopic = info?.permissions.changeTopic ?? false
        canEditAvatar = info?.permissions.changeAvatar ?? false
        canAudit = info.map { $0.permissions.kick || $0.permissions.ban || $0.permissions.redactOthers } ?? false
    }

    private func labeledField<Field: View>(_ label: String, @ViewBuilder field: () -> Field) -> some View {
        VStack(alignment: .leading, spacing: WZ.Space.space1) {
            Text(label).font(.wizard(WZ.FontSize.sm, .medium)).foregroundStyle(theme.textMuted)
            field().foregroundStyle(theme.textPrimary)
        }
        .padding(.vertical, WZ.Space.space1)
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do {
            if name != original.0 { try await session.requireClient.setRoomName(roomId: space.id, name: name) }
            if topic != original.1 { try await session.requireClient.setRoomTopic(roomId: space.id, topic: topic) }
            original = (name, topic)
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func setAvatar(_ item: PhotosPickerItem) async {
        saving = true
        defer { saving = false; photo = nil }
        guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data),
              let jpeg = image.preparingThumbnail(of: CGSize(width: WZ.SizeDialog.md, height: WZ.SizeDialog.md * image.size.height / max(image.size.width, 1)))?
                .jpegData(compressionQuality: 0.85) else { return }
        do {
            try await session.requireClient.setRoomAvatar(roomId: space.id, data: jpeg, mimetype: "image/jpeg")
            try? await Task.sleep(for: .milliseconds(500))
            avatarUrl = (try? await session.client?.roomDetails(roomId: space.id))?.avatarUrl
        } catch { self.error = error.localizedDescription }
    }
}

struct RoomPacksView: View {
    let roomId: String
    static let packType = "im.ponies.room_emotes"

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var packs: [(key: String, content: [String: Any])] = []
    @State private var canEdit = false
    @State private var newPackName = ""
    @State private var showNewPack = false
    @State private var loaded = false

    var body: some View {
        ThemedList {
            Section {
                ForEach(packs, id: \.key) { pack in
                    NavigationLink {
                        PackEditorView(roomId: roomId, stateKey: pack.key, initial: pack.content, canEdit: canEdit)
                    } label: {
                        let images = (pack.content["images"] as? [String: Any])?.count ?? 0
                        LabeledContent {
                            Text("\(images)")
                        } label: {
                            Label(Self.displayName(pack.content, key: pack.key), image: "ph-smiley-regular")
                        }
                    }
                }
                if canEdit {
                    Button { showNewPack = true } label: { Label(String(localized: "room.settings.emojis.newPack"), image: "ph-plus-regular") }
                }
            } footer: {
                Text(String(localized: "room.settings.emojis.packsHint"))
            }
        }
        .overlay {
            if loaded && packs.isEmpty && !canEdit {
                ContentUnavailableView(String(localized: "room.settings.emojis.empty"), image: "ph-smiley-regular")
            }
        }
        .navigationTitle(String(localized: "room.settings.emojis.title"))
        .navigationBarTitleDisplayMode(.inline)
        .tint(theme.control)
        .task { await load() }
        .alert(String(localized: "room.settings.emojis.newPack"), isPresented: $showNewPack) {
            TextField(String(localized: "common.name"), text: $newPackName)
            Button(String(localized: "common.create")) { Task { await create() } }
            Button(String(localized: "common.cancel"), role: .cancel) { newPackName = "" }
        }
    }

    static func displayName(_ content: [String: Any], key: String) -> String {
        ((content["pack"] as? [String: Any])?["display_name"] as? String) ?? (key.isEmpty ? String(localized: "room.settings.emojis.roomPack") : key)
    }

    static func hasPack(_ content: [String: Any]) -> Bool {
        !((content["pack"] as? [String: Any]) ?? [:]).isEmpty || !((content["images"] as? [String: Any]) ?? [:]).isEmpty
    }

    private func load() async {
        defer { loaded = true }
        packs = await session.stateEvents(Self.packType, in: roomId)
            .filter { Self.hasPack($0.content) }
            .sorted { Self.displayName($0.content, key: $0.key) < Self.displayName($1.content, key: $1.key) }
        canEdit = await session.canSendState(Self.packType, in: roomId)
    }

    private func create() async {
        let name = newPackName.trimmingCharacters(in: .whitespaces)
        newPackName = ""
        guard !name.isEmpty else { return }
        let key = name.lowercased().replacingOccurrences(of: " ", with: "_")
        let content: [String: Any] = ["pack": ["display_name": name, "usage": ["emoticon", "sticker"]], "images": [String: Any]()]
        try? await session.setStateEvent(Self.packType, key: key, content: content, in: roomId)
        await load()
    }
}

private struct PackEditorView: View {
    let roomId: String
    let stateKey: String
    let canEdit: Bool

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var content: [String: Any]
    @State private var confirmDelete = false
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var pending: (url: String, mime: String)?
    @State private var shortcode = ""
    @State private var renaming: String?
    @State private var newCode = ""
    @State private var error: String?

    init(roomId: String, stateKey: String, initial: [String: Any], canEdit: Bool) {
        self.roomId = roomId
        self.stateKey = stateKey
        self.canEdit = canEdit
        _content = State(initialValue: initial)
    }

    private var images: [(code: String, url: String)] {
        (content["images"] as? [String: [String: Any]] ?? [:])
            .compactMap { key, value in (value["url"] as? String).map { (key, $0) } }
            .sorted { $0.code < $1.code }
    }

    private var usage: Set<String> {
        Set(((content["pack"] as? [String: Any])?["usage"] as? [String]) ?? ["emoticon", "sticker"])
    }

    var body: some View {
        ThemedForm {
            if canEdit {
                Section(String(localized: "room.settings.emojis.pack")) {
                    TextField(String(localized: "common.name"), text: Binding(
                        get: { ((content["pack"] as? [String: Any])?["display_name"] as? String) ?? stateKey },
                        set: { value in
                            var pack = content["pack"] as? [String: Any] ?? [:]
                            pack["display_name"] = value
                            content["pack"] = pack
                        }))
                        .onSubmit { Task { await save() } }
                    Toggle(String(localized: "room.settings.emojis.useAsEmoji"), isOn: usageBinding("emoticon"))
                    Toggle(String(localized: "room.settings.emojis.useAsStickers"), isOn: usageBinding("sticker"))
                }
            }
            Section {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: WZ.Space.space4)], spacing: WZ.Space.space5) {
                    ForEach(images, id: \.code) { image in
                        VStack(spacing: WZ.Space.space2) {
                            RoomPackThumb(url: image.url)
                            Text(":\(image.code):").font(.wizard(WZ.FontSize.xs)).foregroundStyle(theme.textMuted).lineLimit(1)
                        }
                        .contextMenu {
                            if canEdit {
                                Button { renaming = image.code; newCode = image.code } label: { Label(menu: String(localized: "common.rename"), icon: "ph-pencil-simple-regular") }
                                Button(role: .destructive) { Task { await remove(image.code) } } label: { Label(menu: String(localized: "common.remove"), icon: "ph-trash-regular", destructive: true) }
                            }
                        }
                    }
                    if canEdit {
                        Button { pickingPhoto = true } label: {
                            VStack(spacing: WZ.Space.space2) {
                                Image("ph-plus-regular").font(.system(size: WZ.SizeIcon.md))
                                    .frame(width: WZ.Space.space11, height: WZ.Space.space11)
                                    .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg))
                                Text(String(localized: "settings.emojisStickers.upload")).font(.wizard(WZ.FontSize.xs))
                            }
                            .foregroundStyle(theme.textMuted)
                        }
                    }
                }
                .padding(.vertical, WZ.Space.space3)
                if pending != nil {
                    HStack {
                        TextField(String(localized: "room.settings.emojis.shortcodePlaceholder"), text: $shortcode)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button(String(localized: "common.add")) { Task { await addImage() } }
                            .disabled(shortcode.trimmingCharacters(in: CharacterSet(charactersIn: ": ")).isEmpty)
                    }
                }
            } header: {
                Text(L10n.format("settings.emojisStickers.imageCount", images.count))
            } footer: {
                if canEdit { Text(String(localized: "room.settings.emojis.imageActionsHint")) }
            }
            if let error { Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error) }
            if canEdit {
                Section {
                    Button(role: .destructive) { confirmDelete = true } label: {
                        Label(String(localized: "room.settings.emojis.deletePack"), image: "ph-trash-regular").foregroundStyle(theme.danger)
                    }
                }
            }
        }
        .tint(theme.control)
        .navigationTitle(RoomPacksView.displayName(content, key: stateKey))
        .confirmationDialog(L10n.format("room.settings.emojis.deletePackConfirm", RoomPacksView.displayName(content, key: stateKey)),
                            isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(String(localized: "room.settings.emojis.deletePack"), role: .destructive) { Task { await deletePack() } }
        }
        .navigationBarTitleDisplayMode(.inline)
        .photosPicker(isPresented: $pickingPhoto, selection: $photo, matching: .images)
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task { await upload(item) }
        }
        .alert(String(localized: "common.rename"), isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField(String(localized: "room.settings.emojis.shortcodePlaceholder"), text: $newCode).textInputAutocapitalization(.never)
            Button(String(localized: "common.save")) { if let old = renaming { Task { await rename(old, to: newCode) } } }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        }
    }

    private func usageBinding(_ kind: String) -> Binding<Bool> {
        Binding(get: { usage.contains(kind) }, set: { on in
            var set = usage
            if on { set.insert(kind) } else { set.remove(kind) }
            guard !set.isEmpty else { return }
            var pack = content["pack"] as? [String: Any] ?? [:]
            pack["usage"] = Array(set).sorted()
            content["pack"] = pack
            Task { await save() }
        })
    }

    private func clean(_ code: String) -> String {
        code.trimmingCharacters(in: CharacterSet(charactersIn: ": ")).replacingOccurrences(of: " ", with: "_")
    }

    private func upload(_ item: PhotosPickerItem) async {
        defer { photo = nil }
        do {
            guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
            let isGif = data.starts(with: [0x47, 0x49, 0x46])
            let payload = isGif ? data : (image.pngData() ?? data)
            let mime = isGif ? "image/gif" : "image/png"
            pending = (try await session.uploadMedia(payload, mimeType: mime), mime)
            shortcode = ""
        } catch { self.error = error.localizedDescription }
    }

    private func addImage() async {
        guard let pending else { return }
        let code = clean(shortcode)
        var all = content["images"] as? [String: Any] ?? [:]
        all[code] = ["url": pending.url, "body": code, "info": ["mimetype": pending.mime]]
        content["images"] = all
        self.pending = nil
        await save()
    }

    private func rename(_ old: String, to new: String) async {
        let code = clean(new)
        guard !code.isEmpty, code != old else { return }
        var all = content["images"] as? [String: Any] ?? [:]
        guard var image = all.removeValue(forKey: old) as? [String: Any] else { return }
        image["body"] = code
        all[code] = image
        content["images"] = all
        await save()
    }

    private func remove(_ code: String) async {
        var all = content["images"] as? [String: Any] ?? [:]
        all.removeValue(forKey: code)
        content["images"] = all
        await save()
    }

    private func deletePack() async {
        do {
            for type in [RoomPacksView.packType, "m.room.image_pack"] {
                try await session.setStateEvent(type, key: stateKey, content: ["images": [String: Any]()], in: roomId)
            }
            ImagePacks.forget(roomId: roomId)
            dismiss()
        } catch { self.error = L10n.format("common.saveFailed", "\(error.localizedDescription)") }
    }

    private func save() async {
        do {
            try await session.setStateEvent(RoomPacksView.packType, key: stateKey, content: content, in: roomId)
            ImagePacks.forget(roomId: roomId)
            error = nil
        } catch { self.error = L10n.format("common.saveFailed", "\(error.localizedDescription)") }
    }
}

private struct RoomPackThumb: View {
    let url: String
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit() } else { theme.fill }
        }
        .frame(width: WZ.Space.space11, height: WZ.Space.space11)
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg))
        .task { image = await mediaLoader?.thumbnail(url, size: 112) }
    }
}

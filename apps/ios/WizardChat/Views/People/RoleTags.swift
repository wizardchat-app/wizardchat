import PhotosUI
import SwiftUI
import WizardChatCore

extension DefaultRole {
    var title: String { L10n.format("room.members.\(rawValue)") }
}

enum RoleText {
    static func label(name: String?, defaultRole: DefaultRole?, level: Int?, exact: Bool) -> String {
        guard let base = name ?? defaultRole?.title else {
            return L10n.format("room.members.levelFallback", "\(level ?? 0)")
        }
        guard !exact, let level else { return base }
        return L10n.format("room.members.roleAtLevel", base, "\(level)")
    }
}

extension MemberRole {
    var label: String { RoleText.label(name: name, defaultRole: defaultRole, level: level, exact: exact) }
}

extension RoleTag {
    var label: String { RoleText.label(name: name, defaultRole: defaultRole, level: level, exact: true) }
}

struct NameStyle {
    let color: Color
    let dot: Color?
    let emoji: String?
}

extension WizardTheme {
    func nameStyle(_ role: MemberRole?, mode: RoleColorMode, userId: String? = nil) -> NameStyle {
        NameStyle(color: nameColor(role, mode: mode, userId: userId), dot: roleDot(role, mode: mode),
                  emoji: role?.icon.flatMap { $0.isImage ? nil : $0.key })
    }

    func nameText(_ name: String, style: NameStyle, font: Font, size: CGFloat) -> Text {
        var text = Text(name).font(font).foregroundColor(style.color)
        if let dot = style.dot {
            text = Text(verbatim: "\u{25CF} ").font(.system(size: size * 0.5)).foregroundColor(dot) + text
        }
        if let emoji = style.emoji {
            text = text + Text(verbatim: " \(emoji)").font(.system(size: size))
        }
        return text
    }
}

func withNameStyles(_ text: AttributedString, _ names: [(String, NameStyle)], size: CGFloat,
                    name nameAttributes: (inout AttributedString) -> Void = { _ in }) -> AttributedString {
    var result = AttributedString()
    var rest = text[text.startIndex..<text.endIndex]
    for (name, style) in names where !name.isEmpty {
        guard let range = rest.range(of: name) else { continue }
        result += AttributedString(rest[rest.startIndex..<range.lowerBound])
        if let dot = style.dot {
            var marker = AttributedString("\u{25CF} ")
            marker.foregroundColor = dot
            marker.font = .system(size: size * 0.5)
            result += marker
        }
        var styled = AttributedString(rest[range])
        styled.foregroundColor = style.color
        nameAttributes(&styled)
        result += styled
        if let emoji = style.emoji { result += AttributedString(" \(emoji)") }
        rest = rest[range.upperBound..<rest.endIndex]
    }
    result += AttributedString(rest)
    return result
}

struct RoleIconView: View {
    let icon: RoleIcon?
    let size: CGFloat
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var image: UIImage?

    var body: some View {
        if let icon {
            if icon.isImage {
                Group {
                    if let image {
                        Image(uiImage: image).resizable().scaledToFit().frame(width: size, height: size)
                    }
                }
                .task(id: icon.key) { image = await mediaLoader?.thumbnail(icon.key, size: 96) }
            } else {
                Text(verbatim: icon.key).font(.system(size: size))
            }
        }
    }
}

struct RoleNameLabel: View {
    let name: String
    let role: MemberRole?
    var userId: String? = nil
    let font: Font
    let size: CGFloat
    var showIcon = true
    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space2) {
            if let dot = theme.roleDot(role, mode: prefs.roleColors) {
                Circle().fill(dot).frame(width: size * 0.5, height: size * 0.5)
            }
            Text(name)
                .font(font)
                .foregroundStyle(theme.nameColor(role, mode: prefs.roleColors, userId: userId))
                .lineLimit(1)
            if showIcon { RoleIconView(icon: role?.icon, size: size) }
        }
    }
}

struct RoleBadge: View {
    let role: MemberRole
    @Environment(\.theme) private var theme

    var body: some View {
        let color = theme.roleColor(role) ?? theme.textPrimary
        HStack(spacing: WZ.Space.space2) {
            RoleIconView(icon: role.icon, size: WZ.FontSize.sm)
            Text(role.label)
                .font(.wizard(WZ.FontSize.xs, .semibold))
                .foregroundStyle(color)
        }
        .padding(.horizontal, WZ.Space.space3)
        .padding(.vertical, WZ.Space.space1)
        .background(color.opacity(0.15), in: Capsule())
    }
}

struct RoleTagDraft: Identifiable {
    let id = UUID()
    let isNew: Bool
    let level: Int?
    var name: String
    var color: String?
    var icon: String?
}

@MainActor
final class RoleTagsModel: ObservableObject {
    @Published var editing: RoleTagDraft?
    @Published var error: String?
    @Published var notice: String?
    @Published var busy = false
    @Published var parentSpaces: [String] = []
    @Published var pickingSpace = false
    @Published var copyFrom: String?
    @Published var confirmCopyToRooms = false
}

struct RoleTagsSections: View {
    let roomId: String
    let isSpace: Bool
    @ObservedObject var model: RoleTagsModel

    @EnvironmentObject private var roleStore: RoleStore
    @Environment(\.theme) private var theme

    private var roles: RoomRoles? { roleStore.rooms[roomId] }
    private var canEdit: Bool { roles?.canEdit ?? false }

    private var shownTags: [RoleTag] {
        guard let roles else { return [] }
        return roles.tags.filter { $0.level != nil || roles.hasCreators }
    }

    var body: some View {
        Section {
            if roles != nil {
                ForEach(shownTags, id: \.level) { tag in
                    Button { model.editing = draft(for: tag) } label: { row(tag) }
                        .disabled(!canEdit || model.busy)
                }
                if canEdit {
                    Button { model.editing = RoleTagDraft(isNew: true, level: nil, name: "") } label: {
                        Label(String(localized: "room.settings.roles.addRole"), image: "ph-plus-regular")
                            .foregroundStyle(theme.control)
                    }
                    .disabled(model.busy)
                }
                if canEdit && isSpace {
                    Button { model.confirmCopyToRooms = true } label: {
                        Label(String(localized: "room.settings.roles.copyToRooms"), image: "ph-copy-regular")
                            .foregroundStyle(theme.control)
                    }
                    .disabled(model.busy)
                }
                if canEdit && !isSpace && !model.parentSpaces.isEmpty {
                    Button {
                        if model.parentSpaces.count == 1 { model.copyFrom = model.parentSpaces[0] } else { model.pickingSpace = true }
                    } label: {
                        Label(String(localized: "room.settings.roles.copyFromSpace"), image: "ph-copy-regular")
                            .foregroundStyle(theme.control)
                    }
                    .disabled(model.busy)
                }
            } else {
                ProgressView().tint(theme.accent).frame(maxWidth: .infinity)
            }
        } header: {
            Text(String(localized: "room.settings.permissions.groups.roles"))
        } footer: {
            VStack(alignment: .leading, spacing: WZ.Space.space3) {
                Text(String(localized: "room.settings.roles.description"))
                if let roles, !roles.canEdit { Text(String(localized: "room.settings.roles.noPermission")) }
                if let notice = model.notice { Text(notice) }
                if let error = model.error { Text(error).foregroundStyle(theme.error) }
            }
        }
    }

    private func row(_ tag: RoleTag) -> some View {
        let raw = theme.rawRoleColor(hex: tag.color, defaultRole: tag.defaultRole)
        return HStack(spacing: WZ.Space.space4) {
            RoleIconView(icon: tag.icon, size: WZ.FontSize.lg)
            Text(tag.label)
                .foregroundStyle(raw.map(theme.readable) ?? theme.textPrimary)
                .lineLimit(1)
            Spacer(minLength: WZ.Space.space4)
            Text(tag.level.map(String.init) ?? String(localized: "room.settings.roles.founderLevel"))
                .font(.wizard(WZ.FontSize.sm))
                .foregroundStyle(theme.textMuted)
            Circle()
                .fill(raw ?? .clear)
                .overlay(Circle().stroke(theme.border, lineWidth: WZ.BorderWidth.thin))
                .frame(width: WZ.SizeIcon.md, height: WZ.SizeIcon.md)
        }
        .contentShape(Rectangle())
    }

    private func draft(for tag: RoleTag) -> RoleTagDraft {
        RoleTagDraft(isNew: false, level: tag.level, name: tag.name ?? tag.label,
                     color: tag.color ?? theme.rawRoleColor(hex: nil, defaultRole: tag.defaultRole)?.hexString,
                     icon: tag.icon?.key)
    }
}

struct RoleTagsDialogs: ViewModifier {
    let roomId: String
    let isSpace: Bool
    @ObservedObject var model: RoleTagsModel

    @EnvironmentObject private var session: MatrixSession
    @EnvironmentObject private var roleStore: RoleStore
    @Environment(\.theme) private var theme

    private var roles: RoomRoles? { roleStore.rooms[roomId] }

    private var shownTags: [RoleTag] {
        guard let roles else { return [] }
        return roles.tags.filter { $0.level != nil || roles.hasCreators }
    }

    func body(content: Content) -> some View {
        content
            .task(id: isSpace) { await load() }
            .sheet(item: $model.editing) { draft in
                RoleTagEditor(draft: draft, roomId: roomId,
                              takenLevels: Set(shownTags.compactMap(\.level))) { change in await save([change]) }
            }
            .alert(String(localized: "room.settings.roles.copyToRoomsConfirm"), isPresented: $model.confirmCopyToRooms) {
                Button(String(localized: "room.settings.roles.copyToRooms")) { Task { await copyToRooms() } }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            } message: {
                Text(String(localized: "room.settings.roles.copyToRoomsHint"))
            }
            .confirmationDialog(String(localized: "room.settings.roles.copyFromSpace"), isPresented: $model.pickingSpace, titleVisibility: .visible) {
                ForEach(model.parentSpaces, id: \.self) { spaceId in
                    Button(spaceName(spaceId)) { model.copyFrom = spaceId }
                }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            }
            .alert(L10n.format("room.settings.roles.copyFromSpaceConfirm", spaceName(model.copyFrom ?? "")),
                   isPresented: Binding(get: { model.copyFrom != nil }, set: { if !$0 { model.copyFrom = nil } }),
                   presenting: model.copyFrom) { spaceId in
                Button(String(localized: "room.settings.roles.copyFromSpace")) { Task { await copyFromSpace(spaceId) } }
                Button(String(localized: "common.cancel"), role: .cancel) {}
            } message: { _ in
                Text(String(localized: "room.settings.roles.copyFromSpaceHint"))
            }
    }

    private func spaceName(_ spaceId: String) -> String {
        session.roomList?.space(id: spaceId)?.name ?? session.roomList?.room(id: spaceId)?.name ?? spaceId
    }

    private func load() async {
        await roleStore.refresh(roomId)
        guard !isSpace, let client = session.client else { return }
        model.parentSpaces = (try? await client.roleTagParentSpaces(roomId: roomId)) ?? []
    }

    private func save(_ changes: [RoleTagChange]) async -> String? {
        guard let roles, let client = session.client else { return nil }
        var all = changes
        if !roles.hasEvent {
            for tag in shownTags where !changes.contains(where: { $0.level == tag.level }) {
                let color = tag.color ?? theme.rawRoleColor(hex: nil, defaultRole: tag.defaultRole)?.hexString
                all.append(RoleTagChange(level: tag.level, tag: RoleTagInput(name: tag.label, color: color, icon: tag.icon?.key)))
            }
        }
        do {
            try await client.setRoleTags(roomId: roomId, changes: all)
            model.error = nil
            await roleStore.refresh(roomId)
            return nil
        } catch {
            return L10n.format("room.settings.roles.saveFailed", error.localizedDescription)
        }
    }

    private func copyToRooms() async {
        guard let client = session.client else { return }
        model.busy = true
        defer { model.busy = false }
        guard roles?.hasEvent == true else {
            model.notice = String(localized: "room.settings.roles.copyNothing")
            return
        }
        do {
            let result = try await client.copyRoleTagsToChildren(spaceId: roomId)
            model.error = nil
            model.notice = Self.summary(result)
        } catch {
            model.error = L10n.format("room.settings.roles.copyError", error.localizedDescription)
        }
    }

    private func copyFromSpace(_ spaceId: String) async {
        guard let client = session.client else { return }
        model.busy = true
        defer { model.busy = false }
        do {
            guard try await client.roomRoles(roomId: spaceId).hasEvent else {
                model.notice = String(localized: "room.settings.roles.copyNothing")
                return
            }
            let result = try await client.copyRoleTags(fromRoomId: spaceId, toRoomIds: [roomId])
            model.error = nil
            model.notice = result.updated.isEmpty ? Self.summary(result) : nil
            await roleStore.refresh(roomId)
        } catch {
            model.error = L10n.format("room.settings.roles.copyError", error.localizedDescription)
        }
    }

    private static func summary(_ result: RoleTagCopy) -> String {
        var lines = [L10n.format("room.settings.roles.copyDone", result.updated.count)]
        if !result.skipped.isEmpty { lines.append(L10n.format("room.settings.roles.copySkipped", result.skipped.count)) }
        if !result.failed.isEmpty { lines.append(L10n.format("room.settings.roles.copyFailed", result.failed.count)) }
        return lines.joined(separator: "\n")
    }
}

private struct RoleTagEditor: View {
    @State var draft: RoleTagDraft
    let roomId: String
    let takenLevels: Set<Int>
    let onSave: (RoleTagChange) async -> String?

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @StateObject private var packStore = PacksStore()
    @State private var levelText = ""
    @State private var nameError: String?
    @State private var levelError: String?
    @State private var error: String?
    @State private var busy = false
    @State private var choosingEmoji = false
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var confirmRemove = false

    private static let maxName = 64

    private var swatches: [String] {
        [theme.roleFounder, theme.roleAdmin, theme.roleModerator, theme.mention, theme.success, theme.info,
         theme.warningColor, theme.danger, theme.accent].map(\.hexString)
    }

    private var customColor: Binding<Color> {
        Binding(get: { draft.color.map { Color(hex: $0) } ?? theme.textMuted }, set: { draft.color = $0.hexString })
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    TextField(String(localized: "room.settings.roles.name"), text: $draft.name)
                        .onChange(of: draft.name) { _, name in
                            if name.count > Self.maxName { draft.name = String(name.prefix(Self.maxName)) }
                            nameError = nil
                        }
                    if let nameError { Text(nameError).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error) }
                } header: {
                    Text(String(localized: "room.settings.roles.name"))
                }
                Section {
                    if draft.isNew {
                        TextField(String(localized: "room.settings.roles.level"), text: $levelText)
                            .keyboardType(.numbersAndPunctuation)
                            .onChange(of: levelText) { levelError = nil }
                        if let levelError { Text(levelError).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error) }
                    } else {
                        Text(draft.level.map(String.init) ?? String(localized: "room.settings.roles.founderLevel"))
                            .foregroundStyle(theme.textMuted)
                    }
                } header: {
                    Text(String(localized: "room.settings.roles.level"))
                }
                Section {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: WZ.Space.space9), spacing: WZ.Space.space4)],
                              spacing: WZ.Space.space4) {
                        ForEach(swatches, id: \.self) { hex in
                            Button { draft.color = hex } label: {
                                Circle()
                                    .fill(Color(hex: hex))
                                    .frame(width: WZ.Space.space8, height: WZ.Space.space8)
                                    .padding(WZ.Space.space1)
                                    .overlay(Circle().stroke(draft.color == hex ? theme.textPrimary : .clear,
                                                             lineWidth: WZ.BorderWidth.thick))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(hex)
                        }
                    }
                    .padding(.vertical, WZ.Space.space2)
                    ColorPicker(String(localized: "room.settings.roles.customColor"), selection: customColor, supportsOpacity: false)
                    Button { draft.color = nil } label: {
                        HStack {
                            Text(String(localized: "room.settings.roles.noColor"))
                            Spacer()
                            if draft.color == nil { Image("ph-check-regular") }
                        }
                    }
                } header: {
                    Text(String(localized: "room.settings.roles.color"))
                }
                Section {
                    HStack(spacing: WZ.Space.space4) {
                        if let icon = draft.icon {
                            RoleIconView(icon: RoleIcon(key: icon, isImage: icon.hasPrefix("mxc://")), size: WZ.SizeIcon.lg)
                        } else {
                            Image("ph-smiley-regular")
                                .resizable()
                                .frame(width: WZ.SizeIcon.lg, height: WZ.SizeIcon.lg)
                                .foregroundStyle(theme.textMuted)
                        }
                        Spacer()
                        Text(draft.name)
                            .foregroundStyle(draft.color.map { theme.readable(Color(hex: $0)) } ?? theme.textPrimary)
                            .lineLimit(1)
                    }
                    Button { choosingEmoji = true } label: {
                        Label(String(localized: "room.settings.roles.chooseEmoji"), image: "ph-smiley-regular")
                    }
                    Button { pickingPhoto = true } label: {
                        Label(String(localized: "room.settings.roles.uploadImage"), image: "ph-image-regular")
                    }
                    if draft.icon != nil {
                        Button(role: .destructive) { draft.icon = nil } label: {
                            Label(String(localized: "room.settings.roles.removeIcon"), image: "ph-x-regular")
                                .foregroundStyle(theme.danger)
                        }
                    }
                } header: {
                    Text(String(localized: "room.settings.roles.icon"))
                }
                if !draft.isNew {
                    Section {
                        Button(role: .destructive) { confirmRemove = true } label: {
                            Label(String(localized: "room.settings.roles.removeRole"), image: "ph-trash-regular")
                                .foregroundStyle(theme.danger)
                        }
                    }
                    .tint(theme.danger)
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .tint(theme.control)
            .disabled(busy)
            .navigationTitle(String(localized: draft.isNew ? "room.settings.roles.newRole" : "room.settings.roles.editRole"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.save")) { Task { await save() } }
                        .disabled(busy)
                }
            }
        }
        .sheet(isPresented: $choosingEmoji) {
            NavigationStack {
                EmojiGrid(packs: packStore.packs) { emoji, image in
                    draft.icon = image?.url ?? emoji
                    choosingEmoji = false
                }
                .background(theme.bgSecondary.ignoresSafeArea())
                .navigationTitle(String(localized: "room.settings.roles.chooseEmoji"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(String(localized: "common.cancel")) { choosingEmoji = false }
                    }
                }
            }
            .presentationDetents([.medium, .large])
        }
        .alert(L10n.format("room.settings.roles.removeConfirm", draft.name), isPresented: $confirmRemove) {
            Button(String(localized: "room.settings.roles.removeRole"), role: .destructive) { Task { await remove() } }
            Button(String(localized: "common.cancel"), role: .cancel) {}
        }
        .photosPicker(isPresented: $pickingPhoto, selection: $photo, matching: .images)
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task { await upload(item) }
        }
        .task { await packStore.load(session: session, roomId: roomId) }
    }

    private func save() async {
        let name = draft.name.trimmingCharacters(in: .whitespacesAndNewlines)
        nameError = name.isEmpty ? String(localized: "room.settings.roles.nameRequired") : nil
        var level = draft.level
        if draft.isNew {
            let parsed = Int(levelText.trimmingCharacters(in: .whitespaces))
            level = parsed
            if parsed == nil {
                levelError = String(localized: "room.settings.roles.levelInvalid")
            } else if let parsed, takenLevels.contains(parsed) {
                levelError = String(localized: "room.settings.roles.levelTaken")
            } else {
                levelError = nil
            }
        }
        guard nameError == nil, levelError == nil else { return }
        await submit(RoleTagChange(level: level, tag: RoleTagInput(name: name, color: draft.color, icon: draft.icon)))
    }

    private func remove() async {
        await submit(RoleTagChange(level: draft.level, tag: nil))
    }

    private func submit(_ change: RoleTagChange) async {
        busy = true
        defer { busy = false }
        if let failure = await onSave(change) {
            error = failure
        } else {
            dismiss()
        }
    }

    private func upload(_ item: PhotosPickerItem) async {
        defer { photo = nil }
        busy = true
        defer { busy = false }
        do {
            guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
            let isGif = data.starts(with: [0x47, 0x49, 0x46])
            let payload = isGif ? data : (image.pngData() ?? data)
            draft.icon = try await session.uploadMedia(payload, mimeType: isGif ? "image/gif" : "image/png")
        } catch {
            self.error = error.localizedDescription
        }
    }
}

import SwiftUI
import WizardChatCore

/// Who can join, who can read history and encryption, for a room, DM or space
struct RoomSecurityView: View {
    let roomId: String
    var space = false
    var direct = false

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var access = "invite"
    @State private var history = "joined"
    @State private var allowedSpaces: [String] = []
    @State private var parentSpace: String?
    @State private var encrypted = false
    @State private var canSetJoinRules = false
    @State private var canSetHistory = false
    @State private var canEnableEncryption = false
    @State private var confirmEncryption = false
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        ThemedForm {
            if !direct {
                Section {
                    PickerRow(
                        label: space ? "space.create.access" : "room.settings.security.access",
                        selection: Binding(get: { access }, set: { value in Task { await changeAccess(value) } }),
                        options: accessOptions
                    )
                    .disabled(!canSetJoinRules || saving)
                }
            }
            if !direct && !space {
                Section {
                    PickerRow(
                        label: "room.settings.security.messageHistory",
                        selection: Binding(get: { history }, set: { value in Task { await changeHistory(value) } }),
                        options: [
                            ("world_readable", "room.settings.security.historyAnyone"),
                            ("shared", "room.settings.security.historyShared"),
                            ("invited", "room.settings.security.historyInvited"),
                            ("joined", "room.settings.security.historyMembersSinceJoin"),
                        ]
                    )
                    .disabled(!canSetHistory || saving)
                } footer: {
                    Text(String(localized: "room.settings.security.historyNote"))
                }
            }
            if !space {
                Section {
                    Toggle(isOn: Binding(get: { encrypted }, set: { if $0 { confirmEncryption = true } })) {
                        Text(String(localized: "room.settings.general.e2ee")).foregroundStyle(theme.textPrimary)
                    }
                    .tint(theme.accent)
                    .disabled(encrypted || !canEnableEncryption || saving)
                } footer: {
                    Text(encrypted ? String(localized: "room.settings.general.encryptionEnabledNote")
                                   : String(localized: "room.settings.general.encryptionNote"))
                }
            }
            if let error {
                Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
            }
        }
        .tint(theme.control)
        .navigationTitle(String(localized: "room.settings.security.title"))
        .navigationBarTitleDisplayMode(.inline)
        .alert(String(localized: "room.settings.general.e2ee"), isPresented: $confirmEncryption) {
            Button(String(localized: "common.cancel"), role: .cancel) {}
            Button(String(localized: "common.confirm"), role: .destructive) {
                Task { await enableEncryption() }
            }
        } message: {
            Text(access == "public"
                 ? String(localized: "room.settings.general.encryptionPublicRoomWarning") + "\n\n" + String(localized: "room.settings.general.encryptionConfirm")
                 : String(localized: "room.settings.general.encryptionConfirm"))
        }
        .task { await load() }
    }

    private var accessOptions: [(String, LocalizedStringKey)] {
        var options: [(String, LocalizedStringKey)] = [
            ("invite", space ? "room.settings.security.accessInviteSpace" : "room.settings.security.accessInvite"),
        ]
        if access == "restricted" || parentSpace != nil { options.append(("restricted", "room.settings.security.accessSpaceMembers")) }
        options.append(("knock", "room.settings.security.accessKnock"))
        options.append(("public", "room.settings.security.accessPublic"))
        return options
    }

    private func load() async {
        guard let client = session.client else { return }
        let info = try? await client.roomDetails(roomId: roomId)
        encrypted = info?.isEncrypted ?? false
        canEnableEncryption = info?.permissions.enableEncryption ?? false
        if let settings = try? await client.localRoomSettings(roomId: roomId) {
            access = Self.access(for: settings.joinRule)
            history = settings.historyVisibility
            allowedSpaces = settings.joinAllowedSpaces
        }
        guard !direct else { return }
        if !space {
            parentSpace = (try? await client.spaceGraph())?.first { $0.children.contains { $0.roomId == roomId } }?.spaceId
            canSetHistory = await session.canSendState("m.room.history_visibility", in: roomId)
        }
        canSetJoinRules = await session.canSendState("m.room.join_rules", in: roomId)
    }

    private static func access(for rule: String) -> String {
        switch rule {
        case "public": "public"
        case "knock", "knock_restricted": "knock"
        case "restricted": "restricted"
        default: "invite"
        }
    }

    private func run(_ action: () async throws -> Void) async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        do {
            try await action()
            error = nil
        } catch {
            self.error = L10n.format("common.saveFailed", error.localizedDescription)
        }
    }

    private func changeAccess(_ value: String) async {
        guard value != access, let client = session.client else { return }
        await run {
            let allowed = value == "restricted" ? (parentSpace.map { [$0] } ?? allowedSpaces) : []
            try await client.setJoinRule(roomId: roomId, rule: value, allowedSpaces: allowed)
            access = value
            if value == "restricted" { allowedSpaces = allowed }
        }
    }

    private func changeHistory(_ value: String) async {
        guard value != history, let client = session.client else { return }
        await run {
            try await client.setHistoryVisibility(roomId: roomId, visibility: value)
            history = value
        }
    }

    private func enableEncryption() async {
        guard let client = session.client else { return }
        saving = true
        defer { saving = false }
        do {
            try await client.enableEncryption(roomId: roomId)
            encrypted = true
        } catch {
            self.error = L10n.format("room.settings.general.encryptionEnableFailed", error.localizedDescription)
        }
    }
}

struct RoomAddressesView: View {
    let roomId: String

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var published = false
    @State private var isPublic = false
    @State private var main: String?
    @State private var others: [String] = []
    @State private var canEdit = false
    @State private var newAlias = ""
    @State private var adding = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ThemedForm {
            Section {
                Toggle(isOn: Binding(get: { published }, set: { value in setPublished(value) })) {
                    Text(String(localized: "room.settings.addresses.publish")).foregroundStyle(theme.textPrimary)
                }
                .tint(theme.accent)
                .disabled(!canEdit || busy || !(published || isPublic))
            } footer: {
                Text(String(localized: published || isPublic ? "room.settings.addresses.publishNote" : "room.settings.addresses.publishNeedsPublic"))
            }
            Section(String(localized: "room.settings.addresses.title")) {
                if main == nil && others.isEmpty {
                    Text(String(localized: "room.settings.addresses.noAddresses")).foregroundStyle(theme.textMuted)
                }
                if let main {
                    LabeledContent {
                        Text(String(localized: "room.settings.addresses.mainAddress")).font(.wizard(WZ.FontSize.sm))
                    } label: {
                        aliasText(main)
                    }
                    .swipeActions { if canEdit { removeButton(main) } }
                }
                ForEach(others, id: \.self) { alias in
                    aliasText(alias)
                        .swipeActions {
                            if canEdit {
                                removeButton(alias)
                                Button(String(localized: "room.settings.addresses.mainAddress")) {
                                    run { try await $0.setMainAddress(roomId: roomId, alias: alias) }
                                }
                                .tint(theme.accent)
                            }
                        }
                }
                if canEdit {
                    Button(String(localized: "room.settings.addresses.addAddress")) {
                        newAlias = ""
                        adding = true
                    }
                    .disabled(busy)
                }
            }
            if let error {
                Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
            }
        }
        .tint(theme.control)
        .navigationTitle(String(localized: "room.settings.addresses.title"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .textEntryAlert("room.settings.addresses.addAddress", isPresented: $adding, text: $newAlias,
                        placeholder: String(localized: "room.settings.addresses.addressPlaceholder"),
                        isValid: Self.isValid) { _ in
            Task { await add() }
        }
    }

    private func aliasText(_ alias: String) -> some View {
        Text(alias).font(.system(.body, design: .monospaced)).foregroundStyle(theme.textPrimary).lineLimit(1).truncationMode(.middle)
    }

    private func removeButton(_ alias: String) -> some View {
        Button(String(localized: "common.remove"), role: .destructive) {
            run { try await $0.removeAddress(roomId: roomId, alias: alias) }
        }
        .tint(theme.danger)
    }

    private static func isValid(_ alias: String) -> Bool {
        alias.trimmingCharacters(in: .whitespaces).wholeMatch(of: /#[A-Za-z0-9.\-_\/=]+:[A-Za-z0-9.\-_]+/) != nil
    }

    private func load() async {
        guard let client = session.client else { return }
        canEdit = await session.canSendState("m.room.canonical_alias", in: roomId)
        guard let settings = try? await client.roomSettings(roomId: roomId) else { return }
        published = settings.published
        isPublic = settings.joinRule == "public"
        main = settings.canonicalAlias
        var seen = Set<String>()
        others = (settings.altAliases + settings.localAliases).filter { $0 != settings.canonicalAlias && seen.insert($0).inserted }
    }

    private func run(_ action: @escaping (WizardClient) async throws -> Void, failure: @escaping (Error) -> String = { $0.localizedDescription }) {
        guard !busy, let client = session.client else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await action(client)
                error = nil
            } catch {
                self.error = failure(error)
            }
            await load()
        }
    }

    private func setPublished(_ value: Bool) {
        run({ try await $0.setPublished(roomId: roomId, published: value) }) { error in
            String(describing: error).range(of: "not (allowed|permitted) to publish", options: [.regularExpression, .caseInsensitive]) != nil
                ? String(localized: "room.settings.addresses.publishRefused")
                : error.localizedDescription
        }
    }

    private func add() async {
        guard !busy, let client = session.client else { return }
        busy = true
        defer { busy = false }
        do {
            try await client.addAddress(roomId: roomId, alias: newAlias.trimmingCharacters(in: .whitespaces))
            newAlias = ""
            error = nil
        } catch {
            self.error = String(describing: error).contains("already in use")
                ? String(localized: "room.settings.addresses.aliasInUse")
                : String(localized: "room.settings.addresses.invalidFormat")
        }
        await load()
    }
}

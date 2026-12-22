import PhotosUI
import SwiftUI
import WizardChatCore

@MainActor
final class PersonaStore: ObservableObject {
    @Published private(set) var catalog: PersonaCatalog?
    private var subscription: Subscription?

    func start(client: WizardClient?) {
        guard subscription == nil, let client else { return }
        subscription = client.watchPersonas { [weak self] catalog in
            Task { @MainActor in self?.catalog = catalog }
        }
    }

    func stop() {
        subscription?.cancel()
        subscription = nil
    }

    deinit { subscription?.cancel() }
}

private struct TriggerTag: View {
    let trigger: PersonaTrigger
    var size = WZ.FontSize.xs
    @Environment(\.theme) private var theme

    var body: some View {
        (Text(verbatim: trigger.prefix?.trimmingCharacters(in: .whitespaces) ?? "")
            + Text(verbatim: trigger.suffix == nil ? "" : "...").foregroundColor(theme.textMuted)
            + Text(verbatim: trigger.suffix?.trimmingCharacters(in: .whitespaces) ?? ""))
            .font(.system(size: size, design: .monospaced))
            .foregroundStyle(theme.textPrimary)
            .lineLimit(1)
            .padding(.horizontal, WZ.Space.space3)
            .padding(.vertical, WZ.Space.space1)
            .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.sm, style: .continuous))
    }
}

struct PersonasSettings: View {
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @StateObject private var store = PersonaStore()
    @State private var editing: SavedPersona?
    @State private var creating = false
    @State private var error: String?

    private var personas: [SavedPersona] { store.catalog?.personas ?? [] }

    var body: some View {
        SettingsPage(title: "settings.personas.title") {
            SettingsSection(title: "settings.personas.yours", note: "settings.personas.note") {
                if store.catalog == nil {
                    ProgressView().frame(maxWidth: .infinity)
                } else if personas.isEmpty {
                    Text(String(localized: "settings.personas.empty")).foregroundStyle(theme.textMuted)
                }
                ForEach(personas, id: \.id) { persona in
                    Button { editing = persona } label: { row(persona) }.buttonStyle(.plain)
                }
                .onMove { from, to in
                    guard let index = from.first else { return }
                    let id = personas[index].id
                    let target = to > index ? to - 1 : to
                    run { try await session.client?.movePersona(id: id, index: target) }
                }
                Button { creating = true } label: {
                    Label(String(localized: "settings.personas.new"), image: "ph-plus-regular")
                }
                .foregroundStyle(theme.control)
            }
            SettingsSection(note: "settings.personas.defaultNote", status: error.map { ($0, true) }) {
                Picker(String(localized: "settings.personas.default"), selection: Binding(
                    get: { store.catalog?.defaultId ?? "" },
                    set: { id in run { try await session.client?.setDefaultPersona(id: id.isEmpty ? nil : id) } }
                )) {
                    Text(String(localized: "composer.persona.yourself")).tag("")
                    ForEach(personas, id: \.id) { Text($0.displayName ?? $0.id).tag($0.id) }
                }
                .tint(theme.textMuted)
            }
        }
        .toolbar { if personas.count > 1 { EditButton() } }
        .tint(theme.control)
        .onAppear { store.start(client: session.client) }
        .sheet(item: $editing) { PersonaEditor(persona: $0) }
        .sheet(isPresented: $creating) { PersonaEditor(persona: nil) }
    }

    private func row(_ persona: SavedPersona) -> some View {
        HStack(spacing: WZ.Space.space5) {
            AvatarView(name: persona.displayName ?? "?", url: persona.avatarUrl, id: persona.id, size: WZ.SizeAvatar.md)
            VStack(alignment: .leading, spacing: WZ.Space.space2) {
                Text(persona.displayName ?? persona.id)
                    .font(.wizard(WZ.FontSize.lg, .medium))
                    .foregroundStyle(theme.userColor(persona.id))
                    .lineLimit(1)
                if !persona.triggers.isEmpty {
                    HStack(spacing: WZ.Space.space2) {
                        ForEach(persona.triggers.prefix(3).indices, id: \.self) { TriggerTag(trigger: persona.triggers[$0]) }
                        if persona.triggers.count > 3 {
                            Text(verbatim: "+\(persona.triggers.count - 3)")
                                .font(.wizard(WZ.FontSize.sm))
                                .foregroundStyle(theme.textMuted)
                        }
                    }
                }
            }
            Spacer(minLength: WZ.Space.space0)
        }
        .contentShape(Rectangle())
    }

    private func run(_ work: @escaping () async throws -> PersonaCatalog?) {
        Task {
            do {
                error = nil
                _ = try await work()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

extension SavedPersona: Identifiable {}

private struct EditedTrigger: Identifiable {
    let id = UUID()
    let index: Int?
    let trigger: PersonaTrigger
}

struct PersonaEditor: View {
    let persona: SavedPersona?
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var newId = UUID().uuidString.lowercased()
    @State private var name = ""
    @State private var avatarUrl: String?
    @State private var triggers: [PersonaTrigger] = []
    @State private var editedTrigger: EditedTrigger?
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var busy = false
    @State private var error: String?
    @State private var confirmDelete = false

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    avatar.frame(maxWidth: .infinity).listRowBackground(Color.clear)
                }
                Section(String(localized: "common.name")) {
                    TextField(String(localized: "common.name"), text: $name)
                        .foregroundStyle(theme.textPrimary)
                }
                Section {
                    ForEach(triggers.indices, id: \.self) { triggerRow($0) }
                        .onDelete { triggers.remove(atOffsets: $0) }
                    Button {
                        editedTrigger = EditedTrigger(index: nil, trigger: PersonaTrigger(prefix: nil, suffix: nil, keepTrigger: false))
                    } label: {
                        Label(String(localized: "settings.personas.addTrigger"), image: "ph-plus-regular")
                    }
                    .foregroundStyle(theme.control)
                } header: {
                    Text(String(localized: "settings.personas.triggers"))
                } footer: {
                    Text(String(localized: "settings.personas.triggersNote")).settingsFootnote()
                }
                if let persona {
                    Section {
                        Button(role: .destructive) { confirmDelete = true } label: {
                            Label(String(localized: "common.delete"), image: "ph-trash-regular").foregroundStyle(theme.danger)
                        }
                        .disabled(busy)
                        .confirmationDialog(String(localized: "settings.personas.deleteTitle"),
                                            isPresented: $confirmDelete, titleVisibility: .visible) {
                            Button(String(localized: "common.delete"), role: .destructive) { Task { await delete(persona) } }
                        } message: {
                            Text(L10n.format("settings.personas.deleteMessage", persona.displayName ?? persona.id))
                        }
                    }
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .navigationTitle(persona == nil ? String(localized: "settings.personas.new") : String(localized: "settings.personas.edit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.save")) { Task { await save() } }
                        .fontWeight(.semibold)
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .tint(theme.control)
        }
        .photosPicker(isPresented: $pickingPhoto, selection: $photo, matching: .images)
        .sheet(item: $editedTrigger) { edited in
            TriggerEditor(trigger: edited.trigger, isNew: edited.index == nil) { trigger in
                if let index = edited.index { triggers[index] = trigger } else { triggers.append(trigger) }
            } onRemove: {
                if let index = edited.index { triggers.remove(at: index) }
            }
        }
        .onAppear {
            name = persona?.displayName ?? ""
            avatarUrl = persona?.avatarUrl
            triggers = persona?.triggers ?? []
        }
        .onChange(of: photo) { _, item in
            if let item { Task { await upload(item) } }
        }
    }

    private var avatar: some View {
        Menu {
            Button { pickingPhoto = true } label: {
                Label(menu: String(localized: "settings.profile.changeAvatar"), icon: "ph-image-regular")
            }
            if avatarUrl != nil {
                Button(role: .destructive) { avatarUrl = nil } label: {
                    Label(menu: String(localized: "common.removeAvatar"), icon: "ph-trash-regular", destructive: true)
                }
            }
        } label: {
            AvatarView(name: name.isEmpty ? "?" : name, url: avatarUrl, id: persona?.id ?? newId, size: WZ.SizeAvatar.xl)
                .overlay { if busy { ProgressView() } }
                .overlay(alignment: .topTrailing) { AvatarEditBadge() }
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .accessibilityLabel(String(localized: "settings.profile.editAvatar"))
    }

    private func triggerRow(_ index: Int) -> some View {
        Button { editedTrigger = EditedTrigger(index: index, trigger: triggers[index]) } label: {
            HStack(spacing: WZ.Space.space4) {
                TriggerTag(trigger: triggers[index], size: WZ.FontSize.md)
                Text([triggers[index].prefix.map { _ in String(localized: "settings.personas.prefix") },
                      triggers[index].suffix.map { _ in String(localized: "settings.personas.suffix") }]
                    .compactMap { $0 }.joined(separator: " + "))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                    .lineLimit(1)
                Spacer(minLength: WZ.Space.space0)
                if triggers[index].keepTrigger {
                    Text(String(localized: "settings.personas.keepTrigger"))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
                Image("ph-caret-right-bold")
                    .font(.system(size: WZ.SizeIcon.xs))
                    .foregroundStyle(theme.textMuted)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func delete(_ persona: SavedPersona) async {
        busy = true
        defer { busy = false }
        do {
            _ = try await session.client?.deletePersona(id: persona.id)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func upload(_ item: PhotosPickerItem) async {
        defer { photo = nil }
        busy = true
        defer { busy = false }
        do {
            guard let data = try await item.loadTransferable(type: Data.self),
                  let image = UIImage(data: data),
                  let jpeg = image.jpegData(compressionQuality: 0.85) else { return }
            avatarUrl = try await session.uploadMedia(jpeg, mimeType: "image/jpeg")
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        let saved = SavedPersona(
            id: persona?.id ?? newId,
            displayName: trimmed.isEmpty ? nil : trimmed,
            avatarUrl: avatarUrl,
            triggers: triggers
        )
        do {
            _ = try await session.client?.savePersona(persona: saved)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct TriggerEditor: View {
    @State var trigger: PersonaTrigger
    let isNew: Bool
    let onSave: (PersonaTrigger) -> Void
    let onRemove: () -> Void
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    field("settings.personas.prefix", $trigger.prefix)
                    field("settings.personas.suffix", $trigger.suffix)
                }
                Section {
                    Toggle(String(localized: "settings.personas.keepTrigger"), isOn: $trigger.keepTrigger)
                } footer: {
                    Text(String(localized: "settings.personas.keepTriggerNote")).settingsFootnote()
                }
                if !isNew {
                    Section {
                        Button(role: .destructive) {
                            onRemove()
                            dismiss()
                        } label: {
                            Label(String(localized: "common.remove"), image: "ph-trash-regular").foregroundStyle(theme.danger)
                        }
                    }
                }
            }
            .tint(theme.control)
            .navigationTitle(String(localized: isNew ? "settings.personas.addTrigger" : "common.edit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: isNew ? "common.add" : "common.done")) {
                        onSave(trigger)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                    .disabled(trigger.prefix == nil && trigger.suffix == nil)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func field(_ title: String.LocalizationValue, _ value: Binding<String?>) -> some View {
        LabeledContent(String(localized: title)) {
            TextField(String(localized: title), text: Binding(
                get: { value.wrappedValue ?? "" },
                set: { value.wrappedValue = $0.isEmpty ? nil : $0 }
            ), prompt: Text(verbatim: ""))
            .multilineTextAlignment(.trailing)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
        }
        .foregroundStyle(theme.textPrimary)
    }
}

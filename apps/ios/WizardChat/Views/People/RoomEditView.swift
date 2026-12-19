import WizardChatCore
import PhotosUI
import SwiftUI

struct RoomEditView: View {
    let roomId: String
    let displayName: String
    var avatarId: String?
    let avatarUrl: String?
    var cornerRadius: CGFloat?
    var initial = true
    let originalName: String
    let originalTopic: String
    let canEditName: Bool
    let canEditTopic: Bool
    let canEditAvatar: Bool
    var resetAvatarConfirm: String?
    let onSaved: () async -> Void

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var name = ""
    @State private var topic = ""
    @State private var photo: PhotosPickerItem?
    @State private var pickingPhoto = false
    @State private var newAvatar: (data: Data, preview: UIImage)?
    @State private var removeAvatar = false
    @State private var confirmResetAvatar = false
    @State private var saving = false
    @State private var error: String?

    private var hasChanges: Bool {
        name != originalName || topic != originalTopic || newAvatar != nil || removeAvatar
    }

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    VStack(spacing: WZ.Space.space4) {
                        avatar
                        if resetAvatarConfirm != nil && canEditAvatar && !removeAvatar && newAvatar == nil {
                            Button(String(localized: "room.settings.general.resetAvatar")) { confirmResetAvatar = true }
                                .font(.wizard(WZ.FontSize.sm, .semibold))
                                .buttonStyle(.plain)
                                .foregroundStyle(theme.control)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                if canEditName {
                    Section(String(localized: "common.name")) {
                        TextField(String(localized: "common.name"), text: $name)
                            .foregroundStyle(theme.textPrimary)
                    }
                }
                if canEditTopic {
                    Section(String(localized: "room.topic")) {
                        TextField(String(localized: "room.topicPlaceholder"), text: $topic, axis: .vertical)
                            .lineLimit(1...6)
                            .foregroundStyle(theme.textPrimary)
                    }
                }
                if let error {
                    Text(error).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.error)
                }
            }
            .tint(theme.control)
            .disabled(saving)
            .navigationTitle(String(localized: "common.edit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(String(localized: "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if saving {
                        ProgressView().tint(theme.textMuted)
                    } else {
                        Button(String(localized: "common.done")) { Task { await save() } }
                            .disabled(!hasChanges)
                    }
                }
            }
            .confirmationDialog(resetAvatarConfirm ?? "", isPresented: $confirmResetAvatar, titleVisibility: .visible) {
                Button(String(localized: "room.settings.general.resetAvatar"), role: .destructive) { removeAvatar = true }
            }
            .photosPicker(isPresented: $pickingPhoto, selection: $photo, matching: .images)
            .onChange(of: photo) { _, item in
                guard let item else { return }
                Task { await pick(item) }
            }
        }
        .interactiveDismissDisabled(hasChanges)
        .onAppear {
            name = originalName
            topic = originalTopic
        }
    }

    @ViewBuilder
    private var avatar: some View {
        let size = WZ.SizeAvatar.xl
        let picture = Group {
            if let preview = newAvatar?.preview {
                Image(uiImage: preview)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(RoundedRectangle(cornerRadius: cornerRadius ?? size / 2))
            } else {
                AvatarView(name: displayName, url: removeAvatar ? nil : avatarUrl, id: avatarId, size: size,
                           cornerRadius: cornerRadius, initial: initial)
            }
        }
        if canEditAvatar {
            Button { pickingPhoto = true } label: {
                picture.overlay(alignment: .bottomTrailing) {
                    Image("ph-camera-regular")
                        .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                        .foregroundStyle(theme.control)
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

    private func pick(_ item: PhotosPickerItem) async {
        defer { photo = nil }
        guard let data = try? await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data),
              let thumb = image.preparingThumbnail(of: CGSize(width: WZ.SizeDialog.md, height: WZ.SizeDialog.md * image.size.height / max(image.size.width, 1))),
              let jpeg = thumb.jpegData(compressionQuality: 0.85) else { return }
        newAvatar = (jpeg, thumb)
        removeAvatar = false
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do {
            let client = try session.requireClient
            if name != originalName { try await client.setRoomName(roomId: roomId, name: name) }
            if topic != originalTopic { try await client.setRoomTopic(roomId: roomId, topic: topic) }
            if let newAvatar {
                try await client.setRoomAvatar(roomId: roomId, data: newAvatar.data, mimetype: "image/jpeg")
            } else if removeAvatar {
                try await client.removeRoomAvatar(roomId: roomId)
            }
            try? await Task.sleep(for: .milliseconds(500))
            await onSaved()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RoomQuickActionLabel: View {
    let title: String
    let icon: String

    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space2) {
            Image(icon).font(.system(size: WZ.SizeIcon.lg))
            Text(title)
                .font(.wizard(WZ.FontSize.sm, .medium))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(theme.control)
        .frame(maxWidth: .infinity)
        .padding(.vertical, WZ.Space.space4)
        .padding(.horizontal, WZ.Space.space2)
        .background(theme.groupedRow, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
    }
}

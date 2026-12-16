import AVFoundation
import Intents
import SwiftUI
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private var sharedText: [String] = []
    private let model = ShareModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = ShareInbox.theme.colorScheme == .dark ? .dark : .light
        model.suggestedRoom = (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier
        let host = UIHostingController(rootView: ShareView(model: model, send: { [weak self] rooms, message in
            self?.send(to: rooms, message: message)
        }, cancel: { [weak self] in
            self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
        }))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await loadAttachments() }
    }

    private func loadAttachments() async {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for provider in providers {
            if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
               let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                sharedText.append(url.absoluteString)
            } else if let type = [UTType.image, .movie, .data].first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }),
                      type != .data || provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
                        || !provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let file = await copy(provider, type: type) {
                let preview: UIImage? = switch type {
                case .image: UIImage(contentsOfFile: file.path)?.preparingThumbnail(of: CGSize(width: 240, height: 240))
                case .movie: await Self.videoFrame(file)
                default: nil
                }
                model.items.append(SharedItem(file: file, preview: preview, isVideo: type == .movie))
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                sharedText.append(text)
            }
        }
        model.message = sharedText.joined(separator: "\n")
        model.loading = false
    }

    private static func videoFrame(_ file: URL) async -> UIImage? {
        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: file))
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 240, height: 240)
        return (try? await generator.image(at: .zero).image).map(UIImage.init(cgImage:))
    }

    private func copy(_ provider: NSItemProvider, type: UTType) async -> URL? {
        await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else { continuation.resume(returning: nil); return }
                // The file is only valid inside this callback, so copy it out.
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
                let copy = folder.appendingPathComponent(url.lastPathComponent)
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try? FileManager.default.copyItem(at: url, to: copy)
                continuation.resume(returning: copy)
            }
        }
    }

    private func send(to rooms: [ShareInbox.RoomEntry], message: String) {
        let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try ShareInbox.enqueue(roomIds: rooms.map(\.id), text: text.isEmpty ? nil : text, files: model.items.map(\.file))
        } catch {
            extensionContext?.cancelRequest(withError: error)
            return
        }
        let query = rooms.count == 1 ? "?room=" + (rooms[0].id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "") : ""
        if let url = URL(string: "wizardchat://share" + query) {
            openApp(url)
        }
        extensionContext?.completeRequest(returningItems: nil)
    }

    /// Extensions can't open URLs directly; the app object up the responder chain can.
    private func openApp(_ url: URL) {
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(url, options: [:], completionHandler: nil)
                return
            }
            responder = current.next
        }
    }
}

struct SharedItem: Identifiable {
    let id = UUID()
    let file: URL
    let preview: UIImage?
    let isVideo: Bool
}

@MainActor
final class ShareModel: ObservableObject {
    @Published var rooms = ShareInbox.loadRooms()
    var suggestedRoom: String?
    @Published var items: [SharedItem] = []
    @Published var message = ""
    @Published var loading = true

    func remove(_ item: SharedItem) {
        items.removeAll { $0.id == item.id }
        try? FileManager.default.removeItem(at: item.file)
    }
}

private struct ShareView: View {
    @ObservedObject var model: ShareModel
    private let colors = ShareInbox.theme.colors
    let send: ([ShareInbox.RoomEntry], String) -> Void
    let cancel: () -> Void
    @State private var search = ""
    @State private var selected: [ShareInbox.RoomEntry] = []

    private var rooms: [ShareInbox.RoomEntry] {
        let ordered = model.rooms.filter { $0.id == model.suggestedRoom } + model.rooms.filter { $0.id != model.suggestedRoom }
        return search.isEmpty ? ordered : ordered.filter { $0.name.localizedCaseInsensitiveContains(search) }
    }

    private var canSend: Bool {
        !selected.isEmpty && !model.loading
            && (!model.items.isEmpty || !model.message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if !model.items.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: WZ.Space.space4) {
                                ForEach(model.items) { item in
                                    tile(item)
                                }
                            }
                            .padding(.top, WZ.Space.space3)
                            .padding(.trailing, WZ.Space.space3)
                        }
                    }
                    TextField(String(localized: "share.messagePlaceholder"), text: $model.message, axis: .vertical)
                        .lineLimit(1...5)
                }
                .listRowBackground(colors.bgRaised)
                Section(String(localized: "share.sendTo")) {
                    if model.rooms.isEmpty {
                        Text(String(localized: ShareInbox.isAvailable ? "share.noRoomsHint" : "share.noAppGroup"))
                            .foregroundStyle(colors.textMuted)
                    }
                    ForEach(rooms) { room in
                        Button { toggle(room) } label: {
                            HStack(spacing: WZ.Space.space5) {
                                ShareAvatar(room: room, colors: colors)
                                Text(room.name).foregroundStyle(colors.textPrimary).lineLimit(1)
                                Spacer()
                                Image(selected.contains(room) ? "ph-check-circle-fill" : "ph-circle-regular")
                                    .font(.system(size: WZ.SizeIcon.md))
                                    .foregroundStyle(selected.contains(room) ? colors.accentDefault : colors.textMuted)
                            }
                        }
                    }
                }
                .listRowBackground(colors.bgRaised)
            }
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: String(localized: "share.searchRooms"))
            .navigationTitle(String(localized: "app.name"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel"), action: cancel) }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "common.send")) { send(selected, model.message) }
                        .disabled(!canSend)
                }
            }
            .scrollContentBackground(.hidden)
            .background(colors.bgApp.ignoresSafeArea())
            .tint(colors.textPrimary)
            .onAppear {
                if selected.isEmpty, let room = model.rooms.first(where: { $0.id == model.suggestedRoom }) { selected = [room] }
            }
        }
        .preferredColorScheme(ShareInbox.theme.colorScheme)
    }

    private func toggle(_ room: ShareInbox.RoomEntry) {
        if let index = selected.firstIndex(of: room) { selected.remove(at: index) } else { selected.append(room) }
    }

    private func tile(_ item: SharedItem) -> some View {
        RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous)
            .fill(colors.bgInput)
            .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
            .overlay {
                if let preview = item.preview {
                    Image(uiImage: preview).resizable().scaledToFill()
                } else {
                    VStack(spacing: WZ.Space.space2) {
                        Image("ph-file-regular").font(.system(size: WZ.SizeIcon.lg)).foregroundStyle(colors.textMuted)
                        Text(item.file.lastPathComponent)
                            .font(.system(size: WZ.FontSize.xs))
                            .foregroundStyle(colors.textSecondary)
                            .lineLimit(2)
                            .multilineTextAlignment(.center)
                    }
                    .padding(WZ.Space.space3)
                }
            }
            .overlay {
                if item.isVideo {
                    Image("ph-play-fill")
                        .foregroundStyle(.white)
                        .padding(WZ.Space.space3)
                        .background(.black.opacity(0.5), in: Circle())
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
            .overlay(alignment: .topTrailing) {
                if model.items.count > 1 {
                    Button { withAnimation { model.remove(item) } } label: {
                        Image("ph-x-bold")
                            .font(.system(size: WZ.SizeIcon.xs))
                            .foregroundStyle(.white)
                            .frame(width: WZ.Space.space8, height: WZ.Space.space8)
                            .background(.black.opacity(0.6), in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(String(localized: "common.remove"))
                    .offset(x: WZ.Space.space3, y: -WZ.Space.space3)
                }
            }
    }
}

private struct ShareAvatar: View {
    let room: ShareInbox.RoomEntry
    let colors: WZ.ThemeColors
    private let size = WZ.SizeAvatar.sm
    private let style = ShareInbox.avatarPlaceholder

    var body: some View {
        let image = room.avatar.flatMap(ShareInbox.avatarFile).flatMap { UIImage(contentsOfFile: $0.path) }
        Circle()
            .fill(image == nil ? colors.avatarColor(id: room.avatarId ?? room.id, name: room.name) : .clear)
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill()
                } else if !room.isDirect || style == .letter {
                    Text(PlaceholderAvatar.letter(room.name))
                        .font(.system(size: size * 0.4, weight: .semibold))
                        .foregroundStyle(.white)
                } else {
                    WizardMark()
                        .fill(.white)
                        .frame(width: size * 0.58, height: size * 0.58)
                }
            }
            .clipShape(Circle())
            .frame(width: size, height: size)
    }
}

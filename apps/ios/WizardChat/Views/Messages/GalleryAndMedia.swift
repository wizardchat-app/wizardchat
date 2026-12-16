import WizardChatCore
import QuickLook
import SwiftUI

struct SpoilerCover: View {
    let reason: String
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space3) {
            if !reason.isEmpty {
                Text(reason)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textPrimary)
                    .multilineTextAlignment(.center)
                    .lineLimit(3)
            }
            Label(String(localized: "timeline.spoilerMedia"), image: "ph-eye-slash-regular")
                .font(.wizard(WZ.FontSize.sm, .semibold))
                .foregroundStyle(theme.textOnAccent)
                .padding(.horizontal, WZ.Space.space4)
                .padding(.vertical, WZ.Space.space2)
                .background(theme.overlay, in: Capsule())
        }
        .padding(WZ.Space.space4)
        .accessibilityElement(children: .combine)
        .accessibilityHint(String(localized: "timeline.tapToReveal"))
    }
}

extension MessageText {
    static func hidingSpoilers(_ text: AttributedString, spoilers: [String], cover: Color) -> AttributedString {
        guard !spoilers.isEmpty else { return text }
        var result = text
        for spoiler in spoilers {
            var searchStart = result.startIndex
            while searchStart < result.endIndex,
                  let range = result[searchStart...].range(of: spoiler) {
                result[range].foregroundColor = .clear
                result[range].backgroundColor = cover
                result[range].link = nil
                searchStart = range.upperBound
            }
        }
        return result
    }
}

struct GalleryGridView: View {
    let items: [ChatEntry]
    var isPrivateRoom = true

    @State private var openId: String?
    @Environment(\.galleryTileFrames) private var tileFrames
    @Environment(\.mediaViewerActions) private var viewerActions
    @Environment(\.mediaTimeline) private var mediaTimeline
    private static let maxVisible = 8
    private let width: CGFloat = 260
    private let spacing: CGFloat = 3

    private var media: [(entry: ChatEntry, media: ChatEntry.MediaContent)] {
        items.compactMap { entry in
            if case .image(let media) = entry.kind { return (entry, media) }
            return nil
        }
    }

    var body: some View {
        let all = media
        let visible = Array(all.prefix(Self.maxVisible))
        let extra = all.count - visible.count
        let columns = visible.count <= 2 ? visible.count : (visible.count == 4 ? 2 : 3)
        let tile = (width - spacing * CGFloat(columns - 1)) / CGFloat(columns)
        VStack(alignment: .leading, spacing: spacing) {
            ForEach(Array(stride(from: 0, to: visible.count, by: columns)), id: \.self) { start in
                HStack(spacing: spacing) {
                    ForEach(start..<min(start + columns, visible.count), id: \.self) { index in
                        let item = visible[index]
                        GalleryTile(media: item.media, spoiler: item.entry.mediaSpoiler, isPrivateRoom: isPrivateRoom,
                                    moreCount: index == visible.count - 1 && extra > 0 ? extra : 0) {
                            openId = item.entry.id
                        }
                        .frame(width: tile, height: tile)
                        .clipped()
                        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { [tileFrames] in
                            tileFrames?.frames[item.entry.id] = $0
                        }
                    }
                }
            }
        }
        .frame(width: width, alignment: .leading)
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .fullScreenCover(item: Binding(get: { openId.map(IdentifiedString.init) }, set: { openId = $0?.id })) { start in
            MediaViewer(items: all.map { MediaViewerItem(media: $0.media, entry: $0.entry, spoiler: $0.entry.mediaSpoiler) },
                        startId: start.id, actions: viewerActions, model: mediaTimeline)
        }
        .accessibilityLabel(L10n.format("timeline.photos", all.count))
    }
}

final class GalleryTileFrames {
    var frames: [String: CGRect] = [:]

    func entry(at point: CGPoint, in items: [ChatEntry]) -> ChatEntry? {
        items.first { frames[$0.id]?.contains(point) == true }
    }
}

extension EnvironmentValues {
    @Entry var galleryTileFrames: GalleryTileFrames?
}

private struct GalleryTile: View {
    let media: ChatEntry.MediaContent
    let spoiler: String?
    let isPrivateRoom: Bool
    let moreCount: Int
    let onOpen: () -> Void

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?
    @State private var failure: MediaFailure?
    @State private var revealed = false

    private var hidden: Bool {
        guard !revealed else { return false }
        if spoiler != nil { return true }
        switch prefs.mediaVisibility {
        case .always: return false
        case .private: return !isPrivateRoom
        case .never: return true
        }
    }

    var body: some View {
        ZStack {
            theme.fill
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else if let failure, !hidden, moreCount == 0 {
                MediaFailedView(failure: failure, compact: true)
            }
            if hidden {
                Rectangle().fill(.thinMaterial)
                Image(spoiler != nil ? "ph-eye-slash-regular" : "ph-eye-regular")
                    .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                    .foregroundStyle(theme.textPrimary)
            } else if moreCount > 0 {
                Rectangle().fill(theme.overlay)
                Text("+\(moreCount)")
                    .font(.wizard(WZ.FontSize.xxl, .bold))
                    .foregroundStyle(theme.textOnAccent)
            }
        }
        .clipped()
        .contentShape(Rectangle())
        .onTapGesture { if hidden { withAnimation { revealed = true } } else { onOpen() } }
        .task(id: hidden) {
            guard !hidden, let mediaLoader else { return }
            do {
                image = try await mediaLoader.loadImage(for: media.thumbnail ?? media.source, thumbnailSize: 400, animated: false)
                failure = nil
            } catch {
                if !Task.isCancelled { failure = MediaFailure(error) }
            }
        }
    }
}

struct RoomMediaView: View {
    let room: RoomSummary
    var onReply: ((ChatEntry) -> Void)?
    var onShowInChat: ((ChatEntry) -> Void)?

    enum Section: String, CaseIterable, Identifiable {
        case media, docs, links
        var id: Self { self }
        var title: LocalizedStringKey {
            switch self {
            case .media: return "timeline.mediaTabMedia"
            case .docs: return "timeline.mediaTabDocs"
            case .links: return "timeline.mediaTabLinks"
            }
        }
    }

    @State private var section = Section.media
    @State private var canReply = false
    @State private var canReact = false
    @State private var reactingTo: ReactionTarget?
    @State private var forwarding: ForwardTarget?
    @StateObject private var reactionPacks = PacksStore()
    @EnvironmentObject private var session: MatrixSession
    @StateObject private var mediaModel: TimelineModel
    @StateObject private var docsModel: TimelineModel
    @StateObject private var linksModel: TimelineModel
    @Environment(\.theme) private var theme

    init(room: RoomSummary, client: WizardClient, onReply: ((ChatEntry) -> Void)? = nil, onShowInChat: ((ChatEntry) -> Void)? = nil) {
        self.room = room
        self.onReply = onReply
        self.onShowInChat = onShowInChat
        _mediaModel = StateObject(wrappedValue: TimelineModel(client: client, roomId: room.id, onlyTypes: [.image, .video]))
        _docsModel = StateObject(wrappedValue: TimelineModel(client: client, roomId: room.id, onlyTypes: [.file, .audio]))
        _linksModel = StateObject(wrappedValue: TimelineModel(client: client, roomId: room.id, onlyTypes: [.text, .notice, .emote]))
    }

    private var model: TimelineModel {
        switch section {
        case .media: return mediaModel
        case .docs: return docsModel
        case .links: return linksModel
        }
    }

    var body: some View {
        VStack(spacing: WZ.Space.space0) {
            Picker(String(localized: "common.show"), selection: $section) {
                ForEach(Section.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, WZ.Space.space6)
            .padding(.vertical, WZ.Space.space4)

            switch section {
            case .media: MediaGrid(model: mediaModel, actions: actions(mediaModel))
            case .docs: DocsList(model: docsModel, actions: actions(docsModel))
            case .links: LinksList(model: linksModel, actions: actions(linksModel))
            }
        }
        .background(theme.bgSecondary)
        .navigationTitle(String(localized: "timeline.mediaLinksAndDocs"))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: section) { await model.start() }
        .task {
            canReply = await session.canSendMessage(in: room.id)
            canReact = await session.canSendEvent("m.reaction", in: room.id)
        }
        .sheet(item: $forwarding) { forwarding in ForwardSheet(fromRoomId: room.id, eventId: forwarding.id, preview: forwarding.preview) }
        .sheet(item: $reactingTo) { target in
            MediaPicker(tab: .emoji, store: reactionPacks, onEmoji: { emoji, image in
                Task { await target.model.toggleReaction(image?.url ?? emoji, on: target.entry) }
            }, onSticker: { _ in }, onGif: { _ in }, emojiOnly: true)
            .task { await reactionPacks.load(session: session, roomId: room.id) }
        }
    }

    private func actions(_ model: TimelineModel) -> MediaViewerActions {
        MediaViewerActions(
            reply: canReply ? onReply : nil,
            react: canReact ? { key, entry in Task { await model.toggleReaction(key, on: entry) } } : nil,
            moreReactions: canReact ? { reactingTo = ReactionTarget(model: model, entry: $0) } : nil,
            forward: { entry in forwarding = entry.eventId.map { ForwardTarget(id: $0, preview: entry.summary) } },
            showInChat: onShowInChat,
            openAllMedia: nil
        )
    }
}

private struct ReactionTarget: Identifiable {
    let model: TimelineModel
    let entry: ChatEntry
    var id: String { entry.id }
}

private struct EntryMenuItems: View {
    let entry: ChatEntry
    let actions: MediaViewerActions
    var media: ChatEntry.MediaContent?
    var url: URL?
    @Environment(\.mediaLoader) private var mediaLoader

    var body: some View {
        if let showInChat = actions.showInChat, entry.eventId != nil {
            Button { showInChat(entry) } label: { Label(menu: String(localized: "timeline.showInChat"), icon: "ph-chat-circle-regular") }
        }
        if let url {
            ShareLink(item: url) { Label(menu: String(localized: "desktopPicker.share"), icon: "square.and.arrow.up") }
        }
        if let media, let mediaLoader {
            Button {
                Task {
                    guard let file = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype) else { return }
                    ShareSheet.present(items: [file])
                }
            } label: {
                Label(menu: String(localized: "desktopPicker.share"), icon: "square.and.arrow.up")
            }
        }
    }
}

@MainActor
enum ShareSheet {
    static func present(items: [Any]) {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }),
              var top = scene.keyWindow?.rootViewController else { return }
        while let presented = top.presentedViewController { top = presented }
        let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
        controller.popoverPresentationController?.sourceView = top.view
        top.present(controller, animated: true)
    }
}

private func monthSections<T>(_ items: [T], date: (T) -> Date) -> [(month: Date, items: [T])] {
    var result: [(month: Date, items: [T])] = []
    for item in items {
        let month = Calendar.current.dateInterval(of: .month, for: date(item))?.start ?? date(item)
        if result.last?.month == month {
            result[result.count - 1].items.append(item)
        } else {
            result.append((month, [item]))
        }
    }
    return result
}

private struct MonthHeader: View {
    let month: Date
    @Environment(\.theme) private var theme

    var body: some View {
        Text(month.formatted(.dateTime.month(.wide).year()))
            .font(.wizard(WZ.FontSize.sm, .semibold))
            .foregroundStyle(theme.textMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, WZ.Space.space4)
            .padding(.vertical, WZ.Space.space2)
            .background(theme.bgSecondary)
    }
}

private struct LoadMoreFooter: View {
    @ObservedObject var model: TimelineModel
    let isEmpty: Bool
    let emptyText: LocalizedStringKey
    let emptyIcon: String
    @Environment(\.theme) private var theme

    var body: some View {
        Group {
            if !model.reachedStart {
                ProgressView()
                    .tint(theme.textMuted)
                    .frame(maxWidth: .infinity)
                    .padding(WZ.Space.space8)
                    .task {
                        while !Task.isCancelled && !model.reachedStart {
                            await model.paginateBackwards()
                            try? await Task.sleep(for: .milliseconds(150))
                        }
                    }
            } else if isEmpty {
                ContentUnavailableView(emptyText, image: emptyIcon)
                    .padding(.top, WZ.Space.space10)
            }
        }
    }
}

private struct MediaGrid: View {
    @ObservedObject var model: TimelineModel
    let actions: MediaViewerActions
    @State private var openId: String?

    var body: some View {
        let items = Array(MediaViewerItem.roomMedia(model.entries).reversed())
        ScrollView {
            LazyVStack(alignment: .leading, spacing: WZ.Space.space0, pinnedViews: .sectionHeaders) {
                ForEach(monthSections(items, date: { $0.entry?.timestamp ?? .distantPast }), id: \.month) { section in
                    Section {
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: WZ.Space.space1), count: 3), spacing: WZ.Space.space1) {
                            ForEach(section.items) { item in
                                MediaThumb(media: item.media, isVideo: item.isVideo)
                                    .aspectRatio(1, contentMode: .fill)
                                    .contentShape(Rectangle())
                                    .onTapGesture { openId = item.id }
                                    .contextMenu {
                                        if let entry = item.entry { EntryMenuItems(entry: entry, actions: actions, media: item.media) }
                                    }
                            }
                        }
                    } header: {
                        MonthHeader(month: section.month)
                    }
                }
                LoadMoreFooter(model: model, isEmpty: items.isEmpty, emptyText: "timeline.noPhotosOrVideos", emptyIcon: "ph-images-regular")
            }
        }
        .fullScreenCover(item: Binding(get: { openId.map(IdentifiedString.init) }, set: { openId = $0?.id })) { start in
            MediaViewer(items: items.reversed(), startId: start.id, actions: actions, model: model)
        }
    }
}

private struct MediaThumb: View {
    let media: ChatEntry.MediaContent
    let isVideo: Bool
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?

    var body: some View {
        Color.clear
            .overlay {
                ZStack {
                    theme.fill
                    if let image { Image(uiImage: image).resizable().scaledToFill() }
                }
            }
            .overlay(alignment: .bottomLeading) {
                if isVideo {
                    HStack(spacing: WZ.Space.space1) {
                        Image("ph-video-camera-regular")
                        if let duration = media.duration {
                            Text(Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)))
                        }
                    }
                    .font(.wizard(WZ.FontSize.xs, .semibold))
                    .foregroundStyle(theme.textOnAccent)
                    .shadow(radius: 2)
                    .padding(WZ.Space.space2)
                }
            }
            .clipped()
            .contentShape(Rectangle())
            .task {
                guard let mediaLoader, let source = isVideo ? media.thumbnail : (media.thumbnail ?? media.source) else { return }
                image = await mediaLoader.image(for: source, thumbnailSize: 300, animated: false)
            }
            .accessibilityLabel(isVideo ? String(localized: "timeline.summary.video") : String(localized: "timeline.photo"))
            .accessibilityAddTraits(.isButton)
    }
}

private struct DocsList: View {
    @ObservedObject var model: TimelineModel
    let actions: MediaViewerActions
    @Environment(\.theme) private var theme

    private var items: [(entry: ChatEntry, media: ChatEntry.MediaContent)] {
        model.entries.reversed().flatMap { entry -> [(entry: ChatEntry, media: ChatEntry.MediaContent)] in
            let parts: [ChatEntry] = if case .gallery(_, let items) = entry.kind { items.reversed() } else { [entry] }
            return parts.compactMap { part in
                switch part.kind {
                case .file(let media): return (part, media)
                case .audio(let media, let isVoice, _) where !isVoice: return (part, media)
                default: return nil
                }
            }
        }
    }

    var body: some View {
        let items = items
        List {
            ForEach(monthSections(items, date: { $0.entry.timestamp }), id: \.month) { section in
                Section {
                    ForEach(section.items, id: \.entry.id) { item in
                        DocRow(entry: item.entry, media: item.media)
                            .contextMenu { EntryMenuItems(entry: item.entry, actions: actions, media: item.media) }
                            .listRowBackground(theme.bgSecondary)
                    }
                } header: {
                    MonthHeader(month: section.month).listRowInsets(EdgeInsets())
                }
            }
            LoadMoreFooter(model: model, isEmpty: items.isEmpty, emptyText: "timeline.noDocuments", emptyIcon: "ph-file-regular")
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }
}

private struct DocRow: View {
    let entry: ChatEntry
    let media: ChatEntry.MediaContent
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var previewURL: URL?
    @State private var loading = false

    private var icon: String {
        if media.mimetype?.hasPrefix("audio/") == true { return "ph-music-note-regular" }
        let ext = (media.filename as NSString).pathExtension.lowercased()
        let type = media.mimetype ?? ""
        return type == "application/pdf" || type.hasPrefix("text/") || ["pdf", "txt", "md", "json", "csv", "log"].contains(ext)
            ? "ph-file-text-regular" : "ph-file-regular"
    }

    var body: some View {
        let ext = (media.filename as NSString).pathExtension.lowercased()
        Button {
            guard let mediaLoader, !loading else { return }
            Task {
                loading = true
                previewURL = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype)
                loading = false
            }
        } label: {
            HStack(spacing: WZ.Space.space5) {
                ZStack {
                    if loading {
                        ProgressView()
                    } else {
                        Image(icon)
                            .font(.system(size: WZ.SizeIcon.lg))
                            .foregroundStyle(theme.accent)
                    }
                }
                .frame(width: WZ.Space.space12, height: WZ.Space.space12)
                .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                    Text(media.filename)
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textPrimary)
                        .truncationMode(.middle)
                    Text([media.size.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) }, ext.isEmpty ? nil : ext]
                        .compactMap { $0 }.joined(separator: " · "))
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                    Text("\(entry.senderName) · \(entry.timestamp.formatted(date: .abbreviated, time: .omitted))")
                        .font(.wizard(WZ.FontSize.xs))
                        .foregroundStyle(theme.textMuted)
                }
                .lineLimit(1)
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .quickLookPreview($previewURL)
    }
}

private struct LinksList: View {
    @ObservedObject var model: TimelineModel
    let actions: MediaViewerActions
    @Environment(\.openURL) private var openURL
    @Environment(\.theme) private var theme

    private var items: [(id: String, url: URL, entry: ChatEntry)] {
        var seen = Set<String>()
        return model.entries.reversed().flatMap { entry -> [(id: String, url: URL, entry: ChatEntry)] in
            guard case .message(let body, _, _) = entry.kind else { return [] }
            return MessageText.allWebURLs(in: body).compactMap { url in
                let id = "\(entry.id)|\(url.absoluteString)"
                guard seen.insert(id).inserted else { return nil }
                return (id, url, entry)
            }
        }
    }

    var body: some View {
        let items = items
        List {
            ForEach(monthSections(items, date: { $0.entry.timestamp }), id: \.month) { section in
                Section {
                    ForEach(section.items, id: \.id) { item in
                        Button { openURL(item.url) } label: {
                            HStack(spacing: WZ.Space.space5) {
                                Image("ph-link-simple-regular")
                                    .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                                    .foregroundStyle(theme.linkColor)
                                    .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                                    .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                                    Text(item.url.host?.replacingOccurrences(of: "^www\\.", with: "", options: .regularExpression) ?? item.url.absoluteString)
                                        .font(.wizard(WZ.FontSize.md, .semibold))
                                        .foregroundStyle(theme.textPrimary)
                                    Text(item.url.absoluteString)
                                        .font(.wizard(WZ.FontSize.sm))
                                        .foregroundStyle(theme.linkColor)
                                    Text("\(item.entry.senderName) · \(item.entry.timestamp.formatted(date: .abbreviated, time: .omitted))")
                                        .font(.wizard(WZ.FontSize.sm))
                                        .foregroundStyle(theme.textMuted)
                                }
                                .lineLimit(1)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .contextMenu { EntryMenuItems(entry: item.entry, actions: actions, url: item.url) }
                        .listRowBackground(theme.bgSecondary)
                    }
                } header: {
                    MonthHeader(month: section.month).listRowInsets(EdgeInsets())
                }
            }
            LoadMoreFooter(model: model, isEmpty: items.isEmpty, emptyText: "timeline.noLinks", emptyIcon: "ph-link-simple-regular")
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }
}

extension MessageText {
    static func allWebURLs(in text: String) -> [URL] {
        webLinks(in: text).map(\.url).filter { ["http", "https"].contains($0.scheme?.lowercased() ?? "") }
    }
}

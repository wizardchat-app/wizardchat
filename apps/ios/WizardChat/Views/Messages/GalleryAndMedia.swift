import WizardChatCore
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

    @State private var openIndex: Int?
    @Environment(\.galleryTileFrames) private var tileFrames
    @Environment(\.mediaViewerActions) private var viewerActions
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
        LazyVGrid(columns: Array(repeating: GridItem(.fixed(tile), spacing: spacing), count: columns),
                  spacing: spacing) {
            ForEach(Array(visible.enumerated()), id: \.element.entry.id) { index, item in
                GalleryTile(media: item.media, spoiler: item.entry.mediaSpoiler, isPrivateRoom: isPrivateRoom,
                            moreCount: index == visible.count - 1 && extra > 0 ? extra : 0) {
                    openIndex = index
                }
                .frame(width: tile, height: tile)
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { [tileFrames] in
                    tileFrames?.frames[item.entry.id] = $0
                }
            }
        }
        .frame(width: width, alignment: .leading)
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .fullScreenCover(item: Binding(get: { openIndex.map(IdentifiedInt.init) }, set: { openIndex = $0?.id })) { start in
            MediaViewer(items: all.map { MediaViewerItem(media: $0.media, entry: $0.entry) }, startIndex: start.id,
                        actions: viewerActions)
        }
        .accessibilityLabel(L10n.format("timeline.photos", all.count))
    }
}

struct IdentifiedInt: Identifiable { let id: Int }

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

struct MediaViewerItem {
    let media: ChatEntry.MediaContent
    var entry: ChatEntry?
    var isVideo = false
    var placeholder: UIImage?
}

struct MediaViewerActions {
    var reply: ((ChatEntry) -> Void)?
    var react: ((String, ChatEntry) -> Void)?
    var moreReactions: ((ChatEntry) -> Void)?
    var forward: ((ChatEntry) -> Void)?
    var showInChat: ((ChatEntry) -> Void)?
    var openAllMedia: (() -> Void)?
}

extension EnvironmentValues {
    @Entry var mediaViewerActions: MediaViewerActions?
}

struct MediaViewer: View {
    let items: [MediaViewerItem]
    let startIndex: Int
    var actions: MediaViewerActions?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(\.timeFormat) private var timeFormat
    @EnvironmentObject private var recentEmoji: RecentEmoji
    @State private var index = 0
    @State private var loaded: [Int: UIImage] = [:]

    private var current: MediaViewerItem? { items.indices.contains(index) ? items[index] : nil }
    private var entry: ChatEntry? { current?.entry }

    var body: some View {
        NavigationStack {
            TabView(selection: $index) {
                ForEach(items.indices, id: \.self) { i in
                    MediaPage(media: items[i].media, isVideo: items[i].isVideo, placeholder: items[i].placeholder) { loaded[i] = $0 }
                        .tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .background(theme.overlay.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.visible, for: .navigationBar, .bottomBar)
            .toolbar { toolbar }
        }
        .preferredColorScheme(.dark)
        .onAppear { index = startIndex }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button { dismiss() } label: { Image("ph-x-bold") }
                .accessibilityLabel(String(localized: "common.close"))
        }
        ToolbarItem(placement: .principal) { header }
        if actions?.openAllMedia != nil || (entry?.eventId != nil && (actions?.forward != nil || actions?.showInChat != nil)) {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    if let entry, entry.eventId != nil {
                        if let forward = actions?.forward {
                            Button { close { forward(entry) } } label: {
                                Label(String(localized: "timeline.forward"), image: "ph-arrow-bend-up-right-regular")
                            }
                        }
                        if let showInChat = actions?.showInChat {
                            Button { close { showInChat(entry) } } label: {
                                Label(String(localized: "timeline.showInChat"), image: "ph-chat-circle-regular")
                            }
                        }
                    }
                    if let openAllMedia = actions?.openAllMedia {
                        Button { close(then: openAllMedia) } label: {
                            Label(String(localized: "timeline.allMedia"), image: "ph-images-regular")
                        }
                    }
                } label: {
                    Image("ph-dots-three-bold")
                }
                .accessibilityLabel(String(localized: "common.moreOptions"))
            }
        }
        ToolbarItemGroup(placement: .bottomBar) {
            if let entry, entry.itemKey != nil, let react = actions?.react {
                Menu {
                    ControlGroup {
                        ForEach(recentEmoji.quickReactions, id: \.self) { emoji in
                            Button {
                                recentEmoji.use(emoji, label: Emoji.label(of: emoji))
                                react(emoji, entry)
                            } label: {
                                Text(emoji)
                            }
                            .accessibilityLabel(Emoji.label(of: emoji))
                        }
                    }
                    .controlGroupStyle(.palette)
                    if let moreReactions = actions?.moreReactions {
                        Button { close { moreReactions(entry) } } label: {
                            Label(String(localized: "timeline.addReaction"), image: "ph-smiley-regular")
                        }
                    }
                } label: {
                    Image("ph-smiley-regular")
                }
                .accessibilityLabel(String(localized: "timeline.react"))
            }
            if let entry, entry.canBeRepliedTo, let reply = actions?.reply {
                Button { close { reply(entry) } } label: { Image("ph-arrow-bend-up-left-regular") }
                    .accessibilityLabel(String(localized: "timeline.reply"))
            }
            Spacer()
            if let image = loaded[index] {
                let title = current?.media.caption ?? current?.media.filename ?? ""
                ShareLink(item: Image(uiImage: image), preview: SharePreview(title, image: Image(uiImage: image))) {
                    Image("ph-export-regular")
                }
                .accessibilityLabel(String(localized: "desktopPicker.share"))
            }
        }
    }

    @ViewBuilder
    private var header: some View {
        let page = items.count > 1 ? L10n.format("timeline.pageIndicator", "\(index + 1)", items.count) : nil
        VStack(spacing: 0) {
            if let entry {
                Text(entry.senderName)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                Text([entry.timestamp.dateTimeText(timeFormat), page].compactMap { $0 }.joined(separator: " · "))
                    .font(.wizard(WZ.FontSize.xs))
                    .foregroundStyle(.secondary)
            } else if let page {
                Text(page).font(.wizard(WZ.FontSize.md, .semibold))
            }
        }
        .lineLimit(1)
    }

    private func close(then action: @escaping () -> Void) {
        dismiss()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: action)
    }
}

private struct MediaPage: View {
    let media: ChatEntry.MediaContent
    let isVideo: Bool
    var placeholder: UIImage?
    var onLoad: (UIImage) -> Void = { _ in }
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?
    @State private var failure: MediaFailure?
    @State private var attempt = 0
    @State private var loadingVideo = false

    var body: some View {
        ZStack {
            theme.overlay
            if let image = image ?? placeholder {
                if image.images != nil {
                    AnimatedImageView(image: image, contentMode: .scaleAspectFit)
                        .zoomable()
                } else {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .zoomable()
                }
            } else if let failure, !isVideo {
                MediaFailedView(failure: failure) {
                    self.failure = nil
                    attempt += 1
                }
            } else if failure == nil, !isVideo || media.thumbnail != nil {
                ProgressView().tint(theme.textOnAccent)
            }
            if isVideo {
                Button { Task { await playVideo() } } label: {
                    Image(loadingVideo ? "ph-hourglass-regular" : "ph-play-fill")
                        .font(.system(size: WZ.SizeIcon.lg, weight: .semibold))
                        .foregroundStyle(theme.textOnAccent)
                        .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                        .background(.ultraThinMaterial, in: Circle())
                }
                .accessibilityLabel(String(localized: "timeline.playVideo"))
            }
        }
        .task(id: attempt) {
            if let placeholder, !isVideo { onLoad(placeholder) }
            guard let mediaLoader else { return }
            do {
                if isVideo {
                    if let thumbnail = media.thumbnail {
                        image = try await mediaLoader.loadImage(for: thumbnail, thumbnailSize: 800, animated: false)
                    }
                } else {
                    let full = try await mediaLoader.loadImage(for: media.source, thumbnailSize: nil, animated: media.isAnimated)
                    image = full
                    onLoad(full)
                }
            } catch {
                if !Task.isCancelled, placeholder == nil { failure = MediaFailure(error) }
            }
        }
    }

    private func playVideo() async {
        guard let mediaLoader, !loadingVideo else { return }
        loadingVideo = true
        defer { loadingVideo = false }
        if let url = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype) {
            NativeVideoPlayer.present(url: url)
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
            case .media: MediaGrid(model: mediaModel, room: room, onReply: onReply, onShowInChat: onShowInChat)
            case .docs: DocsList(model: docsModel)
            case .links: LinksList(model: linksModel)
            }
        }
        .background(theme.bgSecondary)
        .navigationTitle(String(localized: "timeline.mediaLinksAndDocs"))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: section) { await model.start() }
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
    let room: RoomSummary
    var onReply: ((ChatEntry) -> Void)?
    var onShowInChat: ((ChatEntry) -> Void)?
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @StateObject private var reactionPacks = PacksStore()
    @State private var openIndex: Int?
    @State private var reactingTo: ChatEntry?
    @State private var forwarding: ForwardTarget?
    @State private var canReact = false

    private var items: [(entry: ChatEntry, media: ChatEntry.MediaContent, isVideo: Bool)] {
        model.entries.reversed().compactMap { entry in
            switch entry.kind {
            case .image(let media): return (entry, media, false)
            case .video(let media): return (entry, media, true)
            default: return nil
            }
        }
    }

    private var actions: MediaViewerActions {
        MediaViewerActions(
            reply: canReact ? onReply : nil,
            react: canReact ? { key, entry in Task { await model.toggleReaction(key, on: entry) } } : nil,
            moreReactions: canReact ? { reactingTo = $0 } : nil,
            forward: { entry in forwarding = entry.eventId.map { ForwardTarget(id: $0, preview: entry.summary) } },
            showInChat: onShowInChat,
            openAllMedia: nil
        )
    }

    private func sections(_ items: [(entry: ChatEntry, media: ChatEntry.MediaContent, isVideo: Bool)]) -> [(month: Date, indices: Range<Int>)] {
        var result: [(month: Date, indices: Range<Int>)] = []
        for (index, item) in items.enumerated() {
            let month = Calendar.current.dateInterval(of: .month, for: item.entry.timestamp)?.start ?? item.entry.timestamp
            if let last = result.last, last.month == month {
                result[result.count - 1].indices = last.indices.lowerBound..<(index + 1)
            } else {
                result.append((month, index..<(index + 1)))
            }
        }
        return result
    }

    var body: some View {
        let items = items
        ScrollView {
            LazyVStack(alignment: .leading, spacing: WZ.Space.space0, pinnedViews: .sectionHeaders) {
                ForEach(sections(items), id: \.month) { section in
                    Section {
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: WZ.Space.space1), count: 3), spacing: WZ.Space.space1) {
                            ForEach(section.indices, id: \.self) { index in
                                MediaThumb(media: items[index].media, isVideo: items[index].isVideo)
                                    .aspectRatio(1, contentMode: .fill)
                                    .onTapGesture { openIndex = index }
                            }
                        }
                    } header: {
                        Text(section.month.formatted(.dateTime.month(.wide).year()))
                            .font(.wizard(WZ.FontSize.sm, .semibold))
                            .foregroundStyle(theme.textMuted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, WZ.Space.space4)
                            .padding(.vertical, WZ.Space.space2)
                            .background(theme.bgSecondary)
                    }
                }
                LoadMoreFooter(model: model, isEmpty: items.isEmpty, emptyText: "timeline.noPhotosOrVideos", emptyIcon: "ph-images-regular")
            }
        }
        .fullScreenCover(item: Binding(get: { openIndex.map(IdentifiedInt.init) }, set: { openIndex = $0?.id })) { start in
            MediaViewer(items: items.map { MediaViewerItem(media: $0.media, entry: $0.entry, isVideo: $0.isVideo) },
                        startIndex: start.id, actions: actions)
        }
        .sheet(item: $forwarding) { forwarding in ForwardSheet(fromRoomId: room.id, eventId: forwarding.id, preview: forwarding.preview) }
        .sheet(item: $reactingTo) { entry in
            MediaPicker(tab: .emoji, store: reactionPacks, onEmoji: { emoji, image in
                Task { await model.toggleReaction(image?.url ?? emoji, on: entry) }
            }, onSticker: { _ in }, onGif: { _ in }, emojiOnly: true)
            .task { await reactionPacks.load(session: session, roomId: room.id) }
        }
        .task { canReact = await session.canSendMessage(in: room.id) }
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
    @Environment(\.theme) private var theme

    private var items: [(entry: ChatEntry, media: ChatEntry.MediaContent)] {
        model.entries.reversed().compactMap { entry in
            switch entry.kind {
            case .file(let media): return (entry, media)
            case .audio(let media, let isVoice, _) where !isVoice: return (entry, media)
            default: return nil
            }
        }
    }

    var body: some View {
        let items = items
        List {
            ForEach(items, id: \.entry.id) { item in
                VStack(alignment: .leading, spacing: WZ.Space.space2) {
                    FileMessageView(media: item.media)
                    Text("\(item.entry.senderName) · \(item.entry.timestamp.formatted(date: .abbreviated, time: .omitted))")
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textMuted)
                }
                .listRowBackground(theme.bgSecondary)
            }
            LoadMoreFooter(model: model, isEmpty: items.isEmpty, emptyText: "timeline.noDocuments", emptyIcon: "ph-file-regular")
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }
}

private struct LinksList: View {
    @ObservedObject var model: TimelineModel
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
            ForEach(items, id: \.id) { item in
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
                .contextMenu {
                    Button { copyToClipboard(item.url.absoluteString, message: String(localized: "timeline.linkCopied")) } label: {
                        Label(menu: String(localized: "common.copyLink"), icon: "ph-copy-regular")
                    }
                }
                .listRowBackground(theme.bgSecondary)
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
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return [] }
        let ns = text as NSString
        return detector.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap { match in
            guard let url = match.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
            return url
        }
    }
}

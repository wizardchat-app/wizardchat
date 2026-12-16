import AVKit
import WizardChatCore
import SwiftUI

struct MediaViewerItem: Identifiable {
    let id: String
    let media: ChatEntry.MediaContent
    var entry: ChatEntry?
    var isVideo = false
    var placeholder: UIImage?
    var spoiler: String?

    init(id: String? = nil, media: ChatEntry.MediaContent, entry: ChatEntry? = nil, isVideo: Bool = false,
         placeholder: UIImage? = nil, spoiler: String? = nil) {
        self.id = id ?? entry?.id ?? "media"
        self.media = media
        self.entry = entry
        self.isVideo = isVideo
        self.placeholder = placeholder
        self.spoiler = spoiler
    }

    static func roomMedia(_ entries: [ChatEntry]) -> [MediaViewerItem] {
        entries.flatMap { entry -> [MediaViewerItem] in
            if entry.galleryItems.count >= 2 { return entry.galleryItems.compactMap(item) }
            if case .gallery(_, let items) = entry.kind { return items.compactMap(item) }
            return item(entry).map { [$0] } ?? []
        }
    }

    private static func item(_ entry: ChatEntry) -> MediaViewerItem? {
        switch entry.kind {
        case .image(let media):
            MediaViewerItem(media: media, entry: entry, spoiler: entry.mediaSpoiler)
        case .video(let media):
            MediaViewerItem(media: media, entry: entry, isVideo: true, spoiler: entry.mediaSpoiler)
        default:
            nil
        }
    }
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
    @Entry var mediaTimeline: TimelineModel?
}

struct MediaViewer: View {
    let items: [MediaViewerItem]
    let startId: String
    var actions: MediaViewerActions?
    var model: TimelineModel?

    var body: some View {
        if let model {
            LiveMediaViewer(model: model, fallback: items, startId: startId, actions: actions)
        } else {
            MediaViewerContent(items: items, startId: startId, actions: actions)
        }
    }
}

private struct LiveMediaViewer: View {
    @ObservedObject var model: TimelineModel
    let fallback: [MediaViewerItem]
    let startId: String
    let actions: MediaViewerActions?

    var body: some View {
        let live = MediaViewerItem.roomMedia(model.entries)
        if live.contains(where: { $0.id == startId }) {
            MediaViewerContent(items: withPlaceholders(live), startId: startId, actions: actions,
                               canLoadOlder: !model.reachedStart, loadOlder: loadOlder)
        } else {
            MediaViewerContent(items: fallback, startId: startId, actions: actions)
        }
    }

    private func withPlaceholders(_ items: [MediaViewerItem]) -> [MediaViewerItem] {
        let placeholders = Dictionary(fallback.compactMap { item in item.placeholder.map { (item.id, $0) } },
                                      uniquingKeysWith: { first, _ in first })
        guard !placeholders.isEmpty else { return items }
        return items.map { item in
            var item = item
            if item.placeholder == nil { item.placeholder = placeholders[item.id] }
            return item
        }
    }

    private func loadOlder() async {
        let oldest = MediaViewerItem.roomMedia(model.entries).first?.id
        for _ in 0..<10 {
            guard !Task.isCancelled, !model.reachedStart else { return }
            await model.paginateBackwards()
            if MediaViewerItem.roomMedia(model.entries).first?.id != oldest { return }
            try? await Task.sleep(for: .milliseconds(150))
        }
    }
}

private struct MediaViewerContent: View {
    let items: [MediaViewerItem]
    var actions: MediaViewerActions?
    var canLoadOlder = false
    var loadOlder: (() async -> Void)?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.timeFormat) private var timeFormat
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var preparingShare = false
    @EnvironmentObject private var recentEmoji: RecentEmoji
    @State private var selection: String?
    @State private var loaded: [String: UIImage] = [:]
    @State private var revealed: Set<String>
    @State private var chromeHidden = false
    @State private var dragOffset: CGSize = .zero
    @State private var closing = false

    init(items: [MediaViewerItem], startId: String, actions: MediaViewerActions?, canLoadOlder: Bool = false,
         loadOlder: (() async -> Void)? = nil) {
        self.items = items
        self.actions = actions
        self.canLoadOlder = canLoadOlder
        self.loadOlder = loadOlder
        _selection = State(initialValue: startId)
        _revealed = State(initialValue: [startId])
    }

    private var index: Int? { selection.flatMap { id in items.firstIndex { $0.id == id } } }
    private var current: MediaViewerItem? { index.map { items[$0] } }
    private var entry: ChatEntry? { current?.entry }

    private var dragProgress: CGFloat { closing ? 1 : min(1, max(0, dragOffset.height) / 350) }
    private var chromeVisible: Bool { dragProgress == 0 && !chromeHidden }
    private var showsStrip: Bool { items.count > 1 }
    private var nearOldest: Bool { canLoadOlder && (index ?? .max) < 3 }

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                ZStack(alignment: .bottom) {
                    pager(contentInsets: contentInsets(geo.safeAreaInsets))
                        .hidingScrollEdgeEffects()
                        .ignoresSafeArea()
                    if showsStrip {
                        ThumbnailStrip(items: items, selection: $selection, revealed: revealed,
                                       canLoadOlder: canLoadOlder, loadOlder: loadOlder)
                            .opacity(chromeVisible ? 1 : 0)
                            .allowsHitTesting(chromeVisible)
                    }
                }
            }
            .scaleEffect(1 - 0.3 * dragProgress)
            .offset(dragOffset)
            .background(Color.black.opacity(1 - dragProgress).ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.hidden, for: .navigationBar)
            .toolbarBackground(.visible, for: .bottomBar)
            .toolbar(chromeVisible ? .visible : .hidden, for: .navigationBar, .bottomBar)
            .statusBarHidden(chromeHidden)
            .animation(.easeOut(duration: 0.15), value: chromeVisible)
            .toolbar { toolbar }
        }
        .presentationBackground(.clear)
        .preferredColorScheme(.dark)
        .tint(.white)
        .task(id: nearOldest ? items.first?.id : nil) {
            if nearOldest { await loadOlder?() }
        }
    }

    private func contentInsets(_ safeArea: EdgeInsets) -> EdgeInsets {
        var insets = safeArea
        if showsStrip && chromeVisible { insets.bottom += ThumbnailStrip.height }
        return insets
    }

    private func pager(contentInsets: EdgeInsets) -> some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(items) { item in
                    MediaPage(item: item, isCurrent: item.id == selection, isRevealed: revealed.contains(item.id),
                              contentInsets: contentInsets, dismissOffset: $dragOffset, onDismiss: dismissAnimated,
                              onReveal: { revealed.insert(item.id) }, onToggleChrome: { chromeHidden.toggle() },
                              onLoad: { loaded[item.id] = $0 })
                        .containerRelativeFrame([.horizontal, .vertical])
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $selection)
        .scrollIndicators(.hidden)
    }

    private func dismissAnimated() {
        withAnimation(.easeOut(duration: 0.2)) {
            closing = true
            dragOffset.height += 140
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { dismiss() }
        }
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
            if let selection, let image = loaded[selection] {
                let title = current?.media.caption ?? current?.media.filename ?? ""
                ShareLink(item: Image(uiImage: image), preview: SharePreview(title, image: Image(uiImage: image))) {
                    Image(systemName: "square.and.arrow.up")
                }
                .accessibilityLabel(String(localized: "desktopPicker.share"))
            } else if let current, current.isVideo, let mediaLoader {
                Button {
                    guard !preparingShare else { return }
                    preparingShare = true
                    Task {
                        defer { preparingShare = false }
                        let media = current.media
                        guard let file = try? await mediaLoader.file(for: media.source, filename: media.filename,
                                                                     mimetype: media.mimetype) else { return }
                        ShareSheet.present(items: [file])
                    }
                } label: {
                    preparingShare ? Image("ph-hourglass-regular") : Image(systemName: "square.and.arrow.up")
                }
                .accessibilityLabel(String(localized: "desktopPicker.share"))
            }
        }
    }

    @ViewBuilder
    private var header: some View {
        let page = items.count > 1 ? index.map { L10n.format("timeline.pageIndicator", "\($0 + 1)", items.count) } : nil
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

private struct ThumbnailStrip: View {
    static let size: CGFloat = 44
    static let height: CGFloat = size + 2 * WZ.Space.space4

    let items: [MediaViewerItem]
    @Binding var selection: String?
    let revealed: Set<String>
    let canLoadOlder: Bool
    let loadOlder: (() async -> Void)?

    @State private var position: String?
    @State private var scrubbing = false

    init(items: [MediaViewerItem], selection: Binding<String?>, revealed: Set<String>, canLoadOlder: Bool,
         loadOlder: (() async -> Void)?) {
        self.items = items
        _selection = selection
        self.revealed = revealed
        self.canLoadOlder = canLoadOlder
        self.loadOlder = loadOlder
        _position = State(initialValue: selection.wrappedValue)
    }

    var body: some View {
        GeometryReader { geo in
            ScrollViewReader { proxy in
                strip(width: geo.size.width, proxy: proxy)
                    .task {
                        await Task.yield()
                        centre(proxy)
                    }
            }
        }
        .frame(height: Self.height)
    }

    private func centre(_ proxy: ScrollViewProxy) {
        guard !scrubbing, let selection else { return }
        proxy.scrollTo(selection, anchor: .center)
    }

    private func strip(width: CGFloat, proxy: ScrollViewProxy) -> some View {
        let inset = max(0, (width - Self.size - WZ.Space.space1) / 2)
        return ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                Color.clear.frame(width: inset)
                if canLoadOlder {
                    ProgressView()
                        .frame(width: Self.size, height: Self.size)
                        .padding(.horizontal, WZ.Space.space1 / 2)
                        .task { await loadOlder?() }
                }
                ForEach(items) { item in
                    Button { selection = item.id } label: {
                        StripThumb(item: item, isCurrent: item.id == selection,
                                   hidden: item.spoiler != nil && !revealed.contains(item.id))
                    }
                    .buttonStyle(.plain)
                    .padding(.horizontal, WZ.Space.space1 / 2)
                }
                Color.clear.frame(width: inset)
            }
            .scrollTargetLayout()
        }
        .scrollIndicators(.hidden)
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: $position, anchor: .center)
        .onScrollGeometryChange(for: CGFloat.self) { $0.contentSize.width } action: { _, _ in centre(proxy) }
        .onScrollPhaseChange { _, phase in
            let wasScrubbing = scrubbing
            scrubbing = phase == .interacting || phase == .decelerating
            if wasScrubbing, !scrubbing, let position, position != selection { selection = position }
        }
        .onChange(of: position) { _, id in
            if scrubbing, let id, id != selection { selection = id }
        }
        .onChange(of: selection) { _, id in
            guard !scrubbing, position != id else { return }
            withAnimation(.snappy) { position = id }
        }
    }
}

private struct StripThumb: View {
    let item: MediaViewerItem
    let isCurrent: Bool
    let hidden: Bool
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            theme.fill
            if hidden {
                Image("ph-eye-slash-regular")
                    .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                    .foregroundStyle(theme.textOnAccent)
            } else {
                if let image { Image(uiImage: image).resizable().scaledToFill() }
                if item.isVideo {
                    Image("ph-play-fill")
                        .font(.system(size: WZ.SizeIcon.xs, weight: .semibold))
                        .foregroundStyle(theme.textOnAccent)
                        .shadow(radius: 2)
                        .padding(WZ.Space.space1)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                }
            }
        }
        .frame(width: ThumbnailStrip.size, height: ThumbnailStrip.size)
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.sm, style: .continuous))
        .overlay {
            if isCurrent {
                RoundedRectangle(cornerRadius: WZ.Radius.sm, style: .continuous)
                    .strokeBorder(theme.textOnAccent, lineWidth: WZ.BorderWidth.thick)
            }
        }
        .opacity(isCurrent ? 1 : 0.6)
        .contentShape(Rectangle())
        .task(id: hidden) {
            guard !hidden, image == nil, let mediaLoader,
                  let source = item.isVideo ? item.media.thumbnail : (item.media.thumbnail ?? item.media.source) else { return }
            image = await mediaLoader.image(for: source, thumbnailSize: 300, animated: false)
        }
        .accessibilityLabel(item.isVideo ? String(localized: "timeline.summary.video") : String(localized: "timeline.photo"))
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
    }
}

private struct MediaPage: View {
    let item: MediaViewerItem
    let isCurrent: Bool
    let isRevealed: Bool
    let contentInsets: EdgeInsets
    @Binding var dismissOffset: CGSize
    var onDismiss: () -> Void
    var onReveal: () -> Void
    var onToggleChrome: () -> Void
    var onLoad: (UIImage) -> Void
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var image: UIImage?
    @State private var failure: MediaFailure?
    @State private var attempt = 0
    @State private var loadingVideo = false
    @State private var player: AVPlayer?

    private var media: ChatEntry.MediaContent { item.media }
    private var isVideo: Bool { item.isVideo }
    private var hidden: Bool { item.spoiler != nil && !isRevealed }
    private var placeholder: UIImage? { hidden ? nil : item.placeholder }

    var body: some View {
        ZStack {
            Color.clear
            if hidden {
                SpoilerCover(reason: item.spoiler ?? "")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation { onReveal() } }
            } else if let player {
                VideoPlayer(player: player)
                    .padding(contentInsets)
            } else if isVideo {
                videoPoster
            } else {
                imageContent
            }
        }
        .contentShape(Rectangle())
        .modifier(DragToDismiss(offset: isVideo || hidden ? $dismissOffset : nil, onDismiss: onDismiss, isEnabled: isVideo || hidden))
        .task(id: "\(attempt)-\(hidden)") {
            guard !hidden else { return }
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
        .onChange(of: isCurrent) { _, current in
            if !current { player?.pause() }
        }
        .onDisappear { player?.pause() }
    }

    @ViewBuilder
    private var imageContent: some View {
        if let image = image ?? placeholder {
            if image.images != nil {
                AnimatedImageView(image: image, contentMode: .scaleAspectFit)
                    .zoomable(dismissOffset: $dismissOffset, onDismiss: onDismiss, onTap: onToggleChrome)
            } else {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .zoomable(dismissOffset: $dismissOffset, onDismiss: onDismiss, onTap: onToggleChrome)
            }
        } else if let failure {
            MediaFailedView(failure: failure) {
                self.failure = nil
                attempt += 1
            }
        } else {
            ProgressView().tint(theme.textOnAccent)
        }
    }

    private var videoPoster: some View {
        ZStack {
            Color.clear
            if let image = image ?? placeholder {
                Image(uiImage: image).resizable().scaledToFit()
            } else if failure == nil, media.thumbnail != nil {
                ProgressView().tint(theme.textOnAccent)
            }
            Button { Task { await playVideo() } } label: {
                Image(loadingVideo ? "ph-hourglass-regular" : "ph-play-fill")
                    .font(.system(size: WZ.SizeIcon.lg, weight: .semibold))
                    .foregroundStyle(theme.textOnAccent)
                    .frame(width: WZ.SizeAvatar.xl, height: WZ.SizeAvatar.xl)
                    .background(.ultraThinMaterial, in: Circle())
            }
            .accessibilityLabel(String(localized: "timeline.playVideo"))
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onToggleChrome)
    }

    private func playVideo() async {
        guard let mediaLoader, !loadingVideo else { return }
        loadingVideo = true
        defer { loadingVideo = false }
        guard let url = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype) else { return }
        NativeVideoPlayer.prepareAudioSession()
        let player = AVPlayer(url: url)
        self.player = player
        if isCurrent { player.play() }
    }
}

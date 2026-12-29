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
        Group {
            if live.contains(where: { $0.id == startId }) {
                MediaViewerContent(items: withPlaceholders(live), startId: startId, actions: actions,
                                   canLoadOlder: !model.reachedStart, loadOlder: loadOlder)
            } else {
                MediaViewerContent(items: fallback, startId: startId, actions: actions)
            }
        }
        .onAppear { model.showsMediaViewer = true }
        .onDisappear { model.showsMediaViewer = false }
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
    @Environment(\.colorScheme) private var appScheme
    @Environment(\.theme) private var theme
    @State private var preparingShare = false
    @EnvironmentObject private var recentEmoji: RecentEmoji
    @State private var selection: String?
    @State private var loaded: [String: UIImage] = [:]
    @State private var revealed: Set<String>
    @State private var chromeHidden = false
    @State private var dragOffset: CGSize = .zero
    @State private var closing = false
    @State private var zoom: [String: ZoomTransform] = [:]
    @State private var luma: LumaGrid?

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
    private var isDark: Bool { appScheme == .dark || chromeHidden }
    private var nearOldest: Bool { canLoadOlder && (index ?? .max) < 3 }

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                let bars = barRegions(geo)
                ZStack(alignment: .bottom) {
                    pager(contentInsets: contentInsets(geo.safeAreaInsets))
                        .hidingScrollEdgeEffects()
                        .ignoresSafeArea()
                    VStack(spacing: 0) {
                        if showsStrip {
                            ThumbnailStrip(items: items, selection: $selection, revealed: revealed,
                                           canLoadOlder: canLoadOlder, loadOlder: loadOlder)
                        }
                        bottomControls(leading: scheme(behind: bars.bottom.divided(atDistance: bars.bottom.width / 2, from: .minXEdge).slice, in: bars.screen),
                                       trailing: scheme(behind: bars.bottom.divided(atDistance: bars.bottom.width / 2, from: .minXEdge).remainder, in: bars.screen))
                    }
                    .opacity(chromeVisible ? 1 : 0)
                    .allowsHitTesting(chromeVisible)
                }
                .toolbarColorScheme(scheme(behind: bars.top, in: bars.screen), for: .navigationBar)
            }
            .scaleEffect(1 - 0.3 * dragProgress)
            .offset(dragOffset)
            .background((isDark ? Color.black : theme.bgPrimary).opacity(1 - dragProgress).ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.hidden, for: .navigationBar)
            .toolbar(chromeVisible ? .visible : .hidden, for: .navigationBar)
            .animation(.easeOut(duration: 0.15), value: chromeVisible)
            .toolbar { toolbar }
        }
        .presentationBackground(.clear)
        .statusBarHidden(chromeHidden || (selection.flatMap { zoom[$0]?.scale } ?? 1) > 1)
        .transformEnvironment(\.colorScheme) { if isDark { $0 = .dark } }
        .tint(.primary)
        .task(id: selection.flatMap { loaded[$0] }) {
            guard let selection, let image = loaded[selection] else { luma = nil; return }
            luma = LumaGrid(id: selection, image: image)
        }
        .task(id: nearOldest ? items.first?.id : nil) {
            if nearOldest { await loadOlder?() }
        }
    }

    private func barRegions(_ geo: GeometryProxy) -> (top: CGRect, bottom: CGRect, screen: CGSize) {
        let insets = geo.safeAreaInsets
        let screen = CGSize(width: geo.size.width + insets.leading + insets.trailing,
                            height: geo.size.height + insets.top + insets.bottom)
        let controls = WZ.Space.space11 + WZ.Space.space2
        return (CGRect(x: 0, y: 0, width: screen.width, height: insets.top),
                CGRect(x: 0, y: screen.height - insets.bottom - controls, width: screen.width, height: controls),
                screen)
    }

    private func scheme(behind region: CGRect, in screen: CGSize) -> ColorScheme {
        isDarkBehind(region, in: screen) ? .dark : .light
    }

    private func isDarkBehind(_ region: CGRect, in screen: CGSize) -> Bool {
        let background: CGFloat = isDark ? 0 : UIColor(theme.bgPrimary).luma
        guard let selection, let luma, luma.id == selection, region.height > 0 else { return background < 0.5 }
        let transform = zoom[selection] ?? ZoomTransform()
        let fit = min(screen.width / luma.aspect.width, screen.height / luma.aspect.height)
        let size = CGSize(width: luma.aspect.width * fit * transform.scale, height: luma.aspect.height * fit * transform.scale)
        let image = CGRect(x: (screen.width - size.width) / 2 + transform.offset.width,
                           y: (screen.height - size.height) / 2 + transform.offset.height,
                           width: size.width, height: size.height)
        let columns = 8, rows = 3
        var total: CGFloat = 0
        for column in 0..<columns {
            for row in 0..<rows {
                let point = CGPoint(x: region.minX + region.width * (CGFloat(column) + 0.5) / CGFloat(columns),
                                    y: region.minY + region.height * (CGFloat(row) + 0.5) / CGFloat(rows))
                if image.contains(point) {
                    let sample = luma.sample(x: (point.x - image.minX) / image.width, y: (point.y - image.minY) / image.height)
                    total += sample.luma + (1 - sample.alpha) * background
                } else {
                    total += background
                }
            }
        }
        return total / CGFloat(columns * rows) < 0.5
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
                              onLoad: { loaded[item.id] = $0 },
                              onTransform: { zoom[item.id] = ZoomTransform(scale: $0, offset: $1) })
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
                                Label(String(localized: "settings.appearance.showInChat"), image: "ph-chat-circle-regular")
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
    }

    private func bottomControls(leading: ColorScheme, trailing: ColorScheme) -> some View {
        HStack {
            let reactable = entry.flatMap { $0.itemKey != nil ? actions?.react : nil }
            let repliable = entry.flatMap { $0.canBeRepliedTo ? actions?.reply : nil }
            if let entry, reactable != nil || repliable != nil {
                HStack(spacing: 0) {
                    if let react = reactable {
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
                            controlIcon(Image("ph-smiley-regular"))
                        }
                        .accessibilityLabel(String(localized: "timeline.react"))
                    }
                    if let reply = repliable {
                        Button { close { reply(entry) } } label: { controlIcon(Image("ph-arrow-bend-up-left-regular")) }
                            .accessibilityLabel(String(localized: "timeline.reply"))
                    }
                }
                .padding(.horizontal, WZ.Space.space2)
                .floatingGlass(in: Capsule())
                .environment(\.colorScheme, leading)
            }
            Spacer()
            if let selection, let image = loaded[selection] {
                let title = current?.media.shownCaption ?? current?.media.filename ?? ""
                ShareLink(item: Image(uiImage: image), preview: SharePreview(title, image: Image(uiImage: image))) {
                    controlIcon(Image(systemName: "square.and.arrow.up"))
                }
                .accessibilityLabel(String(localized: "desktopPicker.share"))
                .floatingGlass(in: Circle())
                .environment(\.colorScheme, trailing)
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
                    controlIcon(preparingShare ? Image("ph-hourglass-regular") : Image(systemName: "square.and.arrow.up"))
                }
                .accessibilityLabel(String(localized: "desktopPicker.share"))
                .floatingGlass(in: Circle())
                .environment(\.colorScheme, trailing)
            }
        }
        .foregroundStyle(.primary)
        .padding(.horizontal, WZ.Space.space8)
        .padding(.top, WZ.Space.space2)
    }

    private func controlIcon(_ image: Image) -> some View {
        image
            .resizable()
            .scaledToFit()
            .frame(width: WZ.SizeIcon.md, height: WZ.SizeIcon.md)
            .frame(width: WZ.Space.space11, height: WZ.Space.space11)
            .contentShape(Rectangle())
    }

    @ViewBuilder
    private var header: some View {
        let page = items.count > 1 ? index.map { L10n.format("timeline.pageIndicator", "\($0 + 1)", items.count) } : nil
        if entry != nil || page != nil {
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
            .padding(.horizontal, WZ.Space.space5)
            .padding(.vertical, WZ.Space.space2)
            .floatingGlass(in: Capsule())
        }
    }

    private func close(then action: @escaping () -> Void) {
        dismiss()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: action)
    }
}

private struct ZoomTransform {
    var scale: CGFloat = 1
    var offset: CGSize = .zero
}

private struct LumaGrid {
    private static let size = 16

    let id: String
    let aspect: CGSize
    private let values: [(luma: CGFloat, alpha: CGFloat)]

    init?(id: String, image: UIImage) {
        guard image.size.width > 0, image.size.height > 0 else { return nil }
        let n = Self.size
        var pixels = [UInt8](repeating: 0, count: n * n * 4)
        let drawn: Bool = pixels.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(data: buffer.baseAddress, width: n, height: n, bitsPerComponent: 8,
                                          bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            UIGraphicsPushContext(context)
            context.translateBy(x: 0, y: CGFloat(n))
            context.scaleBy(x: 1, y: -1)
            image.draw(in: CGRect(x: 0, y: 0, width: n, height: n))
            UIGraphicsPopContext()
            return true
        }
        guard drawn else { return nil }
        self.id = id
        aspect = image.size
        values = (0..<n * n).map { i in
            let r = CGFloat(pixels[i * 4]), g = CGFloat(pixels[i * 4 + 1]), b = CGFloat(pixels[i * 4 + 2])
            return ((0.299 * r + 0.587 * g + 0.114 * b) / 255, CGFloat(pixels[i * 4 + 3]) / 255)
        }
    }

    func sample(x: CGFloat, y: CGFloat) -> (luma: CGFloat, alpha: CGFloat) {
        let n = Self.size
        let column = min(n - 1, max(0, Int(x * CGFloat(n))))
        let row = min(n - 1, max(0, Int(y * CGFloat(n))))
        return values[row * n + column]
    }
}

private extension UIColor {
    var luma: CGFloat {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return 0.299 * r + 0.587 * g + 0.114 * b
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
                    .foregroundStyle(theme.textMuted)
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
                    .strokeBorder(theme.textPrimary, lineWidth: WZ.BorderWidth.thick)
            }
        }
        .opacity(isCurrent ? 1 : 0.6)
        .contentShape(Rectangle())
        .task(id: hidden) {
            guard !hidden, image == nil, let mediaLoader,
                  let source = item.isVideo ? item.media.thumbnail : (item.media.thumbnail ?? item.media.source) else { return }
            image = await mediaLoader.image(for: source, thumbnailSize: 300, animated: false)
        }
        .accessibilityLabel(item.isVideo ? String(localized: "media.video") : String(localized: "media.image"))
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
    var onTransform: (CGFloat, CGSize) -> Void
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
                if image == nil, placeholder != nil {
                    UploadOverlay(upload: mediaLoader?.downloadPercent(media.source))
                }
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
                    .zoomable(dismissOffset: $dismissOffset, onDismiss: onDismiss, onTap: onToggleChrome, onTransform: onTransform)
            } else {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .zoomable(dismissOffset: $dismissOffset, onDismiss: onDismiss, onTap: onToggleChrome, onTransform: onTransform)
            }
        } else if let failure {
            MediaFailedView(failure: failure) {
                self.failure = nil
                attempt += 1
            }
        } else {
            DownloadRing(source: media.source, color: theme.textOnAccent) { ProgressView().tint(theme.textOnAccent) }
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
                DownloadRing(source: media.source, color: theme.textOnAccent) {
                    Image(loadingVideo ? "ph-hourglass-regular" : "ph-play-fill")
                        .font(.system(size: WZ.SizeIcon.lg, weight: .semibold))
                        .foregroundStyle(theme.textOnAccent)
                }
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
        let player = AVPlayer(url: url)
        NativeVideoPlayer.prepareToPlay(player)
        self.player = player
        if isCurrent { player.play() }
    }
}

import SwiftUI
import WizardChatCore

private struct ShownGif: Identifiable {
    let id: String
    let title: String
    let previewUrl: String
    let gif: GifFavourite
}

// Favourites from before their size was synced
private struct KnownGif: Codable {
    let id: String
    let title: String
    let width: Int
    let height: Int
}

private enum GifSection: Hashable {
    case favourites, trending
    case category(String)
}

struct GifPicker: View {
    var search: String? = nil
    let onPick: (GifFavourite) async -> Void

    private static let api = "https://gifs.wizardchat.org/v1/gifs"
    private static let categories: [(name: String, icon: String)] = [
        ("hello", "hand-waving"),
        ("lol", "smiley"),
        ("love", "heart"),
        ("happy birthday", "cake"),
        ("thank you", "hands-praying"),
        ("excited", "confetti"),
        ("yes", "thumbs-up"),
        ("no", "thumbs-down"),
        ("good morning", "sun"),
        ("good night", "moon"),
        ("sad", "smiley-sad"),
        ("facepalm", "smiley-x-eyes"),
        ("applause", "hands-clapping"),
        ("hug", "hand-heart"),
        ("sorry", "smiley-nervous"),
        ("shrug", "smiley-meh"),
    ]

    @Environment(\.theme) private var theme
    @EnvironmentObject private var gifFavourites: GifFavourites
    @AppStorage("gifConsent") private var consented = false
    @AppStorage("gifFavourites") private var knownData = Data()
    @State private var ownSearch = ""
    @State private var section = GifSection.trending
    @State private var results: [ShownGif] = []
    @State private var loadedEndpoint: String?
    @State private var sending = false
    @State private var bottomInset: CGFloat = 0

    private let creditHeight = WZ.Space.space8

    private var favourites: [ShownGif] {
        let known = (try? JSONDecoder().decode([KnownGif].self, from: knownData)) ?? []
        return gifFavourites.gifs.map { favourite in
            var gif = favourite
            let old = known.first { gif.url.contains("/media/\($0.id)/") }
            gif.width = gif.width ?? old?.width
            gif.height = gif.height ?? old?.height
            let previewUrl = gif.url.hasPrefix("https://media.giphy.com/")
                ? URL(string: gif.url)?.deletingLastPathComponent().appending(path: "200w.gif").absoluteString : nil
            return ShownGif(id: gif.url, title: old?.title ?? String(localized: "composer.gif"),
                            previewUrl: previewUrl ?? gif.url, gif: gif)
        }
    }

    private var inPanel: Bool { search != nil }
    private var query: String { (search ?? ownSearch).trimmingCharacters(in: .whitespaces) }
    private var endpoint: String? {
        if !query.isEmpty { return searchEndpoint(query) }
        switch section {
        case .favourites: return nil
        case .trending: return "trending?limit=30"
        case .category(let name): return searchEndpoint(name)
        }
    }

    private var shown: [ShownGif] {
        guard let endpoint else { return favourites }
        return endpoint == loadedEndpoint ? results : []
    }

    private func searchEndpoint(_ term: String) -> String {
        "search?q=\(term.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")&limit=30"
    }

    var body: some View {
        if !consented {
            ScrollView {
            VStack(spacing: WZ.Space.space5) {
                Image("ph-images-regular").font(.system(size: inPanel ? WZ.SizeIcon.xl : WZ.SizeIcon.xxl)).foregroundStyle(theme.accent)
                Text(String(localized: "composer.gifConsentTitle"))
                    .font(.wizard(inPanel ? WZ.FontSize.lg : WZ.FontSize.xl, .bold))
                    .foregroundStyle(theme.textPrimary)
                    .multilineTextAlignment(.center)
                Text(String(localized: "composer.gifConsentBody"))
                    .font(.wizard(WZ.FontSize.md))
                    .foregroundStyle(theme.textMuted)
                    .multilineTextAlignment(.center)
                Button(String(localized: "composer.gifConsentEnable")) { consented = true }
                    .buttonStyle(PrimaryButtonStyle())
                    .frame(maxWidth: WZ.Size.sidebar)
            }
            .padding(inPanel ? WZ.Space.space6 : WZ.Space.space8)
            .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
        } else {
            VStack(spacing: WZ.Space.space0) {
                if !inPanel { SearchBar(text: $ownSearch, prompt: "composer.searchGifs") }
                ZStack {
                    ZStack { grid(shown).id(endpoint) }
                        .safeAreaInset(edge: .bottom) { if query.isEmpty { sectionBar } }
                        .clipped()
                    if shown.isEmpty {
                        if let endpoint, endpoint != loadedEndpoint {
                            ProgressView().tint(theme.accent)
                        } else {
                            Text(String(localized: endpoint == nil ? "composer.noFavourites" : "composer.noResults"))
                                .font(.wizard(WZ.FontSize.md))
                                .foregroundStyle(theme.textMuted)
                                .multilineTextAlignment(.center)
                                .padding(WZ.Space.space9)
                        }
                    }
                    if sending {
                        ProgressView(String(localized: "composer.sendingGif"))
                            .padding(WZ.Space.space7)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                    }
                }
            }
            .overlay(alignment: .bottom) {
                Text(String(localized: "composer.poweredByGiphy"))
                    .font(.wizard(WZ.FontSize.xs, .semibold))
                    .foregroundStyle(theme.textMuted)
                    .frame(height: creditHeight)
                    .alignmentGuide(.bottom) { $0[.top] }
            }
            .padding(.bottom, max(0, creditHeight - bottomInset))
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.bottom } action: { bottomInset = $0 }
            .task(id: endpoint) {
                guard let endpoint, endpoint != loadedEndpoint else { return }
                if !query.isEmpty { try? await Task.sleep(for: .milliseconds(350)) }
                guard !Task.isCancelled else { return }
                let found = await load(endpoint)
                guard !Task.isCancelled else { return }
                results = found
                loadedEndpoint = endpoint
            }
        }
    }

    private var sectionBar: some View {
        PickerBar {
            sectionButton(.favourites, String(localized: "nav.favourites")) {
                Icon("star", section == .favourites ? .fill : .regular, size: WZ.SizeIcon.md)
            }
            sectionButton(.trending, String(localized: "composer.trending")) { Icon("trend-up", size: WZ.SizeIcon.md) }
            ForEach(Self.categories, id: \.name) { category in
                sectionButton(.category(category.name), category.name) {
                    Icon(category.icon, size: WZ.SizeIcon.md)
                }
            }
        }
        .padding(.horizontal, WZ.Space.space4)
        .padding(.bottom, WZ.Space.space3)
    }

    private func sectionButton<Label: View>(_ target: GifSection, _ label: String,
                                            @ViewBuilder content: @escaping () -> Label) -> some View {
        PickerBarButton(label: label, selected: section == target, action: { section = target }, content: content)
    }

    private func grid(_ gifs: [ShownGif]) -> some View {
        ScrollView {
            HStack(alignment: .top, spacing: WZ.Space.space3) {
                ForEach(Array(columns(gifs).enumerated()), id: \.offset) { _, column in
                    LazyVStack(spacing: WZ.Space.space3) {
                        ForEach(column) { gif in cell(gif) }
                    }
                }
            }
            .padding(.horizontal, WZ.Space.space5)
        }
    }

    private func columns(_ gifs: [ShownGif]) -> [[ShownGif]] {
        var columns: [[ShownGif]] = [[], []]
        var heights: [CGFloat] = [0, 0]
        for gif in gifs {
            let shortest = heights[0] <= heights[1] ? 0 : 1
            columns[shortest].append(gif)
            heights[shortest] += 1 / aspect(gif)
        }
        return columns
    }

    private func aspect(_ gif: ShownGif) -> CGFloat {
        CGFloat(max(gif.gif.width ?? 200, 1)) / CGFloat(max(gif.gif.height ?? 200, 1))
    }

    private func cell(_ gif: ShownGif) -> some View {
        let shape = RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous)
        return RemoteAnimatedImage(url: gif.previewUrl)
            .aspectRatio(aspect(gif), contentMode: .fit)
            .frame(maxWidth: .infinity)
            .overlay { GifStar(gif: gif.gif) }
            .clipShape(shape)
            // A Button around the UIKit image view misses taps, so the cell takes them
            .allowsHitTesting(false)
            .contentShape(shape)
            .contentShape(.contextMenuPreview, shape)
            .onTapGesture { send(gif) }
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(gif.title)
            .contextMenu {
                let isFavourite = gifFavourites.contains(gif.gif)
                Button { gifFavourites.toggle(gif.gif) } label: {
                    Label {
                        Text(String(localized: isFavourite ? "room.removeFavourite" : "room.addFavourite"))
                    } icon: {
                        Image(isFavourite ? "ph-star-fill" : "ph-star-regular")
                    }
                }
                Button { send(gif) } label: {
                    Label { Text(String(localized: "common.send")) } icon: { Image("ph-paper-plane-right-regular") }
                }
            } preview: {
                RemoteAnimatedImage(url: gif.previewUrl)
                    .aspectRatio(aspect(gif), contentMode: .fit)
                    .frame(width: WZ.Size.sidebar)
            }
    }

    private func send(_ gif: ShownGif) {
        guard !sending else { return }
        Task {
            sending = true
            await onPick(gif.gif)
            sending = false
        }
    }

    private func load(_ endpoint: String) async -> [ShownGif] {
        guard let url = URL(string: "\(Self.api)/\(endpoint)"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else { return [] }
        return items.compactMap { item in
            guard let id = item["id"] as? String, let images = item["images"] as? [String: [String: Any]] else { return nil }
            let full = [images["downsized"], images["original"]].compactMap { $0 }.first { $0["url"] != nil }
            let preview = images["fixed_width"] ?? full
            guard let url = (full?["url"] as? String).flatMap(URL.init), let previewUrl = preview?["url"] as? String else { return nil }
            func number(_ key: String) -> Int? { Int(full?[key] as? String ?? "") }
            // The API's own links carry the search in their path
            let gif = GifFavourite(url: "https://media.giphy.com/media/\(id)/\(url.lastPathComponent)",
                                   width: number("width"), height: number("height"), size: number("size"))
            return ShownGif(id: id, title: item["title"] as? String ?? String(localized: "composer.gif"), previewUrl: previewUrl, gif: gif)
        }
    }
}

struct GifStar: View {
    let gif: GifFavourite
    @EnvironmentObject private var gifFavourites: GifFavourites

    var body: some View {
        if gifFavourites.contains(gif) {
            Icon("star", .fill, size: WZ.SizeIcon.sm)
                .foregroundStyle(.white)
                .padding(WZ.Space.space3)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

struct RemoteAnimatedImage: View {
    let url: String
    @Environment(\.theme) private var theme
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image { AnimatedImageView(image: image) } else { theme.fill }
        }
        .task(id: url) {
            if url.hasPrefix("mxc://") {
                image = await mediaLoader?.image(for: .object(["url": .string(url)]), thumbnailSize: nil, animated: true)
                return
            }
            guard let url = URL(string: url), let (data, _) = try? await URLSession.shared.data(from: url) else { return }
            image = AnimatedImage.image(from: data, animated: true)
        }
    }
}

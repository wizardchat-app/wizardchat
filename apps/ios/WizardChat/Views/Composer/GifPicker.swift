import SwiftUI

struct GiphyGif: Identifiable, Codable, Hashable {
    let id: String
    let title: String
    let url: String
    let previewUrl: String
    let width: Int
    let height: Int
}

private enum GifSection: Hashable {
    case favourites, trending
    case category(String)
}

struct GifPicker: View {
    var search: String? = nil
    let onPick: (GiphyGif) async -> Void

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
    @EnvironmentObject private var session: MatrixSession
    @AppStorage("gifConsent") private var consented = false
    @AppStorage("gifFavourites") private var knownData = Data()
    @State private var favouriteUrls: [String] = []
    @State private var ownSearch = ""
    @State private var section = GifSection.trending
    @State private var results: [GiphyGif] = []
    @State private var loadedEndpoint: String?
    @State private var sending = false
    @State private var bottomInset: CGFloat = 0

    private let creditHeight = WZ.Space.space8

    private var known: [GiphyGif] {
        (try? JSONDecoder().decode([GiphyGif].self, from: knownData)) ?? []
    }

    private var favourites: [GiphyGif] {
        let known = known
        return favouriteUrls.map { url in
            known.first { $0.url == url }
                ?? GiphyGif(id: url, title: String(localized: "composer.gif"), url: url, previewUrl: url, width: 200, height: 200)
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

    private var shown: [GiphyGif] {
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
            .task { await watchFavourites() }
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

    private func grid(_ gifs: [GiphyGif]) -> some View {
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

    private func columns(_ gifs: [GiphyGif]) -> [[GiphyGif]] {
        var columns: [[GiphyGif]] = [[], []]
        var heights: [CGFloat] = [0, 0]
        for gif in gifs {
            let shortest = heights[0] <= heights[1] ? 0 : 1
            columns[shortest].append(gif)
            heights[shortest] += 1 / aspect(gif)
        }
        return columns
    }

    private func aspect(_ gif: GiphyGif) -> CGFloat {
        CGFloat(max(gif.width, 1)) / CGFloat(max(gif.height, 1))
    }

    private func cell(_ gif: GiphyGif) -> some View {
        let shape = RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous)
        return RemoteAnimatedImage(url: gif.previewUrl)
            .aspectRatio(aspect(gif), contentMode: .fit)
            .frame(maxWidth: .infinity)
            .clipShape(shape)
            // A Button around the UIKit image view misses taps, so the cell takes them
            .allowsHitTesting(false)
            .contentShape(shape)
            .contentShape(.contextMenuPreview, shape)
            .onTapGesture { send(gif) }
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(gif.title)
            .contextMenu {
                let isFavourite = favouriteUrls.contains(gif.url)
                Button { toggleFavourite(gif) } label: {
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

    private func send(_ gif: GiphyGif) {
        guard !sending else { return }
        Task {
            sending = true
            await onPick(gif)
            sending = false
        }
    }

    private func load(_ endpoint: String) async -> [GiphyGif] {
        guard let url = URL(string: "\(Self.api)/\(endpoint)"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else { return [] }
        return items.compactMap { item in
            guard let id = item["id"] as? String, let images = item["images"] as? [String: [String: Any]] else { return nil }
            let full = images["downsized"] ?? images["original"]
            let preview = images["fixed_width"] ?? full
            guard let url = full?["url"] as? String, let previewUrl = preview?["url"] as? String else { return nil }
            return GiphyGif(id: id, title: item["title"] as? String ?? String(localized: "composer.gif"), url: url, previewUrl: previewUrl,
                            width: Int(full?["width"] as? String ?? "") ?? 200,
                            height: Int(full?["height"] as? String ?? "") ?? 200)
        }
    }

    private func watchFavourites() async {
        guard let client = session.client else { return }
        let (updates, continuation) = AsyncStream<[String]>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let subscription = client.watchGifFavourites { continuation.yield($0) }
        defer { subscription.cancel() }
        for await urls in updates { favouriteUrls = urls }
    }

    private func toggleFavourite(_ gif: GiphyGif) {
        let favourite = !favouriteUrls.contains(gif.url)
        if favourite {
            let list = [gif] + known.filter { $0.url != gif.url }
            knownData = (try? JSONEncoder().encode(Array(list.prefix(100)))) ?? Data()
        }
        let client = session.client
        Task { try? await client?.setGifFavourites(urls: [gif.url], favourite: favourite) }
    }
}

struct RemoteAnimatedImage: View {
    let url: String
    @Environment(\.theme) private var theme
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image { AnimatedImageView(image: image) } else { theme.fill }
        }
        .task(id: url) {
            guard let url = URL(string: url), let (data, _) = try? await URLSession.shared.data(from: url) else { return }
            image = AnimatedImage.image(from: data, animated: true)
        }
    }
}

import SwiftUI

struct GiphyGif: Identifiable, Codable, Hashable {
    let id: String
    let title: String
    let url: String
    let previewUrl: String
    let width: Int
    let height: Int
}

struct GifPicker: View {
    var search: String? = nil
    let onPick: (GiphyGif) async -> Void

    private static let api = "https://gifs.wizardchat.org/v1/gifs"

    @Environment(\.theme) private var theme
    @EnvironmentObject private var session: MatrixSession
    @AppStorage("gifConsent") private var consented = false
    @AppStorage("gifFavourites") private var knownData = Data()
    @State private var favouriteUrls: [String] = []
    @State private var ownSearch = ""
    @State private var showFavourites = false
    @State private var results: [GiphyGif] = []
    @State private var loading = false
    @State private var sending = false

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
    private var query: String { search ?? ownSearch }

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
                if !inPanel {
                HStack(spacing: WZ.Space.space0) {
                    SearchBar(text: $ownSearch, prompt: "composer.searchGifs")
                    Button {
                        showFavourites.toggle()
                    } label: {
                        Image(showFavourites ? "ph-star-fill" : "ph-star-regular")
                            .font(.system(size: WZ.SizeIcon.md))
                            .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                    }
                    .foregroundStyle(showFavourites ? theme.accent : theme.textMuted)
                    .padding(.trailing, WZ.Space.space3)
                    .accessibilityLabel(String(localized: "nav.favourites"))
                }
                }
                ZStack {
                    grid(showFavourites ? favourites : results)
                        .legibleBottomBar {
                            if inPanel {
                                PickerBar(fill: true) {
                                    PickerBarButton(label: String(localized: "composer.trending"), selected: !showFavourites, action: { showFavourites = false }) {
                                        barLabel("trend-up", "composer.trending")
                                    }
                                    PickerBarButton(label: String(localized: "nav.favourites"), selected: showFavourites, action: { showFavourites = true }) {
                                        barLabel("star", "nav.favourites")
                                    }
                                }
                                .padding(.horizontal, WZ.Space.space4)
                                .padding(.bottom, WZ.Space.space3)
                            }
                        }
                    if showFavourites && favourites.isEmpty {
                        Text(String(localized: "composer.noFavourites"))
                            .font(.wizard(WZ.FontSize.md))
                            .foregroundStyle(theme.textMuted)
                            .multilineTextAlignment(.center)
                            .padding(WZ.Space.space9)
                    } else if loading && results.isEmpty {
                        ProgressView().tint(theme.accent)
                    }
                    if sending {
                        ProgressView(String(localized: "composer.sendingGif"))
                            .padding(WZ.Space.space7)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
                    }
                }
                Text(String(localized: "composer.poweredByGiphy"))
                    .font(.wizard(WZ.FontSize.xs, .semibold))
                    .foregroundStyle(theme.textMuted)
                    .padding(.vertical, WZ.Space.space3)
            }
            .task { await watchFavourites() }
            .onChange(of: query) { _, text in if inPanel && !text.isEmpty { showFavourites = false } }
            .task(id: query) {
                if !query.isEmpty { try? await Task.sleep(for: .milliseconds(350)) }
                guard !Task.isCancelled else { return }
                await load()
            }
        }
    }

    private func barLabel(_ icon: String, _ title: String.LocalizationValue) -> some View {
        HStack(spacing: WZ.Space.space2) {
            Icon(icon, size: WZ.SizeIcon.md)
            Text(String(localized: title)).font(.wizard(WZ.FontSize.sm, .semibold))
        }
    }

    private func grid(_ gifs: [GiphyGif]) -> some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: WZ.Space.space3), GridItem(.flexible(), spacing: WZ.Space.space3)], spacing: WZ.Space.space3) {
                ForEach(gifs) { gif in
                    RemoteAnimatedImage(url: gif.previewUrl)
                        .aspectRatio(CGFloat(gif.width) / CGFloat(max(gif.height, 1)), contentMode: .fit)
                        .frame(maxWidth: .infinity)
                        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                        // A Button around the UIKit image view misses taps, so the cell takes them
                        .allowsHitTesting(false)
                        .contentShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                        .onTapGesture {
                            guard !sending else { return }
                            Task {
                                sending = true
                                await onPick(gif)
                                sending = false
                            }
                        }
                        .accessibilityAddTraits(.isButton)
                        .overlay(alignment: .topTrailing) {
                            let isFavourite = favouriteUrls.contains(gif.url)
                            Button {
                                toggleFavourite(gif)
                            } label: {
                                Image(isFavourite ? "ph-star-fill" : "ph-star-regular")
                                    .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                                    .foregroundStyle(isFavourite ? theme.warningColor : theme.textOnAccent)
                                    .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                                    .background(theme.overlay, in: Circle())
                                    .padding(WZ.Space.space2)
                                    .frame(width: WZ.Space.space12, height: WZ.Space.space12, alignment: .topTrailing)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(isFavourite ? String(localized: "room.removeFavourite") : String(localized: "room.addFavourite"))
                        }
                        .accessibilityLabel(gif.title)
                }
            }
            .padding(.horizontal, WZ.Space.space5)
        }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        let query = query.trimmingCharacters(in: .whitespaces)
        let endpoint = query.isEmpty
            ? "\(Self.api)/trending?limit=30"
            : "\(Self.api)/search?q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")&limit=30"
        guard let url = URL(string: endpoint),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = json["data"] as? [[String: Any]] else { return }
        results = items.compactMap { item in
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

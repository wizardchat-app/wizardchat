import WizardChatCore
import SwiftUI

struct LinkPreviewData {
    let url: URL
    let title: String
    let description: String?
    let siteName: String
    let imageUrl: String?
    let imageSource: MediaSource?

    init?(_ preview: UrlPreview, url: URL) {
        guard let title = preview.title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty else { return nil }
        let pageUrl = URL(string: preview.url) ?? url
        let host = (pageUrl.host ?? url.host ?? "").replacingOccurrences(of: "^www\\.", with: "", options: .regularExpression)
        self.url = url
        self.title = title
        description = preview.description?.trimmingCharacters(in: .whitespacesAndNewlines)
        siteName = preview.siteName ?? host
        imageUrl = preview.imageUrl
        imageSource = preview.imageSource
    }
}

/// Fetches and caches link previews from the homeserver through the core. Only used in
/// unencrypted rooms, so the server never sees links from encrypted chats.
@MainActor
final class LinkPreviewLoader {
    private static var cache: [String: LinkPreviewData?] = [:]
    private static var inFlight: [String: Task<LinkPreviewData?, Never>] = [:]
    let client: WizardClient

    init(client: WizardClient) { self.client = client }

    func preview(for url: URL) async -> LinkPreviewData? {
        let key = url.absoluteString
        if let cached = Self.cache[key] { return cached }
        if let running = Self.inFlight[key] { return await running.value }
        let client = client
        let task = Task<LinkPreviewData?, Never> {
            guard let preview = try? await client.urlPreview(url: key) else { return nil }
            return LinkPreviewData(preview, url: url)
        }
        Self.inFlight[key] = task
        let result = await task.value
        Self.inFlight[key] = nil
        Self.cache[key] = result
        return result
    }
}

enum LinkPreviewPick {
    case attached(LinkPreviewData)
    case fetch(URL)

    var url: URL {
        switch self {
        case .attached(let data): data.url
        case .fetch(let url): url
        }
    }

    /// Attached previews cost no privacy, so they show in every room; the homeserver is only
    /// asked where `canFetch` (unencrypted rooms)
    static func pick(_ setting: LinkPreviews, canFetch: Bool, attached: [UrlPreview]?, body: String) -> LinkPreviewPick? {
        if setting == .off { return nil }
        if let attached {
            if let preview = attached.first(where: { $0.title != nil }), let url = URL(string: preview.url),
               let data = LinkPreviewData(preview, url: url) {
                return .attached(data)
            }
            guard canFetch, let asked = attached.first, let url = URL(string: asked.url) else { return nil }
            return .fetch(url)
        }
        guard canFetch, let url = MessageText.firstPreviewURL(in: body) else { return nil }
        return .fetch(url)
    }

    /// Whether messages sent with `setting` carry previews, once the room's encryption is known
    static func attaches(_ setting: LinkPreviews, isEncrypted: Bool?) -> Bool {
        guard setting != .off, let isEncrypted else { return false }
        return !isEncrypted || setting == .all
    }
}

struct LinkPreviewCard: View {
    let pick: LinkPreviewPick
    let loader: LinkPreviewLoader?
    /// Shows the compact composer card with a remove button
    var onRemove: (() -> Void)?

    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.openURL) private var openURL
    @Environment(\.theme) private var theme
    @State private var data: LinkPreviewData?
    @State private var image: UIImage?
    @AppStorage("youtubeConsent") private var youtubeConsent = false
    @State private var askingYouTube = false
    @State private var playing: YouTubeVideo?

    private var video: YouTubeVideo? {
        guard let data, image != nil else { return nil }
        return YouTubeVideo(url: data.url, title: data.title)
    }

    var body: some View {
        VStack(spacing: 0) {
            if let data {
                if let onRemove {
                    composerCard(data, onRemove: onRemove)
                } else if let video {
                    Button {
                        if youtubeConsent { playing = video } else { askingYouTube = true }
                    } label: { card(data) }
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                        .accessibilityHint(String(localized: "timeline.playVideo"))
                } else {
                    Button { openURL(data.url) } label: { card(data) }
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                        .accessibilityHint(String(localized: "timeline.opensTheLink"))
                }
            }
        }
        .alert(String(localized: "call.watchTogether.consentTitle"), isPresented: $askingYouTube) {
            Button(String(localized: "common.cancel"), role: .cancel) {}
            Button(String(localized: "timeline.playVideo")) {
                youtubeConsent = true
                playing = video
            }
        } message: {
            Text(String(localized: "call.watchTogether.consentBody"))
        }
        .sheet(item: $playing) { YouTubeEmbedSheet(video: $0) }
        .task(id: pick.url) {
            switch pick {
            case .attached(let attached): data = attached
            case .fetch(let url): data = await loader?.preview(for: url)
            }
            if let source = data?.imageSource {
                image = await mediaLoader?.image(for: source, thumbnailSize: 400, animated: false)
            } else if let imageUrl = data?.imageUrl, imageUrl.hasPrefix("mxc://") {
                image = await mediaLoader?.thumbnail(imageUrl, size: 400)
            }
        }
    }

    private func composerCard(_ data: LinkPreviewData, onRemove: @escaping () -> Void) -> some View {
        HStack(spacing: WZ.Space.space3) {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .frame(width: WZ.SizeAvatar.md, height: WZ.SizeAvatar.md)
                    .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
            }
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                Text(data.title)
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(1)
                Text(data.siteName)
                    .font(.wizard(WZ.FontSize.xs))
                    .foregroundStyle(theme.textMuted)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onRemove) {
                Image("ph-x-regular")
                    .font(.system(size: WZ.SizeIcon.sm, weight: .semibold))
                    .foregroundStyle(theme.textMuted)
                    .frame(width: WZ.Space.space9, height: WZ.Space.space9)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "composer.removeLinkPreview"))
        }
        .padding(WZ.Space.space3)
        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
    }

    private func card(_ data: LinkPreviewData) -> some View {
        HStack(alignment: .top, spacing: WZ.Space.space4) {
            RoundedRectangle(cornerRadius: WZ.Radius.xs).fill(theme.linkColor).frame(width: WZ.Space.space1)
            VStack(alignment: .leading, spacing: WZ.Space.space1) {
                Text(data.siteName)
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.textMuted)
                Text(data.title)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.linkColor)
                    .lineLimit(2)
                if let description = data.description, !description.isEmpty {
                    Text(description)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textSecondary)
                        .lineLimit(3)
                }
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(maxWidth: WZ.Size.sidebar, maxHeight: WZ.SizeAvatar.xxl)
                        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
                        .overlay {
                            if video != nil {
                                Image("ph-play-fill")
                                    .font(.system(size: WZ.SizeIcon.md))
                                    .foregroundStyle(.white)
                                    .frame(width: WZ.SizeAvatar.md, height: WZ.SizeAvatar.md)
                                    .background(.black.opacity(0.6), in: Circle())
                            }
                        }
                        .padding(.top, WZ.Space.space2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(WZ.Space.space4)
        .frame(maxWidth: WZ.Size.panel, alignment: .leading)
        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .padding(.top, WZ.Space.space2)
    }
}

extension MessageText {
    /// The first web link as typed, for attaching its preview (MSC4095 matches it in the body)
    static func firstTypedLink(in text: String) -> String? {
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
        let ns = text as NSString
        for match in detector.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let typed = ns.substring(with: match.range)
            guard let url = URL(string: typed), ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
                  url.host?.lowercased() != "matrix.to" else { continue }
            return typed
        }
        return nil
    }

    static func firstPreviewURL(in text: String) -> URL? {
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
        let ns = text as NSString
        for match in detector.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            guard let url = match.url, ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
                  url.host?.lowercased() != "matrix.to" else { continue }
            return url
        }
        return nil
    }
}

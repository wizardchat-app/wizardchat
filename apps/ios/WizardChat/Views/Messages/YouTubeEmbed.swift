import SwiftUI
import WebKit

@MainActor
struct YouTubeVideo: Identifiable, Equatable {
    let videoId: String
    let start: Int
    let title: String
    var id: String { videoId }

    init?(url: URL, title: String) {
        guard let videoId = WatchTogether.parseVideoId(url.absoluteString) else { return nil }
        self.videoId = videoId
        self.title = title
        start = Self.startSeconds(url)
    }

    static func startSeconds(_ url: URL) -> Int {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard let value = items.first(where: { $0.name == "t" || $0.name == "start" })?.value else { return 0 }
        if let seconds = Int(value) { return seconds }
        var total = 0
        var number = ""
        for char in value {
            if char.isNumber {
                number.append(char)
            } else {
                guard let n = Int(number) else { return 0 }
                switch char {
                case "h": total += n * 3600
                case "m": total += n * 60
                case "s": total += n
                default: return 0
                }
                number = ""
            }
        }
        return number.isEmpty ? total : 0
    }
}

struct YouTubeEmbedSheet: View {
    let video: YouTubeVideo
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var loading = true

    var body: some View {
        VStack(spacing: WZ.Space.space4) {
            HStack(alignment: .top, spacing: WZ.Space.space3) {
                Text(video.title)
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button { dismiss() } label: {
                    Image("ph-x-regular")
                        .font(.system(size: WZ.SizeIcon.md, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: WZ.Space.space9, height: WZ.Space.space9)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "common.close"))
            }
            .padding(.horizontal, WZ.Space.space4)
            YouTubeEmbedPlayer(video: video, loading: $loading)
                .overlay {
                    if loading { ProgressView().tint(.white) }
                }
                .aspectRatio(16 / 9, contentMode: .fit)
                .frame(maxWidth: .infinity)
            Button {
                openURL(WatchTogether.watchURL(video.videoId, seconds: Double(video.start)))
            } label: {
                Text(String(localized: "call.watchTogether.openOnYouTube"))
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(.white.opacity(0.8))
            }
            .buttonStyle(.plain)
            Spacer(minLength: 0)
        }
        .padding(.top, WZ.Space.space5)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(.black)
    }
}

private struct YouTubeEmbedPlayer: UIViewRepresentable {
    let video: YouTubeVideo
    @Binding var loading: Bool

    func makeCoordinator() -> Coordinator { Coordinator(loading: $loading) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.preferences.isElementFullscreenEnabled = true
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        webView.navigationDelegate = context.coordinator
        webView.loadHTMLString(html, baseURL: URL(string: "https://app.wizardchat.org/"))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        let loading: Binding<Bool>
        init(loading: Binding<Bool>) { self.loading = loading }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loading.wrappedValue = false
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            loading.wrappedValue = false
        }
    }

    private var html: String {
        """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
        </head><body>
        <iframe src="https://www.youtube-nocookie.com/embed/\(video.videoId)?autoplay=1&playsinline=1&rel=0&start=\(video.start)"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
        </body></html>
        """
    }
}

import AVFoundation
import AVKit
import MapKit
import WizardChatCore
import QuickLook
import SwiftUI

struct UploadRing: View {
    let percent: Int
    var size: CGFloat = WZ.SizeIcon.lg
    let color: Color
    @State private var spinning = false

    var body: some View {
        ZStack {
            Circle().stroke(color.opacity(0.3), lineWidth: 3)
            Circle()
                .trim(from: 0, to: percent >= 100 ? 0.75 : CGFloat(percent) / 100)
                .stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .animation(.linear(duration: 0.2), value: percent)
                .rotationEffect(.degrees(spinning ? 270 : -90))
                .animation(spinning ? .linear(duration: 1).repeatForever(autoreverses: false) : .default, value: spinning)
        }
        .onChange(of: percent >= 100, initial: true) { spinning = $1 }
        .frame(width: size, height: size)
        .accessibilityElement()
        .accessibilityValue((Double(percent) / 100).formatted(.percent))
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Passes on the upload once it has taken long enough to be worth showing
struct SlowUpload<Content: View>: View {
    let upload: Int?
    @ViewBuilder let content: (Int?) -> Content
    @State private var slow = false

    var body: some View {
        ZStack { content(slow ? upload : nil) }
            .task(id: upload != nil) {
                slow = false
                guard upload != nil else { return }
                try? await Task.sleep(for: .milliseconds(500))
                if !Task.isCancelled { withAnimation { slow = true } }
            }
    }
}

struct DownloadRing<Fallback: View>: View {
    let source: MediaSource
    var size: CGFloat = WZ.SizeIcon.lg
    let color: Color
    @ViewBuilder let fallback: () -> Fallback
    @Environment(\.mediaLoader) private var mediaLoader

    var body: some View {
        if let percent = mediaLoader?.downloadPercent(source) {
            UploadRing(percent: percent, size: size, color: color)
        } else {
            fallback()
        }
    }
}

private struct RingDisc: View {
    let percent: Int
    @Environment(\.theme) private var theme

    var body: some View {
        UploadRing(percent: percent, color: theme.textOnAccent)
            .padding(WZ.Space.space4)
            .background(theme.overlay, in: Circle())
    }
}

struct UploadOverlay: View {
    let upload: Int?
    var covered = false
    @Environment(\.theme) private var theme

    var body: some View {
        SlowUpload(upload: upload) { percent in
            Color.clear
            if let percent {
                RingDisc(percent: percent)
                    .padding(WZ.Space.space3)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: covered ? .bottomLeading : .center)
            }
        }
        .allowsHitTesting(false)
    }
}

struct ImageMessageView: View {
    let media: ChatEntry.MediaContent
    var entry: ChatEntry?
    var isSticker = false
    var isPrivateRoom = true
    var spoiler: String?

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @Environment(\.animatesMedia) private var animatesMedia
    @Environment(\.mediaViewerActions) private var viewerActions
    @Environment(\.mediaTimeline) private var mediaTimeline
    @State private var image: UIImage?
    @State private var failure: MediaFailure?
    @State private var attempt = 0
    @State private var revealed = false
    @State private var holding = false
    @State private var showViewer = false

    private var hidden: Bool {
        guard !revealed else { return false }
        if spoiler != nil { return true }
        switch prefs.mediaVisibility {
        case .always: return false
        case .private: return !isPrivateRoom
        case .never: return true
        }
    }

    private var canAnimate: Bool {
        media.isAnimated || isSticker || ["image/gif", "image/webp", "image/apng"].contains(media.mimetype ?? "")
    }

    private var animate: Bool { canAnimate && (prefs.autoplayGifs || holding || animatesMedia) }

    private var preview: MediaSource { canAnimate ? media.source : media.thumbnail ?? media.source }

    private var displaySize: CGSize {
        let maxWidth: CGFloat = isSticker ? 160 : 260
        let maxHeight: CGFloat = isSticker ? 160 : 320
        let width = media.width ?? maxWidth, height = media.height ?? maxWidth * 0.75
        let scale = min(maxWidth / max(width, 1), maxHeight / max(height, 1), 1)
        return CGSize(width: max(width * scale, 60), height: max(height * scale, 60))
    }

    var body: some View {
        ZStack {
            if let image {
                if image.images != nil {
                    AnimatedImageView(image: image, contentMode: isSticker ? .scaleAspectFit : .scaleAspectFill)
                } else {
                    Image(uiImage: image)
                        .resizable()
                        .aspectRatio(contentMode: isSticker ? .fit : .fill)
                }
            } else if let failure, !hidden {
                theme.fill
                MediaFailedView(failure: failure) { retry() }
            } else {
                BlurhashPlaceholder(hash: hidden ? nil : media.blurhash)
                SlowUpload(upload: mediaLoader?.downloadPercent(preview)) { percent in
                    if let percent {
                        RingDisc(percent: percent)
                    } else {
                        ProgressView().tint(theme.textMuted)
                    }
                }
            }
            if hidden {
                Rectangle().fill(.thinMaterial)
                if let spoiler {
                    SpoilerCover(reason: spoiler)
                } else {
                    Label(String(localized: "timeline.showMedia"), image: "ph-eye-regular")
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textPrimary)
                }
            } else if media.isAnimated && !animate {
                Text(String(localized: "composer.gif"))
                    .font(.wizard(WZ.FontSize.xs, .bold))
                    .foregroundStyle(theme.textOnAccent)
                    .padding(.horizontal, WZ.Space.space3).padding(.vertical, WZ.Space.space1)
                    .background(theme.overlay, in: RoundedRectangle(cornerRadius: WZ.Radius.md))
                    .padding(WZ.Space.space3)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .allowsHitTesting(false)
            }
            if !hidden, image != nil, let gif = media.gif {
                GifStar(gif: gif)
            }
            if hidden || image != nil {
                UploadOverlay(upload: entry?.upload ?? (hidden ? nil : mediaLoader?.downloadPercent(media.source)), covered: hidden)
            }
        }
        .frame(width: displaySize.width, height: displaySize.height)
        .clipShape(RoundedRectangle(cornerRadius: isSticker ? 0 : 14, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture {
            if hidden { revealed = true } else if image == nil, failure != nil { retry() } else { showViewer = true }
        }
        .gesture(HoldGesture { holding = $0 })
        .task(id: "\(animate)-\(hidden)-\(attempt)") {
            guard !hidden, let mediaLoader else { return }
            do {
                image = animate
                    ? try await mediaLoader.loadImage(for: media.source, thumbnailSize: nil, animated: true)
                    : try await mediaLoader.loadImage(for: preview, thumbnailSize: 800, animated: false)
                failure = nil
            } catch {
                if !Task.isCancelled, image == nil { failure = MediaFailure(error) }
            }
        }
        .onChange(of: MediaLoader.key(media.source)) { if image == nil { retry() } }
        .fullScreenCover(isPresented: $showViewer) {
            MediaViewer(items: [MediaViewerItem(media: media, entry: entry, placeholder: image, spoiler: spoiler)],
                        startId: entry?.id ?? "media", actions: isSticker ? nil : viewerActions,
                        model: isSticker ? nil : mediaTimeline)
        }
        .accessibilityLabel(media.body)
    }

    private func retry() {
        failure = nil
        attempt += 1
    }
}

struct MediaFailedView: View {
    let failure: MediaFailure
    var compact = false
    var onRetry: (() -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: WZ.Space.space2) {
            Image(failure == .decrypt ? "ph-lock-regular" : "ph-warning-regular")
                .font(.system(size: WZ.SizeIcon.md))
            if !compact {
                Text(failure == .decrypt ? String(localized: "timeline.mediaDecryptFailed") : String(localized: "timeline.mediaLoadFailed"))
                    .font(.wizard(WZ.FontSize.sm))
                    .multilineTextAlignment(.center)
                if let onRetry {
                    Button(String(localized: "common.retry"), action: onRetry)
                        .font(.wizard(WZ.FontSize.sm, .semibold))
                        .foregroundStyle(theme.accent)
                }
            }
        }
        .foregroundStyle(theme.textMuted)
        .padding(WZ.Space.space3)
    }
}

struct VideoMessageView: View {
    let media: ChatEntry.MediaContent
    var entry: ChatEntry?
    var spoiler: String?
    @State private var revealed = false
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @Environment(\.mediaViewerActions) private var viewerActions
    @Environment(\.mediaTimeline) private var mediaTimeline
    @State private var thumbnail: UIImage?
    @State private var loading = false
    @State private var showViewer = false

    var body: some View {
        let width: CGFloat = 260
        let ratio = (media.height ?? 9) / max(media.width ?? 16, 1)
        ZStack {
            if let thumbnail {
                Image(uiImage: thumbnail).resizable().scaledToFill()
            } else {
                BlurhashPlaceholder(hash: spoiler != nil && !revealed ? nil : media.blurhash)
            }
            if spoiler != nil && !revealed {
                Rectangle().fill(.thinMaterial)
                SpoilerCover(reason: spoiler ?? "")
            } else if loading {
                DownloadRing(source: media.source, color: theme.textOnAccent) { ProgressView().tint(theme.textOnAccent) }
            } else {
                SlowUpload(upload: entry?.upload ?? mediaLoader?.downloadPercent(media.source)) { percent in
                    if let percent {
                        UploadRing(percent: percent, color: theme.textOnAccent)
                    } else {
                        Image("ph-play-fill")
                            .font(.system(size: WZ.SizeIcon.lg, weight: .semibold))
                            .foregroundStyle(theme.textOnAccent)
                    }
                }
                    .frame(width: WZ.Space.space11, height: WZ.Space.space11)
                    .background(.ultraThinMaterial, in: Circle())
            }
            if let duration = media.duration {
                Text(Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)))
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.textOnAccent)
                    .padding(.horizontal, WZ.Space.space3).padding(.vertical, WZ.Space.space1)
                    .background(theme.overlay, in: Capsule())
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
                    .padding(WZ.Space.space4)
            }
            if spoiler != nil && !revealed { UploadOverlay(upload: entry?.upload, covered: true) }
        }
        .frame(width: width, height: min(width * ratio, 340))
        .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .onTapGesture {
            if spoiler != nil && !revealed {
                withAnimation { revealed = true }
            } else if entry != nil {
                showViewer = true
            } else {
                Task { await play() }
            }
        }
        .fullScreenCover(isPresented: $showViewer) {
            if let entry {
                MediaViewer(items: [MediaViewerItem(media: media, entry: entry, isVideo: true, placeholder: thumbnail, spoiler: spoiler)],
                            startId: entry.id, actions: viewerActions, model: mediaTimeline)
            }
        }
        .task(id: media.thumbnail.map(MediaLoader.key)) {
            guard let source = media.thumbnail, let mediaLoader else { return }
            thumbnail = await mediaLoader.image(for: source, thumbnailSize: 600, animated: false) ?? thumbnail
        }
        .accessibilityLabel(String(localized: "media.video"))
    }

    private func play() async {
        guard let mediaLoader, !loading else { return }
        loading = true
        defer { loading = false }
        if let url = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype) {
            NativeVideoPlayer.present(url: url)
        }
    }
}

@MainActor
enum NativeVideoPlayer {
    static func present(url: URL) {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState == .foregroundActive }),
              var top = scene.keyWindow?.rootViewController else { return }
        while let presented = top.presentedViewController { top = presented }
        let player = AVPlayer(url: url)
        prepareToPlay(player)
        let controller = AVPlayerViewController()
        controller.player = player
        controller.modalPresentationStyle = .fullScreen
        controller.allowsPictureInPicturePlayback = true
        top.present(controller, animated: true) { controller.player?.play() }
    }

    static func prepareToPlay(_ player: AVPlayer) {
        AudioPlayback.pauseCurrent()
        AudioPlayback.currentVideo = player
        // Play sound even in silent mode, but don't touch the audio session during a call.
        let audio = AVAudioSession.sharedInstance()
        if audio.category != .playAndRecord { try? audio.setCategory(.playback, mode: .moviePlayback) }
    }
}

struct FileMessageView: View {
    let media: ChatEntry.MediaContent
    var upload: Int?
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme
    @State private var previewURL: URL?
    @State private var loading = false

    var body: some View {
        HStack(spacing: WZ.Space.space5) {
                SlowUpload(upload: upload) { percent in
                    if let percent {
                        UploadRing(percent: percent, color: theme.accent)
                    } else if loading {
                        DownloadRing(source: media.source, color: theme.accent) { ProgressView() }
                    } else {
                        Image("ph-file-regular")
                            .font(.system(size: WZ.SizeIcon.lg))
                            .foregroundStyle(theme.accent)
                    }
                }
                    .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                    .background(theme.accent.opacity(0.14), in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                VStack(alignment: .leading, spacing: WZ.Space.space1) {
                    Text(media.filename)
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textPrimary)
                        .lineLimit(1)
                    if let size = media.size {
                        Text(ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file))
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textMuted)
                    }
                }
                Spacer(minLength: 0)
        }
        .padding(WZ.Space.space4)
        .frame(maxWidth: WZ.Size.sidebar)
        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        .onTapGesture { Task { await open() } }
        .quickLookPreview($previewURL)
    }

    private func open() async {
        guard let mediaLoader, !loading else { return }
        loading = true
        defer { loading = false }
        previewURL = try? await mediaLoader.file(for: media.source, filename: media.filename, mimetype: media.mimetype)
    }
}

@MainActor
final class AudioPlayback: NSObject, ObservableObject, AVAudioPlayerDelegate {
    private static weak var current: AudioPlayback?
    static weak var currentVideo: AVPlayer?

    @Published var isPlaying = false
    @Published var isLoading = false
    @Published var progress: Double = 0
    private var player: AVAudioPlayer?
    private var timer: Timer?
    private var loading: Task<Void, Never>?

    func toggle(load: @escaping () async -> URL?) {
        if isPlaying { pause(); return }
        guard !isLoading else { return }
        if Self.current !== self { Self.pauseCurrent() }
        Self.current = self
        if player != nil { play(); return }
        isLoading = true
        loading = Task { [weak self] in
            let url = await load()
            guard let self, !Task.isCancelled else { return }
            isLoading = false
            guard let url else { return }
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            player = try? AVAudioPlayer(contentsOf: url)
            player?.delegate = self
            play()
        }
    }

    private func play() {
        guard let player else { return }
        player.play()
        isPlaying = true
        timer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] timer in
            guard self != nil else { return timer.invalidate() }
            Task { @MainActor in
                guard let self, let player = self.player, player.duration > 0 else { return }
                self.progress = player.currentTime / player.duration
            }
        }
    }

    func pause() {
        player?.pause()
        isPlaying = false
        timer?.invalidate()
        loading?.cancel()
        isLoading = false
    }

    static func pauseCurrent() {
        current?.pause()
        current = nil
        currentVideo?.pause()
        currentVideo = nil
    }

    func stop() {
        pause()
        player = nil
        progress = 0
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            self.isPlaying = false
            self.progress = 0
            self.timer?.invalidate()
        }
    }
}

/// The audio of an open room. It lives here because the lazy timeline drops rows that scroll away.
@MainActor
final class AudioPlaybacks {
    private var playbacks: [String: AudioPlayback] = [:]

    func playback(for entry: ChatEntry) -> AudioPlayback {
        let galleryIndex = entry.id.firstIndex(of: "#").map { String(entry.id[$0...]) } ?? ""
        let key = entry.eventId.map { $0 + galleryIndex } ?? entry.id
        if let playback = playbacks[key] { return playback }
        // While it was still sending, the message had no event ID
        let playback = playbacks.removeValue(forKey: entry.id) ?? AudioPlayback()
        playbacks[key] = playback
        return playback
    }

    func stopDeleted(in entries: [ChatEntry]) {
        guard !playbacks.isEmpty else { return }
        for entry in entries {
            guard case .redacted = entry.kind, let eventId = entry.eventId else { continue }
            for key in playbacks.keys where key == eventId || key.hasPrefix(eventId + "#") {
                playbacks.removeValue(forKey: key)?.stop()
            }
        }
    }

    func stopAll() {
        playbacks.values.forEach { $0.stop() }
        playbacks = [:]
    }
}

extension EnvironmentValues {
    @Entry var audioPlaybacks: AudioPlaybacks?
}

extension View {
    func audioPlaybacks(_ playbacks: AudioPlaybacks) -> some View {
        environment(\.audioPlaybacks, playbacks).background(AudioStopper { playbacks.stopAll() })
    }
}

/// Stops the audio once the room is gone. SwiftUI can keep a removed view's state alive, and
/// `onDisappear` also runs when a thread or the settings cover the room.
struct AudioStopper: UIViewRepresentable {
    let stop: @MainActor () -> Void

    func makeCoordinator() -> @MainActor () -> Void { stop }
    func makeUIView(context: Context) -> UIView { UIView() }
    func updateUIView(_ view: UIView, context: Context) {}
    static func dismantleUIView(_ view: UIView, coordinator: @MainActor () -> Void) { coordinator() }
}

struct AudioMessageView: View {
    let entry: ChatEntry
    let media: ChatEntry.MediaContent
    let isVoice: Bool
    let waveform: [Float]
    @Environment(\.audioPlaybacks) private var audioPlaybacks
    @StateObject private var ownPlayback = AudioPlayback()

    var body: some View {
        AudioPlayerView(playback: audioPlaybacks?.playback(for: entry) ?? ownPlayback,
                        media: media, isVoice: isVoice, waveform: waveform, upload: entry.upload)
    }
}

private struct AudioPlayerView: View {
    @ObservedObject var playback: AudioPlayback
    let media: ChatEntry.MediaContent
    let isVoice: Bool
    let waveform: [Float]
    let upload: Int?
    @Environment(\.mediaLoader) private var mediaLoader
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Button {
                playback.toggle { [mediaLoader, media] in
                    try? await mediaLoader?.file(for: media.source, filename: media.filename, mimetype: media.mimetype)
                }
            } label: {
                SlowUpload(upload: upload) { percent in
                    if let percent, !playback.isPlaying {
                        UploadRing(percent: percent, size: WZ.SizeIcon.md, color: theme.textOnAccent)
                    } else if playback.isLoading {
                        DownloadRing(source: media.source, size: WZ.SizeIcon.md, color: theme.textOnAccent) {
                            ProgressView().tint(theme.textOnAccent)
                        }
                    } else {
                        Image(playback.isPlaying ? "ph-pause-fill" : "ph-play-fill")
                            .font(.system(size: WZ.SizeIcon.sm, weight: .bold))
                    }
                }
                .foregroundStyle(theme.textOnAccent)
                .frame(width: WZ.Space.space10, height: WZ.Space.space10)
                .background(theme.accent, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(playback.isPlaying ? String(localized: "common.pause") : String(localized: "common.play"))

            if isVoice || !waveform.isEmpty {
                WaveformView(samples: waveform.isEmpty ? Array(repeating: 0.3, count: 32) : waveform,
                             progress: playback.progress)
                    .frame(width: WZ.SizeAvatar.xxl, height: WZ.Space.space8)
            } else {
                Text(media.filename)
                    .font(.wizard(WZ.FontSize.md, .medium))
                    .foregroundStyle(theme.textPrimary)
                    .lineLimit(1)
                    .frame(maxWidth: WZ.SizeAvatar.xxl, alignment: .leading)
            }
            if let duration = media.duration {
                Text(Duration.seconds(duration).formatted(.time(pattern: .minuteSecond)))
                    .font(.wizard(WZ.FontSize.sm).monospacedDigit())
                    .foregroundStyle(theme.textMuted)
            }
        }
        .padding(WZ.Space.space4)
        .padding(.trailing, WZ.Space.space3)
        .background(theme.fill, in: Capsule())
    }
}

struct WaveformView: View {
    let samples: [Float]
    var progress: Double = 0
    @Environment(\.theme) private var theme

    var body: some View {
        GeometryReader { geometry in
            let bars = Self.resample(samples, to: max(Int(geometry.size.width / 4), 1))
            HStack(alignment: .center, spacing: WZ.Space.space1) {
                ForEach(bars.indices, id: \.self) { index in
                    Capsule()
                        .fill(Double(index) / Double(bars.count) < progress ? theme.accent : theme.textMuted.opacity(0.6))
                        .frame(width: WZ.Space.space1, height: max(3, CGFloat(bars[index]) * geometry.size.height))
                }
            }
            .frame(maxHeight: .infinity)
        }
    }

    static func resample(_ samples: [Float], to count: Int) -> [Float] {
        guard !samples.isEmpty else { return Array(repeating: 0.1, count: count) }
        return (0..<count).map { index in
            let start = index * samples.count / count
            let end = max(start + 1, (index + 1) * samples.count / count)
            let slice = samples[start..<min(end, samples.count)]
            return min(1, slice.max() ?? 0)
        }
    }
}

struct LocationMessageView: View {
    let geoUri: String
    let description: String?
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    private var coordinate: CLLocationCoordinate2D? {
        let parts = geoUri.replacingOccurrences(of: "geo:", with: "").split(separator: ";").first?
            .split(separator: ",").compactMap { Double($0) } ?? []
        guard parts.count >= 2 else { return nil }
        return CLLocationCoordinate2D(latitude: parts[0], longitude: parts[1])
    }

    var body: some View {
        if let coordinate {
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                Map(initialPosition: .region(MKCoordinateRegion(center: coordinate, latitudinalMeters: 800,
                                                                longitudinalMeters: 800)),
                    interactionModes: []) {
                    Marker(description ?? "", coordinate: coordinate).tint(theme.accent)
                }
                .frame(width: WZ.Size.sidebar, height: WZ.SizeAvatar.xxl)
                HStack {
                    Label(description ?? String(localized: "media.location"), image: "ph-map-pin-regular")
                        .font(.wizard(WZ.FontSize.md, .medium))
                        .foregroundStyle(theme.textPrimary)
                        .lineLimit(1)
                    Spacer()
                    Image("ph-arrow-square-out-regular").foregroundStyle(theme.textMuted)
                }
                .padding(WZ.Space.space4)
                .frame(width: WZ.Size.sidebar)
                .background(theme.fill)
            }
            .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
            .onTapGesture {
                let item = MKMapItem(placemark: MKPlacemark(coordinate: coordinate))
                item.name = description
                item.openInMaps()
            }
        } else {
            Label(description ?? geoUri, image: "ph-map-pin-regular")
                .foregroundStyle(theme.textPrimary)
        }
    }
}

struct PollMessageView: View {
    let poll: ChatEntry.PollContent
    let isOwn: Bool
    let onVote: (String) -> Void
    let onEnd: () -> Void
    @Environment(\.theme) private var theme

    private var hasVoted: Bool { poll.answers.contains(where: \.votedByMe) }
    private var showsResults: Bool { poll.hasEnded || (poll.isDisclosed && hasVoted) }

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space4) {
            Label(poll.question, image: "ph-chart-bar-horizontal-regular")
                .font(.wizard(WZ.FontSize.lg, .semibold))
                .foregroundStyle(theme.textPrimary)
            ForEach(poll.answers) { answer in
                Button {
                    onVote(answer.id)
                } label: {
                    VStack(alignment: .leading, spacing: WZ.Space.space3) {
                        HStack {
                            Image(answer.votedByMe ? "ph-check-circle-fill" : "ph-circle-regular")
                                .foregroundStyle(answer.votedByMe ? theme.accent : theme.textMuted)
                            Text(answer.text)
                                .font(.wizard(WZ.FontSize.md))
                                .foregroundStyle(theme.textPrimary)
                            Spacer()
                            if showsResults {
                                Text("\(answer.votes)")
                                    .font(.wizard(WZ.FontSize.sm, .semibold))
                                    .foregroundStyle(theme.textMuted)
                            }
                        }
                        if showsResults {
                            GeometryReader { geometry in
                                Capsule().fill(theme.fill)
                                    .overlay(alignment: .leading) {
                                        Capsule().fill(theme.accent)
                                            .frame(width: geometry.size.width * CGFloat(answer.votes)
                                                / CGFloat(max(poll.totalVotes, 1)))
                                    }
                            }
                            .frame(height: WZ.Space.space3)
                        }
                    }
                    .padding(WZ.Space.space4)
                    .background(theme.fill.opacity(0.6), in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(poll.hasEnded)
            }
            HStack {
                Text(poll.hasEnded ? L10n.format("timeline.finalResultsVotes", Int(poll.totalVotes))
                     : showsResults || hasVoted ? L10n.format("timeline.poll.vote", Int(poll.totalVotes))
                     : String(localized: "timeline.poll.tapToVote"))
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                Spacer()
                if isOwn && !poll.hasEnded {
                    Button(String(localized: "timeline.poll.end"), action: onEnd)
                        .font(.wizard(WZ.FontSize.sm, .semibold))
                        .foregroundStyle(theme.control)
                }
            }
        }
        .padding(WZ.Space.space5)
        .frame(maxWidth: WZ.Size.panel)
        .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
    }
}

struct ReplyQuoteView: View {
    let quote: ChatEntry.ReplyQuote
    var isPrivateRoom = true
    var roomId: String?
    @EnvironmentObject private var prefs: AppPreferences
    @EnvironmentObject private var roles: RoleStore
    @Environment(\.theme) private var theme
    @Environment(\.mediaLoader) private var mediaLoader
    @State private var thumb: UIImage?

    private var mediaHidden: Bool {
        if quote.spoiler { return true }
        switch prefs.mediaVisibility {
        case .always: return false
        case .private: return !isPrivateRoom
        case .never: return true
        }
    }

    private var text: String {
        if quote.undecryptable { return String(localized: "timeline.couldNotDecrypt") }
        return quote.text.isEmpty ? String(localized: "timeline.originalMessage") : quote.text
    }

    private var thumbSource: MediaSource? {
        guard let media = quote.media, !mediaHidden else { return nil }
        switch quote.mediaKind {
        case .image: return media.thumbnail ?? media.source
        case .sticker: return media.source
        case .video: return media.thumbnail
        default: return nil
        }
    }

    var body: some View {
        HStack(spacing: WZ.Space.space4) {
            Capsule().fill(theme.accent).frame(width: WZ.Space.space1)
            if quote.mediaKind != nil { mediaTile }
            VStack(alignment: .leading, spacing: WZ.Space.space0) {
                RoleNameLabel(name: quote.senderName, role: roles.role(of: quote.sender, in: roomId), userId: quote.sender,
                              font: .wizard(WZ.FontSize.sm, .semibold), size: WZ.FontSize.sm)
                EmojiText(text: text, emotes: quote.emotes, size: WZ.FontSize.sm * 1.2)
                    .font(.wizard(WZ.FontSize.sm))
                    .foregroundStyle(theme.textMuted)
                    .italic(quote.undecryptable)
            }
            .lineLimit(1)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.bottom, WZ.Space.space2)
        .task(id: quote.eventId) {
            guard let thumbSource, let mediaLoader else { return }
            thumb = await mediaLoader.image(for: thumbSource, thumbnailSize: 96, animated: false)
        }
    }

    private var mediaTile: some View {
        ZStack {
            if let thumb {
                Image(uiImage: thumb)
                    .resizable()
                    .aspectRatio(contentMode: quote.mediaKind == .sticker ? .fit : .fill)
            } else {
                RoundedRectangle(cornerRadius: 4, style: .continuous).fill(theme.fill)
                Icon(mediaHidden ? "eye-slash" : icon, size: WZ.SizeIcon.sm)
                    .foregroundStyle(theme.textMuted)
            }
        }
        .frame(width: 36, height: 36)
        .clipShape(RoundedRectangle(cornerRadius: quote.mediaKind == .sticker ? 0 : 4, style: .continuous))
    }

    private var icon: String {
        switch quote.mediaKind {
        case .video: return "video-camera"
        case .audio: return "music-note"
        case .voice: return "microphone"
        case .file: return "file-text"
        default: return "image"
        }
    }
}

struct ReactionGlyph: View {
    let key: String
    var size: CGFloat = WZ.SizeIcon.sm

    var body: some View {
        if key.hasPrefix("mxc://") {
            PackThumb(url: key).frame(width: size * 1.2, height: size * 1.2)
        } else {
            Text(key).font(.system(size: size)).lineLimit(1)
        }
    }
}

struct ReactionsBar: View {
    let reactions: [ChatEntry.ReactionGroup]
    let onTap: (String) -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        WrapLayout(spacing: WZ.Space.space3) {
            ForEach(reactions) { reaction in
                Button {
                    onTap(reaction.key)
                } label: {
                    HStack(spacing: WZ.Space.space2) {
                        ReactionGlyph(key: reaction.key)
                        if reaction.count > 1 {
                            Text("\(reaction.count)")
                                .font(.wizard(WZ.FontSize.sm, .semibold).monospacedDigit())
                                .foregroundStyle(reaction.reactedByMe ? theme.accent : theme.textMuted)
                        }
                    }
                    .padding(.horizontal, WZ.Space.space4)
                    .frame(height: WZ.Space.space8)
                    .background(reaction.reactedByMe ? theme.accent.opacity(0.18) : theme.fill, in: Capsule())
                    .overlay(Capsule().stroke(reaction.reactedByMe ? theme.accent : .clear, lineWidth: WZ.BorderWidth.thin))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(reaction.key) \(reaction.count)")
            }
        }
        .padding(.top, WZ.Space.space2)
    }
}

struct ReactionDetailsSheet: View {
    let reactions: [ChatEntry.ReactionGroup]
    let roomId: String
    let canReact: Bool
    let onToggle: (String) -> Void
    let onAdd: () -> Void
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme

    private struct Reactor: Identifiable {
        let userId: String
        let key: String
        var id: String { "\(userId)\u{0}\(key)" }
    }

    var body: some View {
        let total = reactions.reduce(0) { $0 + $1.count }
        let reactors = reactions
            .flatMap { group in group.senders.map { Reactor(userId: $0, key: group.key) } }
            .sorted { ($0.userId == session.userId) && ($1.userId != session.userId) }
        VStack(alignment: .leading, spacing: WZ.Space.space5) {
            Text(L10n.format("timeline.reactionCount", total))
                .font(.wizard(WZ.FontSize.xl, .bold))
                .foregroundStyle(theme.textPrimary)
                .padding(.horizontal, WZ.Space.space6)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: WZ.Space.space3) {
                    if canReact {
                        pill(selected: false, label: String(localized: "timeline.addReaction"), action: onAdd) {
                            Image("ph-smiley-regular")
                                .font(.system(size: WZ.SizeIcon.md))
                                .foregroundStyle(theme.textMuted)
                                .overlay(alignment: .topTrailing) {
                                    Image("ph-plus-bold")
                                        .font(.system(size: WZ.SizeIcon.xs * 0.7))
                                        .foregroundStyle(theme.textMuted)
                                        .offset(x: WZ.Space.space2, y: -WZ.Space.space1)
                                }
                        }
                    }
                    ForEach(reactions) { group in
                        pill(selected: group.reactedByMe, label: "\(group.key) \(group.count)", action: { onToggle(group.key) }) {
                            HStack(spacing: WZ.Space.space2) {
                                ReactionGlyph(key: group.key, size: WZ.SizeIcon.md)
                                Text("\(group.count)").font(.wizard(WZ.FontSize.md, .semibold).monospacedDigit())
                            }
                        }
                        .disabled(!canReact)
                    }
                }
                .padding(.horizontal, WZ.Space.space6)
            }
            ScrollView {
                LazyVStack(spacing: WZ.Space.space0) {
                    ForEach(reactors) { reactor in
                        ReactorRow(
                            roomId: roomId,
                            userId: reactor.userId,
                            key: reactor.key,
                            isMe: reactor.userId == session.userId,
                            onRemove: { onToggle(reactor.key) }
                        )
                    }
                }
            }
        }
        .padding(.top, WZ.Space.space8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(theme.bgSecondary.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func pill<Label: View>(selected: Bool, label: String, action: @escaping () -> Void, @ViewBuilder content: () -> Label) -> some View {
        Button(action: action) {
            content()
                .foregroundStyle(selected ? theme.accent : theme.textPrimary)
                .padding(.horizontal, WZ.Space.space5)
                .frame(minWidth: WZ.Space.space12, minHeight: WZ.Space.space10)
                .background(selected ? theme.accent.opacity(0.18) : theme.fill, in: Capsule())
                .overlay(Capsule().stroke(selected ? theme.accent : theme.border, lineWidth: WZ.BorderWidth.thin))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct ReactorRow: View {
    let roomId: String
    let userId: String
    let key: String
    let isMe: Bool
    let onRemove: () -> Void
    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var name: String?

    var body: some View {
        Button(action: onRemove) {
            HStack(spacing: WZ.Space.space5) {
                ReceiptAvatar(roomId: roomId, userId: userId, size: WZ.SizeAvatar.md)
                VStack(alignment: .leading, spacing: WZ.Space.space0) {
                    Text(isMe ? String(localized: "nav.you") : (name ?? userId))
                        .font(.wizard(WZ.FontSize.lg, .medium))
                        .foregroundStyle(theme.textPrimary)
                    if isMe {
                        Text(String(localized: "timeline.reactionTapToRemove"))
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(theme.textMuted)
                    }
                }
                .lineLimit(1)
                Spacer(minLength: WZ.Space.space4)
                ReactionGlyph(key: key, size: WZ.SizeIcon.lg)
            }
            .padding(.horizontal, WZ.Space.space6)
            .padding(.vertical, WZ.Space.space3)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .allowsHitTesting(isMe)
        .task(id: userId) { if !isMe { name = await session.memberProfile(userId, in: roomId).name } }
    }
}

struct ReadReceiptsView: View {
    @Environment(\.timeFormat) private var timeFormat
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userIds: [String]
    var readAt: [String: Date] = [:]
    @Environment(\.theme) private var theme
    @State private var showList = false

    var body: some View {
        let visible = userIds.prefix(userIds.count > 4 ? 3 : 4)
        let overflow = userIds.count - visible.count
        Button { showList = true } label: {
            HStack(spacing: -WZ.Space.space2) {
                ForEach(visible, id: \.self) { userId in
                    ReceiptAvatar(roomId: roomId, userId: userId, size: 16)
                        .overlay(Circle().stroke(theme.bgPrimary, lineWidth: WZ.BorderWidth.thin))
                }
                if overflow > 0 {
                    Text("+\(overflow)")
                        .font(.wizard(WZ.FontSize.xs, .semibold))
                        .foregroundStyle(theme.textMuted)
                        .padding(.leading, WZ.Space.space4)
                }
            }
            .padding(.vertical, WZ.Space.space1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(L10n.format("timeline.seenBy", userIds.count))
        .sheet(isPresented: $showList) {
            NavigationStack {
                ThemedList {
                    ForEach(userIds, id: \.self) { userId in
                        HStack(spacing: WZ.Space.space5) {
                            ReceiptAvatar(roomId: roomId, userId: userId, size: 32)
                            ReceiptName(roomId: roomId, userId: userId)
                            Spacer()
                            if let date = readAt[userId] {
                                Text(Calendar.current.isDateInToday(date)
                                     ? date.timeText(timeFormat)
                                     : date.dateTimeText(timeFormat))
                                    .font(.wizard(WZ.FontSize.sm))
                                    .foregroundStyle(theme.textMuted)
                            }
                        }
                    }
                }
                .navigationTitle(String(localized: "timeline.seenByTitle"))
                .navigationBarTitleDisplayMode(.inline)
            }
            .presentationDetents([.medium, .large])
        }
    }
}

extension EnvironmentValues {
    @Entry var threadUnreads: [String: ThreadUnread] = [:]
}

struct ThreadSummaryBadge: View {
    let thread: ThreadSummaryView
    let roomId: String
    let rootId: String?
    let alignment: Alignment
    let onOpen: () -> Void
    @Environment(\.theme) private var theme
    @Environment(\.threadUnreads) private var threadUnreads

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: WZ.Space.space3) {
                IconWithDot(unread: unread) {
                    Image("ph-chat-dots-regular")
                        .resizable()
                        .frame(width: WZ.SizeIcon.sm, height: WZ.SizeIcon.sm)
                        .foregroundStyle(theme.textMuted)
                }
                Text(L10n.format("timeline.threadReplies", thread.replies))
                    .font(.wizard(WZ.FontSize.sm, .semibold))
                    .foregroundStyle(theme.accent)
                    .fixedSize()
                if let sender = thread.latestSender {
                    ReceiptAvatar(roomId: roomId, userId: sender, size: WZ.SizeAvatar.xs, persona: thread.latestPersona)
                }
                if let preview {
                    Text(preview)
                        .font(.wizard(WZ.FontSize.sm))
                        .foregroundStyle(theme.textPrimary)
                        .lineLimit(1)
                }
                Image("ph-caret-right-bold")
                    .font(.system(size: WZ.SizeIcon.xs))
                    .foregroundStyle(theme.textMuted)
            }
            .padding(.horizontal, WZ.Space.space4)
            .padding(.vertical, WZ.Space.space3)
            .background(theme.fill, in: RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: WZ.Radius.lg, style: .continuous))
        }
        .buttonStyle(.plain)
        .frame(maxWidth: WZ.Size.panel, alignment: alignment)
        .padding(.top, WZ.Space.space2)
        .accessibilityHint(String(localized: "timeline.openThread"))
    }

    private var unread: UnreadState {
        guard let unread = rootId.flatMap({ threadUnreads[$0] }) else { return UnreadState() }
        return UnreadState(unread: true, mentions: Int(unread.mentions))
    }

    private var preview: String? {
        if thread.latestRedacted { return String(localized: "timeline.messageDeleted") }
        let line = thread.latestSummary?.split(separator: "\n").first.map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty {
            return thread.latestSenderName.map { "\($0): \(line)" } ?? line
        }
        return thread.latestUndecryptable ? String(localized: "timeline.couldNotDecrypt") : nil
    }
}

private struct ReceiptAvatar: View {
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userId: String
    let size: CGFloat
    var persona: PersonaView?
    @State private var name: String?
    @State private var url: String?

    var body: some View {
        AvatarView(name: persona?.displayName ?? name ?? userId, url: persona.avatar(or: url), id: persona.colorId(or: userId), size: size)
            .task(id: userId) {
                let profile = await session.memberProfile(userId, in: roomId)
                name = profile.name
                url = profile.avatarUrl
            }
    }
}

private struct ReceiptName: View {
    let roomId: String
    @EnvironmentObject private var session: MatrixSession
    let userId: String
    @Environment(\.theme) private var theme
    @State private var name: String?

    var body: some View {
        VStack(alignment: .leading, spacing: WZ.Space.space0) {
            Text(name ?? userId).font(.wizard(WZ.FontSize.lg, .medium)).foregroundStyle(theme.textPrimary)
            if name != nil { Text(userId).font(.wizard(WZ.FontSize.sm)).foregroundStyle(theme.textMuted) }
        }
        .lineLimit(1)
        .task(id: userId) { name = await session.memberProfile(userId, in: roomId).name }
    }
}

private struct HoldGesture: UIGestureRecognizerRepresentable {
    let onChange: (Bool) -> Void

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
        let press = UILongPressGestureRecognizer()
        press.minimumPressDuration = 0.2
        press.delegate = context.coordinator
        return press
    }

    func handleUIGestureRecognizerAction(_ recognizer: UILongPressGestureRecognizer, context: Context) {
        switch recognizer.state {
        case .began: onChange(true)
        case .ended, .cancelled, .failed: onChange(false)
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizer(_ recognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

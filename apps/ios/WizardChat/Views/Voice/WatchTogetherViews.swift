import WizardChatCore
import SwiftUI
import WebKit

struct YouTubeSyncPlayer: UIViewRepresentable {
    let watch: WatchTogether
    let state: WatchState
    var volume: Double = 1
    var onFailed: (() -> Void)?

    func makeCoordinator() -> Coordinator { Coordinator(watch: watch) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(WeakHandler(context.coordinator), name: "yt")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        context.coordinator.webView = webView
        context.coordinator.state = state
        context.coordinator.volume = volume
        context.coordinator.onFailed = onFailed
        webView.loadHTMLString(Coordinator.html(videoId: state.videoId, autoplay: state.playing,
                                                start: state.expectedPosition()),
                               baseURL: URL(string: "https://app.wizardchat.org/"))
        context.coordinator.startTicking()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onFailed = onFailed
        if context.coordinator.volume != volume { context.coordinator.setVolume(volume) }
        if context.coordinator.state != state {
            context.coordinator.state = state
            context.coordinator.apply()
        }
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.stop()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "yt")
    }

    /// Mirrors the web player: holds everyone while you buffer, nudges the speed to catch up,
    /// seeks only when far off.
    @MainActor
    final class Coordinator: NSObject {
        enum YT: Int { case unstarted = -1, ended = 0, playing = 1, paused = 2, buffering = 3, cued = 5 }
        private static let inSync = 0.3
        private static let nudgeMax = 3.0
        private static let seekFallback = 1.5
        private static let nudgeFactor = 0.25
        private static let seekJump = 1.5
        private static let commandTimeout = 8.0
        private static let bufferWait = 2.0
        private static let bufferAhead = 4.0
        private static let holdCooldown = 8.0

        private struct Command {
            let playing: Bool
            let seekTo: Double?
            let until: Date
        }

        private let watch: WatchTogether
        weak var webView: WKWebView?
        var state: WatchState?
        var onFailed: (() -> Void)?
        var volume: Double = 1
        private var ready = false
        private var lastState = YT.unstarted
        private var time: Double = 0
        private var duration: Double = 0
        private var rate: Double = 1
        private var reportsRate = false
        private var loaded: Double?
        private var playerState = YT.unstarted
        private var videoId: String?
        private var command: Command?
        private var steady: (time: Double, at: Date, playing: Bool)?
        private var inSync = false
        private var requestedRate: Double = 1
        private var bufferingSince: Date?
        private var holdCooldownUntil: Date = .distantPast
        private var timer: Timer?

        init(watch: WatchTogether) {
            self.watch = watch
        }

        func startTicking() {
            timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.tick() }
            }
        }

        func stop() {
            timer?.invalidate()
            timer = nil
        }

        private func run(_ command: String) {
            webView?.evaluateJavaScript("window.wz && wz.\(command)")
        }

        func setVolume(_ volume: Double) {
            self.volume = volume
            if ready { run("volume(\(Int((volume * 100).rounded())))") }
        }

        private func command(playing: Bool, seekTo: Double?) {
            command = Command(playing: playing, seekTo: seekTo, until: Date().addingTimeInterval(Self.commandTimeout))
            steady = nil
        }

        private func pending(_ now: Date = Date()) -> Command? {
            guard let command, now < command.until else { return nil }
            return command
        }

        private func setRate(_ next: Double) {
            guard requestedRate != next else { return }
            requestedRate = next
            run("rate(\(next))")
        }

        private func seek(_ seconds: Double) {
            time = seconds
            run("seek(\(seconds))")
        }

        func apply() {
            guard ready, let s = state else { return }
            let target = s.expectedPosition()
            if let videoId, videoId != s.videoId {
                command(playing: s.playing, seekTo: target)
                self.videoId = s.videoId
                time = target
                run(s.playing ? "load('\(s.videoId)', \(target))" : "cue('\(s.videoId)', \(target))")
                return
            }
            let running = playerState == .playing || playerState == .buffering
            let seekTo: Double? = abs(time - target) > Self.seekFallback ? target : nil
            if seekTo != nil || s.playing != running { command(playing: s.playing, seekTo: seekTo) }
            if let seekTo { seek(seekTo) }
            if s.playing && !running { run("play()") }
            if !s.playing && running { run("pause()") }
            setRate(s.rate)
        }

        fileprivate func received(_ message: [String: Any]) {
            switch message["type"] as? String {
            case "ready":
                ready = true
                setVolume(volume)
                apply()
            case "status":
                time = (message["time"] as? NSNumber)?.doubleValue ?? time
                duration = (message["duration"] as? NSNumber)?.doubleValue ?? duration
                if abs(watch.duration - duration) > 0.5 { watch.duration = duration }
                playerState = YT(rawValue: (message["state"] as? NSNumber)?.intValue ?? -1) ?? playerState
                videoId = message["videoId"] as? String ?? videoId
                if let rate = (message["rate"] as? NSNumber)?.doubleValue {
                    self.rate = rate
                    reportsRate = true
                }
                loaded = (message["loaded"] as? NSNumber)?.doubleValue ?? loaded
            case "state":
                let newState = YT(rawValue: (message["state"] as? NSNumber)?.intValue ?? -1) ?? .unstarted
                if let time = (message["time"] as? NSNumber)?.doubleValue { self.time = time }
                playerState = newState
                handle(newState, videoId: message["videoId"] as? String)
            case "rate":
                if let rate = (message["rate"] as? NSNumber)?.doubleValue { rateChanged(rate) }
            case "error":
                onFailed?()
            default:
                break
            }
        }

        /// Your own play/pause in the player becomes the shared state (unless it's us
        /// applying someone else's change).
        private func handle(_ newState: YT, videoId eventVideoId: String?) {
            let previous = lastState
            lastState = newState
            guard let s = state else { return }
            if let eventVideoId, eventVideoId != s.videoId { return }
            if newState == .buffering {
                if bufferingSince == nil { bufferingSince = Date() }
                return
            }
            bufferingSince = nil
            let pending = pending()
            switch newState {
            case .playing:
                if pending?.playing == true { command = nil }
                let firstStart = previous == .unstarted || previous == .cued
                if firstStart && abs(time - s.expectedPosition()) > Self.seekFallback {
                    command(playing: s.playing, seekTo: s.expectedPosition())
                    seek(s.expectedPosition())
                    if !s.playing { run("pause()") }
                    return
                }
                if !s.playing && pending == nil { watch.update(playing: true, position: time) }
            case .paused:
                if let pending, !pending.playing { command = nil }
                if s.playing && pending == nil { watch.update(playing: false, position: time) }
            case .ended:
                if watch.advance(fromVideoId: s.videoId) { return }
                if s.playing { watch.update(playing: false, position: duration) }
            default:
                break
            }
        }

        private func rateChanged(_ next: Double) {
            rate = next
            guard let s = state, next != requestedRate, requestedRate == s.rate else { return }
            requestedRate = next
            watch.updateRate(next, position: time)
        }

        private func tick() {
            guard ready, let s = state else { return }
            let now = Date()
            let myId = watch.ownUserId
            let pending = pending(now)

            let bufferingFor = bufferingSince.map { now.timeIntervalSince($0) } ?? 0
            if s.playing && s.waitingFor == nil && bufferingFor > Self.bufferWait && now > holdCooldownUntil {
                holdCooldownUntil = now.addingTimeInterval(Self.holdCooldown)
                watch.update(playing: false, position: time, waitingFor: myId)
                return
            }
            if !s.playing && s.waitingFor == myId && playerState != .buffering {
                let isReady = loaded.map { $0 >= 0.99 || duration <= 0 || $0 * duration >= s.position + Self.bufferAhead } ?? true
                if isReady {
                    holdCooldownUntil = now.addingTimeInterval(Self.holdCooldown)
                    watch.update(playing: true, position: s.position)
                }
                return
            }

            let isSteady = playerState == .playing || playerState == .paused
            if let pending, isSteady, pending.playing == (playerState == .playing),
               pending.seekTo.map({ abs(time - $0) <= Self.seekFallback }) ?? true {
                command = nil
            }
            if command != nil {
                steady = nil
                return
            }
            if !isSteady { return }

            let target = s.expectedPosition()
            let offBy = time - target
            let base = steady
            steady = (time, now, playerState == .playing)
            if let base, inSync {
                let maxAdvance = base.playing ? now.timeIntervalSince(base.at) * rate : 0
                if time < base.time - Self.seekJump || time > base.time + maxAdvance + Self.seekJump {
                    inSync = true
                    watch.update(playing: playerState == .playing, position: time)
                    return
                }
            }
            inSync = abs(offBy) <= Self.seekFallback

            if s.playing && playerState == .playing {
                let canNudge = reportsRate && s.rate == 1
                if abs(offBy) <= Self.inSync {
                    setRate(s.rate)
                } else if canNudge && abs(offBy) <= Self.nudgeMax {
                    setRate(offBy < 0 ? 1 + Self.nudgeFactor : 1 - Self.nudgeFactor)
                } else if abs(offBy) > (canNudge ? Self.nudgeMax : Self.seekFallback) {
                    setRate(s.rate)
                    command(playing: true, seekTo: target)
                    seek(target)
                }
            } else if !s.playing && playerState == .paused && abs(offBy) > Self.inSync {
                command(playing: false, seekTo: target)
                seek(target)
            }
        }

        static func html(videoId: String, autoplay: Bool, start: Double) -> String {
            """
            <!doctype html><html><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
            <meta name="referrer" content="strict-origin-when-cross-origin">
            <style>html,body,#player{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style>
            </head><body><div id="player"></div><script>
            (function(){
              var player=null, ready=false;
              function post(m){ try{ window.webkit.messageHandlers.yt.postMessage(m); }catch(e){} }
              function status(){ if(!ready) return; var d=player.getVideoData?player.getVideoData():{};
                post({type:'status',time:player.getCurrentTime(),state:player.getPlayerState(),
                      duration:player.getDuration(),videoId:d&&d.video_id,
                      rate:player.getPlaybackRate?player.getPlaybackRate():1,
                      loaded:player.getVideoLoadedFraction?player.getVideoLoadedFraction():null}); }
              window.wz={
                play:function(){ player.playVideo(); },
                pause:function(){ player.pauseVideo(); },
                seek:function(s){ player.seekTo(s,true); },
                rate:function(r){ player.setPlaybackRate(r); },
                volume:function(v){ player.setVolume(v); if(v>0) player.unMute(); else player.mute(); },
                load:function(id,s){ player.loadVideoById({videoId:id,startSeconds:s}); },
                cue:function(id,s){ player.cueVideoById({videoId:id,startSeconds:s}); }
              };
              var ccOff=null; function captionsOff(){ var d=player.getVideoData?player.getVideoData():null, id=d&&d.video_id; if(!id||id===ccOff) return; ccOff=id; try{ player.unloadModule('captions'); player.unloadModule('cc'); }catch(e){} }
              window.onYouTubeIframeAPIReady=function(){
                player=new YT.Player('player',{host:'https://www.youtube-nocookie.com',width:'100%',height:'100%',
                  videoId:'\(videoId)',
                  playerVars:{autoplay:\(autoplay ? 1 : 0),start:\(Int(start)),playsinline:1,controls:0,disablekb:1,iv_load_policy:3,fs:0,rel:0,cc_load_policy:0},
                  events:{
                    onReady:function(){ ready=true; status(); post({type:'ready'}); },
                    onStateChange:function(e){ if(e.data===1) captionsOff(); var d=player.getVideoData?player.getVideoData():null; post({type:'state',state:e.data,time:player.getCurrentTime(),videoId:d&&d.video_id}); status(); },
                    onPlaybackRateChange:function(e){ status(); post({type:'rate',rate:e.data}); },
                    onError:function(e){ post({type:'error',code:e.data}); }
                  }});
              };
              var s=document.createElement('script'); s.src='https://www.youtube.com/iframe_api';
              s.onerror=function(){ post({type:'error',code:-1}); };
              document.head.appendChild(s);
              setInterval(status,250);
            })();
            </script></body></html>
            """
        }
    }

    private final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var coordinator: Coordinator?
        init(_ coordinator: Coordinator) { self.coordinator = coordinator }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            Task { @MainActor in coordinator?.received(body) }
        }
    }
}

extension Color {
    static let youtubeRed = Color(red: 1, green: 0x3d / 255, blue: 0x3d / 255)
    fileprivate static let watchBase = Color(red: 0x0b / 255, green: 0x0b / 255, blue: 0x0f / 255)
    fileprivate static let watchBar = Color(red: 0x17 / 255, green: 0x17 / 255, blue: 0x1d / 255)
    fileprivate static let watchInviteTop = Color(red: 0x1b / 255, green: 0x1b / 255, blue: 0x22 / 255)
}

extension WatchTogether {
    func togglePlaying() {
        guard let state else { return }
        update(playing: !state.playing, position: state.expectedPosition())
    }
}

enum WatchFormat {
    static func time(_ seconds: Double) -> String {
        guard seconds.isFinite, seconds >= 0 else { return "0:00" }
        let total = Int(seconds)
        let hours = total / 3600
        let minutes = (total % 3600) / 60
        let rest = total % 60
        return hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
    }
}

struct WatchTrack: Equatable {
    let title: String
    let artist: String
    let music: Bool

    private static let topicSuffix = " - Topic"
    private static let titleNoise =
        #"\s*[(\[](?:[^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|mv|hd|4k|remaster(?:ed)?)\b[^)\]]*)[)\]]"#

    init(title: String, author: String) {
        if author.hasSuffix(Self.topicSuffix) {
            let artist = String(author.dropLast(Self.topicSuffix.count))
            self.title = title
            self.artist = artist == "Release" ? "" : artist
            music = true
            return
        }
        let stripped = title.replacingOccurrences(of: Self.titleNoise, with: "", options: [.regularExpression, .caseInsensitive])
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let clean = stripped.isEmpty ? title : stripped
        let musicVideo = clean != title || author.hasSuffix("VEVO")
        if musicVideo, let match = clean.firstMatch(of: #/^(.+?)\s+[-–—]\s+(.+)$/#) {
            self.title = String(match.2)
            artist = String(match.1)
        } else {
            self.title = clean
            artist = author.replacingOccurrences(of: #"\s*VEVO$"#, with: "", options: .regularExpression)
        }
        music = false
    }
}

struct WatchSlotPreference {
    let anchor: Anchor<CGRect>
    let mini: Bool
}

struct WatchPlayerSlotKey: PreferenceKey {
    static let defaultValue: WatchSlotPreference? = nil

    static func reduce(value: inout WatchSlotPreference?, nextValue: () -> WatchSlotPreference?) {
        value = nextValue() ?? value
    }
}

private struct WatchPlayerSlot: View {
    var mini = false

    var body: some View {
        Color.black
            .anchorPreference(key: WatchPlayerSlotKey.self, value: .bounds) { WatchSlotPreference(anchor: $0, mini: mini) }
    }
}

struct WatchPlayerLayer: View {
    @ObservedObject var watch: WatchTogether
    let slot: WatchSlotPreference?
    @State private var failed = false

    var body: some View {
        GeometryReader { proxy in
            if let slot, let state = watch.state, watch.watchingVideoId == state.videoId {
                let rect = proxy[slot.anchor]
                let top = slot.mini ? 0 : WZ.Radius.md
                let bottom = slot.mini ? WatchMiniPlayer.radius : WZ.Radius.md
                YouTubeSyncPlayer(watch: watch, state: state, volume: watch.volume, onFailed: { failed = true })
                    .overlay {
                        if failed {
                            Text(String(localized: "call.watchTogether.videoUnplayable"))
                                .font(.wizard(WZ.FontSize.sm, .semibold))
                                .foregroundStyle(.white)
                                .multilineTextAlignment(.center)
                                .padding()
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(Color.black)
                        }
                    }
                    .frame(width: rect.width, height: rect.height)
                    .clipShape(UnevenRoundedRectangle(topLeadingRadius: top, bottomLeadingRadius: bottom,
                                                      bottomTrailingRadius: bottom, topTrailingRadius: top,
                                                      style: .continuous))
                    .position(x: rect.midX, y: rect.midY)
                    .onChange(of: state.videoId) { _, _ in failed = false }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

struct MarqueeText: View {
    let text: String
    var font: Font
    var color: Color

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
    @State private var textWidth: CGFloat = 0
    @State private var boxWidth: CGFloat = 0
    @State private var start = Date()

    private static let speed = 30.0
    private static let pause = 2.0
    private static let hold = 0.15
    private static let fade: CGFloat = 10

    var body: some View {
        let distance = max(0, textWidth - boxWidth)
        let scrolling = distance > 1 && !prefs.reducesMotion(systemSetting: systemReduceMotion)
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .frame(maxWidth: .infinity, alignment: .leading)
            .opacity(scrolling ? 0 : 1)
            .background(alignment: .leading) {
                Text(text)
                    .font(font)
                    .lineLimit(1)
                    .fixedSize()
                    .hidden()
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { textWidth = $0 }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { boxWidth = $0 }
            .overlay(alignment: .leading) {
                if scrolling {
                    TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
                        Text(text)
                            .font(font)
                            .foregroundStyle(color)
                            .lineLimit(1)
                            .fixedSize()
                            .offset(x: offset(at: context.date, distance: distance))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .mask {
                        let edge = boxWidth > 0 ? min(0.5, Self.fade / boxWidth) : 0
                        LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: edge),
                                               .init(color: .black, location: 1 - edge), .init(color: .clear, location: 1)],
                                       startPoint: .leading, endPoint: .trailing)
                    }
                }
            }
            .clipped()
            .onChange(of: text) { _, _ in start = Date() }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(text)
    }

    private func offset(at date: Date, distance: CGFloat) -> CGFloat {
        let leg = Double(distance) / Self.speed + Self.pause * 2
        let elapsed = max(0, date.timeIntervalSince(start)).truncatingRemainder(dividingBy: leg * 2)
        let phase = elapsed < leg ? elapsed / leg : 2 - elapsed / leg
        let progress = min(1, max(0, (phase - Self.hold) / (1 - Self.hold * 2)))
        return -distance * progress
    }
}

struct WatchEqualizer: View {
    let playing: Bool
    var height: CGFloat = 10
    var color: Color

    @EnvironmentObject private var prefs: AppPreferences
    @Environment(\.accessibilityReduceMotion) private var systemReduceMotion

    private static let still: [CGFloat] = [0.55, 1, 0.75]
    private static let period = 0.9

    var body: some View {
        let reduce = prefs.reducesMotion(systemSetting: systemReduceMotion)
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: !playing || reduce)) { context in
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(0..<3, id: \.self) { index in
                    RoundedRectangle(cornerRadius: 1)
                        .fill(color)
                        .frame(width: 3, height: height * scale(index, at: context.date, reduce: reduce))
                }
            }
            .frame(height: height, alignment: .bottom)
        }
        .accessibilityHidden(true)
    }

    private func scale(_ index: Int, at date: Date, reduce: Bool) -> CGFloat {
        guard playing else { return 0.3 }
        if reduce { return Self.still[index] }
        let t = (date.timeIntervalSinceReferenceDate + Double(index) * Self.period / 3)
            .truncatingRemainder(dividingBy: Self.period) / Self.period
        return 0.3 + 0.7 * (1 - cos(2 * .pi * t)) / 2
    }
}

private struct WatchBackdrop: View {
    let videoId: String

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Color.watchBase
                AsyncImage(url: WatchTogether.artworkURL(videoId)) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.clear
                }
                .frame(width: geo.size.width, height: geo.size.height)
                .scaleEffect(1.15)
                .blur(radius: 56, opaque: true)
                .saturation(1.5)
                .clipped()
                Color.black.opacity(0.5)
                LinearGradient(colors: [.black.opacity(0.2), .black.opacity(0.5)], startPoint: .top, endPoint: .bottom)
            }
        }
        .clipped()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct WatchRoundIcon: View {
    let icon: String
    var size: CGFloat = 30
    var iconSize: CGFloat = WZ.SizeIcon.sm
    var background: Color = .white.opacity(0.1)

    var body: some View {
        Image(icon)
            .font(.system(size: iconSize))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(background, in: Circle())
            .contentShape(Circle())
    }
}

private struct WatchLabelPill: View {
    var body: some View {
        HStack(spacing: WZ.Space.space3) {
            Image("ph-youtube-logo-fill")
                .font(.system(size: 14))
                .foregroundStyle(Color.youtubeRed)
            Text(String(localized: "call.watchTogether.name"))
                .lineLimit(1)
        }
        .font(.wizard(WZ.FontSize.xs, .bold))
        .foregroundStyle(.white)
        .padding(.horizontal, 10)
        .frame(height: 24)
        .background(.white.opacity(0.14), in: Capsule())
        .fixedSize()
        .accessibilityElement(children: .combine)
    }
}

private struct WatchViewersChip: View {
    let viewers: [String]
    let roomId: String

    @EnvironmentObject private var session: MatrixSession
    @State private var names: [String: String] = [:]

    var body: some View {
        if !viewers.isEmpty {
            Menu {
                ForEach(viewers, id: \.self) { userId in
                    Label(names[userId] ?? userId, image: "ph-eye-regular")
                }
            } label: {
                HStack(spacing: WZ.Space.space2) {
                    Image("ph-eye-bold").font(.system(size: 12))
                    Text(verbatim: "\(viewers.count)").monospacedDigit()
                }
                .font(.wizard(WZ.FontSize.xs, .bold))
                .foregroundStyle(.white)
                .padding(.horizontal, WZ.Space.space4)
                .frame(height: 24)
                .background(.white.opacity(0.14), in: Capsule())
                .fixedSize()
            }
            .id(viewers.map { names[$0] ?? $0 })
            .accessibilityLabel(L10n.format("call.streamViewers", viewers.count))
            .task(id: viewers) {
                for userId in viewers where names[userId] == nil {
                    names[userId] = await session.memberProfile(userId, in: roomId).name
                }
            }
        }
    }
}

struct WatchFocusedTile: View {
    @ObservedObject var watch: WatchTogether
    let room: RoomSummary

    var body: some View {
        if let state = watch.state {
            Group {
                if watch.watchingVideoId == state.videoId {
                    WatchStageView(watch: watch, state: state, room: room)
                } else {
                    WatchInviteCard(watch: watch, state: state, room: room, compact: false)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous))
        }
    }
}

struct WatchStageView: View {
    @ObservedObject var watch: WatchTogether
    let state: WatchState
    let room: RoomSummary

    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    @State private var info: YouTubeVideoInfo.Info?
    @State private var confirmStop = false

    static let minVideoWidth: CGFloat = 356
    static let sideWidth: CGFloat = 220
    private static let pad = WZ.Space.space4
    private static let gap = WZ.Space.space4
    private static let headerHeight: CGFloat = 30
    private static let titleHeight: CGFloat = 20
    private static let stripHeight: CGFloat = 40

    private static let minVideoHeight: CGFloat = 200
    private static let chrome = headerHeight + titleHeight + stripHeight + gap * 3 + pad * 2
    private static let sideMinWidth = minVideoWidth + sideWidth + gap + pad * 2

    private static func stackedWidth(_ size: CGSize) -> CGFloat {
        let inset = size.width - pad * 2 >= minVideoWidth ? pad : 0
        return max(0, min(size.width - inset * 2, (size.height - chrome) * 16 / 9))
    }

    static func fits(_ size: CGSize) -> Bool {
        stackedWidth(size) * 9 / 16 >= minVideoHeight
            || (size.width >= sideMinWidth && size.height >= minVideoHeight + pad * 2)
    }

    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            let stackedWidth = Self.stackedWidth(size)
            if stackedWidth * 9 / 16 >= Self.minVideoHeight || size.width < Self.sideMinWidth {
                stacked(width: stackedWidth)
            } else {
                side(size)
            }
        }
        .background { WatchBackdrop(videoId: state.videoId) }
        .task(id: state.videoId) {
            info = YouTubeVideoInfo.cachedInfo(state.videoId)
            if info == nil { info = await YouTubeVideoInfo.info(state.videoId) }
        }
        .alert(String(localized: "call.watchTogether.stopConfirm"), isPresented: $confirmStop) {
            Button(String(localized: "common.cancel"), role: .cancel) {}
            Button(String(localized: "call.watchTogether.stopForEveryone"), role: .destructive) { watch.stop() }
        } message: {
            Text(String(localized: "call.watchTogether.stopMessage"))
        }
    }

    private func stacked(width: CGFloat) -> some View {
        VStack(spacing: Self.gap) {
            header
                .padding(.horizontal, Self.pad)
            title
                .padding(.horizontal, Self.pad)
            Spacer(minLength: 0)
            video
                .frame(width: width, height: width * 9 / 16)
            WatchControlStrip(watch: watch, state: state, room: room, twoRows: false)
                .frame(width: width)
            Spacer(minLength: 0)
        }
        .padding(.vertical, Self.pad)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func side(_ size: CGSize) -> some View {
        let height = max(0, min(size.height - Self.pad * 2,
                                (size.width - Self.sideWidth - Self.gap - Self.pad * 2) * 9 / 16))
        return HStack(spacing: Self.gap) {
            video
                .frame(width: height * 16 / 9, height: height)
            VStack(alignment: .leading, spacing: Self.gap) {
                header
                title
                Spacer(minLength: 0)
                WatchControlStrip(watch: watch, state: state, room: room, twoRows: true)
            }
            .frame(maxWidth: .infinity, maxHeight: height)
        }
        .padding(Self.pad)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var video: some View {
        WatchPlayerSlot()
            .clipShape(RoundedRectangle(cornerRadius: WZ.Radius.md, style: .continuous))
            .shadow(color: .black.opacity(0.45), radius: 24, y: 16)
    }

    private var header: some View {
        HStack(spacing: WZ.Space.space4) {
            WatchLabelPill()
            WatchViewersChip(viewers: watch.viewers, roomId: room.id)
            Spacer(minLength: 0)
            Button { watch.queueOpen = true } label: {
                WatchRoundIcon(icon: "ph-queue-regular")
                    .overlay(alignment: .topTrailing) {
                        if !state.queue.isEmpty {
                            Text(verbatim: "\(state.queue.count)")
                                .font(.wizard(10, .bold))
                                .monospacedDigit()
                                .foregroundStyle(.white)
                                .padding(.horizontal, WZ.Space.space2)
                                .frame(minWidth: 16, minHeight: 16)
                                .background(theme.accent, in: Capsule())
                                .fixedSize()
                                .offset(x: 6, y: -4)
                        }
                    }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(String(localized: "call.watchTogether.queue.title"))
            .accessibilityValue(state.queue.isEmpty ? "" : "\(state.queue.count)")
            Menu {
                Button {
                    openURL(WatchTogether.watchURL(state.videoId, seconds: state.expectedPosition()))
                } label: {
                    Label(menu: String(localized: "call.watchTogether.openOnYouTube"), icon: "ph-arrow-square-out-regular")
                }
                Button { watch.watchingVideoId = nil } label: {
                    Label(menu: String(localized: "call.watchTogether.stopWatching"), icon: "ph-eye-slash-regular")
                }
                Button(role: .destructive) { confirmStop = true } label: {
                    Label(menu: String(localized: "call.watchTogether.stopForEveryone"), icon: "ph-stop-fill", destructive: true)
                }
            } label: {
                WatchRoundIcon(icon: "ph-dots-three-vertical-bold")
            }
            .menuOrder(.fixed)
            .tint(theme.textPrimary)
            .accessibilityLabel(String(localized: "common.moreOptions"))
        }
        .frame(height: Self.headerHeight)
    }

    private var title: some View {
        MarqueeText(text: info?.title ?? "", font: .wizard(WZ.FontSize.sm, .semibold), color: .white)
            .frame(height: Self.titleHeight)
    }
}

private struct WatchControlStrip: View {
    @ObservedObject var watch: WatchTogether
    let state: WatchState
    let room: RoomSummary
    let twoRows: Bool

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @State private var waitingName: String?
    @State private var showVolume = false

    private static let restartAfter = 3.0

    private var waitingFor: String? {
        guard let waitingFor = state.waitingFor, waitingFor != watch.ownUserId else { return nil }
        return waitingFor
    }

    var body: some View {
        Group {
            if twoRows {
                VStack(spacing: WZ.Space.space2) {
                    HStack(spacing: WZ.Space.space3) {
                        previousButton
                        playButton
                        nextButton
                        Spacer(minLength: 0)
                        muteButton
                    }
                    WatchSeek(watch: watch, state: state, showTime: true)
                        .frame(height: 32)
                    if let waitingFor { waiting(waitingFor) }
                }
                .padding(WZ.Space.space3)
                .background { stripBackground(RoundedRectangle(cornerRadius: WZ.Radius.xl, style: .continuous)) }
            } else {
                HStack(spacing: WZ.Space.space3) {
                    previousButton
                    playButton
                    nextButton
                    WatchSeek(watch: watch, state: state, showTime: waitingFor == nil)
                        .padding(.leading, WZ.Space.space3)
                    if let waitingFor {
                        waiting(waitingFor)
                            .frame(maxWidth: 140, alignment: .leading)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    muteButton
                }
                .padding(.horizontal, WZ.Space.space3)
                .frame(height: 40)
                .background { stripBackground(Capsule()) }
            }
        }
        .foregroundStyle(.white)
        .task(id: state.waitingFor) {
            guard let waitingFor = state.waitingFor else { return }
            waitingName = await session.memberProfile(waitingFor, in: room.id).name
        }
    }

    private func stripBackground<S: InsettableShape>(_ shape: S) -> some View {
        shape
            .fill(.black.opacity(0.32))
            .background(.ultraThinMaterial, in: shape)
            .environment(\.colorScheme, .dark)
            .overlay { shape.strokeBorder(.white.opacity(0.08), lineWidth: 1) }
    }

    private func waiting(_ userId: String) -> some View {
        Text(L10n.format("call.watchTogether.waitingFor", waitingName ?? userId))
            .font(.wizard(WZ.FontSize.xs))
            .foregroundStyle(.white.opacity(0.75))
            .lineLimit(1)
            .truncationMode(.tail)
    }

    private var previousButton: some View {
        controlButton("ph-skip-back-fill", label: "call.watchTogether.previous") {
            guard let current = watch.state else { return }
            if current.expectedPosition() > Self.restartAfter || current.history.isEmpty {
                watch.update(playing: current.playing, position: 0, waitingFor: current.waitingFor)
            } else if let previous = current.history.first {
                watch.playNow(previous)
            }
        }
    }

    private var playButton: some View {
        Button { watch.togglePlaying() } label: {
            Image(state.playing ? "ph-pause-fill" : "ph-play-fill")
                .font(.system(size: WZ.SizeIcon.sm))
                .foregroundStyle(Color.black)
                .frame(width: 32, height: 32)
                .background(.white, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: state.playing ? "call.watchTogether.pause" : "call.watchTogether.play"))
    }

    private var nextButton: some View {
        controlButton("ph-skip-forward-fill", label: "call.watchTogether.next") { watch.skip() }
            .disabled(state.queue.isEmpty)
            .opacity(state.queue.isEmpty ? 0.35 : 1)
    }

    private var muteButton: some View {
        controlButton(watch.volume > 0 ? "ph-speaker-high-regular" : "ph-speaker-x-regular",
                      label: "call.watchTogether.volume") {
            showVolume = true
        }
        .popover(isPresented: $showVolume, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: WZ.Space.space3) {
                Text(String(localized: "call.watchTogether.volume"))
                    .font(.wizard(WZ.FontSize.md, .semibold))
                    .foregroundStyle(theme.textPrimary)
                HStack(spacing: WZ.Space.space3) {
                    Image("ph-speaker-none-regular").foregroundStyle(theme.textMuted)
                    Slider(value: $watch.volume, in: 0...1)
                        .tint(theme.accent)
                        .accessibilityLabel(String(localized: "call.watchTogether.volume"))
                    Image("ph-speaker-high-regular").foregroundStyle(theme.textMuted)
                }
            }
            .padding(WZ.Space.space5)
            .frame(width: 260)
            .presentationCompactAdaptation(.popover)
        }
    }

    private func controlButton(_ icon: String, label: String.LocalizationValue,
                               action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: 18))
                .foregroundStyle(.white)
                .frame(width: 32, height: 32)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: label))
    }
}

private struct WatchSeek: View {
    @ObservedObject var watch: WatchTogether
    let state: WatchState
    let showTime: Bool
    @State private var drag: Double?

    var body: some View {
        TimelineView(.animation(minimumInterval: 0.25, paused: !state.playing || drag != nil)) { _ in
            let duration = watch.duration
            let known = duration > 0
            let live = state.expectedPosition()
            let position = drag ?? (known ? min(live, duration) : live)
            HStack(spacing: WZ.Space.space3) {
                Slider(value: Binding(get: { known ? position : 0 }, set: { drag = $0 }),
                       in: 0...(known ? duration : 1)) { editing in
                    if !editing { commit() }
                }
                .disabled(!known)
                .tint(.white)
                .frame(minWidth: 60)
                .accessibilityLabel(String(localized: "call.watchTogether.seek"))
                .accessibilityValue("\(WatchFormat.time(position)) / \(WatchFormat.time(duration))")
                if showTime {
                    HStack(spacing: 0) {
                        Text(verbatim: WatchFormat.time(position))
                        if known {
                            Text(verbatim: " / \(WatchFormat.time(duration))")
                                .foregroundStyle(.white.opacity(0.6))
                        }
                    }
                    .font(.wizard(WZ.FontSize.xs).monospacedDigit())
                    .foregroundStyle(.white)
                    .lineLimit(1)
                    .fixedSize()
                    .accessibilityHidden(true)
                }
            }
        }
    }

    private func commit() {
        guard let drag else { return }
        if let current = watch.state {
            watch.update(playing: current.playing, position: drag, waitingFor: current.waitingFor)
        }
        self.drag = nil
    }
}

struct WatchInviteCard: View {
    @ObservedObject var watch: WatchTogether
    let state: WatchState
    let room: RoomSummary
    let compact: Bool

    @EnvironmentObject private var session: MatrixSession
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    @State private var starterName: String?

    var body: some View {
        ZStack {
            LinearGradient(colors: [.watchInviteTop, .watchBase], startPoint: .topLeading, endPoint: .bottomTrailing)
            VStack(spacing: compact ? WZ.Space.space4 : WZ.Space.space5) {
                Image("ph-youtube-logo-fill")
                    .font(.system(size: compact ? 28 : 44))
                    .foregroundStyle(Color.youtubeRed)
                    .accessibilityHidden(true)
                if !compact {
                    Text(L10n.format("call.watchTogether.startedVideo", starterName ?? state.startedBy))
                        .font(.wizard(WZ.FontSize.md, .semibold))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                    if !watch.consent {
                        Text(String(localized: "call.watchTogether.consentNote"))
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(.white.opacity(0.72))
                            .multilineTextAlignment(.center)
                    }
                }
                Button {
                    watch.consent = true
                    watch.watchingVideoId = state.videoId
                } label: {
                    Text(String(localized: "call.watchTogether.name"))
                        .font(.wizard(compact ? WZ.FontSize.sm : WZ.FontSize.md, .semibold))
                        .foregroundStyle(theme.textOnAccent)
                        .padding(.horizontal, compact ? WZ.Space.space5 : WZ.Space.space6)
                        .padding(.vertical, compact ? WZ.Space.space3 : WZ.Space.space4)
                        .background(theme.accent, in: Capsule())
                }
                .buttonStyle(.plain)
                if !compact {
                    Button {
                        openURL(WatchTogether.watchURL(state.videoId, seconds: state.expectedPosition()))
                    } label: {
                        Label(String(localized: "call.watchTogether.openOnYouTube"), image: "ph-arrow-square-out-regular")
                            .font(.wizard(WZ.FontSize.sm))
                            .foregroundStyle(.white.opacity(0.72))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(compact ? WZ.Space.space5 : WZ.Space.space8)
        }
        .overlay(alignment: .topLeading) {
            if !compact {
                WatchViewersChip(viewers: watch.viewers, roomId: room.id)
                    .padding(WZ.Space.space4)
            }
        }
        .overlay(alignment: .topTrailing) {
            if !compact {
                Button { watch.inviteHidden = true } label: {
                    WatchRoundIcon(icon: "ph-minus-bold", size: 26, iconSize: 14, background: .white.opacity(0.12))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "call.watchTogether.hide"))
                .padding(WZ.Space.space4)
            }
        }
        .task(id: state.startedBy) {
            starterName = await session.memberProfile(state.startedBy, in: room.id).name
        }
    }
}

struct WatchMiniPlayer: View {
    static let videoSize = CGSize(width: 356, height: 200)
    static let barHeight: CGFloat = 30
    static let radius = WZ.Radius.lg
    static var size: CGSize { CGSize(width: videoSize.width, height: videoSize.height + barHeight) }

    @ObservedObject var watch: WatchTogether
    let room: RoomSummary
    let onFocus: () -> Void
    @State private var info: YouTubeVideoInfo.Info?

    var body: some View {
        if let state = watch.state {
            let watching = watch.watchingVideoId == state.videoId
            VStack(spacing: 0) {
                HStack(spacing: WZ.Space.space4) {
                    Image("ph-youtube-logo-fill")
                        .font(.system(size: 14))
                        .foregroundStyle(Color.youtubeRed)
                        .accessibilityHidden(true)
                    MarqueeText(text: info?.title ?? "", font: .wizard(WZ.FontSize.sm, .semibold), color: .white)
                    if watching {
                        barButton(state.playing ? "ph-pause-fill" : "ph-play-fill",
                                  label: state.playing ? "call.watchTogether.pause" : "call.watchTogether.play") {
                            watch.togglePlaying()
                        }
                    } else {
                        barButton("ph-minus-bold", label: "call.watchTogether.hide") { watch.inviteHidden = true }
                    }
                    barButton("ph-arrows-out-simple-bold", label: "call.watchTogether.focus", action: onFocus)
                }
                .padding(.horizontal, 10)
                .frame(height: Self.barHeight)
                .background(Color.watchBar)
                Group {
                    if watching {
                        WatchPlayerSlot(mini: true)
                    } else {
                        WatchInviteCard(watch: watch, state: state, room: room, compact: true)
                    }
                }
                .frame(width: Self.videoSize.width, height: Self.videoSize.height)
            }
            .background(Color.watchBase)
            .task(id: state.videoId) {
                info = YouTubeVideoInfo.cachedInfo(state.videoId)
                if info == nil { info = await YouTubeVideoInfo.info(state.videoId) }
            }
        }
    }

    private func barButton(_ icon: String, label: String.LocalizationValue, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(icon)
                .font(.system(size: 12))
                .foregroundStyle(.white)
                .frame(width: 22, height: 22)
                .frame(width: 30, height: Self.barHeight)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(String(localized: label))
    }
}

struct WatchTogetherStartSheet: View {
    let watch: WatchTogether
    var onStart: () -> Void = {}
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @State private var link = ""
    @State private var error: String?
    @State private var loading = false

    var body: some View {
        NavigationStack {
            ThemedForm {
                Section {
                    TextField("https://www.youtube.com/watch?v=...", text: $link)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit { Task { await start() } }
                        .onChange(of: link) { _, _ in error = nil }
                    if UIPasteboard.general.hasURLs || UIPasteboard.general.hasStrings {
                        Button { link = UIPasteboard.general.string ?? link } label: {
                            Label(String(localized: "call.watchTogether.pasteLink"), image: "ph-clipboard-text-regular")
                        }
                    }
                } header: {
                    Text(String(localized: "call.watchTogether.linkLabel"))
                } footer: {
                    if let error {
                        Text(error).foregroundStyle(theme.error)
                    } else {
                        Text(String(localized: "call.watchTogether.joinNote"))
                    }
                }
            }
            .tint(theme.control)
            .navigationTitle(String(localized: "call.watchTogether.name"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "common.cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if loading {
                        ProgressView()
                    } else {
                        Button(String(localized: "call.watchTogether.start")) { Task { await start() } }
                            .disabled(link.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
        .presentationDetents([.medium])
    }

    private func start() async {
        guard !loading else { return }
        guard let parsed = WatchTogether.parseLink(link) else {
            error = String(localized: "call.watchTogether.invalidLink")
            return
        }
        guard let listId = parsed.listId else {
            if let videoId = parsed.videoId { begin([videoId]) }
            return
        }
        loading = true
        defer { loading = false }
        do {
            begin(try await YouTubePlaylistLoader.videoIds(listId: listId, startingAt: parsed.videoId))
        } catch {
            if let videoId = parsed.videoId {
                begin([videoId])
            } else {
                self.error = String(localized: "call.watchTogether.queue.playlistFailed")
            }
        }
    }

    private func begin(_ videoIds: [String]) {
        guard !videoIds.isEmpty else { return }
        watch.start(videoIds: Array(videoIds.prefix(WatchTogether.queueLimit + 1)))
        onStart()
        dismiss()
    }
}

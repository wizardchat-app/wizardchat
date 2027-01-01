import AVFoundation
import LiveKit
import UIKit
import UserNotifications
import WizardChatCore

struct CallParticipantInfo: Identifiable, Equatable {
    var id: String { identity }
    let identity: String
    let userId: String
    let deviceId: String
    let isLocal: Bool
    var isOwnOtherDevice = false
    var connected = false
    var speaking = false
    var micMuted = true
    var cameraTrack: VideoTrack?
    var screenTrack: VideoTrack?
    var screenShared = false
    var screenAudio = false
    var watchingScreen = false
    var handRaised = false
    var reaction: String?
    var soundboard: SoundboardFlash?
    var volume: Double = 1
    var streamVolume: Double = 1
    var locallyMuted = false
    var screenWatchers: [String] = []

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.identity == rhs.identity && lhs.connected == rhs.connected && lhs.speaking == rhs.speaking
            && lhs.micMuted == rhs.micMuted && lhs.cameraTrack === rhs.cameraTrack
            && lhs.screenTrack === rhs.screenTrack && lhs.screenShared == rhs.screenShared
            && lhs.screenAudio == rhs.screenAudio && lhs.streamVolume == rhs.streamVolume
            && lhs.watchingScreen == rhs.watchingScreen && lhs.handRaised == rhs.handRaised
            && lhs.reaction == rhs.reaction && lhs.soundboard == rhs.soundboard && lhs.volume == rhs.volume && lhs.locallyMuted == rhs.locallyMuted
            && lhs.screenWatchers == rhs.screenWatchers
    }
}

@MainActor
final class CallManager: NSObject, ObservableObject {
    enum State: Equatable { case idle, joining, joined, failed(String) }

    private static let reactionVisibleSeconds = 3.0
    private static let remoteRetryDelay = Duration.seconds(2)
    private static let leaveWait = Duration.seconds(5)
    private static let staleMemberSeconds = 20.0
    private static let aloneGrace = Duration.seconds(10)
    private static let aloneCountdownSeconds = 60.0

    @Published private(set) var state = State.idle {
        // Calls keep the screen on
        didSet {
            UIApplication.shared.isIdleTimerDisabled = state == .joining || state == .joined
            updateAlone()
            if !isInCall, oldValue == .joining || oldValue == .joined {
                Task { await BackgroundSync.use("call-ended") {} }
            }
        }
    }
    @Published private(set) var room: RoomSummary? { didSet { updateAlone() } }
    @Published private(set) var participants: [CallParticipantInfo] = [] { didSet { updateAlone() } }
    @Published private(set) var aloneDeadline: Date?
    private var aloneTimer: Task<Void, Never>?
    private var hadOthers = false
    private var stayingAlone = false
    @Published private(set) var cameraOn = false
    @Published private(set) var screenSharing = false
    @Published var showOwnScreen = false
    @Published private(set) var handRaised = false
    @Published private(set) var soundboardAllowed = true
    @Published private(set) var status = CallStatus.joiningMedia { didSet { updateAlone() } }
    var reconnecting: Bool { status == .reconnecting }
    @Published private(set) var watch: WatchTogether?

    enum RingState: Equatable { case ringing, declined, unanswered }
    @Published private(set) var ring: RingState? { didSet { updateAlone() } }
    @Published private(set) var incoming: RingingCall?
    @Published private(set) var incomingCallId: UUID?
    private var ringAccount: String?
    private var handledRings: [String] = []
    private let callKit = CallKitController()
    private var callId: UUID?
    private var callIsOutgoing = false
    private weak var appSession: MatrixSession?
    @Published var showCallScreen = false
    /// A failed DM or group call; voice rooms show their failure in the lobby
    @Published var alert: String?
    /// The last failure was the homeserver having no call server, so picking one can help
    @Published private(set) var failureNeedsCallServer = false
    static let matrixOrgCallServer = "https://livekit-jwt.call.matrix.org"
    private var ringback: CallSounds.Loop?
    private var ringtone: CallSounds.Loop?
    private var onMissedCall: ((IncomingCall) -> Void)?
    private var attempt = 0
    private var joinInFlight = false
    private var publisherTask: Task<LiveKit.Room?, Never>?
    private var pendingLeave: Task<Void, Never>?
    private var unconnectedSince: [String: Date] = [:]
    private var knownOthers: Set<String> = []
    private let liveActivity = CallLiveActivityController()
    private var displayNames: [String: String] = [:]
    @Published var micMuted: Bool { didSet { UserDefaults.standard.set(micMuted, forKey: "voice.micMuted") } }
    @Published var deafened: Bool { didSet { UserDefaults.standard.set(deafened, forKey: "voice.deafened") } }
    @Published private(set) var talking = false
    var pushToTalk: Bool { UserDefaults.standard.bool(forKey: "pushToTalk") }
    private var micTesting = false
    private var micTask: Task<Void, Never>?
    private var micEnabled: Bool { !micTesting && (pushToTalk ? talking && !deafened : !micMuted && !deafened) }
    private var micPublished: Bool { pushToTalk ? !micTesting && !deafened : micEnabled }
    private var outputVolume: Double { UserDefaults.standard.object(forKey: "voice.outputVolume") as? Double ?? 1 }
    private var cameraOptions: CameraCaptureOptions {
        let back = UserDefaults.standard.string(forKey: "voice.cameraPosition") == "back"
        return CameraCaptureOptions(position: back ? .back : .front, dimensions: .h720_169, fps: 30)
    }

    func flipCamera() {
        guard let track = publisher?.localParticipant.firstCameraVideoTrack as? LocalVideoTrack,
              let capturer = track.capturer as? CameraCapturer else { return }
        Task {
            do {
                try await capturer.switchCameraPosition()
                UserDefaults.standard.set(capturer.position == .back ? "back" : "front", forKey: "voice.cameraPosition")
            } catch {
                NSLog("WZCALL switching the camera: %@", String(describing: error))
            }
        }
    }

    private var session: CallSession?
    private var run: Subscription?
    private var incomingWatch: Subscription?
    private var members: [CallMember] = []
    private var mutedBeforeDeafen = false
    private var client: WizardClient?
    private var keyProvider: BaseKeyProvider?
    private var connections: [String: LiveKit.Room] = [:]
    private var sfuRooms: [String: String] = [:]
    private var pendingServices: Set<String> = []
    private var refreshTimer: Timer?
    private var userVolumes: [String: Double] = [:]
    private var streamVolumes: [String: Double] = [:]
    private var mutedUsers: Set<String> = []
    private var appliedVolumes: [String: Double] = [:]
    private var reactions: [String: String] = [:]
    private(set) var soundboard: Soundboard?
    private var soundboardPlaying: [String: SoundboardFlash] = [:]
    private var soundboardKey = 0
    private var raisedHands: Set<String> = []
    private static let streamWatchTopic = "org.wizardchat.stream-watch"
    private static let senderKey = "sender"
    private var watchedScreens: Set<String> = []
    private var screenSharers: [String: RemoteParticipant] = [:]
    private var streamWatchers: Set<String> = []
    private var requestedSubscriptions: [ObjectIdentifier: Bool] = [:]

    override init() {
        micMuted = UserDefaults.standard.bool(forKey: "voice.micMuted")
        deafened = UserDefaults.standard.bool(forKey: "voice.deafened")
        super.init()
        CallActivityActions.toggleMic = { [weak self] in self?.toggleMic() }
        CallActivityActions.toggleDeafen = { [weak self] in self?.toggleDeafen() }
        CallActivityActions.leave = { [weak self] in self?.leave() }
        callKit.onAnswer = { [weak self] id in self?.answerFromSystem(id) }
        callKit.onEnd = { [weak self] id in self?.endFromSystem(id) }
        callKit.onMute = { [weak self] id, muted in self?.muteFromSystem(id, muted) }
        liveActivity.end()
    }

    var isInCall: Bool { state == .joining || state == .joined }
    func isInCall(roomId: String) -> Bool { isInCall && room?.id == roomId }

    func join(_ room: RoomSummary, session app: MatrixSession, intent: String? = nil, ring: Bool = false,
              answering answeredId: UUID? = nil) async {
        if isInCall(roomId: room.id) || joinInFlight { return }
        joinInFlight = true
        defer { joinInFlight = false }
        if incoming?.roomId == room.id { dismissIncoming() }
        if isInCall { await leaveAndWait(reason: "switch") }
        if let pendingLeave {
            let wait = Task { try? await Task.sleep(for: Self.leaveWait) }
            await withTaskGroup(of: Void.self) { group in
                group.addTask { await pendingLeave.value }
                group.addTask { await wait.value }
                await group.next()
                group.cancelAll()
            }
            wait.cancel()
        }
        alert = nil
        if case .failed = state { state = .idle }
        attempt += 1
        let current = attempt
        guard await AVAudioApplication.requestRecordPermission() else {
            await fail(String(localized: "call.micPermission"), room: room)
            return
        }
        guard attempt == current, let client = app.client else { return }
        self.room = room
        self.client = client
        appSession = app
        showOwnScreen = false
        status = .joiningMedia
        state = .joining
        if let answeredId {
            callId = answeredId
            callIsOutgoing = false
        } else {
            let id = UUID()
            callId = id
            callIsOutgoing = true
            callKit.start(id, name: room.displayName, video: intent == "video")
        }
        do {
            let callServer = Self.callServer(for: client.userId)
            if callServer == nil, try await client.rtcServiceUrl() == nil { throw JoinFailure.noSfu }
            guard attempt == current else { return }
            let session = try await client.joinCall(roomId: room.id, video: intent == "video", ring: ring, serviceUrl: callServer)
            guard attempt == current else {
                try? await session.leave()
                return
            }
            self.session = session
            log("client", "ios \(UIDevice.current.model) \(UIDevice.current.systemVersion)")
            // The ringback waits for LiveKit's audio session, but the state is set now so an
            // early decline or answer isn't missed
            if session.rang { self.ring = .ringing }
            if try await session.encrypted() {
                keyProvider = BaseKeyProvider(options: KeyProviderOptions(
                    sharedKey: false, ratchetWindowSize: 10, keyRingSize: 256, keyDerivationAlgorithm: .hkdf))
            }
            guard attempt == current else { return }
            run = session.run { [weak self] event in
                MainActor.assumeIsolated { self?.handle(event) }
            }
            guard await connectPublisher() != nil, attempt == current else { return }
            state = .joined
            if let callId, callIsOutgoing { callKit.connected(callId) }
            watch = WatchTogether(
                ownUserId: client.userId ?? "",
                send: { [weak self] message in self?.sendData(message, topic: WatchTogether.topic) },
                participants: { [weak self] in
                    (self?.participants ?? []).filter(\.connected).map { ($0.identity, $0.userId, $0.isLocal) }
                })
            soundboard = Soundboard(client: client)
            Task { await refreshSoundboardAllowed() }
            if pushToTalk { micMuted = false }
            CallSounds.play("call_join")
            if self.ring == .ringing { ringback = CallSounds.loop("ringback") }
            liveActivity.start(roomName: room.displayName, isDirect: room.isDirect, state: activityState)
            if intent == "video" { toggleCamera() }
            syncRemoteConnections()
            startRefreshing()
        } catch {
            guard attempt == current else { return }
            switch error {
            case is CancellationError: await fail(nil, room: room)
            case JoinFailure.noSfu: await fail(String(localized: "call.noSfuBackup"), room: room, noCallServer: true)
            default: await fail(L10n.format("call.failed", error.localizedDescription), room: room)
            }
        }
    }

    private enum JoinFailure: Error { case noSfu }

    /// The LiveKit service this account picked over its homeserver's
    static func callServer(for userId: String?) -> String? {
        userId.flatMap { UserDefaults.standard.string(forKey: "voice.callServer.\($0)") }
    }

    static func setCallServer(_ url: String?, for userId: String?) {
        guard let userId else { return }
        UserDefaults.standard.set(url, forKey: "voice.callServer.\(userId)")
    }

    func leave(reason: String = "hangup") {
        Task { await leaveAndWait(reason: reason) }
    }

    private func leaveAndWait(reason: String) async {
        attempt += 1
        if state == .joined { CallSounds.play("call_leave") }
        let session = session
        log("leave", reason)
        await tearDown()
        try? await session?.leave()
        state = .idle
        room = nil
    }

    private func log(_ event: String, _ detail: String = "") {
        guard let session else {
            NSLog("WZCALL %@ %@", event, detail)
            return
        }
        Task { try? await session.log(event: event, detail: detail) }
    }

    private func connectPublisher() async -> LiveKit.Room? {
        if let publisherTask { return await publisherTask.value }
        guard let session else { return nil }
        let task = Task { [weak self] () -> LiveKit.Room? in
            var backoff = 1.0
            var tries = 0
            while let self, !Task.isCancelled, self.session === session {
                tries += 1
                let started = Date()
                do {
                    let publisher = try await self.connect(service: session.serviceUrl, publisher: true)
                    self.log("media.connect", "ok attempt=\(tries) \(Int(Date().timeIntervalSince(started) * 1000))ms")
                    _ = try? await session.reportMedia(state: .connected)
                    Self.applyPreferredInput()
                    do {
                        _ = try await publisher.localParticipant.setMicrophone(enabled: self.micPublished)
                    } catch {
                        self.log("mic", "failed: \(error)")
                    }
                    AudioManager.shared.isMicrophoneMuted = self.pushToTalk && !self.micEnabled
                    if self.cameraOn {
                        _ = try? await publisher.localParticipant.setCamera(enabled: true, captureOptions: self.cameraOptions)
                    }
                    return publisher
                } catch is CancellationError {
                    return nil
                } catch {
                    self.log("media.connect", "failed attempt=\(tries), retry in \(Int(backoff * 1000))ms: \(error)")
                }
                _ = try? await session.reportMedia(state: .reconnecting)
                try? await Task.sleep(for: .seconds(backoff))
                backoff = min(backoff * 2, 10)
            }
            return nil
        }
        publisherTask = task
        let publisher = await task.value
        if publisherTask == task { publisherTask = nil }
        return publisher
    }

    private func reconnect() {
        guard publisherTask == nil, state == .joined else { return }
        Task {
            if await connectPublisher() != nil {
                syncRemoteConnections()
                refresh()
            }
        }
    }

    /// Ends the call; `message` nil means it was cancelled and ends quietly
    private func fail(_ message: String?, room failedRoom: RoomSummary?, leave: Bool = true, noCallServer: Bool = false) async {
        attempt += 1
        let session = session
        let wasShowingScreen = showCallScreen
        if let message { log("failed", message) }
        await tearDown()
        if leave, let session {
            let leaving = Task { _ = try? await session.leave() }
            pendingLeave = leaving
            await leaving.value
        }
        room = nil
        guard let message else {
            state = .idle
            return
        }
        failureNeedsCallServer = noCallServer
        state = .failed(message)
        guard failedRoom?.isVoice != true else { return }
        // The call screen is still animating away; an alert presented now would be dropped
        if wasShowingScreen { try? await Task.sleep(for: .milliseconds(600)) }
        if case .failed(message) = state { alert = message }
    }

    private func tearDown() async {
        micTask = nil
        AudioManager.shared.isMicrophoneMuted = false
        AudioManager.shared.isSpeakerOutputPreferred = true
        if let id = callId {
            callId = nil
            callKit.end(id)
        }
        publisherTask?.cancel()
        publisherTask = nil
        unconnectedSince = [:]
        liveActivity.end()
        displayNames = [:]
        stopRinging()
        ring = nil
        showCallScreen = false
        knownOthers = []
        watch?.close()
        watch = nil
        soundboard?.stop()
        soundboard = nil
        soundboardPlaying = [:]
        refreshTimer?.invalidate()
        refreshTimer = nil
        run?.cancel()
        run = nil
        let rooms = Dictionary(connections.values.map { (ObjectIdentifier($0), $0) }, uniquingKeysWith: { a, _ in a }).values
        connections = [:]
        sfuRooms = [:]
        pendingServices = []
        for connection in rooms { await connection.disconnect() }
        session = nil
        members = []
        client = nil
        keyProvider = nil
        participants = []
        reactions = [:]
        raisedHands = []
        watchedScreens = []
        screenSharers = [:]
        streamWatchers = []
        requestedSubscriptions = [:]
        handRaised = false
        cameraOn = false
        screenSharing = false
        status = .joiningMedia
        appliedVolumes = [:]
    }

    private func handle(_ event: CallEvent) {
        switch event {
        case .members(let update):
            membersChanged(update.members)
        case .key(let key):
            guard let data = Data(base64Encoded: key.key) else { return }
            for identity in [key.identity, key.sfu_identity] {
                keyProvider?.setKey(keyData: data, participantId: identity, index: Int32(key.index))
            }
        case .declined:
            if ring == .ringing { endRinging(.declined) }
        case .unanswered:
            if ring == .ringing { endRinging(.unanswered) }
        case .reaction(let reaction):
            show(reaction: reaction.emoji, for: reaction.identity)
        case .handRaised(let hand):
            if hand.raised { raisedHands.insert(hand.identity) } else { raisedHands.remove(hand.identity) }
            refresh()
        case .error(let error):
            NSLog("WZCALL %@", error.message)
            if error.fatal {
                let message = switch error.kind {
                case .timeout: String(localized: "call.joinTimeout")
                case .disconnected: String(localized: "call.disconnected")
                case .replaced: String(localized: "call.replaced")
                case .removed: String(localized: "call.removed")
                case .membership: L10n.format("call.failed", error.message)
                }
                Task { await fail(message, room: room, leave: false) }
            }
        case .status(let update):
            status = update.status
        }
    }

    private func membersChanged(_ members: [CallMember]) {
        self.members = members
        guard let client else { return }
        for userId in Set(members.map(\.userId)) where displayNames[userId] == nil {
            displayNames[userId] = TimelineModel.localpart(userId)
            Task {
                if let name = try? await client.userProfile(userId: userId).displayName { self.displayNames[userId] = name }
            }
        }
        let others = Set(members.filter { $0.userId != client.userId }.map(\.userId))
        if state == .joined {
            if !others.subtracting(knownOthers).isEmpty { CallSounds.play("call_join") }
            else if !knownOthers.subtracting(others).isEmpty { CallSounds.play("call_leave") }
        }
        knownOthers = others
        if !others.isEmpty, ring == .ringing {
            stopRinging()
            ring = nil
        }
        syncRemoteConnections()
        refresh()
    }

    @discardableResult
    private func connect(service: String, publisher: Bool) async throws -> LiveKit.Room {
        guard let session else { throw CancellationError() }
        let sfu = try await session.sfuConfig(serviceUrl: service, publisher: publisher)
        guard self.session === session else { throw CancellationError() }
        // Two service URLs can lead to the same SFU; keep it under both so neither asks for tokens again
        let sfuRoom = "\(sfu.url)|\(sfu.alias)"
        if let same = connections.first(where: { sfuRooms[$0.key] == sfuRoom })?.value {
            connections[service] = same
            sfuRooms[service] = sfuRoom
            return same
        }
        let options = RoomOptions(
            defaultCameraCaptureOptions: cameraOptions,
            defaultScreenShareCaptureOptions: ScreenShareCaptureOptions(dimensions: .h1080_169, fps: 30),
            defaultAudioCaptureOptions: AudioCaptureOptions(echoCancellation: true, autoGainControl: true,
                                                            noiseSuppression: NoiseFilterMode.current == .standard),
            // VP8 is encoded in software on iPhone, so keep the resolution and give it enough
            // bitrate instead of letting WebRTC scale it down under load
            defaultVideoPublishOptions: VideoPublishOptions(encoding: VideoEncoding(maxBitrate: 2_500_000, maxFps: 30),
                                                            simulcastLayers: [.presetH180_169, .presetH360_169],
                                                            preferredCodec: .vp8,
                                                            degradationPreference: .maintainResolution),
            // No RED (redundant audio): browsers can't decrypt RED-wrapped frames
            defaultAudioPublishOptions: AudioPublishOptions(dtx: true, red: false),
            adaptiveStream: true,
            dynacast: true,
            encryptionOptions: keyProvider.map { EncryptionOptions(keyProvider: $0) })
        if publisher { NoiseFilter.apply() }
        let livekit = LiveKit.Room(delegate: self, roomOptions: options)
        do {
            // Screen shares are only subscribed once you choose to watch them, like on the web
            try await livekit.connect(url: sfu.url, token: sfu.jwt, connectOptions: ConnectOptions(autoSubscribe: false))
        } catch {
            await livekit.disconnect()
            throw error
        }
        guard self.session === session else {
            await livekit.disconnect()
            throw CancellationError()
        }
        connections[service] = livekit
        sfuRooms[service] = sfuRoom
        return livekit
    }

    private func syncRemoteConnections() {
        guard let session, state == .joined else { return }
        let own = session.serviceUrl
        let wanted = Set(members.compactMap(\.serviceUrl).filter { $0 != own })
        for service in wanted where connections[service] == nil && !pendingServices.contains(service) {
            pendingServices.insert(service)
            Task {
                do { try await connect(service: service, publisher: false) } catch {
                    NSLog("WZCALL could not connect to %@: %@", service, String(describing: error))
                }
                pendingServices.remove(service)
            }
        }
        for (service, connection) in connections where service != own && !wanted.contains(service) {
            connections[service] = nil
            if !connections.values.contains(where: { $0 === connection }) {
                Task { await connection.disconnect() }
            }
        }
    }

    private func remoteDisconnected(_ connection: LiveKit.Room) {
        let services = connections.filter { $0.value === connection }.map(\.key)
        guard !services.isEmpty else { return }
        for service in services { connections[service] = nil }
        let session = session
        Task {
            try? await Task.sleep(for: Self.remoteRetryDelay)
            guard self.session === session else { return }
            syncRemoteConnections()
        }
    }

    private var publisher: LiveKit.Room? { session.flatMap { connections[$0.serviceUrl] } }

    private func sendData(_ message: [String: Any], topic: String) {
        guard let publisher else { return }
        // LiveKit loses the sender of encrypted data, so messages name it themselves
        var message = message
        if let session { message[Self.senderKey] = session.identity }
        guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        Task {
            do {
                try await publisher.localParticipant.publish(data: data, options: DataPublishOptions(topic: topic, reliable: true))
            } catch {
                NSLog("WZCALL data: %@", String(describing: error))
            }
        }
    }

    /// Unmuting while deafened also undeafens you (you can't talk without hearing)
    func toggleMic() {
        if deafened {
            deafened = false
            micMuted = false
        } else {
            micMuted.toggle()
        }
        if let callId { callKit.setMuted(callId, micMuted) }
        if state == .joined { CallSounds.play(micMuted ? "mute" : "unmute") }
        applyMic()
    }

    func toggleDeafen() {
        if deafened {
            deafened = false
            micMuted = mutedBeforeDeafen
        } else {
            mutedBeforeDeafen = micMuted
            deafened = true
            micMuted = true
        }
        if state == .joined { CallSounds.play(deafened ? "deafen" : "undeafen") }
        applyMic()
    }

    func setTalking(_ on: Bool) {
        guard pushToTalk, talking != on else { return }
        talking = on
        applyMic()
    }

    func applyMic() {
        if pushToTalk { micMuted = false } else { talking = false }
        let published = micPublished
        let silenced = pushToTalk && !micEnabled
        let previous = micTask
        micTask = Task { [weak self] in
            await previous?.value
            _ = try? await self?.publisher?.localParticipant.setMicrophone(enabled: published)
            if published { AudioManager.shared.isMicrophoneMuted = silenced }
        }
        refresh()
    }

    func toggleCamera() {
        let enabled = !cameraOn
        Task {
            if enabled, await AVCaptureDevice.requestAccess(for: .video) == false { return }
            do {
                _ = try await publisher?.localParticipant.setCamera(enabled: enabled, captureOptions: cameraOptions)
                cameraOn = enabled
                CallSounds.play(enabled ? "camera_on" : "camera_off")
            } catch {
                NSLog("WZCALL camera: %@", String(describing: error))
            }
            refresh()
        }
    }

    func toggleScreenShare() {
        let enabled = !screenSharing
        Task {
            do {
                let publication = try await publisher?.localParticipant.setScreenShare(enabled: enabled)
                screenSharing = enabled && publication != nil
                CallSounds.play(screenSharing ? "screenshare_start" : "screenshare_stop")
            } catch {
                NSLog("WZCALL screen share: %@", String(describing: error))
                screenSharing = publisher?.localParticipant.isScreenShareEnabled() ?? false
            }
            refresh()
        }
    }

    func applyOutputVolume() {
        appliedVolumes = [:]
        refresh()
    }

    func setMicTesting(_ on: Bool) {
        micTesting = on
        applyMic()
    }

    static func applyPreferredInput() {
        let session = AVAudioSession.sharedInstance()
        guard let uid = UserDefaults.standard.string(forKey: "voice.inputUID"), !uid.isEmpty,
              let port = session.availableInputs?.first(where: { $0.uid == uid }) else { return }
        try? session.setPreferredInput(port)
    }

    func setVolume(_ volume: Double, for userId: String) {
        userVolumes[userId] = volume
        refresh()
    }

    func setStreamVolume(_ volume: Double, for userId: String) {
        streamVolumes[userId] = volume
        refresh()
    }

    func toggleLocalMute(_ userId: String) {
        if mutedUsers.contains(userId) { mutedUsers.remove(userId) } else { mutedUsers.insert(userId) }
        refresh()
    }

    func sendReaction(_ reaction: CallReaction) {
        guard let session else { return }
        show(reaction: reaction.emoji, for: session.identity)
        Task {
            do {
                try await session.sendReaction(emoji: reaction.emoji, name: reaction.name)
            } catch {
                NSLog("WZCALL reaction: %@", String(describing: error))
            }
        }
    }

    func refreshSoundboardAllowed() async {
        guard let client, let roomId = room?.id else { return }
        soundboardAllowed = await Soundboard.isEnabled(client: client, roomId: roomId)
    }

    func playSound(_ sound: SoundboardSound) {
        guard soundboardAllowed else { return }
        hearSound(sound.url, shortcode: sound.shortcode, emoji: sound.emoji, from: client?.userId ?? "", identity: session?.identity)
        sendData(Soundboard.message(sound), topic: Soundboard.topic)
    }

    private func hearSound(_ url: String, shortcode: String?, emoji: String?, from userId: String, identity: String?) {
        guard !deafened, !mutedUsers.contains(userId), Soundboard.volume > 0 else { return }
        soundboardKey += 1
        let flash = SoundboardFlash(emoji: Soundboard.emoji(shortcode, emoji), key: soundboardKey)
        soundboard?.play(url, from: userId, volume: Soundboard.volume * outputVolume) { [weak self] duration in
            guard let self, let identity else { return }
            soundboardPlaying[identity] = flash
            refresh()
            Task {
                try? await Task.sleep(for: .seconds(duration))
                if self.soundboardPlaying[identity] == flash { self.soundboardPlaying[identity] = nil; self.refresh() }
            }
        }
    }

    private func receiveSound(_ data: Data, from identity: String, encryption: EncryptionType) {
        if keyProvider != nil && encryption == .none { return }
        guard let play = Soundboard.parse(data) else { return }
        let userId = members.first { $0.identity == identity }?.userId
            ?? identity.split(separator: ":").dropLast().joined(separator: ":")
        Task {
            await refreshSoundboardAllowed()
            guard soundboardAllowed else { return }
            hearSound(play.url, shortcode: play.shortcode, emoji: play.emoji, from: userId,
                      identity: identity.isEmpty ? nil : identity)
        }
    }

    func toggleHand() {
        guard let session else { return }
        handRaised.toggle()
        let raise = handRaised
        if raise { raisedHands.insert(session.identity) } else { raisedHands.remove(session.identity) }
        refresh()
        Task { try? await session.setHandRaised(raised: raise) }
    }

    private func show(reaction emoji: String, for identity: String) {
        reactions[identity] = emoji
        refresh()
        Task {
            try? await Task.sleep(for: .seconds(Self.reactionVisibleSeconds))
            if reactions[identity] == emoji { reactions[identity] = nil; refresh() }
        }
    }

    private func startRefreshing() {
        refreshTimer?.invalidate()
        refreshTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
    }

    func setWatchingScreen(_ identity: String, _ watching: Bool) {
        if watching { watchedScreens.insert(identity) } else { watchedScreens.remove(identity) }
        sendData(["owner": identity, "watching": watching], topic: Self.streamWatchTopic)
        refresh()
    }

    private func forgetEndedScreens(_ remotes: [String: RemoteParticipant]) {
        let sharing = remotes.filter { _, participant in
            participant.videoTracks.contains { $0.source == .screenShareVideo }
        }
        let inCall = Set(members.map(\.identity))
        watchedScreens = watchedScreens.filter { identity in
            // After a lost connection it's a new participant, and their stream goes on
            let ended = sharing[identity] == nil && screenSharers[identity].map { $0 === remotes[identity] } == true
            return inCall.contains(identity) && !ended
        }
        screenSharers = screenSharers.merging(sharing) { _, new in new }.filter { inCall.contains($0.key) }
    }

    private func applySubscriptions(_ remotes: [String: RemoteParticipant]) {
        var seen = Set<ObjectIdentifier>()
        for (identity, participant) in remotes {
            for case let publication as RemoteTrackPublication in participant.trackPublications.values {
                let key = ObjectIdentifier(publication)
                seen.insert(key)
                let screen = publication.source == .screenShareVideo || publication.source == .screenShareAudio
                let want = !screen || watchedScreens.contains(identity)
                guard requestedSubscriptions[key] != want else { continue }
                requestedSubscriptions[key] = want
                Task {
                    do { try await publication.set(subscribed: want) } catch {
                        NSLog("WZCALL subscribing: %@", String(describing: error))
                        requestedSubscriptions[key] = nil
                    }
                }
            }
        }
        requestedSubscriptions = requestedSubscriptions.filter { seen.contains($0.key) }
    }

    private func identity(_ sfuIdentity: String) -> String {
        members.first { $0.sfuIdentity == sfuIdentity }?.identity ?? sfuIdentity
    }

    private func namedSender(_ data: Data) -> String? {
        guard let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let sender = message[Self.senderKey] as? String,
              members.contains(where: { $0.identity == sender }) else { return nil }
        return sender
    }

    private func receiveStreamWatch(_ data: Data, from: String) {
        guard !from.isEmpty, let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let owner = message["owner"] as? String, owner == session?.identity else { return }
        if message["watching"] as? Bool == true { streamWatchers.insert(from) } else { streamWatchers.remove(from) }
        refresh()
    }

    private func refresh() {
        guard session != nil else { if !participants.isEmpty { participants = [] }; return }
        var remotes: [String: RemoteParticipant] = [:]
        for connection in connections.values {
            for (sfuIdentity, participant) in connection.remoteParticipants {
                let identity = self.identity(sfuIdentity.stringValue)
                // Someone publishing on another SFU only listens on this one
                if remotes[identity] == nil || !participant.trackPublications.isEmpty { remotes[identity] = participant }
            }
        }
        let local = publisher?.localParticipant
        if let local, screenSharing, !local.isScreenShareEnabled() { screenSharing = false }
        if screenSharing { streamWatchers.formIntersection(remotes.keys) } else { streamWatchers = [] }
        forgetEndedScreens(remotes)
        applySubscriptions(remotes)
        var list: [CallParticipantInfo] = []
        var seen = Set<String>()
        let mediaUp = publisher?.connectionState == .connected
        let before = Dictionary(participants.map { ($0.identity, $0.connected) }, uniquingKeysWith: { a, _ in a })
        let now = Date()
        for member in members where seen.insert(member.identity).inserted {
            let isLocal = member.isOwnDevice
            var info = CallParticipantInfo(identity: member.identity, userId: member.userId,
                                           deviceId: member.deviceId, isLocal: isLocal)
            info.isOwnOtherDevice = !isLocal && member.userId == client?.userId
            let participant: Participant? = isLocal ? local : remotes[member.identity]
            if isLocal || participant != nil || !mediaUp {
                if participant != nil { unconnectedSince[member.identity] = nil }
                if !isLocal, participant == nil { info.connected = before[member.identity] ?? false }
            } else {
                let since = unconnectedSince[member.identity] ?? now
                unconnectedSince[member.identity] = since
                if now.timeIntervalSince(since) >= Self.staleMemberSeconds { continue }
            }
            if let participant {
                info.connected = true
                info.speaking = participant.isSpeaking
                info.micMuted = !participant.isMicrophoneEnabled()
                info.cameraTrack = participant.videoTracks
                    .first { $0.source == .camera && !$0.isMuted }?.track as? VideoTrack
                let screen = participant.videoTracks.first { $0.source == .screenShareVideo && !$0.isMuted }
                info.screenShared = screen != nil
                info.screenTrack = screen?.track as? VideoTrack
                info.screenAudio = participant.audioTracks.contains { $0.source == .screenShareAudio && !$0.isMuted }
            }
            info.watchingScreen = isLocal || watchedScreens.contains(member.identity)
            if isLocal { info.micMuted = !micPublished; info.connected = state == .joined }
            if info.micMuted || (isLocal && !micEnabled) { info.speaking = false }
            info.handRaised = raisedHands.contains(member.identity)
            info.reaction = reactions[member.identity]
            info.soundboard = soundboardPlaying[member.identity]
            info.volume = userVolumes[member.userId] ?? 1
            info.streamVolume = streamVolumes[member.userId] ?? 1
            info.locallyMuted = mutedUsers.contains(member.userId)
            if isLocal {
                var seenWatchers = Set<String>()
                info.screenWatchers = members.filter { streamWatchers.contains($0.identity) }.map(\.userId)
                    .filter { seenWatchers.insert($0).inserted }
            }
            list.append(info)

            // Deafen and per-person volume, applied only when they change
            if let remote = participant as? RemoteParticipant {
                let muted = deafened || info.locallyMuted
                for publication in remote.audioTracks {
                    guard let track = publication.track as? RemoteAudioTrack else { continue }
                    let level = publication.source == .screenShareAudio ? info.streamVolume : info.volume
                    let target = muted ? 0 : level * outputVolume
                    let key = "\(member.identity)|\(publication.sid)"
                    if appliedVolumes[key] != target {
                        appliedVolumes[key] = target
                        track.volume = target
                    }
                }
            }
        }
        unconnectedSince = unconnectedSince.filter { seen.contains($0.key) }
        if list != participants { participants = list }
        liveActivity.update(activityState)
    }
}

struct RingingCall: Equatable {
    let roomId: String
    let eventId: String
    let callerId: String
    let callerName: String?
    let voiceOnly: Bool
    /// Rings audibly (DMs and small rooms), or only tells of a call in a larger room
    let ring: Bool
}

extension CallManager {
    var activityState: CallActivityAttributes.ContentState {
        let speaker = participants.first { $0.speaking && !$0.isLocal }
        return CallActivityAttributes.ContentState(
            micMuted: micMuted, deafened: deafened,
            othersSpeaking: speaker != nil,
            speakerName: speaker.map { displayNames[$0.userId] ?? $0.userId },
            participantCount: max(Set(participants.map(\.userId)).count, 1),
            ringing: ring == .ringing)
    }

    fileprivate func startRinging() {
        ring = .ringing
        ringback = CallSounds.loop("ringback")
    }

    func stayAlone() {
        stayingAlone = true
        cancelAlone()
    }

    private func updateAlone() {
        guard room?.isDirect == true, state == .joined else {
            cancelAlone()
            if state == .idle {
                hadOthers = false
                stayingAlone = false
            }
            return
        }
        if reconnecting { return }
        if participants.contains(where: { !$0.isLocal && $0.connected }) {
            hadOthers = true
            stayingAlone = false
            cancelAlone()
            return
        }
        if ring == .ringing {
            stayingAlone = false
            cancelAlone()
            return
        }
        guard aloneTimer == nil, !stayingAlone, ring == .unanswered || ring == .declined || hadOthers else { return }
        aloneTimer = Task { [weak self] in
            try? await Task.sleep(for: Self.aloneGrace)
            guard let self, !Task.isCancelled else { return }
            self.aloneDeadline = Date.now.addingTimeInterval(Self.aloneCountdownSeconds)
            try? await Task.sleep(for: .seconds(Self.aloneCountdownSeconds))
            guard !Task.isCancelled else { return }
            self.cancelAlone()
            self.leave(reason: "alone")
        }
    }

    private func cancelAlone() {
        aloneTimer?.cancel()
        aloneTimer = nil
        if aloneDeadline != nil { aloneDeadline = nil }
    }

    func ringAgain() {
        guard ring != .ringing, let session else { return }
        Task {
            if (try? await session.ringAgain()) == true { startRinging() }
        }
    }

    fileprivate func endRinging(_ result: RingState) {
        stopRinging()
        ring = result
        CallSounds.play(result == .declined ? "call_declined" : "call_no_answer")
    }

    fileprivate func stopRinging() {
        ringback?.stop()
        ringback = nil
    }

    func watchIncoming(_ client: WizardClient, session: MatrixSession, onMissedCall: @escaping (IncomingCall) -> Void) {
        appSession = session
        self.onMissedCall = onMissedCall
        incomingWatch?.cancel()
        incomingWatch = client.watchIncomingCalls { [weak self] event in
            MainActor.assumeIsolated { self?.handleIncoming(event) }
        }
    }

    func stopWatchingIncoming() {
        incomingWatch?.cancel()
        incomingWatch = nil
        onMissedCall = nil
        dismissIncoming()
    }

    private func handleIncoming(_ event: IncomingCallEvent) {
        switch event {
        case .ringing(let ringing):
            ringIn(ringing.call)
        case .ended(let ended):
            if ended.call.ring { ringLog("ring \(ended.call.eventId) ended: \(ended.reason)") }
            if incoming?.roomId == ended.call.roomId, incoming?.eventId == ended.call.eventId { dismissIncoming() }
            if ended.call.ring, ended.reason == .callerLeft || ended.reason == .expired {
                onMissedCall?(ended.call)
            }
        }
    }

    private func ringIn(_ call: IncomingCall) {
        guard !isInCall(roomId: call.roomId), !handledRings.contains(call.eventId) else { return }
        if let incoming, incoming.roomId != call.roomId { return }
        incoming = RingingCall(roomId: call.roomId, eventId: call.eventId, callerId: call.sender,
                               callerName: call.senderName, voiceOnly: call.intent != "video", ring: call.ring)
        if call.ring {
            guard incomingCallId == nil, ringtone == nil else { return }
            let id = UUID()
            incomingCallId = id
            ringLog("ring \(call.eventId) from sync")
            let caller = call.senderName ?? call.sender
            Task {
                guard await !callKit.reportIncoming(id, caller: caller, video: call.intent == "video"),
                      incomingCallId == id else { return }
                incomingCallId = nil
                if incoming?.roomId == call.roomId, ringtone == nil { ringtone = CallSounds.ringtone() }
            }
        } else {
            ringtone?.stop()
            ringtone = nil
        }
    }

    // iOS ends the app unless every handed-over ring is reported to CallKit
    func ringPushed(_ pushed: PushedCall, completion: @escaping () -> Void) {
        let received = Date()
        let call = pushed.call
        let caller = call.senderName ?? call.sender
        let video = call.intent == "video"
        removeShownPush(of: call.eventId)
        if let id = incomingCallId, incoming?.roomId == call.roomId {
            ringLog("ring \(call.eventId) pushed while already ringing for its room")
            Task {
                _ = await callKit.reportIncoming(id, caller: caller, video: video)
                completion()
            }
            return
        }
        let expired = call.expiresAt <= Int(Date().timeIntervalSince1970 * 1000)
        let handled = handledRings.contains(call.eventId)
        if expired || handled || isInCall || incomingCallId != nil || callId != nil {
            ringLog("ring \(call.eventId) ended right away: \(expired ? "expired" : handled ? "already handled" : "busy")")
            Task {
                await callKit.reportEndedRing(caller: caller, video: video,
                                              reason: isInCall(roomId: call.roomId) ? .answeredElsewhere : .unanswered)
                completion()
            }
            return
        }
        ringtone?.stop()
        ringtone = nil
        incoming = RingingCall(roomId: call.roomId, eventId: call.eventId, callerId: call.sender,
                               callerName: call.senderName, voiceOnly: !video, ring: true)
        ringAccount = pushed.userId
        let id = UUID()
        incomingCallId = id
        ringLog("ring \(call.eventId) pushed, \(pushed.userId == AppServices.session.userId ? "active" : "other") account")
        Task {
            let reported = await callKit.reportIncoming(id, caller: caller, video: video)
            completion()
            guard reported else {
                ringLog("CallKit refused ring \(call.eventId)", warning: true)
                if incomingCallId == id {
                    incomingCallId = nil
                    dismissIncoming()
                }
                return
            }
            await BackgroundSync.use("pushed-ring") {
                await followPushedRing(pushed, id: id, received: received)
                while incomingCallId == id { try? await Task.sleep(for: .milliseconds(250)) }
            }
        }
    }

    func reportUnknownRing() async {
        ringLog("a VoIP push without a call", warning: true)
        await callKit.reportEndedRing(caller: "WizardChat", video: false, reason: .failed)
    }

    private func followPushedRing(_ pushed: PushedCall, id: UUID, received: Date) async {
        let call = pushed.call
        Task { [weak self] in
            let left = call.expiresAt - Int(Date().timeIntervalSince1970 * 1000)
            try? await Task.sleep(for: .milliseconds(max(0, left) + 2000))
            guard let self, incomingCallId == id else { return }
            ringLog("ring \(call.eventId) unanswered")
            dismissIncoming()
            AppServices.notifier.notifyMissedCall(call, userId: pushed.userId)
        }
        let session = AppServices.session
        await session.restore()
        ringLog("session \(session.state) \(Int(Date().timeIntervalSince(received) * 1000)) ms after the push")
        guard session.userId == pushed.userId, let client = session.client else { return }
        await AppServices.loginChanged(active: UIApplication.shared.applicationState == .active)
        await session.resumeSync()
        guard incomingCallId == id else { return }
        do {
            let still = try await client.expectRing(roomId: call.roomId, eventId: call.eventId)
            ringLog("ring \(call.eventId) \(still == nil ? "already over" : "still ringing")")
            if still == nil, incomingCallId == id { dismissIncoming() }
        } catch {
            ringLog("couldn't check ring \(call.eventId): \(error)", warning: true)
        }
    }

    private func answerFromSystem(_ id: UUID) {
        guard id == incomingCallId, let call = incoming else { return }
        let userId = ringAccount
        incomingCallId = nil
        dismissIncoming()
        Task { await BackgroundSync.use("answer-call") { await answer(call, userId: userId, id: id) } }
    }

    private func answer(_ call: RingingCall, userId: String?, id: UUID) async {
        let started = Date()
        ringLog("answering ring \(call.eventId)")
        let session = AppServices.session
        await session.restore()
        if let userId, session.userId != userId {
            ringLog("switching account to answer")
            await session.switchAccount(to: userId)
        }
        await AppServices.loginChanged(active: UIApplication.shared.applicationState == .active)
        guard session.userId == userId || userId == nil, let room = await loadedRoom(call.roomId, in: session) else {
            ringLog("couldn't answer ring \(call.eventId): its room didn't load (session \(session.state))",
                    warning: true)
            callKit.reportEnded(id, reason: .failed)
            return
        }
        ringLog("joining after \(Int(Date().timeIntervalSince(started) * 1000)) ms")
        showCallScreen = !room.isVoice
        await join(room, session: session, intent: call.voiceOnly ? "audio" : "video", answering: id)
        if callId != id {
            ringLog("answered ring \(call.eventId) but couldn't join: \(state)", warning: true)
            callKit.reportEnded(id, reason: .failed)
        }
    }

    private func loadedRoom(_ roomId: String, in session: MatrixSession) async -> RoomSummary? {
        for _ in 0..<60 {
            if let room = session.roomList?.room(id: roomId) { return room }
            try? await Task.sleep(for: .milliseconds(250))
        }
        return nil
    }

    private func decline(_ call: RingingCall, userId: String?) async {
        let session = AppServices.session
        await session.restore()
        do {
            if userId == nil || session.userId == userId {
                guard let client = session.client else { throw WizardError.notSignedIn }
                try await client.declineCall(roomId: call.roomId, eventId: call.eventId)
            } else {
                guard let stored = SessionStore.all().first(where: { $0.session.userId == userId }) else {
                    throw WizardError.notSignedIn
                }
                try await stored.withClient { client in
                    try await client.declineCall(roomId: call.roomId, eventId: call.eventId)
                }
            }
            ringLog("declined ring \(call.eventId)")
        } catch {
            ringLog("couldn't decline ring \(call.eventId): \(error)", warning: true)
        }
    }

    // iOS can still show a ring's push as a placeholder after the extension dropped it
    private func removeShownPush(of eventId: String) {
        let work = BackgroundWork("remove-ring-push")
        Task {
            defer { work.end() }
            let center = UNUserNotificationCenter.current()
            for delay in [1, 3] {
                try? await Task.sleep(for: .seconds(delay))
                let ids = await center.deliveredNotifications()
                    .filter {
                        let info = $0.request.content.userInfo
                        return (info["event_id"] ?? info["eventId"]) as? String == eventId
                    }
                    .map(\.request.identifier)
                if !ids.isEmpty {
                    center.removeDeliveredNotifications(withIdentifiers: ids)
                    ringLog("removed the shown push of ring \(eventId)", warning: true)
                }
                await EmptyNotifications.remove()
            }
        }
    }

    private func ringLog(_ message: String, warning: Bool = false) {
        Runtime.log("calls", message, warning: warning)
    }

    private func endFromSystem(_ id: UUID) {
        if id == incomingCallId {
            incomingCallId = nil
            let userId = ringAccount
            guard let call = incoming else { return }
            ringLog("ring \(call.eventId) declined on this device")
            dismissIncoming()
            if call.ring { Task { await BackgroundSync.use("decline-call") { await decline(call, userId: userId) } } }
        } else if id == callId {
            callId = nil
            leave()
        }
    }

    private func muteFromSystem(_ id: UUID, _ muted: Bool) {
        guard id == callId, !pushToTalk, muted != micMuted else { return }
        toggleMic()
    }

    func acceptIncoming(session: MatrixSession) {
        if let id = incomingCallId {
            callKit.answer(id)
            return
        }
        guard let call = incoming, let room = session.roomList?.room(id: call.roomId) else { return }
        dismissIncoming()
        showCallScreen = true
        Task { await join(room, session: session, intent: call.voiceOnly ? "audio" : "video", ring: false) }
    }

    func declineIncoming(session: MatrixSession) {
        if let id = incomingCallId {
            callKit.end(id)
            return
        }
        guard let call = incoming else { return }
        dismissIncoming()
        guard call.ring else { return }
        Task { try? await session.client?.declineCall(roomId: call.roomId, eventId: call.eventId) }
    }

    func dismissIncoming() {
        if let id = incomingCallId {
            incomingCallId = nil
            callKit.reportEnded(id, reason: .remoteEnded)
        }
        ringtone?.stop()
        ringtone = nil
        if let eventId = incoming?.eventId {
            handledRings = Array((handledRings + [eventId]).suffix(20))
        }
        incoming = nil
        ringAccount = nil
    }
}

extension CallManager: RoomDelegate {
    nonisolated func room(_ room: LiveKit.Room, didUpdateConnectionState connectionState: ConnectionState,
                          from oldConnectionState: ConnectionState) {
        Task { @MainActor in
            guard room === self.publisher, let session = self.session else { return }
            if connectionState == .reconnecting {
                _ = try? await session.reportMedia(state: .reconnecting)
            } else if connectionState == .connected, oldConnectionState == .reconnecting {
                _ = try? await session.reportMedia(state: .connected)
            }
        }
    }

    nonisolated func room(_ room: LiveKit.Room, participant: RemoteParticipant?, didReceiveData data: Data,
                          forTopic topic: String, encryptionType: EncryptionType) {
        let attributed = participant?.identity?.stringValue
        Task { @MainActor in
            // LiveKit loses the sender of decrypted data, but only a call member's key decrypts it, so the
            // sender the message names is taken if it's in the call
            let encrypted = encryptionType != .none
            let from = attributed.map(self.identity) ?? (encrypted ? self.namedSender(data) : nil) ?? ""
            if topic == Soundboard.topic, attributed != nil || encrypted {
                self.receiveSound(data, from: from, encryption: encryptionType)
            }
            if topic == WatchTogether.topic { self.watch?.receive(data, from: from) }
            if topic == Self.streamWatchTopic { self.receiveStreamWatch(data, from: from) }
        }
    }

    nonisolated func room(_ room: LiveKit.Room, didDisconnectWithError error: LiveKitError?) {
        let reason = Self.disconnectReason(error)
        Task { @MainActor in
            guard let session = self.session else { return }
            if room === self.publisher {
                for (service, connection) in self.connections where connection === room { self.connections[service] = nil }
                let again = (try? await session.reportMedia(state: .disconnected, reason: reason)) ?? true
                if again, self.session === session { self.reconnect() }
            } else if self.state == .joined, self.connections.values.contains(where: { $0 === room }) {
                self.log("media.subscriber", "disconnected reason=\(reason)")
                self.remoteDisconnected(room)
            }
        }
    }

    nonisolated private static func disconnectReason(_ error: LiveKitError?) -> String {
        guard let error else { return "CLIENT_INITIATED" }
        return switch error.type {
        case .cancelled: "CLIENT_INITIATED"
        case .duplicateIdentity: "DUPLICATE_IDENTITY"
        case .participantRemoved: "PARTICIPANT_REMOVED"
        case .roomDeleted: "ROOM_DELETED"
        case .serverShutdown: "SERVER_SHUTDOWN"
        case .joinFailure: "JOIN_FAILURE"
        case .stateMismatch: "STATE_MISMATCH"
        default: "UNKNOWN_REASON (\(error.type))"
        }
    }
}

struct CallReaction: Identifiable, Hashable {
    var id: String { name }
    let emoji: String
    let name: String

    static let all: [CallReaction] = [
        .init(emoji: "👍", name: "thumbsup"), .init(emoji: "👏", name: "clap"),
        .init(emoji: "😂", name: "laugh"), .init(emoji: "❤️", name: "heart"),
        .init(emoji: "🎉", name: "party"), .init(emoji: "😮", name: "surprised"),
        .init(emoji: "🤔", name: "thinking"), .init(emoji: "👎", name: "thumbsdown"),
    ]
}

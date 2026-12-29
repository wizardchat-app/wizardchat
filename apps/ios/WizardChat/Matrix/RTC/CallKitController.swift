import AVFAudio
import CallKit
import LiveKit
import SwiftUI
import WizardChatCore

@MainActor
final class CallKitController: NSObject {
    var onAnswer: ((UUID) -> Void)?
    var onEnd: ((UUID) -> Void)?
    var onMute: ((UUID, Bool) -> Void)?

    private let provider: CXProvider
    private let controller = CXCallController()
    private static let activationWait: Duration = .seconds(3)
    private var awaitingAudio: UUID?
    private var activationTimeout: Task<Void, Never>?
    private var startedWithoutActivation = false

    override init() {
        let configuration = CXProviderConfiguration()
        configuration.supportsVideo = true
        configuration.maximumCallGroups = 1
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.generic]
        configuration.includesCallsInRecents = false
        if Bundle.main.url(forResource: "ringtone", withExtension: "wav") != nil {
            configuration.ringtoneSound = "ringtone.wav"
        }
        let icon = ImageRenderer(content: WizardMark().fill(.black).frame(width: 40, height: 40))
        icon.scale = 3
        configuration.iconTemplateImageData = icon.uiImage?.pngData()
        provider = CXProvider(configuration: configuration)
        super.init()
        provider.setDelegate(self, queue: nil)
    }

    func reportIncoming(_ id: UUID, caller: String, video: Bool) async -> Bool {
        #if targetEnvironment(simulator)
        return false
        #else
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: caller)
        update.localizedCallerName = caller
        update.hasVideo = video
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        do {
            try await provider.reportNewIncomingCall(with: id, update: update)
            return true
        } catch {
            return false
        }
        #endif
    }

    func reportEndedRing(caller: String, video: Bool, reason: CXCallEndedReason) async {
        let id = UUID()
        if await reportIncoming(id, caller: caller, video: video) { reportEnded(id, reason: reason) }
    }

    func start(_ id: UUID, name: String, video: Bool) {
        // The simulator ends every CallKit call right after it starts
        #if targetEnvironment(simulator)
        Self.configureAudioSession()
        #else
        let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: name))
        action.isVideo = video
        action.contactIdentifier = name
        holdAudio(for: id)
        controller.request(CXTransaction(action: action)) { @Sendable [weak self] error in
            guard let error else { return }
            Runtime.log("calls", "CallKit refused to start a call: \(error)", warning: true)
            Task { @MainActor in self?.releaseAudio(for: id) }
        }
        #endif
    }

    func update(_ id: UUID, name: String, video: Bool) {
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: name)
        update.localizedCallerName = name
        update.hasVideo = video
        update.supportsHolding = false
        update.supportsDTMF = false
        provider.reportCall(with: id, updated: update)
    }

    func connected(_ id: UUID) {
        provider.reportOutgoingCall(with: id, connectedAt: nil)
    }

    func answer(_ id: UUID) {
        controller.request(CXTransaction(action: CXAnswerCallAction(call: id))) { _ in }
    }

    func end(_ id: UUID) {
        controller.request(CXTransaction(action: CXEndCallAction(call: id))) { _ in }
    }

    func setMuted(_ id: UUID, _ muted: Bool) {
        controller.request(CXTransaction(action: CXSetMutedCallAction(call: id, muted: muted))) { _ in }
    }

    func reportEnded(_ id: UUID, reason: CXCallEndedReason) {
        provider.reportCall(with: id, endedAt: nil, reason: reason)
        releaseAudio(for: id)
    }

    // Only audio that iOS activates itself counts as a phone call; if the app starts it first,
    // other apps can take it over
    private func holdAudio(for id: UUID) {
        awaitingAudio = id
        startedWithoutActivation = false
        Self.setAudio(available: false)
        activationTimeout?.cancel()
        activationTimeout = Task { [weak self] in
            try? await Task.sleep(for: Self.activationWait)
            guard !Task.isCancelled, let self, awaitingAudio == id else { return }
            Runtime.log("calls", "iOS didn't activate the call audio, starting it anyway", warning: true)
            releaseAudio(for: id)
            startedWithoutActivation = true
        }
    }

    private func releaseAudio(for id: UUID) {
        guard awaitingAudio == id else { return }
        awaitingAudio = nil
        activationTimeout?.cancel()
        Self.setAudio(available: true)
    }

    private func audioActivated() {
        if let awaitingAudio {
            releaseAudio(for: awaitingAudio)
        } else if startedWithoutActivation {
            startedWithoutActivation = false
            Self.setAudio(available: false)
            Self.setAudio(available: true)
        }
    }

    private static func configureAudioSession() {
        let configuration = AudioSessionConfiguration.playAndRecordSpeaker
        do {
            try AVAudioSession.sharedInstance().setCategory(configuration.category, mode: configuration.mode,
                                                            options: configuration.categoryOptions)
        } catch {
            Runtime.log("calls", "couldn't configure the call audio: \(error)", warning: true)
        }
    }

    private static func setAudio(available: Bool) {
        do {
            try AudioManager.shared.setEngineAvailability(available ? .default : .none)
        } catch {
            Runtime.log("calls", "couldn't \(available ? "start" : "hold") call audio: \(error)", warning: true)
        }
    }
}

extension CallKitController: CXProviderDelegate {
    nonisolated func providerDidReset(_ provider: CXProvider) {}

    nonisolated func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        MainActor.assumeIsolated { Self.configureAudioSession() }
        provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: nil)
        action.fulfill()
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        let id = action.callUUID
        MainActor.assumeIsolated {
            holdAudio(for: id)
            Self.configureAudioSession()
            onAnswer?(id)
        }
        action.fulfill()
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let id = action.callUUID
        MainActor.assumeIsolated {
            onEnd?(id)
            releaseAudio(for: id)
        }
        action.fulfill()
    }

    nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        MainActor.assumeIsolated { audioActivated() }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        let id = action.callUUID
        let muted = action.isMuted
        MainActor.assumeIsolated { onMute?(id, muted) }
        action.fulfill()
    }
}

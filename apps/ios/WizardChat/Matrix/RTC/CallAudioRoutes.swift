import AVFoundation
import LiveKit
import UIKit

enum CallAudioRoutes {
    enum Kind { case earpiece, speaker, headphones, bluetooth }

    struct Route: Identifiable, Equatable {
        let id: String
        let kind: Kind
        let name: String?
    }

    struct Snapshot: Equatable {
        var routes: [Route] = []
        var current: Route?
    }

    static func snapshot() -> Snapshot {
        let session = AVAudioSession.sharedInstance()
        let output = session.currentRoute.outputs.first
        var external: [Route] = (session.availableInputs ?? []).compactMap { port in
            kind(of: port.portType).map { Route(id: port.uid, kind: $0, name: port.portName) }
        }
        if let output, let kind = kind(of: output.portType),
           !external.contains(where: { $0.id == output.uid || ($0.kind == kind && $0.name == output.portName) }) {
            external.append(Route(id: output.uid, kind: kind, name: output.portName))
        }
        let wired = external.contains { $0.kind == .headphones }
        var routes: [Route] = []
        if UIDevice.current.userInterfaceIdiom == .phone, !wired { routes.append(Route(id: "earpiece", kind: .earpiece, name: nil)) }
        routes.append(Route(id: "speaker", kind: .speaker, name: nil))
        routes += external
        let current: Route? = switch output?.portType {
        case .builtInReceiver?: routes.first { $0.kind == .earpiece }
        case .builtInSpeaker?: routes.first { $0.kind == .speaker }
        case let type?:
            external.first { $0.id == output?.uid } ?? external.first { $0.kind == kind(of: type) && $0.name == output?.portName }
        case nil: nil
        }
        return Snapshot(routes: routes, current: current)
    }

    static func select(_ route: Route) {
        let session = AVAudioSession.sharedInstance()
        let builtInMic = session.availableInputs?.first { $0.portType == .builtInMic }
        switch route.kind {
        case .speaker:
            AudioManager.shared.isSpeakerOutputPreferred = true
            try? session.setPreferredInput(builtInMic)
            try? session.overrideOutputAudioPort(.speaker)
        case .earpiece:
            AudioManager.shared.isSpeakerOutputPreferred = false
            try? session.overrideOutputAudioPort(.none)
            try? session.setPreferredInput(builtInMic)
        case .headphones, .bluetooth:
            try? session.overrideOutputAudioPort(.none)
            try? session.setPreferredInput(session.availableInputs?.first { $0.uid == route.id })
        }
    }

    private static func kind(of type: AVAudioSession.Port) -> Kind? {
        switch type {
        case .headphones, .headsetMic, .usbAudio: .headphones
        case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE, .carAudio: .bluetooth
        default: nil
        }
    }
}

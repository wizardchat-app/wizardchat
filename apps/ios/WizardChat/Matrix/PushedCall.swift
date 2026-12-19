import Foundation
import WizardChatCore

struct PushedCall {
    let userId: String
    let call: IncomingCall

    private static let userKey = "userId"
    private static let callKey = "call"

    var payload: [AnyHashable: Any] {
        guard let data = try? JSONEncoder().encode(call), let json = String(data: data, encoding: .utf8) else {
            return [Self.userKey: userId]
        }
        return [Self.userKey: userId, Self.callKey: json]
    }

    init(userId: String, call: IncomingCall) {
        self.userId = userId
        self.call = call
    }

    init?(payload: [AnyHashable: Any]) {
        guard let userId = payload[Self.userKey] as? String,
              let data = (payload[Self.callKey] as? String)?.data(using: .utf8),
              let call = try? JSONDecoder().decode(IncomingCall.self, from: data) else { return nil }
        self.init(userId: userId, call: call)
    }
}

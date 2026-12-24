import Foundation
import OSLog
import PushKit
import UIKit
import WizardChatCore

@MainActor
enum Push {
    private static let gateway = "https://push.wizardchat.org/_matrix/push/v1/notify"
    private static let registered = UserDefaults(suiteName: "push") ?? .standard
    private static let rulesVersion = 2
    private static var token: String?
    private static var registering = false
    private static var again = false
    static let log = Logger(subsystem: "org.wizardchat.ios", category: "Push")
    static weak var activeClient: WizardClient?

    static var appId: String {
        let bundleId = Bundle.main.bundleIdentifier ?? "org.wizardchat.ios"
        #if DEBUG
        return bundleId + ".dev"
        #else
        return bundleId
        #endif
    }

    static func start() {
        UIApplication.shared.registerForRemoteNotifications()
    }

    static func received(token data: Data) {
        token = data.base64EncodedString()
        log.info("got a push token")
        Task { await BackgroundSync.use("register-push") { await registerAll() } }
    }

    static func registerAll() async {
        guard token != nil else { return }
        guard !registering else {
            again = true
            return
        }
        registering = true
        defer { registering = false }
        repeat {
            again = false
            guard let token else { return }
            for stored in SessionStore.all() {
                await register(stored, pushkey: token)
            }
        } while again
    }

    private static func register(_ stored: StoredSession, pushkey: String) async {
        let userId = stored.session.userId
        let current = "\(pushkey)|\(gateway)|\(appId)|\(rulesVersion)"
        let previous = registered.string(forKey: userId)
        let active = activeClient.flatMap { $0.userId == userId ? $0 : nil }
        guard previous != current || active != nil else { return }
        if active == nil, SessionStore.active()?.session.userId == userId { return }
        do {
            if let active {
                try await register(active, userId: userId, pushkey: pushkey, current: current, previous: previous)
            } else {
                try await stored.withClient { client in
                    let saving = client.watchSession { event in
                        guard case .refreshed(let refreshed) = event,
                              var latest = SessionStore.all().first(where: { $0.session.userId == userId })
                        else { return }
                        latest.session = refreshed.session
                        SessionStore.save(latest)
                    }
                    defer { saving.cancel() }
                    try await register(client, userId: userId, pushkey: pushkey, current: current, previous: previous)
                }
            }
        } catch {
            log.error("couldn't register the pusher for \(userId, privacy: .private): \(error)")
        }
    }

    private static func register(_ client: WizardClient, userId: String, pushkey: String, current: String,
                                 previous: String?) async throws {
        try await client.setPusher(config: PusherConfig(
            appId: appId, pushkey: pushkey, gatewayUrl: gateway, appName: "WizardChat",
            deviceName: MatrixSession.deviceName, lang: Locale.preferredLanguages.first ?? "en",
            alertKey: "common.newMessage"
        ))
        registered.set(current, forKey: userId)
        log.info("registered the pusher for \(userId, privacy: .private)")
        if let parts = previous?.components(separatedBy: "|"), let oldKey = parts.first {
            let oldAppId = parts.count > 2 ? parts[2] : appId
            if oldKey != pushkey || oldAppId != appId {
                try? await client.removePusher(appId: oldAppId, pushkey: oldKey)
            }
        }
    }

    static func forget(_ userId: String) {
        registered.removeObject(forKey: userId)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        MainActor.assumeIsolated {
            BackgroundSync.register()
            CallPush.shared.start()
        }
        return true
    }

    func application(_ application: UIApplication,
                     supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        ScreenRotation.shared.allowed
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Push.received(token: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Push.log.error("couldn't register for push notifications: \(error)")
    }
}

// Only rings handed over by the notification extension arrive here, so no VoIP pusher is registered
@MainActor
final class CallPush: NSObject, PKPushRegistryDelegate {
    static let shared = CallPush()
    private let registry = PKPushRegistry(queue: .main)

    func start() {
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials,
                                  for type: PKPushType) {}

    nonisolated func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
                                  for type: PKPushType, completion: @escaping () -> Void) {
        let dictionary = payload.dictionaryPayload
        MainActor.assumeIsolated {
            guard let pushed = PushedCall(payload: dictionary) else {
                Task {
                    await AppServices.calls.reportUnknownRing()
                    completion()
                }
                return
            }
            AppServices.calls.ringPushed(pushed, completion: completion)
        }
    }
}

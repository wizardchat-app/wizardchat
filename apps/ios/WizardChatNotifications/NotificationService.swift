import CallKit
import Foundation
import UserNotifications
import WizardChatCore

final class NotificationService: UNNotificationServiceExtension {
    private let lock = NSLock()
    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var fallback: UNNotificationContent?
    private var task: Task<Void, Never>?
    private let stores = OpenStores()

    override func didReceive(_ request: UNNotificationRequest,
                             withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        let payload = request.content.userInfo
        let userId = payload["user_id"] as? String
        let roomId = payload["room_id"] as? String
        let eventId = payload["event_id"] as? String
        let unread = payload["unread_count"] as? Int

        let fallback = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        fallback.body = String(localized: "common.newMessage")
        var info: [String: String] = [:]
        if let userId { info["userId"] = userId }
        if let roomId {
            info["roomId"] = roomId
            fallback.threadIdentifier = roomId
        }
        if let eventId { info["eventId"] = eventId }
        fallback.userInfo = info
        if let unread { fallback.badge = NSNumber(value: userId.map { Badge.set(unread, for: $0) } ?? unread) }

        lock.withLock {
            self.contentHandler = contentHandler
            self.fallback = fallback
        }
        // An empty list may only mean the keychain is locked, so only drop when other accounts are readable
        let accounts = AppGroup.isShared ? SessionStore.all() : []
        if Self.canDrop, let userId, !accounts.isEmpty, !accounts.contains(where: { $0.session.userId == userId }) {
            Self.log("push dropped: its account isn't signed in here")
            if let eventId { EmptyNotifications.dropped(eventId: eventId, userId: userId) }
            finish(UNMutableNotificationContent())
            return
        }
        guard let roomId, let eventId else {
            task = Task { [weak self, stores] in
                _ = await Self.withClient(userId: userId, roomId: nil, stores: stores) { client, ownUserId -> Bool? in
                    await Self.clearRead(client: client, userId: ownUserId)
                    return nil
                }
                await stores.close()
                if Self.canDrop {
                    await self?.drop(nil, reason: "count only", unread: unread, userId: userId)
                } else {
                    self?.finish(fallback)
                }
            }
            return
        }
        task = Task { [weak self, stores] in
            await Self.removeQuiet()
            await EmptyNotifications.remove()
            let outcome = await Self.message(userId: userId, roomId: roomId, eventId: eventId, unread: unread,
                                             stores: stores)
            // iOS suspends the extension once it's finished; a ring goes to CallKit before the stores close
            let closing = Task { await stores.close() }
            if case .ring = outcome {} else { await closing.value }
            switch outcome {
            case .show(let content): self?.finish(content)
            case .ring(let call):
                if Self.handsOffCalls {
                    do {
                        try await CXProvider.reportNewIncomingVoIPPushPayload(call.payload)
                        Self.log("ring \(eventId) handed to CallKit")
                        await closing.value
                        if Self.canDrop {
                            await self?.drop(eventId, reason: "ringing", unread: unread, userId: call.userId)
                        } else {
                            self?.finish(Self.quiet(fallback))
                        }
                        return
                    } catch {
                        Self.log("couldn't hand ring \(eventId) to CallKit, showing a notification: \(error)",
                                 warning: true)
                    }
                }
                await closing.value
                self?.finish(Self.callContent(call.call, userId: call.userId, ringing: true, unread: unread))
            case .skip(let reason):
                if Self.canDrop {
                    await self?.drop(eventId, reason: reason, unread: unread, userId: userId)
                } else {
                    Self.log("push \(eventId) shown quietly, filtering isn't in effect: \(reason)")
                    self?.finish(Self.quiet(fallback))
                }
            case nil:
                Self.log("push \(eventId) failed, showing the fallback", warning: true)
                self?.finish(fallback)
            }
        }
    }

    private static func log(_ message: String, warning: Bool = false) {
        Runtime.log("notifications", message, warning: warning)
    }

    // Without Apple's notification filtering entitlement every push is shown: iOS replaces empty content with
    // the push's own alert and sound. Skipped events then go silently to Notification Center instead.
    private static let handsOffCalls =
        Bundle.main.object(forInfoDictionaryKey: "WZNotificationFiltering") as? String == "YES"
    // Device builds can't install with the entitlement unless their profile grants it; the simulator ignores it
    #if targetEnvironment(simulator)
    private static let canDrop = false
    #else
    private static let canDrop = handsOffCalls
    #endif

    private enum Outcome {
        case show(UNNotificationContent)
        case ring(PushedCall)
        case skip(String)
    }

    private func drop(_ eventId: String?, reason: String, unread: Int?, userId: String?) async {
        Self.log("push dropped: \(reason)")
        if let eventId { EmptyNotifications.dropped(eventId: eventId, userId: userId) }
        if let unread {
            try? await UNUserNotificationCenter.current()
                .setBadgeCount(userId.map { Badge.set(unread, for: $0) } ?? unread)
        }
        finish(UNMutableNotificationContent())
    }

    private static func callContent(_ call: IncomingCall, userId: String, ringing: Bool,
                                    unread: Int?) -> UNNotificationContent {
        let content = UNMutableNotificationContent()
        let name = call.senderName ?? call.sender
        content.title = call.roomName ?? name
        content.body = ringing ? L10n.format("call.isCalling", name) : L10n.plain("call.event.started", name)
        content.threadIdentifier = call.roomId
        content.userInfo = ["roomId": call.roomId, "eventId": call.eventId, "userId": userId]
        content.sound = .default
        content.interruptionLevel = .timeSensitive
        if let unread { content.badge = NSNumber(value: Badge.set(unread, for: userId)) }
        return content
    }

    override func serviceExtensionTimeWillExpire() {
        task?.cancel()
        guard let fallback = lock.withLock({ contentHandler == nil ? nil : fallback }) else { return }
        Self.log("ran out of time, showing the fallback", warning: true)
        let closed = DispatchSemaphore(value: 0)
        Task.detached { [stores] in
            await stores.close()
            closed.signal()
        }
        _ = closed.wait(timeout: .now() + 0.5)
        finish(fallback)
    }

    private static let quietKey = "quiet"
    private static let readCheckWait = Duration.seconds(1)

    private static func quiet(_ content: UNNotificationContent) -> UNNotificationContent {
        let quiet = (content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        quiet.sound = nil
        quiet.interruptionLevel = .passive
        quiet.userInfo[quietKey] = true
        return quiet
    }

    private static func removeQuiet() async {
        let center = UNUserNotificationCenter.current()
        let ids = await center.deliveredNotifications()
            .filter { $0.request.content.userInfo[quietKey] as? Bool == true }
            .map(\.request.identifier)
        if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
    }

    private func finish(_ content: UNNotificationContent) {
        let handler = lock.withLock {
            defer { contentHandler = nil }
            return contentHandler
        }
        handler?(content)
    }

    private static func message(userId: String?, roomId: String, eventId: String,
                                unread: Int?, stores: OpenStores) async -> Outcome? {
        await withClient(userId: userId, roomId: roomId, stores: stores) { client, ownUserId -> Outcome? in
            let center = UNUserNotificationCenter.current()
            // The app may have notified it already while it was going to the background
            let delivered = await center.deliveredNotifications()
            if delivered.contains(where: { $0.request.content.userInfo["eventId"] as? String == eventId }) {
                return .skip("already shown")
            }
            let mine = delivered.filter { $0.request.content.userInfo["userId"] as? String == ownUserId }
            let others = Set(mine.compactMap { $0.request.content.userInfo["roomId"] as? String }).subtracting([roomId])
            // One request for both: APNs holds low-priority pushes, so this room may have been read by the time
            // this one arrives, and the other delivered rooms may have been read since
            // Nothing waits for the request itself: it can't be cancelled, and it often takes seconds or fails
            let (reads, answer) = AsyncStream<[String]?>.makeStream()
            Task {
                answer.yield((try? await client.readRooms(roomIds: [roomId] + Array(others))) ?? [])
                answer.finish()
            }
            let notification: WizardChatCore.Notification?
            switch try await client.pushedEvent(roomId: roomId, eventId: eventId) {
            case .call(let pushed):
                return pushed.call.ring
                    ? .ring(PushedCall(userId: ownUserId, call: pushed.call))
                    : .show(callContent(pushed.call, userId: ownUserId, ringing: false, unread: unread))
            case .message(let message): notification = message.notification
            case nil: notification = nil
            }
            var content: UNNotificationContent?
            if let notification { content = await build(notification, client: client, userId: ownUserId, unread: unread) }
            let limit = Task {
                try await Task.sleep(for: readCheckWait)
                answer.yield(nil)
                answer.finish()
            }
            let answered = await reads.first { _ in true } ?? nil
            limit.cancel()
            if answered == nil { log("push \(eventId) didn't wait for the read check") }
            let readRooms = Set(answered ?? [])
            let stale = mine
                .filter { readRooms.contains($0.request.content.userInfo["roomId"] as? String ?? "") }
                .map(\.request.identifier)
            if !stale.isEmpty { center.removeDeliveredNotifications(withIdentifiers: stale) }
            if readRooms.contains(roomId) { return .skip("room already read") }
            return content.map(Outcome.show) ?? .skip("no notification needed")
        }
    }

    private static func build(_ notification: WizardChatCore.Notification, client: WizardClient, userId: String,
                              unread: Int?) async -> UNNotificationContent {
        let content = UNMutableNotificationContent()
        NotificationContent.fill(content, with: notification, userId: userId)
        if notification.sound { content.sound = .default }
        if let unread { content.badge = NSNumber(value: Badge.set(unread, for: userId)) }
        async let senderAvatar = avatar(notification.senderAvatarUrl, client: client)
        async let roomAvatar = avatar(notification.roomAvatarUrl, client: client)
        return await NotificationContent.asMessage(content, from: notification, senderAvatar: senderAvatar,
                                                  roomAvatar: roomAvatar)
    }

    private static func withClient<T>(userId: String?, roomId: String?, stores: OpenStores,
                                      _ body: (WizardClient, String) async throws -> T?) async -> T? {
        // Without a shared store, a token refresh here would sign the app out
        guard AppGroup.isShared else { return nil }
        let accounts = SessionStore.all()
        guard let stored = userId.map({ id in accounts.first { $0.session.userId == id } }) ?? SessionStore.active()
        else { return nil }
        var session = stored.session
        if session.oauthClientId == nil { session.refreshToken = nil }
        do {
            let client = try await WizardClient.restore(session: session,
                                                        store: stored.store(process: SessionStore.extensionProcess,
                                                                            pushRoom: roomId))
            await stores.opened(client)
            let saving = session.oauthClientId == nil ? nil : client.watchSession { event in
                guard case .refreshed(let refreshed) = event,
                      var latest = SessionStore.all().first(where: { $0.session.userId == stored.session.userId })
                else { return }
                latest.session = refreshed.session
                SessionStore.save(latest)
            }
            defer { saving?.cancel() }
            return try await body(client, stored.session.userId)
        } catch {
            log("couldn't handle the push: \(error)", warning: true)
            return nil
        }
    }

    private static func clearRead(client: WizardClient, userId: String) async {
        let center = UNUserNotificationCenter.current()
        let delivered = await center.deliveredNotifications()
            .filter { $0.request.content.userInfo["userId"] as? String == userId }
        let rooms = Set(delivered.compactMap { $0.request.content.userInfo["roomId"] as? String })
        guard !rooms.isEmpty, let read = try? await client.readRooms(roomIds: Array(rooms)) else { return }
        let ids = delivered
            .filter { read.contains($0.request.content.userInfo["roomId"] as? String ?? "") }
            .map(\.request.identifier)
        if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
    }

    private static func avatar(_ mxc: String?, client: WizardClient) async -> Data? {
        guard let mxc else { return nil }
        return try? await client.thumbnail(mxc: mxc, width: 192, height: 192, crop: true)
    }
}

private actor OpenStores {
    private var client: WizardClient?
    private var closed = false

    func opened(_ client: WizardClient) async {
        self.client = client
        if closed { await close() }
    }

    func close() async {
        closed = true
        try? await client?.pause(finishSending: false)
    }
}

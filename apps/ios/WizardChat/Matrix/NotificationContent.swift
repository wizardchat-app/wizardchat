import Foundation
import Intents
import SwiftUI
import UIKit
import UserNotifications
import WizardChatCore

enum EmptyNotifications {
    private static let droppedKey = "droppedPushes"
    private static let unhandledKey = "unhandledPushes"

    static func dropped(eventId: String, userId: String?) {
        _ = remember("\(userId ?? "")|\(eventId)", key: droppedKey)
    }

    // Dropped pushes should never show. If iOS shows one anyway, it's either blank or still has the push's own
    // payload, which the extension replaces in everything it shows itself
    static func remove() async {
        let center = UNUserNotificationCenter.current()
        let dropped = Set(UserDefaults(suiteName: AppGroup.id)?.stringArray(forKey: droppedKey) ?? [])
        var blank: [String] = []
        var shown: [String] = []
        for request in await center.deliveredNotifications().map(\.request) {
            let content = request.content
            if content.title.isEmpty && content.subtitle.isEmpty && content.body.isEmpty {
                blank.append(request.identifier)
            } else if let userId = content.userInfo["user_id"] as? String {
                guard let eventId = content.userInfo["event_id"] as? String else {
                    shown.append(request.identifier)
                    continue
                }
                let push = "\(userId)|\(eventId)"
                if dropped.contains(push) {
                    shown.append(request.identifier)
                } else if remember(push, key: unhandledKey) {
                    // Stays: it may be the only sign of a message
                    Runtime.log("notifications", "iOS showed push \(eventId) without the extension", warning: true)
                }
            }
        }
        if !blank.isEmpty {
            Runtime.log("notifications", "removed \(blank.count) empty notifications", warning: true)
        }
        if !shown.isEmpty {
            Runtime.log("notifications", "removed \(shown.count) dropped pushes iOS showed anyway", warning: true)
        }
        if !(blank + shown).isEmpty { center.removeDeliveredNotifications(withIdentifiers: blank + shown) }
    }

    private static func remember(_ push: String, key: String) -> Bool {
        let defaults = UserDefaults(suiteName: AppGroup.id)
        let known = defaults?.stringArray(forKey: key) ?? []
        guard !known.contains(push) else { return false }
        defaults?.set(Array((known + [push]).suffix(200)), forKey: key)
        return true
    }
}

enum Badge {
    private static let key = "badges"
    // Rooms marked unread without notifying messages, which the server's push count leaves out
    private static let markedKey = "markedBadges"
    private static var defaults: UserDefaults? {
        UserDefaults(suiteName: AppGroup.id)
    }

    static func set(_ count: Int, marked: Int? = nil, for userId: String) -> Int {
        store(count, key: key, for: userId)
        if let marked { store(marked, key: markedKey, for: userId) }
        return total
    }

    static func forget(_ userId: String) -> Int {
        store(nil, key: key, for: userId)
        store(nil, key: markedKey, for: userId)
        return total
    }

    private static func store(_ count: Int?, key: String, for userId: String) {
        var counts = defaults?.dictionary(forKey: key) as? [String: Int] ?? [:]
        counts[userId] = count
        defaults?.set(counts, forKey: key)
    }

    private static var total: Int {
        [key, markedKey].reduce(0) { sum, key in
            sum + (defaults?.dictionary(forKey: key) as? [String: Int] ?? [:]).values.reduce(0, +)
        }
    }
}

enum NotificationContent {
    static let messageCategory = "message"

    static func fill(_ content: UNMutableNotificationContent, with notification: WizardChatCore.Notification,
                     userId: String?) {
        let sender = notification.senderName ?? notification.sender
        content.title = notification.roomName ?? sender
        content.body = body(of: notification)
        content.threadIdentifier = notification.roomId
        content.categoryIdentifier = messageCategory
        var info = ["roomId": notification.roomId, "eventId": notification.eventId, "ts": String(notification.ts)]
        if let userId { info["userId"] = userId }
        if let threadId = notification.threadId { info["threadId"] = threadId }
        if notification.kind == .invite { info["invite"] = "1" }
        if notification.highlight { info["mention"] = "1" }
        content.userInfo = info
        if notification.highlight { content.interruptionLevel = .timeSensitive }
    }

    static func body(of notification: WizardChatCore.Notification) -> String {
        let sender = notification.senderName ?? notification.sender
        let text: String
        switch notification.kind {
        case .invite: return L10n.format("common.inviteNotification", sender)
        case .poll: text = L10n.format("media.poll", notification.body)
        case .image, .video, .audio, .voice, .file, .location, .sticker:
            text = L10n.format("media.\(notification.kind.rawValue)")
        case .message:
            if notification.spoiler {
                text = String(localized: "common.spoilerNotification")
            } else {
                text = notification.body.isEmpty ? String(localized: "common.newMessage") : notification.body
            }
        }
        return notification.isDirect || notification.roomName == nil ? text : "\(sender): \(text)"
    }

    /// A message notification as a conversation, so iOS shows a picture. iOS shows the sender's picture,
    /// so the room itself is the sender: its avatar and name, like Android, with "Name: text" as the body
    static func asMessage(_ content: UNMutableNotificationContent, from notification: WizardChatCore.Notification,
                          senderAvatar: Data?, roomAvatar: Data?) async -> UNNotificationContent {
        let senderName = notification.senderName ?? notification.sender
        let isRoom = !notification.isDirect && notification.roomName != nil
        content.body = body(of: notification)
        if notification.kind == .invite { return content }
        let id = isRoom ? notification.roomId : notification.sender
        let name = (isRoom ? notification.roomName : nil) ?? senderName
        let picture = (isRoom ? roomAvatar : roomAvatar ?? senderAvatar) ?? placeholder(id: isRoom ? id : notification.personaId ?? id, name: name, letter: isRoom)
        let image = picture.map { INImage(imageData: $0) }
        let sender = INPerson(personHandle: INPersonHandle(value: id, type: .unknown), nameComponents: nil,
                              displayName: isRoom ? notification.roomName : senderName, image: image,
                              contactIdentifier: nil, customIdentifier: id)
        let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText,
                                         content: content.body, speakableGroupName: nil,
                                         conversationIdentifier: notification.roomId, serviceName: nil, sender: sender,
                                         attachments: nil)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        try? await interaction.donate()
        guard let updated = try? content.updating(from: intent) else { return content }
        return updated
    }

    private static func placeholder(id: String, name: String, letter: Bool) -> Data? {
        let defaults = UserDefaults(suiteName: AppGroup.id)
        let theme = defaults?.string(forKey: "theme").flatMap(WZ.Theme.init(rawValue:)) ?? .default
        let showLetter = letter || PlaceholderAvatar.style(in: defaults) == .letter
        let side: CGFloat = 120
        let rect = CGRect(x: 0, y: 0, width: side, height: side)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: rect.size, format: format).pngData { context in
            UIColor(theme.colors.avatarColor(id: id, name: name)).setFill()
            UIBezierPath(ovalIn: rect).fill()
            UIColor.white.setFill()
            if showLetter {
                let text = PlaceholderAvatar.letter(name) as NSString
                let attributes: [NSAttributedString.Key: Any] = [
                    .font: UIFont.systemFont(ofSize: side * 0.4, weight: .semibold),
                    .foregroundColor: UIColor.white,
                ]
                let size = text.size(withAttributes: attributes)
                text.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), withAttributes: attributes)
            } else {
                let mark = side * 0.58
                let markRect = CGRect(x: (side - mark) / 2, y: (side - mark) / 2, width: mark, height: mark)
                context.cgContext.addPath(PlaceholderAvatar.markPath(in: markRect))
                context.cgContext.fillPath()
            }
        }
    }
}

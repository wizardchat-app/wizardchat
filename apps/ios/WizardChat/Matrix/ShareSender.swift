import Foundation
import Intents
import UIKit
import WizardChatCore

@MainActor
enum ShareSender {
    private static var busy = false

    static func sendPending(roomList: RoomListModel, notifier: MessageNotifier) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        let pending = ShareInbox.pending()
        if !pending.isEmpty { await BackgroundSync.openStores() }
        for item in pending {
            let rooms = item.targets.compactMap { roomList.room(id: $0) }
            guard !rooms.isEmpty else { continue }
            if rooms.count == 1 { openRoom(rooms[0].id, notifier: notifier) }
            for room in rooms {
                let timeline = TimelineModel(client: roomList.client, roomId: room.id)
                await timeline.start()
                for name in item.files {
                    guard let url = ShareInbox.fileURL(name, in: item) else { continue }
                    await timeline.sendFile(at: url)
                }
                if let text = item.text { await timeline.send(text) }
                let avatar = room.avatarUrl.flatMap(ShareInbox.avatarFile).flatMap { UIImage(contentsOfFile: $0.path) }
                donate(room, avatar: avatar)
            }
            ShareInbox.remove(item)
            CopyToast.shared.show(rooms.count == 1
                ? L10n.format("share.sentTo", rooms[0].displayName)
                : L10n.format("share.sentToRooms", rooms.count))
        }
    }

    static func donate(_ room: RoomSummary, avatar: UIImage?) {
        let image = avatar?.pngData().map(INImage.init(imageData:))
        let recipient = INPerson(personHandle: INPersonHandle(value: room.id, type: .unknown), nameComponents: nil,
                                 displayName: room.displayName, image: room.isDirect ? image : nil,
                                 contactIdentifier: nil, customIdentifier: room.id)
        let intent = INSendMessageIntent(recipients: [recipient], outgoingMessageType: .outgoingMessageText, content: nil,
                                         speakableGroupName: room.isDirect ? nil : INSpeakableString(spokenPhrase: room.displayName),
                                         conversationIdentifier: room.id, serviceName: nil, sender: nil, attachments: nil)
        if !room.isDirect, let image { intent.setImage(image, forParameterNamed: \.speakableGroupName) }
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .outgoing
        interaction.donate(completion: nil)
    }

    private static var avatarTask: Task<Void, Never>?

    static func publishRooms(_ roomList: RoomListModel) {
        let rooms = Array(roomList.joinedRooms.filter(\.canSendMessages).prefix(200))
        let client = roomList.client
        func save() {
            ShareInbox.saveRooms(rooms.map { room in
                let avatar = room.avatarUrl.flatMap { url in
                    ShareInbox.avatarFile(url).map { FileManager.default.fileExists(atPath: $0.path) } == true ? url : nil
                }
                return ShareInbox.RoomEntry(id: room.id, name: room.displayName, isDirect: room.isDirect, avatar: avatar,
                                            avatarId: room.avatarId)
            })
        }
        save()
        avatarTask?.cancel()
        avatarTask = Task {
            let urls = Set(rooms.compactMap(\.avatarUrl))
            var fetched = false
            for url in urls {
                guard !Task.isCancelled else { return }
                guard let file = ShareInbox.avatarFile(url), !FileManager.default.fileExists(atPath: file.path),
                      let data = try? await client.thumbnail(mxc: url, width: 96, height: 96, crop: true) else { continue }
                ShareInbox.saveAvatar(data, for: url)
                fetched = true
            }
            guard !Task.isCancelled else { return }
            ShareInbox.keepAvatars(urls)
            if fetched { save() }
        }
    }
}

import Foundation

@MainActor
enum ShareSender {
    private static var busy = false

    static func sendPending(roomList: RoomListModel, notifier: MessageNotifier) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        for item in ShareInbox.pending() {
            guard let room = roomList.room(id: item.roomId) else { continue }
            let timeline = TimelineModel(client: roomList.client, roomId: room.id)
            await timeline.start()
            openRoom(item.roomId, notifier: notifier)
            for name in item.files {
                guard let url = ShareInbox.fileURL(name, in: item) else { continue }
                await timeline.sendFile(at: url)
            }
            if let text = item.text { await timeline.send(text) }
            ShareInbox.remove(item)
            CopyToast.shared.show(L10n.format("share.sentTo", room.displayName))
        }
    }

    private static var avatarTask: Task<Void, Never>?

    static func publishRooms(_ roomList: RoomListModel) {
        let rooms = Array(roomList.joinedRooms.prefix(200))
        let client = roomList.client
        func save() {
            ShareInbox.saveRooms(rooms.map { room in
                let avatar = room.avatarUrl.flatMap { url in
                    ShareInbox.avatarFile(url).map { FileManager.default.fileExists(atPath: $0.path) } == true ? url : nil
                }
                return ShareInbox.RoomEntry(id: room.id, name: room.displayName, isDirect: room.isDirect, avatar: avatar)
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

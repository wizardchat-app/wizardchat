import Foundation

enum ShareInbox {
    // Per build (Config/Signing.xcconfig), since app groups belong to one Apple team; sideloading renames them.
    // Like WizardChatCore's AppGroup, which the share extension doesn't link
    static let group: String = {
        let configured = Bundle.main.object(forInfoDictionaryKey: "WZAppGroup") as? String ?? "group.org.wizardchat.app"
        let renamed = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
        return ([configured] + renamed + profileGroups).first {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil
        } ?? configured
    }()

    private static var profileGroups: [String] {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(
                  from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any]
        else { return [] }
        return entitlements["com.apple.security.application-groups"] as? [String] ?? []
    }

    struct RoomEntry: Codable, Identifiable, Hashable {
        let id: String
        let name: String
        let isDirect: Bool
        var avatar: String? = nil
        var avatarId: String? = nil
    }

    struct Item: Codable, Identifiable {
        let id: UUID
        let roomId: String
        var roomIds: [String]? = nil
        let text: String?
        let files: [String]

        var targets: [String] { roomIds ?? [roomId] }
    }

    static func saveTheme(_ name: String) {
        UserDefaults(suiteName: group)?.set(name, forKey: "theme")
    }

    static var theme: WZ.Theme {
        UserDefaults(suiteName: group)?.string(forKey: "theme").flatMap(WZ.Theme.init(rawValue:)) ?? .default
    }

    static func saveAvatarPlaceholder(_ style: PlaceholderAvatar.Style) {
        UserDefaults(suiteName: group)?.set(style.rawValue, forKey: PlaceholderAvatar.defaultsKey)
    }

    static var avatarPlaceholder: PlaceholderAvatar.Style {
        PlaceholderAvatar.style(in: UserDefaults(suiteName: group))
    }

    private static var container: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    static var isAvailable: Bool { container != nil }

    private static var outbox: URL? { container?.appendingPathComponent("Outbox", isDirectory: true) }


    static func saveRooms(_ rooms: [RoomEntry]) {
        guard let url = container?.appendingPathComponent("rooms.json"),
              let data = try? JSONEncoder().encode(rooms) else { return }
        try? data.write(to: url, options: .atomic)
    }

    private static var avatars: URL? { container?.appendingPathComponent("Avatars", isDirectory: true) }

    static func avatarFile(_ mxc: String) -> URL? {
        avatars?.appendingPathComponent(String(mxc.map { $0.isLetter || $0.isNumber ? $0 : "_" }))
    }

    static func saveAvatar(_ data: Data, for mxc: String) {
        guard let avatars, let file = avatarFile(mxc) else { return }
        try? FileManager.default.createDirectory(at: avatars, withIntermediateDirectories: true)
        try? data.write(to: file, options: .atomic)
    }

    static func keepAvatars(_ mxcs: Set<String>) {
        guard let avatars, let files = try? FileManager.default.contentsOfDirectory(at: avatars, includingPropertiesForKeys: nil) else { return }
        let kept = Set(mxcs.compactMap { avatarFile($0)?.lastPathComponent })
        for file in files where !kept.contains(file.lastPathComponent) { try? FileManager.default.removeItem(at: file) }
    }

    static func loadRooms() -> [RoomEntry] {
        guard let url = container?.appendingPathComponent("rooms.json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([RoomEntry].self, from: data)) ?? []
    }


    @discardableResult
    static func enqueue(roomIds: [String], text: String?, files: [URL]) throws -> Item {
        guard let outbox, let first = roomIds.first else { throw CocoaError(.fileNoSuchFile) }
        let id = UUID()
        let folder = outbox.appendingPathComponent(id.uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var names: [String] = []
        for (index, file) in files.enumerated() {
            let name = "\(index)/\(file.lastPathComponent)"
            try FileManager.default.createDirectory(at: folder.appendingPathComponent("\(index)", isDirectory: true), withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: file, to: folder.appendingPathComponent(name))
            names.append(name)
        }
        let item = Item(id: id, roomId: first, roomIds: roomIds, text: text, files: names)
        try JSONEncoder().encode(item).write(to: folder.appendingPathComponent("item.json"), options: .atomic)
        return item
    }

    static func pending() -> [Item] {
        guard let outbox, let folders = try? FileManager.default.contentsOfDirectory(
            at: outbox, includingPropertiesForKeys: [.creationDateKey]) else { return [] }
        return folders.compactMap { folder in
            guard let data = try? Data(contentsOf: folder.appendingPathComponent("item.json")) else { return nil }
            return try? JSONDecoder().decode(Item.self, from: data)
        }
    }

    static func fileURL(_ name: String, in item: Item) -> URL? {
        outbox?.appendingPathComponent(item.id.uuidString).appendingPathComponent(name)
    }

    static func remove(_ item: Item) {
        guard let folder = outbox?.appendingPathComponent(item.id.uuidString) else { return }
        try? FileManager.default.removeItem(at: folder)
    }
}

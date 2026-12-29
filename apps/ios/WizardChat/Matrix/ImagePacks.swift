import Foundation
import PhotosUI
import SwiftUI
import WizardChatCore

typealias ImagePack = EmojiPack

extension EmojiPack: @retroactive Identifiable {}

extension PackImage: @retroactive Identifiable {
    public var id: String { "\(url)|\(shortcode)" }
    var text: String { body ?? shortcode }
    var isEmoticon: Bool { emoticon }
    var isSticker: Bool { sticker }
}

@MainActor
enum ImagePacks {
    private static var cache: [String: [ImagePack]] = [:]

    static func cached(roomId: String) -> [ImagePack]? { cache[roomId] }

    /// Drops cached packs after one is edited, so the picker reloads them
    static func forget(roomId: String) { cache.removeAll() }

    static func load(session: MatrixSession, roomId: String) async -> [ImagePack] {
        guard let packs = try? await session.client?.emojiPacks(roomId: roomId) else { return cache[roomId] ?? [] }
        cache[roomId] = packs
        return packs
    }
}

@MainActor
final class PacksStore: ObservableObject {
    @Published private(set) var packs: [ImagePack] = []
    @Published private(set) var isLoading = true

    func load(session: MatrixSession, roomId: String) async {
        if let cached = ImagePacks.cached(roomId: roomId) {
            packs = cached
            isLoading = false
        }
        let fresh = await ImagePacks.load(session: session, roomId: roomId)
        guard !Task.isCancelled else { return }
        packs = fresh
        isLoading = false
    }
}

struct Emoji: Identifiable, Decodable {
    var id: String { e }
    let e: String
    let g: Int
    let s: [String]
    let n: [String: String]
    let k: [String: [String]]

    var u: String { e }
    var l: String { n[Self.language] ?? n["en"] ?? "" }

    struct Group: Decodable {
        let id: Int
        let key: String
        let name: [String: String]
    }

    private struct File: Decodable {
        let groups: [Group]
        let emoji: [Emoji]
    }

    private static let file: File? = {
        guard let url = Bundle.main.url(forResource: "emoji", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(File.self, from: data)
    }()

    static let all: [Emoji] = file?.emoji ?? []
    private static let byCharacter = Dictionary(all.map { ($0.e, $0) }, uniquingKeysWith: { first, _ in first })

    /// The English name, which the web stores with recent emoji
    static func label(of emoji: String) -> String {
        byCharacter[emoji]?.n["en"] ?? emoji
    }

    private static let language = Locale.current.language.languageCode?.identifier ?? "en"

    private static let icons = [
        "smileys-emotion": "smiley", "people-body": "user", "animals-nature": "paw-print",
        "food-drink": "fork-knife", "travel-places": "airplane", "activities": "soccer-ball",
        "objects": "lightbulb", "symbols": "heart", "flags": "flag",
    ]

    static let groups: [(index: Int, icon: String, name: String)] = (file?.groups ?? []).compactMap { group in
        guard let icon = icons[group.key] else { return nil }
        return (group.id, icon, (group.name[language] ?? group.name["en"] ?? group.key).capitalized)
    }

    private static let searchKeys: [String: [String]] = Dictionary(all.map { emoji in
        let keys = emoji.s + (emoji.k["en"] ?? []) + (emoji.k[language] ?? []) + [emoji.n["en"] ?? "", emoji.l]
        return (emoji.e, Array(Set(keys.map { $0.lowercased() }.filter { !$0.isEmpty })))
    }, uniquingKeysWith: { first, _ in first })

    func hasKey(startingWith query: String) -> Bool {
        (Self.searchKeys[e] ?? s).contains { $0.hasPrefix(query) }
    }

    private static let searchText: [String] = all.map { emoji in
        ([emoji.l] + emoji.s + (emoji.k[language] ?? emoji.k["en"] ?? [])).joined(separator: "\n").lowercased()
    }

    static func search(_ query: String) -> [Emoji] {
        let query = query.lowercased()
        return all.indices.filter { searchText[$0].contains(query) }.map { all[$0] }
    }
}

func cleanShortcode(_ code: String) -> String {
    code.trimmingCharacters(in: CharacterSet(charactersIn: ": ")).replacingOccurrences(of: " ", with: "_")
}

extension MatrixSession {
    /// Uploads a picked emoji, sticker or role icon: GIFs as they are, anything else as PNG
    func uploadIcon(_ item: PhotosPickerItem) async throws -> (url: String, mime: String)? {
        guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return nil }
        let isGif = data.starts(with: [0x47, 0x49, 0x46])
        let mime = isGif ? "image/gif" : "image/png"
        return (try await uploadMedia(isGif ? data : (image.pngData() ?? data), mimeType: mime), mime)
    }
}

extension PhotosPickerItem {
    func jpeg() async throws -> Data? {
        guard let data = try await loadTransferable(type: Data.self) else { return nil }
        return UIImage(data: data)?.jpegData(compressionQuality: 0.85)
    }
}

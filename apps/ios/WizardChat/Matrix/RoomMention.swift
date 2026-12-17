import Foundation

enum RoomMention {
    static let options = ["@room", "@everyone", "@all"]

    nonisolated(unsafe) static let pattern = /(?:^|[\s(])(@(?:room|everyone|all))(?=[\s).,!?;:]|$)/.ignoresCase()

    static func isIn(_ text: String) -> Bool {
        text.contains(pattern)
    }
}

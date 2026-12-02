import Foundation
import WizardChatCore

/// Recently used emoji, synced in `m.recent_emoji`. They also fill the quick reactions, like the
/// keyboard's Frequently Used.
@MainActor
final class RecentEmoji: ObservableObject {
    typealias Entry = WizardChatCore.RecentEmoji

    @Published private(set) var entries: [Entry] = []

    private static let quickCount = 6
    private static let defaultReactions = ["👍", "❤️", "😂", "😮", "😢", "🎉"]

    private var client: WizardClient?
    private var subscription: Subscription?

    var quickReactions: [String] {
        var seen = Set<String>()
        let recent = entries.filter { $0.url == nil }.map(\.emoji)
        return (recent + Self.defaultReactions).filter { seen.insert($0).inserted }.prefix(Self.quickCount).map { $0 }
    }

    func start(client: WizardClient) {
        self.client = client
        subscription = client.watchRecentEmoji { [weak self] list in
            MainActor.assumeIsolated { self?.entries = list }
        }
    }

    func stop() {
        subscription?.cancel()
        subscription = nil
        client = nil
        entries = []
    }

    func use(_ emoji: String, label: String, url: String? = nil) {
        let client = client
        Task { try? await client?.recordEmojiUsed(emoji: emoji, label: label, url: url) }
    }
}

import Foundation
import WizardChatCore

@MainActor
final class GifFavourites: ObservableObject {
    @Published private(set) var gifs: [GifFavourite] = []

    private var client: WizardClient?
    private var subscription: Subscription?

    func start(client: WizardClient) {
        self.client = client
        subscription = client.watchGifFavourites { [weak self] list in
            MainActor.assumeIsolated { self?.gifs = list }
        }
    }

    func stop() {
        subscription?.cancel()
        subscription = nil
        client = nil
        gifs = []
    }

    func contains(_ gif: GifFavourite) -> Bool {
        gifs.contains { $0.url == gif.url }
    }

    func toggle(_ gif: GifFavourite) {
        let client = client
        let favourite = !contains(gif)
        Task { try? await client?.setGifFavourites(gifs: [gif], favourite: favourite) }
    }
}

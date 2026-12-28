import UIKit
import UniformTypeIdentifiers
import WizardChatCore

enum MediaFailure: Error {
    case load, decrypt

    init(_ error: Error) {
        if let failure = error as? MediaFailure {
            self = failure
            return
        }
        let message = "\(error)"
        self = message.range(of: "decrypt|missing a hash|encrypted attachment|encryption info", options: [.regularExpression, .caseInsensitive]) != nil ? .decrypt : .load
    }
}

@MainActor
@Observable
final class MediaDownloads {
    private(set) var percents: [String: Int] = [:]
    @ObservationIgnored private var subscription: Subscription?

    init(client: WizardClient) {
        subscription = client.watchMediaDownloads { [weak self] downloads in
            MainActor.assumeIsolated {
                self?.percents = Dictionary(downloads.map { ($0.url, $0.percent) }, uniquingKeysWith: { $1 })
            }
        }
    }

    deinit { subscription?.cancel() }
}

@MainActor
final class MediaLoader {
    let client: WizardClient
    private let downloads: MediaDownloads
    private let cache = NSCache<NSString, UIImage>()
    private var inFlight: [String: Task<UIImage, Error>] = [:]
    private let files = FileManager.default.temporaryDirectory.appendingPathComponent("media", isDirectory: true)

    init(client: WizardClient) {
        self.client = client
        downloads = MediaDownloads(client: client)
    }

    func downloadPercent(_ source: MediaSource) -> Int? { downloads.percents[Self.key(source)] }

    func cachedThumbnail(_ key: String) -> UIImage? {
        cache.object(forKey: key as NSString)
    }

    func store(_ image: UIImage, for key: String) {
        cache.setObject(image, forKey: key as NSString)
    }

    private var thumbnailSizes: [String: Int] = [:]

    static func standardSize(_ size: Int) -> Int { [96, 320, 640, 800].first { $0 >= size } ?? 800 }

    func thumbnail(_ url: String, size: Int = 96) async -> UIImage? {
        let pixels = Self.standardSize(size)
        if let cached = cachedThumbnail(url), thumbnailSizes[url, default: 0] >= pixels { return cached }
        let image = try? await load("\(url)|\(pixels)") { client in
            try await client.thumbnail(mxc: url, width: pixels, height: pixels, crop: pixels == 96 ? true : nil)
        }
        if let image, thumbnailSizes[url, default: 0] < pixels {
            store(image, for: url)
            thumbnailSizes[url] = pixels
        }
        return image ?? cachedThumbnail(url)
    }

    func image(for source: MediaSource, thumbnailSize: Int?, animated: Bool) async -> UIImage? {
        try? await loadImage(for: source, thumbnailSize: thumbnailSize, animated: animated)
    }

    func loadImage(for source: MediaSource, thumbnailSize: Int?, animated: Bool) async throws -> UIImage {
        let size = animated ? nil : thumbnailSize
        do {
            let key = "\(Self.key(source))|\(size ?? 0)|\(animated)"
            return try await unlessStalled(source) {
                try await self.load(key, animated: animated) { client in
                    try await client.media(source: source, width: size, height: size)
                }
            }
        } catch {
            throw MediaFailure(error)
        }
    }

    // The download itself can't be cancelled, so stop waiting for it once nothing arrives anymore
    private func unlessStalled(_ source: MediaSource, _ work: @escaping @MainActor () async throws -> UIImage) async throws -> UIImage {
        let finished = Finished()
        return try await withCheckedThrowingContinuation { continuation in
            Task { @MainActor in
                do {
                    let image = try await work()
                    if finished.mark() { continuation.resume(returning: image) }
                } catch {
                    if finished.mark() { continuation.resume(throwing: error) }
                }
            }
            Task { @MainActor in
                var percent: Int?
                repeat {
                    percent = self.downloadPercent(source)
                    try? await Task.sleep(for: .seconds(30))
                } while !finished.done && self.downloadPercent(source) != percent
                if finished.mark() { continuation.resume(throwing: MediaFailure.load) }
            }
        }
    }

    func file(for source: MediaSource, filename: String, mimetype: String?) async throws -> URL {
        let folder = files.appendingPathComponent(Self.key(source).addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? UUID().uuidString)
        let url = folder.appendingPathComponent(Self.safeName(filename, mimetype: mimetype))
        if FileManager.default.fileExists(atPath: url.path) { return url }
        let data = try await client.media(source: source)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
        return url
    }

    private func load(_ key: String, animated: Bool = false, fetch: @escaping (WizardClient) async throws -> Data) async throws -> UIImage {
        if let image = cachedThumbnail(key) { return image }
        if let task = inFlight[key] { return try await task.value }
        let client = client
        let task = Task<UIImage, Error> {
            let data = try await fetch(client)
            guard let image = AnimatedImage.image(from: data, animated: animated) else { throw MediaFailure.load }
            return image
        }
        inFlight[key] = task
        defer { inFlight[key] = nil }
        let image = try await task.value
        store(image, for: key)
        return image
    }

    private static func safeName(_ filename: String, mimetype: String?) -> String {
        var name = filename.replacingOccurrences(of: "/", with: "-").trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty { name = "file" }
        if let mimetype, let type = UTType(mimeType: mimetype), let ext = type.preferredFilenameExtension,
           UTType(filenameExtension: (name as NSString).pathExtension)?.conforms(to: type) != true {
            name += ".\(ext)"
        }
        return name
    }

    static func key(_ source: MediaSource) -> String {
        source["url"]?.string ?? source["file"]?["url"]?.string ?? "\(source.hashValue)"
    }
}

@MainActor
private final class Finished {
    private(set) var done = false

    func mark() -> Bool {
        defer { done = true }
        return !done
    }
}
